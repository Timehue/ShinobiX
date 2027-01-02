/*
 * Healer injured/KO'd-villager list + heal flow.
 *
 * Extracted verbatim from screens/Hospital.tsx so the same list (and the
 * server-authoritative heal action) can be reused on the Healer profession
 * hub (screens/professions/HealerHub.tsx). Behaviour is unchanged: it shows
 * same-village admitted players to ANY caller (heal button only for Healers),
 * plus a Rank-10 world-wide injured list, and posts heals to /api/player/heal.
 *
 * Self-contained: owns its healed/healMsg/world-wide-fetch state and only
 * reaches out via `updateCharacter` to mirror the Healer's post-heal
 * chakra/XP/rank. Renders nothing of its own chrome — drop it inside a card.
 */
/* eslint-disable react-hooks/set-state-in-effect */
import { displayPlayerName } from "../../../shared/player-name";
import { useEffect, useRef, useState } from "react";
import { GameArtIcon } from "./GameArtIcon";
import { visiblePoll } from "../lib/poll";
import { masteryHasCapstone } from "../lib/profession-mastery";
import { serverNow } from "../lib/server-clock";
import type { Character, PlayerRecord } from "../App";

/** One patient in the caller's village hospital (api/player/hospital-ward.ts). */
type WardPatient = { name: string; level: number; hp: number; maxHp: number; admittedAt: number; freeCheckoutAt: number };

// The ward refreshes well inside an admission: a free checkout opens 60 s after
// the knockout, so a Healer watching the ward sees a new patient within ~10 s.
const WARD_POLL_MS = 10_000;

// Mirror the server's HP_INJURED_THRESHOLD (0.99) from
// api/player/injured-villagers.ts so the in-village list agrees with the
// Rank-10 world-wide list on what counts as "hurt". A stale roster entry can
// still carry hospitalized=true after the player's HP has reached full
// (passive regen / healed-but-not-discharged) — nothing to heal there.
const HP_INJURED_THRESHOLD = 0.99;

