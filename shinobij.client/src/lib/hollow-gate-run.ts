/**
 * Local Hollow Gate loot estimates and shard previews. Ledger reconciliation
 * at settlement belongs to the server. Only these currencies can be lost.
 */
import type { Character, HollowGateShrineRun } from "../types/character";
import { attunementLootRetention } from "./hollow-gate-attunement";

export const HOLLOW_GATE_CLAWBACK_KEYS = [
    "ryo",
    "auraDust",
    "auraStones",
    "boneCharms",
    "fateShards",
    "honorSeals",
    "hollowShards",
] as const;

export type HollowGateCurrencyKey = (typeof HOLLOW_GATE_CLAWBACK_KEYS)[number];
export type HollowGateCurrencySnapshot = Partial<Record<HollowGateCurrencyKey, number>>;

const num = (v: unknown): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};

/**
 * Snapshot the clawback-eligible currency balances of a character. Stored on the
 * run as `entryCurrencies` at the moment the run begins.
 */
export function snapshotHollowGateCurrencies(character: Character): HollowGateCurrencySnapshot {
    const snap: HollowGateCurrencySnapshot = {};
    for (const key of HOLLOW_GATE_CLAWBACK_KEYS) {
        snap[key] = num((character as Record<string, unknown>)[key]);
    }
    return snap;
}

/**
 * A wallet-based estimate, never a settlement. The server floors the share
 * KEPT and protects income from outside this run, including depth milestones.
 * In-run spending can reduce the actual loss because the server also knows
 * gross earnings since the last checkpoint. The player sees an upper bound.
 */
export function hollowGateClawBackPreview(
    character: Character, run: HollowGateShrineRun, retention = attunementLootRetention(character),
): HollowGateCurrencySnapshot {
    const entry = run.entryCurrencies;
    const out: HollowGateCurrencySnapshot = {};
    if (!entry) return out;
    const c = character as Record<string, unknown>;
    const credits = c.hollowGateExternalCredits as { runToken?: string; currencies?: HollowGateCurrencySnapshot } | undefined;
    const protectedIncome = run.runToken && credits?.runToken === run.runToken ? credits.currencies : undefined;
    const keep = Math.max(0, Math.min(1, retention));
    for (const key of HOLLOW_GATE_CLAWBACK_KEYS) {
        const gain = Math.max(0, Math.floor(num(c[key]) - num(entry[key]) - num(protectedIncome?.[key])));
        const lost = gain - Math.floor(gain * keep);
        if (lost > 0) out[key] = lost;
    }
    return out;
}

/** Simulate the preview for local planning. Only the server changes a real wallet. */
export function clawBackHollowGateLoot(character: Character, run: HollowGateShrineRun, lostFraction?: number): Character {
    const loss = hollowGateClawBackPreview(character, run, lostFraction == null ? undefined : 1 - lostFraction);
    const next = { ...character } as Record<string, unknown>;
    for (const key of HOLLOW_GATE_CLAWBACK_KEYS) {
        if (loss[key]) next[key] = num(next[key]) - loss[key];
    }
    return next as Character;
}

const RISK_NAMES: Record<HollowGateCurrencyKey, string> = {
    ryo: "ryo", hollowShards: "Hollow Shards", fateShards: "Fate Shards", auraDust: "Aura Dust",
    auraStones: "Aura Stones", boneCharms: "Bone Charms", honorSeals: "Honor Seals",
};

/** Keep the two most common drops first on the narrow resource bar. */
export function hollowGateRiskLabels(loss: HollowGateCurrencySnapshot, format: (value: number) => string): string[] {
    const labels: string[] = [];
    for (const key of Object.keys(RISK_NAMES) as HollowGateCurrencyKey[]) {
        const value = loss[key];
        if (!value) continue;
        const label = value === 1 ? RISK_NAMES[key].replace(/s$/, "") : RISK_NAMES[key];
        labels.push(`${format(value)} ${label}`);
    }
    return labels;
}

/**
 * Depth-scaled Hollow Shard payout for a drop source. Shards are a
 * Hollow-Gate-only currency spent on in-run consumables + the Shrine Attunement
 * tree (see docs/hollow-gate-loop.md §7). Every faucet is 0.6x the launch curve
 * (2026-10 rebalance), mirrored verbatim by api/hollow-gate/_run-token.ts.
 */
export function hollowShardDrop(floor: number, source: "chest" | "lockedChest" | "boss" | "shardVein"): number {
    const f = Math.max(1, Math.floor(floor));
    switch (source) {
        case "chest":
            return Math.round((2 + f) * 3 / 5);         // F1=2 … F5=4
        case "shardVein":
            return Math.round((3 + f * 2) * 3 / 5);     // F1=3 … F5=8 (the dedicated shard source)
        case "lockedChest":
            return Math.round((5 + f * 2) * 3 / 5);     // F1=4 … F5=9
        case "boss":
            return Math.round((15 + f * 5) * 3 / 5);    // F5=24
        default:
            return 0;
    }
}

/** Stable, Date-shaped seed for a sealed pet encounter. A refresh must replay
 * the same Hollow Hound rather than rerolling an easier duel. The 13-digit base
 * also preserves the server's sealed encounter-id contract. */
export function hollowGatePetEncounterSeed(runId: string): number {
    let hash = 2166136261;
    for (let index = 0; index < runId.length; index += 1) {
        hash ^= runId.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return 1_700_000_000_000 + (hash >>> 0);
}
