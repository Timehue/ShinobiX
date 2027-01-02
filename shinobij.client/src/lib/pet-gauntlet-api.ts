/*
 * Client side of the server-authoritative Pet Gauntlet rewards + weekly board.
 *
 * `start` fetches a sealed single-use run token plus round 1's rolls. The server
 * keeps the run's secret; `draw` sends the moves so far, locks them in, and gets
 * back only the rolls those moves reached (a reroll's new shop, a fight's seed and
 * the next round), so no roll is known before the choice that leads to it.
 * `report` sends the player's decision TRANSCRIPT (drafts / rerolls / items /
 * relics / premium buys / per-fight placement) — the server RE-SIMULATES the run
 * and pays Ryo/premium from the SERVER-computed roundsCleared/heartsLeft, returning
 * the credited amounts + weekly rank, which we mirror onto the local character
 * (same reconcile pattern as claim-mission). The client never sends or trusts a
 * reward amount, roundsCleared, or heartsLeft. Both calls go through the
 * auth-wrapped global fetch (installAuthFetch), so no name/token plumbing here.
 */
import type { Character } from "../types/character";
import type { GauntletRun } from './pet-gauntlet';
import { confirmedEconomySave } from "./economy-request-intent";
import { hasGauntletRound, validGauntletDraw } from "./pet-gauntlet-rolls";

// One player decision in a run, in the order performed. Fight outcomes are NOT
// recorded — the server re-fights each round. Mirrors GauntletAction in
// api/_pet-sim/gauntlet-sim.ts.
export type GauntletAction =
    | { k: "buy"; i: number }
    | { k: "item"; id: string }
    | { k: "relic"; id: string }
    | { k: "premium"; kind: "fateShard" | "boneCharm" }
    | { k: "reroll" }
    | { k: "release"; id: string }
    | { k: "fight"; place: { row: number; col: number }[] };

export interface GauntletStart {
    runToken: string;
    /** Round 1's rolls, by gauntletDrawLabel. */
    draws: Record<string, number>;
    /** Only for a run sealed before 2026-12-17 and resumed: its single seed. */
    legacySeed?: number;
    weekKey: string;
    rewardEligible: boolean;
    maxRounds: number;
    /** The sealed ryo schedule for this run (scaled by level; shared/pet-gauntlet-economy.ts). */
    perRound?: number;
    clearBonus?: number;
    rewardedRunsLeft: number;
    chargedRyo: number;
    balances: { ryo: number };
    character: Character;
    _saveVersion?: number;
}

export interface GauntletReward {
    ryo: number;
    fateShards: number;
    boneCharms: number;
    balances: { ryo: number; fateShards: number; boneCharms: number };
    score: number | null;
    rank: number | null;
    weekKey: string;
    roundsCleared: number | null;
    heartsLeft: number | null;
    character?: Character;
    _saveVersion?: number;
}

export type PendingGauntlet = { player: string; run: GauntletRun; meta: { token: string; weekKey: string; rewardEligible: boolean }; transcript: GauntletAction[] };
const pendingKey = 'pet.gauntlet.pending.v1';
export function pendingGauntlet(player: string): PendingGauntlet | null {
    try {
        const value = JSON.parse(localStorage.getItem(pendingKey) || 'null') as PendingGauntlet | null;
        return value?.player === player && value.meta?.token && Array.isArray(value.transcript)
            && (value.run?.status === 'won' || value.run?.status === 'lost') ? value : null;
    } catch { return null; }
}
export function rememberGauntlet(value: PendingGauntlet | null) {
    try { if (value) localStorage.setItem(pendingKey, JSON.stringify(value)); else localStorage.removeItem(pendingKey); } catch { /* unavailable storage */ }
}

/** A late acknowledgement must leave a newer terminal run available after reload. */
export function clearGauntletReport(player: string, token: string) {
    if (pendingGauntlet(player)?.meta.token === token) rememberGauntlet(null);
}

