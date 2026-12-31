/*
 * Weekly mission board panel (Mission Hall → Weekly tab). A global, weekly-
 * rotating set of cross-system goals. Reads/claims via api/missions/weekly-board;
 * the server is authoritative, so on claim we just reflect the returned reward
 * locally and mark the mission claimed.
 */
import { useEffect, useState } from "react";
import type { Character } from "../types/character";
import { fetchWeeklyBoard, claimWeeklyMission, rewardText, weeklyClaimErrorText, type WeeklyBoard as Board } from "../lib/weekly-board";
import { readScreenCache, writeScreenCache } from "../lib/screen-cache";
import { GameArtIcon } from "./GameArtIcon";
import { gameToast } from "./GameToast";
import { SharedClockLeaf } from "./SharedClockLeaf";

const CACHE_TTL_MS = 60_000;

function weeklyBoardCacheKey(playerName: string): string {
    return `weekly-board:${encodeURIComponent(playerName)}`;
}

function isWeeklyBoard(value: unknown): value is Board {
    if (!value || typeof value !== "object") return false;
    const candidate = value as Partial<Board>;
    return typeof candidate.weekKey === "string"
        && Number.isFinite(candidate.endsAt)
        && Array.isArray(candidate.missions);
}

/**
 * The " · Xd Yh left" countdown to the board's rotation. It reads the clock, so
 * the board renders it inside a SharedClockLeaf, which recomputes it on every
 * one-second tick without re-rendering the board around it.
 */
function timeLeftLabel(endsAt: number): string {
    const msLeft = Math.max(0, endsAt - Date.now());
    const days = Math.floor(msLeft / 86_400_000);
    const hours = Math.floor((msLeft % 86_400_000) / 3_600_000);
    return ` · ${days}d ${hours}h left`;
}

export function WeeklyBoard({ character, updateCharacter }: { character: Character; updateCharacter: (c: Character | ((prev: Character | null) => Character | null)) => void }) {
    const [board, setBoard] = useState<Board | null>(() => readScreenCache(weeklyBoardCacheKey(character.name), isWeeklyBoard));
    const [loading, setLoading] = useState(() => !readScreenCache(weeklyBoardCacheKey(character.name), isWeeklyBoard));
    const [busy, setBusy] = useState<string | null>(null);

    useEffect(() => {
        let alive = true;
        const cached = readScreenCache(weeklyBoardCacheKey(character.name), isWeeklyBoard);
        // Cache hydration is deliberately deferred one microtask: it keeps
        // render state updates out of the synchronous effect body while still
        // painting cached data before the network request can resolve.
        queueMicrotask(() => {
            if (!alive) return;
            setBoard(cached);
            setLoading(!cached);
        });
        fetchWeeklyBoard(character.name).then((b) => {
            if (!alive) return;
            setBoard(b);
            if (b) writeScreenCache(weeklyBoardCacheKey(character.name), b, CACHE_TTL_MS);
            setLoading(false);
        });
        return () => { alive = false; };
    }, [character.name]);

    async function claim(missionId: string) {
        if (busy) return;
        setBusy(missionId);
        const res = await claimWeeklyMission(character.name, missionId);
        setBusy(null);
        if (!res.ok) { alert(weeklyClaimErrorText(res)); return; }
        if (res.balances) {
            updateCharacter((prev) => prev ? {
                ...prev,
                ryo: res.balances!.ryo,
                fateShards: res.balances!.fateShards,
                boneCharms: res.balances!.boneCharms,
            } : prev);
        }
        if (res.reward) {
            gameToast(`Reward claimed: ${rewardText(res.reward)}.`);
        }
        setBoard((previous) => {
            if (!previous) return previous;
            const next = { ...previous, missions: previous.missions.map((m) => m.id === missionId ? { ...m, claimed: true } : m) };
            writeScreenCache(weeklyBoardCacheKey(character.name), next, CACHE_TTL_MS);
            return next;
        });
    }

    // The countdown is the board's only render-time clock read. It sits in a
    // SharedClockLeaf, so it still updates on every one-second tick now that the
    // Mission Hall no longer re-renders this board each second.
    return (
        <section className="mh-section">
            <h3 className="mh-section-title"><GameArtIcon kind="mission" size={25} /> Weekly extras</h3>
            <p className="hint">Four small goals to finish beside the Operation, matched to your level. They change every Monday{board ? <SharedClockLeaf>{() => timeLeftLabel(board.endsAt)}</SharedClockLeaf> : ""}. Progress counts from when you first open the board each week.</p>
            {loading
                ? <p className="hint">Loading the weekly extras…</p>
                : !board || board.missions.length === 0
                    ? <p className="hint">No weekly extras right now.</p>
                    : (
                        <div className="mh-fetch-grid">
                            {board.missions.map((m) => {
                                const pct = Math.min(100, (m.progress / Math.max(1, m.target)) * 100);
                                return (
                                    <div key={m.id} className={`mh-fetch-card${m.complete ? " mh-fetch-complete" : ""}`}>
                                        <div className="mh-fetch-info">
                                            <strong>{m.name}</strong>
                                            <span className="mh-fetch-meta">{m.desc}</span>
                                        </div>
                                        <div className="mh-fetch-rewards">
                                            {m.reward.ryo ? <span><GameArtIcon kind="ryo" /> {m.reward.ryo.toLocaleString()} ryo</span> : null}
                                            {m.reward.fateShards ? <span><GameArtIcon kind="fateShard" /> {m.reward.fateShards} Fate Shards</span> : null}
                                            {m.reward.boneCharms ? <span><GameArtIcon kind="boneCharm" /> {m.reward.boneCharms} Bone Charms</span> : null}
                                        </div>
                                        <div className="mh-fetch-progress-wrap">
                                            <div className="mh-fetch-progress-label">
                                                <span>{Math.min(m.progress, m.target)}/{m.target}</span>
                                            </div>
                                            <div className="mission-progress"><span style={{ width: `${pct}%` }} /></div>
                                        </div>
                                        <div className="mh-fetch-actions">
                                            {m.claimed
                                                ? <button disabled>✓ Claimed</button>
                                                : m.complete
                                                    ? <button className="mh-claim-btn" disabled={busy === m.id} onClick={() => { void claim(m.id); }}>{busy === m.id ? "Claiming…" : <><GameArtIcon kind="ryo" size={16} /> Claim reward</>}</button>
                                                    : <button disabled>In progress</button>}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
        </section>
    );
}