export function HealerInjuredList({
    character,
    updateCharacter,
    playerRoster,
    onServerVersion,
    headquarters = false,
}: {
    character: Character;
    updateCharacter: React.Dispatch<React.SetStateAction<Character | null>>;
    playerRoster: PlayerRecord[];
    onServerVersion: (version: unknown) => boolean;
    headquarters?: boolean;
}) {
    const isHealer = character.profession === "healer";
    const healerRank = isHealer ? (character.professionRank ?? 1) : 0;
    // The Village Lifeline capstone grants the Rank-10 reach early; the server
    // honours it for both the listing and the heal itself.
    const hasWorldwideVision = isHealer && (healerRank >= 10 || masteryHasCapstone(character, "village-lifeline"));

    const [healMsg, setHealMsg] = useState<Record<string, string>>({});
    const injuryRevision = useRef(0);
    const [healing, setHealing] = useState<Set<string>>(new Set());
    const [worldwideInjured, setWorldwideInjured] = useState<Array<{ name: string; level: number; hp: number; maxHp: number; hospitalized: boolean }>>([]);
    // null until the ward has answered once; the roster fills in until then.
    const [wardPatients, setWardPatients] = useState<WardPatient[] | null>(null);
    // When this Healer treated each patient (server clock). A ward row stays
    // hidden only for the admission that was treated: the same player knocked
    // out again later has a newer admission and must show up again.
    const [treatedAt, setTreatedAt] = useState<Record<string, number>>({});
    const pendingRequestIds = useRef(new Map<string, string>());

    // The admitted list comes from the saves, not the roster. An online
    // patient's roster row is built from presence, which never carried the
    // admission, and the roster is cached for over a minute — longer than the
    // stay itself. So a player knocked out while playing never reached the ward.
    useEffect(() => {
        let cancelled = false;
        async function fetchWard() {
            try {
                const res = await fetch(`/api/player/hospital-ward?playerName=${encodeURIComponent(character.name)}`);
                if (!res.ok || cancelled) return;
                const data = await res.json();
                if (!cancelled && Array.isArray(data.patients)) setWardPatients(data.patients as WardPatient[]);
            } catch { /* keep the last answer; the next poll retries */ }
        }
        const stop = visiblePoll(fetchWard, WARD_POLL_MS, 0.1, { immediate: true });
        return () => { cancelled = true; stop(); };
    }, [character.name]);

    useEffect(() => {
        if (!hasWorldwideVision) {
            setWorldwideInjured([]);
            return;
        }
        let cancelled = false;
        async function fetchInjured() {
            const revision = injuryRevision.current;
            try {
                const res = await fetch(`/api/player/injured-villagers?healerName=${encodeURIComponent(character.name)}`);
                if (!res.ok || cancelled) return;
                const data = await res.json();
                if (!cancelled && revision === injuryRevision.current && Array.isArray(data.injured)) {
                    setWorldwideInjured(data.injured);
                }
            } catch { /* ignore */ }
        }
        const stop = visiblePoll(fetchInjured, 20_000, 0.1, { immediate: true });
        return () => { cancelled = true; stop(); };
    }, [hasWorldwideVision, character.name]);

    async function healPlayer(targetName: string) {
        if (healing.has(targetName)) return;
        setHealing(s => new Set(s).add(targetName));
        setHealMsg(m => ({ ...m, [targetName]: "Healing…" }));
        const requestId = pendingRequestIds.current.get(targetName)
            ?? `heal_${crypto.randomUUID().replaceAll('-', '')}`;
        pendingRequestIds.current.set(targetName, requestId);
        try {
            let res: Response | null = null;
            for (let attempt = 0; attempt < 2; attempt += 1) {
                try {
                    res = await fetch('/api/player/heal', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ healerName: character.name, targetName, requestId }),
                    });
                    if (res.status < 500) break;
                } catch {
                    if (attempt === 1) throw new Error('heal-network-failed');
                }
            }
            if (!res) throw new Error('heal-network-failed');
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                if (res.status < 500) pendingRequestIds.current.delete(targetName);
                setHealMsg(m => ({ ...m, [targetName]: `Error: ${data.error ?? 'The ward could not complete that heal. Refresh the ward and try again.'}` }));
                return;
            }
            if (data?.ok !== true || data.kind !== 'healer' || data.requestId !== requestId
                || !Number.isSafeInteger(data._saveVersion) || data._saveVersion < 0
                || ![data.professionRank, data.professionXp, data.xpGained, data.chakraCost, data.missionXpAwarded ?? 0]
                    .every(value => Number.isFinite(value) && value >= 0)) {
                throw new Error('heal-receipt-unconfirmed');
            }
            pendingRequestIds.current.delete(targetName);
            if (!onServerVersion(data._saveVersion)) {
                setHealMsg(m => ({ ...m, [targetName]: "Error: A newer save is already active. Reopen the ward to refresh." }));
                return;
            }
            const xpGained = Number(data.xpGained ?? 0);
            const missionXp = Number(data.missionXpAwarded ?? 0);
            const raidAssist = !!data.raidAssist;
            const missionsCompleted: Array<{ id: string; name: string; xpReward: number }> = Array.isArray(data.missionsCompleted) ? data.missionsCompleted : [];
            for (const m of missionsCompleted) {
                window.dispatchEvent(new CustomEvent('profession-mission-complete', {
                    detail: { name: m.name, xp: m.xpReward, profession: 'healer' },
                }));
            }
            // Raid assist toast — distinct from regular heal so the player
            // notices the +50% bonus when it triggers.
            if (raidAssist && xpGained > 0) {
                window.dispatchEvent(new CustomEvent('profession-mission-complete', {
                    detail: { name: 'Raid Assist', xp: xpGained, profession: 'healer' },
                }));
            }
            const prevRank = character.professionRank ?? 1;
            // Server returns the authoritative post-credit XP/rank (mission XP included).
            const finalXp = Number(data.professionXp ?? (character.professionXp ?? 0) + xpGained);
            const finalRank = Number(data.professionRank ?? prevRank);
            // Functional updater (write happens after `await fetch('/api/player/heal')`):
            // a concurrent regen/heartbeat setState during the await would otherwise be
            // clobbered. professionXp/Rank are server-authoritative absolutes; chakra
            // deducts off the LATEST prev so a concurrent chakra change survives.
            updateCharacter((prev) => prev && prev.name.trim().toLowerCase() === character.name.trim().toLowerCase() ? ({
                ...prev,
                professionXp: finalXp,
                professionRank: finalRank,
                chakra: Math.max(0, (prev.chakra ?? 0) - Number(data.chakraCost ?? 0)),
            }) : prev);
            const rankedUp = finalRank > prevRank;
            const totalXp = xpGained + missionXp;
            let msg = `Success: Healed ${targetName}. +${totalXp} profession XP`;
            if (raidAssist) msg += ` · Raid Assist +50%`;
            msg += ".";
            if (missionsCompleted.length > 0) msg += " Mission complete.";
            if (rankedUp) msg += ` Healer Rank ${finalRank}.`;
            setHealMsg(m => ({ ...m, [targetName]: msg }));
            // Ignore a poll started before treatment, but let a later injury return.
            injuryRevision.current++;
            setWorldwideInjured(rows => rows.filter(p => p.name.toLowerCase() !== targetName.toLowerCase()));
            setTreatedAt(t => ({ ...t, [targetName.toLowerCase()]: serverNow() }));
        } catch {
            setHealMsg(m => ({ ...m, [targetName]: "Error: Your heal could not be confirmed. Refresh the ward to check the patient's HP before trying again." }));
        } finally {
            setHealing(s => { const next = new Set(s); next.delete(targetName); return next; });
        }
    }

    // Same-village admitted players are listed for ANY caller (the UI renders
    // the "Heal" button only for healers, but non-healers can see who's down).
    // The ward (saves) is the source once it has answered; the roster only
    // fills the first poll, since it cannot see an online patient reliably.
    const rosterPatients: WardPatient[] = playerRoster
        .filter(p =>
            p.character.hospitalized
            && p.character.village === character.village
            && p.character.maxHp > 0
            && p.character.hp / p.character.maxHp <= HP_INJURED_THRESHOLD)
        .map(p => ({ name: p.name, level: p.level, hp: p.character.hp, maxHp: p.character.maxHp, admittedAt: 0, freeCheckoutAt: 0 }));
    const hospitalizedPlayers = (wardPatients ?? rosterPatients).filter(p => {
        if (p.name.toLowerCase() === character.name.toLowerCase()) return false;
        const treated = treatedAt[p.name.toLowerCase()];
        // A roster row carries no admission stamp, so a treated one stays hidden.
        return treated === undefined || (p.admittedAt > 0 && p.admittedAt > treated);
    });

    return (
        <>
            {headquarters && hospitalizedPlayers.length === 0 && <div className="ph-empty ph-ward-empty" role="status"><span className="ph-eyebrow">Ward status</span><strong>No admitted allies need treatment.</strong><p>The ward is quiet. Wounded allies will appear here when they are admitted.</p></div>}
            {headquarters && Object.entries(healMsg).filter(([, message]) => message.startsWith("Success:")).map(([name, message]) => <p className="ph-heal-receipt" role="status" key={name}><GameArtIcon kind="healer" size={16} /> {message.replace(/^Success:\s*/, "")}</p>)}
            {hospitalizedPlayers.length > 0 && (
                <section className="healer-patient-list" aria-labelledby="healer-admitted-heading" style={{ marginTop: "1.5rem" }}>
                    <h4 id="healer-admitted-heading" style={{ marginBottom: "0.5rem" }}>{headquarters ? "Admitted allies" : <><GameArtIcon kind="healer" size={20} /> Admitted Players</>}{isHealer ? ` in ${character.village}` : ""}</h4>
                    {hospitalizedPlayers.map(p => (
                        <div key={p.name} className="summary-box healer-patient-row" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
                            <div style={{ flex: 1 }}>
                                <strong>{displayPlayerName(p.name)}</strong>
                                <span className="hint" style={{ marginLeft: 6 }}>Lv {p.level} · {character.village}</span>
                                <span style={{ marginLeft: 8, color: "var(--red-400)", fontSize: "0.8rem" }}>
                                    HP {p.hp}/{p.maxHp}
                                </span>
                            </div>
                            {isHealer ? (
                                <button onClick={() => healPlayer(p.name)} disabled={healing.has(p.name)} style={{ background: "var(--sj-surface-high)", borderColor: "#b8975a" }}>
                                    {healing.has(p.name) ? "Healing…" : headquarters ? "Heal ally" : <><GameArtIcon kind="healer" size={17} /> Heal</>}
                                </button>
                            ) : (
                                <span className="hint" style={{ color: "var(--text-muted)", fontSize: "0.78rem" }}>
                                    Healers only
                                </span>
                            )}
                            {healMsg[p.name] && (
                                <span className="hint" style={{ display: "inline-flex", alignItems: "center", gap: 4, color: healMsg[p.name].startsWith("Success:") ? "var(--sj-gold-bright)" : "var(--red-400)" }}>
                                    <GameArtIcon kind={healMsg[p.name].startsWith("Success:") ? "healer" : "warning"} size={15} /> {healMsg[p.name].replace(/^(Success|Error):\s*/, "")}
                                </span>
                            )}
                        </div>
                    ))}
                </section>
            )}
            {hasWorldwideVision && (
                <section className="healer-patient-list" aria-labelledby="healer-worldwide-heading" style={{ marginTop: "1.5rem" }}>
                    <h4 id="healer-worldwide-heading" style={{ marginBottom: "0.5rem", color: "var(--sj-gold-bright)" }}>
                        {headquarters ? "Worldwide care · Rank 10" : <><GameArtIcon kind="missionHall" size={20} /> Injured Villagers Worldwide (Rank 10)</>}
                    </h4>
                    <p className="hint" style={{ marginTop: 0 }}>
                        Same-village shinobi anywhere in the world with HP below max. Sorted lowest HP first.
                    </p>
                    {worldwideInjured.length === 0 ? (
                        <p className="hint">All villagers are at full health.</p>
                    ) : (
                        worldwideInjured.map(p => {
                            const hpPct = Math.max(0, Math.min(100, Math.round((p.hp / p.maxHp) * 100)));
                            return (
                                <div key={p.name} className="summary-box healer-patient-row" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
                                    <div style={{ flex: 1 }}>
                                        <strong>{displayPlayerName(p.name)}</strong>
                                        <span className="hint" style={{ marginLeft: 6 }}>Lv {p.level}</span>
                                        {p.hospitalized && <span style={{ display: "inline-flex", alignItems: "center", gap: 3, marginLeft: 8, color: "var(--gold)", fontSize: "0.75rem" }}><GameArtIcon kind="healer" size={14} /> Admitted</span>}
                                        <div style={{ marginTop: 4, display: "flex", alignItems: "center", gap: 6 }}>
                                            <div style={{ flex: 1, maxWidth: 200, height: 6, background: "rgba(148,163,184,0.2)", borderRadius: 3, overflow: "hidden" }}>
                                                <div style={{ width: `${hpPct}%`, height: "100%", background: hpPct < 30 ? "var(--red-400)" : hpPct < 60 ? "var(--gold)" : "var(--sj-success)" }} />
                                            </div>
                                            <span style={{ color: hpPct < 30 ? "var(--red-400)" : "var(--text-dim)", fontSize: "0.78rem" }}>
                                                {p.hp}/{p.maxHp}
                                            </span>
                                        </div>
                                    </div>
                                    <button onClick={() => healPlayer(p.name)} disabled={healing.has(p.name)} style={{ background: "var(--sj-surface-high)", borderColor: "#b8975a" }}>
                                        {healing.has(p.name) ? "Healing…" : headquarters ? "Heal ally" : <><GameArtIcon kind="healer" size={17} /> Heal</>}
                                    </button>
                                    {healMsg[p.name] && (
                                        <span className="hint" style={{ display: "inline-flex", alignItems: "center", gap: 4, color: healMsg[p.name].startsWith("Success:") ? "var(--sj-gold-bright)" : "var(--red-400)" }}>
                                            <GameArtIcon kind={healMsg[p.name].startsWith("Success:") ? "healer" : "warning"} size={15} /> {healMsg[p.name].replace(/^(Success|Error):\s*/, "")}
                                        </span>
                                    )}
                                </div>
                            );
                        })
                    )}
                </section>
            )}
        </>
    );
}
