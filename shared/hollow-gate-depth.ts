/**
 * Hollow Gate depth tiers and the weekly affix (owner rulings 2026-12-04,
 * docs/hollow-gate-loop.md "Depth tiers and the weekly affix").
 *
 * A standard dive is still five floors (shared/hollow-gate-contract.ts). Once
 * the Hollow Hound Alpha on floor 5 falls, the player may take its stair down
 * instead of leaving. Each later block of five floors ends in a boss of its
 * own (floors 10, 15 and 20), and floor 20 is the bottom. The server raises
 * the run's sealed `floorDepth` one block at a time, so every "final floor"
 * rule (the boss tile, the boss scaling, extraction after the boss) keeps
 * working per block.
 *
 * Shared by the browser and the API: the floor generator reads the affix's
 * extra traps and elites on both sides, so a sealed floor redraws the same.
 */
import { HOLLOW_GATE_DEPTH } from "./hollow-gate-contract.js";

/** The bottom of the Hollow Gate. */
export const HOLLOW_GATE_DEEP_MAX_FLOOR = 20;
/** A boss guards every fifth floor. */
export const HOLLOW_GATE_BOSS_EVERY = 5;

/** A guardian fought in a threat ambush has a different node from its board tile. */
export function hollowGateBossCleared(encounters: readonly string[] | undefined, floor: number): boolean {
    const prefix = `${floor}:boss:`;
    return Boolean(encounters?.some(id => id.startsWith(prefix)));
}

export function hollowGateIsBossFloor(floor: number): boolean {
    return Number.isInteger(floor) && floor >= HOLLOW_GATE_BOSS_EVERY && floor % HOLLOW_GATE_BOSS_EVERY === 0;
}

/**
 * The sealed depth after taking the stair below the boss of `depth`, or null
 * when there is nothing below (floor 20, or a run that is not the standard
 * five-floor dive: event gates and Rifts end at their own boss).
 */
export function hollowGateNextDepthCap(run: { floorDepth: number; variantId?: string | null }): number | null {
    if (run.variantId) return null;
    const depth = Math.floor(Number(run.floorDepth));
    if (!Number.isInteger(depth) || depth < HOLLOW_GATE_DEPTH || depth % HOLLOW_GATE_BOSS_EVERY !== 0) return null;
    const next = depth + HOLLOW_GATE_BOSS_EVERY;
    return next <= HOLLOW_GATE_DEEP_MAX_FLOOR ? next : null;
}

/**
 * Extra boss strength below floor 5. The boss of each block is first drawn
 * at the floor-5 Alpha's full strength (+15 levels, 1.4x HP), then gains 30%
 * HP and 5% stats per block below it: floor 10 is 1.3x / 1.05x, floor 20 is
 * 1.9x / 1.15x. Ordinary foes keep their own per-floor climb.
 */
export function hollowGateDeepBossBonus(floor: number): { hpMult: number; statMult: number } {
    const blocks = Math.max(0, Math.floor(Math.floor(Number(floor) || 0) / HOLLOW_GATE_BOSS_EVERY) - 1);
    return { hpMult: 1 + 0.3 * blocks, statMult: 1 + 0.05 * blocks };
}

/**
 * The floor whose content counts (elites, traps, shard veins) a floor uses.
 * They grow every two floors; below floor 9 they hold at floor 9's, which
 * keeps every floor under the manifest's 16-fight limit and leaves floors
 * 1-9 exactly as before. The foes themselves keep getting stronger.
 */
export const HOLLOW_GATE_CONTENT_FLOOR_CAP = 9;
export function hollowGateContentFloor(floor: number): number {
    return Math.min(Math.max(1, Math.floor(Number(floor) || 1)), HOLLOW_GATE_CONTENT_FLOOR_CAP);
}

/** One-time rewards, paid the first time a player reaches each floor. */
export const HOLLOW_GATE_DEPTH_MILESTONES: Readonly<Record<number, { fateShards: number; hollowShards: number }>> = Object.freeze({
    10: { fateShards: 10, hollowShards: 150 },
    15: { fateShards: 15, hollowShards: 250 },
    20: { fateShards: 25, hollowShards: 400 },
});

export type HollowGateWeeklyAffix = {
    id: string;
    name: string;
    blurb: string;
    /** Extra traps on every floor. */
    extraTraps?: number;
    /** Extra elites on every floor. */
    extraElites?: number;
    /** Percent more HP on every foe. */
    enemyHpPct?: number;
    /** Torch gained on each stair (normally 4). */
    stairTorch?: number;
    /** Threat gained per step (normally 4; doubled with no torch). */
    threatPerStep?: number;
};

/** The weekly affixes, in rotation order. Each makes the dive harder; none pays more. */
export const HOLLOW_GATE_WEEKLY_AFFIXES: readonly HollowGateWeeklyAffix[] = Object.freeze([
    { id: "thorned-halls", name: "Thorned Halls", blurb: "Two more traps on every floor.", extraTraps: 2 },
    { id: "restless-dead", name: "Restless Dead", blurb: "One more elite on every floor.", extraElites: 1 },
    { id: "iron-hide", name: "Iron Hide", blurb: "Every foe has 10% more HP.", enemyHpPct: 10 },
    { id: "guttering-torch", name: "Guttering Torch", blurb: "Each stair rekindles the torch by 2 instead of 4.", stairTorch: 2 },
    { id: "hungry-dark", name: "Hungry Dark", blurb: "Threat rises 25% faster with every step.", threatPerStep: 5 },
]);

export const HOLLOW_GATE_STAIR_TORCH = 4;
export const HOLLOW_GATE_THREAT_PER_STEP = 4;

export function hollowGateAffixById(id: unknown): HollowGateWeeklyAffix | null {
    return typeof id === "string" ? HOLLOW_GATE_WEEKLY_AFFIXES.find((affix) => affix.id === id) ?? null : null;
}

/** This week's affix. `weekIndex` is api/missions/_weekly-board.ts weekIndex(). */
export function hollowGateWeeklyAffix(weekIndex: number): HollowGateWeeklyAffix {
    const count = HOLLOW_GATE_WEEKLY_AFFIXES.length;
    const index = ((Math.floor(Number(weekIndex) || 0) % count) + count) % count;
    return HOLLOW_GATE_WEEKLY_AFFIXES[index]!;
}

/** What the floor generator adds for a run's affix (traps and elites only). */
export function hollowGateAffixFloorExtras(id: unknown): { traps: number; elites: number } {
    const affix = hollowGateAffixById(id);
    return { traps: affix?.extraTraps ?? 0, elites: affix?.extraElites ?? 0 };
}
