/*
 * The Tide Run (docs/coast-of-exiles-plan.md, 10.2): the coast's weekly event.
 *
 * Each week the five factions are split into two sides, the Flood and the Ebb.
 * The split rotates, so over five weeks every faction has stood against every
 * other. Each side has three objectives, each banked once:
 *
 *   escort   bring the stranded crew home: coast patrol and garrison wins by
 *            the side's members fill the bar.
 *   refit    refit and launch the boat at the Refit Slip: coast gathers fill it.
 *   payroll  the side's payroll chest waits at the Wreck Camp (117). A member
 *            beats its guard to carry it, then beats the crossing's watch at the
 *            Refit Slip (111) to deliver it. While it waits at camp, the other
 *            side may raid it once a week: beat the guard and it goes to the
 *            raider's hideout, where the owners must win it back.
 *
 * At the weekly deadline (Monday 00:00 UTC) the side that banked more wins:
 * its factions get 2 faction points each, a draw gives 1 each, a loss 0, and a
 * week with no activity at all gives 0. Faction points are a cosmetic ranking.
 *
 * Pure: no KV or auth. Safe to import on the client.
 */
import { COAST_FACTIONS, COAST_FACTION_NAMES, COAST_HIDEOUT_SITES, type CoastFaction } from './coast-factions.js';

export const TIDE_RUN_CAMP_SECTOR = 117;
export const TIDE_RUN_SLIP_SECTOR = 111;
/** The painted places (Wave 4): the crew and chest wait at the camp; the boat is refitted at the slip. */
export const TIDE_RUN_SITES: Readonly<Record<string, number>> = { 'brackwater-camp-117': TIDE_RUN_CAMP_SECTOR, 'brackwater-slip-111': TIDE_RUN_SLIP_SECTOR };
/** Both places are in region 2, so a player must have opened it to take part. */
export const TIDE_RUN_MIN_REGION = 2;
/** Escort steps (coast patrol and garrison wins) a side needs. */
export const TIDE_RUN_ESCORT_NEED = 20;
/** Refit work (coast gathers) a side needs. */
export const TIDE_RUN_REFIT_NEED = 40;
export const TIDE_RUN_POINTS = { win: 2, draw: 1, loss: 0 } as const;

export const TIDE_SIDES = ['flood', 'ebb'] as const;
export type TideSide = typeof TIDE_SIDES[number];
export const TIDE_SIDE_NAMES: Readonly<Record<TideSide, string>> = { flood: 'the Flood', ebb: 'the Ebb' };
export const otherTideSide = (side: TideSide): TideSide => (side === 'flood' ? 'ebb' : 'flood');

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** Monday 5 January 1970, 00:00 UTC: weeks are counted from a Monday, like the clan week. */
const MONDAY_EPOCH = Date.UTC(1970, 0, 5);

/** The Tide Run week `now` falls in. */
export function tideRunWeek(now: number): number {
    return Math.floor((now - MONDAY_EPOCH) / WEEK_MS);
}

/** When a week's Tide Run ends (the next Monday, 00:00 UTC). */
export function tideRunWeekEnds(week: number): number {
    return MONDAY_EPOCH + (week + 1) * WEEK_MS;
}

/**
 * The week's two sides. The Flood is two factions next to each other in the
 * faction order, moving one place a week; the Ebb is the other three. Over any
 * five weeks every pair of factions is split at least once.
 */
export function tideRunSides(week: number): Record<TideSide, CoastFaction[]> {
    const n = COAST_FACTIONS.length;
    const start = ((week % n) + n) % n;
    const flood = [COAST_FACTIONS[start], COAST_FACTIONS[(start + 1) % n]];
    return { flood, ebb: COAST_FACTIONS.filter((faction) => !flood.includes(faction)) };
}

export function tideRunSideOf(faction: CoastFaction, week: number): TideSide {
    return tideRunSides(week).flood.includes(faction) ? 'flood' : 'ebb';
}

/** The sector of a faction's hideout, where a raided chest is kept. */
export function coastHideoutSector(faction: CoastFaction): number {
    return Number(COAST_HIDEOUT_SITES[faction].split('-').pop());
}

export type TideChestState = 'camp' | 'carried' | 'stolen' | 'delivered';
/**
 * The chest fights: at camp, at the crossing, and at a raider's hideout, plus
 * the back-road fight a Black Veil loader takes when freight goes round the Watch.
 */
export type TideRunStep = 'camp' | 'slip' | 'hideout' | 'freight';