function count(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

const entryKey = 'pet.gauntlet.entry.v1';
const entryRequests = new Map<string, { requestId: string; savedAt: number }>();
export interface GauntletQuote { requiredRyo: number; availableRyo: number; rewardEligible: boolean }

export async function startGauntlet(player: string, maxChargeRyo = 0): Promise<GauntletStart | GauntletQuote | null> {
    let entry = entryRequests.get(player);
    try {
        const saved = JSON.parse(localStorage.getItem(entryKey) || 'null');
        if (saved?.player === player && typeof saved.requestId === 'string' && Number.isFinite(saved.savedAt)) entry = saved;
    } catch { /* unavailable storage */ }
    if (!entry || Date.now() - entry.savedAt >= 3_600_000) entry = { requestId: crypto.randomUUID(), savedAt: Date.now() };
    entryRequests.set(player, entry);
    const requestId = entry.requestId;
    try { localStorage.setItem(entryKey, JSON.stringify({ ...entry, player })); } catch { /* retain the in-memory retry */ }
    const confirmed = () => {
        if (entryRequests.get(player)?.requestId === requestId) entryRequests.delete(player);
        try { if (JSON.parse(localStorage.getItem(entryKey) || 'null')?.requestId === requestId) localStorage.removeItem(entryKey); } catch { /* unavailable storage */ }
    };
    try {
        const r = await fetch("/api/pet/gauntlet", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "start", requestId, drawMode: "reveal", maxChargeRyo }),
        });
        const data = await r.json().catch(() => null) as (GauntletStart & Partial<GauntletQuote> & { code?: string; error?: string }) | null;
        if (!r.ok) {
            if (r.status === 409 && data?.code === 'GAUNTLET_ENTRY_PRICE'
                && count(data.requiredRyo) && data.requiredRyo > maxChargeRyo && count(data.availableRyo)
                && typeof data.rewardEligible === "boolean") {
                return { requiredRyo: data.requiredRyo, availableRyo: data.availableRyo, rewardEligible: data.rewardEligible };
            }
            if (r.status === 409 && data?.error === 'This Gauntlet entry has already finished. Its reward is saved.') confirmed();
            return null;
        }
        if (!data || data.runToken !== requestId || !confirmedEconomySave(data, player)
            || typeof data.weekKey !== "string" || !data.weekKey.trim() || typeof data.rewardEligible !== "boolean"
            || !count(data.chargedRyo) || data.chargedRyo > maxChargeRyo || !count(data.balances?.ryo) || data.balances.ryo !== data.character.ryo) return null;
        if (data.legacySeed === undefined
            ? !isDrawMap(data.draws) || !hasGauntletRound(data.draws, 1)
            : !validGauntletDraw(data.legacySeed)) return null;
        confirmed();
        return data;
    } catch {
        return null;
    }
}

function isDrawMap(value: unknown): value is Record<string, number> {
    return !!value && typeof value === 'object' && !Array.isArray(value)
        && Object.keys(value).length > 0 && Object.values(value).every(validGauntletDraw);
}

/**
 * Lock in the moves so far and fetch the rolls they reached. Safe to repeat with
 * the same moves (a lost reply returns the same rolls). `locked` means the server
 * holds a different history for this run, and `ended` that the run is gone.
 */
export async function drawGauntlet(runToken: string, transcript: GauntletAction[]): Promise<{ draws: Record<string, number> } | { locked: true } | { ended: true } | null> {
    try {
        const r = await fetch("/api/pet/gauntlet", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "draw", runToken, transcript }),
        });
        const data = await r.json().catch(() => null) as { draws?: unknown; code?: string } | null;
        if (r.status === 409 && data?.code === 'GAUNTLET_MOVES_LOCKED') return { locked: true };
        if (r.status === 409 && data?.code === 'GAUNTLET_REPORT_EXPIRED') return { ended: true };
        if (!r.ok || !isDrawMap(data?.draws)) return null;
        return { draws: data.draws };
    } catch {
        return null;
    }
}

export async function reportGauntlet(runToken: string, transcript: GauntletAction[], player: string): Promise<GauntletReward | { expired: true } | { locked: true } | null> {
    try {
        const r = await fetch("/api/pet/gauntlet", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "report", runToken, transcript }),
        });
        const data = await r.json().catch(() => null) as (GauntletReward & { code?: string }) | null;
        if (r.status === 409 && data?.code === 'GAUNTLET_MOVES_LOCKED') return { locked: true };
        if (r.status === 409 && data?.code === 'GAUNTLET_REPORT_EXPIRED') return { expired: true };
        if (!r.ok || !data?.character || !confirmedEconomySave(data, player)
            || !count(data.ryo) || !count(data.fateShards) || data.fateShards > 1
            || !count(data.boneCharms) || data.boneCharms > 1
            || !(data.score === null || count(data.score))
            || !(data.rank === null || (count(data.rank) && data.rank > 0))) return null;
        for (const currency of ["ryo", "fateShards", "boneCharms"] as const) {
            if (!count(data.balances?.[currency]) || data.balances[currency] !== (data.character[currency] ?? 0)) return null;
        }
        return data;
    } catch {
        return null;
    }
}

export interface GauntletLbRow { rank: number; name: string; village?: string; score: number; roundsCleared: number; heartsLeft: number; }

export async function fetchGauntletLeaderboard(top = 25): Promise<{ weekKey: string; leaderboard: GauntletLbRow[] }> {
    const limit = Number.isInteger(top) && top > 0 && top <= 100 ? top : 50;
    const r = await fetch(`/api/pet/gauntlet?top=${limit}`, { signal: AbortSignal.timeout(15_000), cache: "no-store" });
    if (!r.ok) throw new Error("The gauntlet leaderboard is unavailable.");
    const data = await r.json() as { weekKey: string; total: number; leaderboard: GauntletLbRow[] };
    if (typeof data?.weekKey !== "string" || !data.weekKey.trim() || !count(data.total)
        || !Array.isArray(data.leaderboard) || data.leaderboard.length !== Math.min(limit, data.total)
        || !data.leaderboard.every((row, index) => row?.rank === index + 1
            && typeof row.name === "string" && !!row.name.trim() && (row.village == null || typeof row.village === "string")
            && count(row.roundsCleared) && count(row.heartsLeft) && count(row.score))) {
        throw new Error("The gauntlet leaderboard is incomplete.");
    }
    return { weekKey: data.weekKey, leaderboard: data.leaderboard };
}
