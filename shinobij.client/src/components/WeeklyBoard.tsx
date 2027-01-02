/*
 * Weekly mission board panel (Mission Hall → Weekly tab). A global, weekly-
 * rotating set of cross-system goals. Reads/claims via api/missions/weekly-board;
 * only a confirmed weekly receipt can update the character and mark a goal paid.
 */
import { useEffect, useState } from "react";
import type { Character, VersionedCharacterCommit } from "../types/character";
import { commitAuthoritativeMissionClaim } from "../lib/versioned-mission-claim";
import { serverNow } from "../lib/server-clock";
import { weeklyRefreshDelay, fetchWeeklyBoard, claimWeeklyMission, isWeeklyBoard, mergeWeeklyBoard, rewardText, weeklyClaimErrorText, type WeeklyBoard as Board } from "../lib/weekly-board";
import { readScreenCache, writeScreenCache } from "../lib/screen-cache";
import { GameArtIcon } from "./GameArtIcon";
import { gameToast } from "./GameToast";
import { SharedClockLeaf } from "./SharedClockLeaf";

const CACHE_TTL_MS = 60_000;

function weeklyBoardCacheKey(playerName: string): string {
    return `weekly-board:${encodeURIComponent(playerName)}`;
}

/**
 * The " · Xd Yh left" countdown to the board's rotation. It reads the clock, so
 * the board renders it inside a SharedClockLeaf, which recomputes it on every
 * one-second tick without re-rendering the board around it.
 */
function timeLeftLabel(endsAt: number): string {
    const msLeft = Math.max(0, endsAt - serverNow());
    const days = Math.floor(msLeft / 86_400_000);
    const hours = Math.floor((msLeft % 86_400_000) / 3_600_000);
    return ` · ${days}d ${hours}h left`;
}

export function WeeklyBoard({ character, onVersionedCharacter }: { character: Character; onVersionedCharacter: VersionedCharacterCommit }) {
    const [refresh, setRefresh] = useState(0);
    const [board, setBoard] = useState<Board | null>(() => readScreenCache(weeklyBoardCacheKey(character.name), isWeeklyBoard));
    const [loading, setLoading] = useState(!board);
    const [busy, setBusy] = useState<string | null>(null);

    useEffect(() => {
        let alive = true;
        // The player key remounts this panel. A refresh keeps the current claims
        // until the server replies, even if an older cache entry is still valid.
        fetchWeeklyBoard(character.name).then((b) => {
            if (!alive) return;
            setBoard(previous => b ? mergeWeeklyBoard(previous, b) : null);
            setLoading(false);
        });
        return () => { alive = false; };
    }, [character.name, refresh]);

    useEffect(() => {
        if (board) writeScreenCache(weeklyBoardCacheKey(character.name), board, CACHE_TTL_MS);
    }, [board, character.name]);

    useEffect(() => {
        if (!board) return;
        const timer = window.setTimeout(() => setRefresh(v => v + 1), weeklyRefreshDelay(board.endsAt));
        return () => window.clearTimeout(timer);
    }, [board]);

    async function claim(missionId: string) {
        if (busy || !board) return;
        setBusy(missionId);
        const res = await claimWeeklyMission(character.name, missionId, board.weekKey);
        setBusy(null);
        if (!res.ok) {
            gameToast(weeklyClaimErrorText(res));
            if (res.reason === "week-changed") setRefresh(v => v + 1);
            return;
        }
        const adopted = commitAuthoritativeMissionClaim(res, onVersionedCharacter);
        if (adopted && res.reward && !res.alreadyClaimed) gameToast(`Reward claimed. ${rewardText(res.reward)}.`);
        else gameToast("Weekly reward already recorded.");
        setBoard(previous => previous?.weekKey === board.weekKey ? {
            ...previous, missions: previous.missions.map(m => m.id === missionId ? { ...m, claimed: true } : m),
        } : previous);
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
                : !board
                    ? <p role="status" className="hint">Couldn’t load the weekly extras. <button type="button" onClick={() => { setLoading(true); setRefresh(v => v + 1); }}>Retry weekly board</button></p>
                    : board.missions.length === 0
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
                                                        ? <button className="mh-claim-btn" disabled={busy !== null} onClick={() => { void claim(m.id); }}>{busy === m.id ? "Claiming…" : <><GameArtIcon kind="ryo" size={16} /> Claim reward</>}</button>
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