/**
 * Contraband freight on a side's chest (Black Veil faction action, plan 7).
 * `direct` freight is inspected by the Watch when the chest is delivered (the
 * server's seizure roll). `detour` freight skips the inspection, but its loader
 * must win the back-road fight before the week ends. A raided chest loses it.
 */
export type TideFreight = {
    by: string;
    way: 'direct' | 'detour';
    state: 'loading' | 'loaded';
    escorted?: boolean;
    result?: 'delivered' | 'seized' | 'lost';
    paid?: boolean;
};

export type TideSideRow = {
    escort: number;
    refit: number;
    chest: { state: TideChestState; heldBy?: CoastFaction; by?: string; at?: number };
    /** True once this side has raided the other side's chest this week. */
    raided: boolean;
    /** Every counted contribution, so a week with none scores nothing. */
    activity: number;
    /** This side's one freight slot for the week. */
    freight?: TideFreight;
};

export function emptyTideSide(): TideSideRow {
    return { escort: 0, refit: 0, chest: { state: 'camp' }, raided: false, activity: 0 };
}

/** Objectives a side has banked, 0 to 3. */
export function tideSideScore(side: TideSideRow): number {
    return (side.escort >= TIDE_RUN_ESCORT_NEED ? 1 : 0) + (side.refit >= TIDE_RUN_REFIT_NEED ? 1 : 0) + (side.chest.state === 'delivered' ? 1 : 0);
}

/** The week's result: the winner, a draw, or nothing at all. */
export function tideRunResult(sides: Record<TideSide, TideSideRow>): { winner: TideSide | null; draw: boolean; idle: boolean } {
    const idle = sides.flood.activity + sides.ebb.activity === 0;
    if (idle) return { winner: null, draw: false, idle };
    const flood = tideSideScore(sides.flood);
    const ebb = tideSideScore(sides.ebb);
    return flood === ebb ? { winner: null, draw: true, idle } : { winner: flood > ebb ? 'flood' : 'ebb', draw: false, idle };
}

/** Faction points each faction earns from a week's result. */
export function tideRunWeekPoints(week: number, sides: Record<TideSide, TideSideRow>): Partial<Record<CoastFaction, number>> {
    const result = tideRunResult(sides);
    const split = tideRunSides(week);
    const out: Partial<Record<CoastFaction, number>> = {};
    if (result.idle) return out;
    for (const side of TIDE_SIDES) {
        const points = result.draw ? TIDE_RUN_POINTS.draw : result.winner === side ? TIDE_RUN_POINTS.win : TIDE_RUN_POINTS.loss;
        for (const faction of split[side]) out[faction] = points;
    }
    return out;
}

/** A chest fight's source id: `tide-<week>:<owner side>:<step>`. */
export function tideRunFightSource(week: number, owner: TideSide, step: TideRunStep): string {
    return `tide-${week}:${owner}:${step}`;
}

export function parseTideRunFightSource(sourceId: unknown): { week: number; owner: TideSide; step: TideRunStep } | null {
    const match = typeof sourceId === 'string' ? /^tide-(\d{1,6}):(flood|ebb):(camp|slip|hideout|freight)$/.exec(sourceId) : null;
    return match ? { week: Number(match[1]), owner: match[2] as TideSide, step: match[3] as TideRunStep } : null;
}

export function tideSideLabel(week: number, side: TideSide): string {
    return tideRunSides(week)[side].map((faction) => COAST_FACTION_NAMES[faction]).join(', ');
}

export type TideRunFight = { sourceId: string; step: TideRunStep; owner: TideSide; sector: number; name: string; detail: string };

export type TideRunView = {
    week: number;
    endsAt: number;
    now: number;
    /** Null when the player cannot take part, with the reason in `blocked`. */
    side: TideSide | null;
    blocked: 'no-pledge' | 'region' | null;
    sides: Record<TideSide, { factions: CoastFaction[]; score: number; escort: number; refit: number; chest: TideChestState; heldBy: CoastFaction | null; raided: boolean }>;
    /** The chest fights open to this player now. */
    fights: TideRunFight[];
    /** All-time faction points, highest first. */
    points: Array<{ faction: CoastFaction; points: number }>;
    lastWeek: { week: number; winner: TideSide | null; draw: boolean; idle: boolean; points: Partial<Record<CoastFaction, number>> } | null;
    /** The player's side's freight slot, and whether they may load it. Null when they cannot take part. */
    freight: {
        cost: number; payout: number; seizeOneIn: number;
        slot: { mine: boolean; way: TideFreight['way']; state: TideFreight['state']; escorted: boolean; result: TideFreight['result'] | null } | null;
        canLoad: boolean;
        /** Why the player cannot load it, when they cannot. */
        reason: string | null;
    } | null;
};
