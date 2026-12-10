/*
 * King of the Hill on The High Sill (docs/coast-of-exiles-plan.md 10.3).
 *
 * Owner ruling 2026-12-07: a clan challenge. A clan's founder or a leader
 * challenges another clan and names four members; the other clan's founder or
 * a leader accepts and names four; the match starts ten minutes later.
 *
 * Three hills, one active for three minutes at a time (West Cairn, then
 * Splitstone Crest, then Tideward Rise). A side alone on the active hill for
 * five seconds captures it. While the holder stands on it alone, it scores
 * 1 point every five seconds. If both sides are on it, nothing moves. First to
 * 60 wins; otherwise the higher score after nine minutes, and an equal score is
 * a draw.
 *
 * Standing "on" a hill means being on its marker tile or any tile touching it,
 * as the server's world presence places the player. Only the eight named
 * players count.
 *
 * This file is pure: the rules and the scoring step. api/coast/_hill.ts keeps
 * the matches and feeds the step from live presence.
 */
import { COAST_GRID } from './coast-world-rules.js';

export const HILL_SECTOR = 110;
export const HILL_ROSTER = 4;
export const HILL_NOTICE_MS = 10 * 60_000;
export const HILL_ACTIVE_MS = 3 * 60_000;
export const HILL_MATCH_MS = 9 * 60_000;
export const HILL_CAPTURE_MS = 5_000;
export const HILL_POINT_MS = 5_000;
export const HILL_WIN_POINTS = 60;
/** How long a challenge waits for an answer. */
export const HILL_CHALLENGE_MS = 30 * 60_000;
/** One scoring step never credits more than this, so a stalled server cannot hand out a burst of points. */
export const HILL_MAX_STEP_MS = 5_000;

/**
 * The prize: the first harvest of the bonus deposit, the High Sill iron ledge.
 * Owner ruling 2026-12-09: a rich bundle, paid to a player once a day however many matches they win.
 */
export const HILL_DEPOSIT_NODE = 'coast-resource-high-sill-iron';
export const HILL_DEPOSIT_ITEMS: ReadonlyArray<{ itemId: string; name: string; count: number }> = [
    { itemId: 'gather-iron-sand', name: 'Iron Sand', count: 12 },
    { itemId: 'gather-binding-fiber', name: 'Binding Fiber', count: 8 },
    { itemId: 'gather-heartwood-bark', name: 'Heartwood Bark', count: 8 },
    { itemId: 'gather-rime-crystal', name: 'Rime Crystal', count: 4 },
];
export const HILL_DEPOSIT_TIDE_COINS = 120;
/** The ledge's approach tile in sector 110; the harvest is taken standing within two tiles of it. */
export const HILL_DEPOSIT_TILE = 19;
export const HILL_DEPOSIT_WINDOW_MS = 24 * 60 * 60_000;

export type HillDef = { id: string; name: string; tile: number };
/** Marker tiles from the painted High Sill floor (footprint x + y * 12). */
export const HILLS: readonly HillDef[] = [
    { id: 'saltstair-hill-110-a', name: 'West Cairn', tile: 2 + 2 * COAST_GRID },
    { id: 'saltstair-hill-110-b', name: 'Splitstone Crest', tile: 9 + 3 * COAST_GRID },
    { id: 'saltstair-hill-110-c', name: 'Tideward Rise', tile: 8 + 9 * COAST_GRID },
];

export const tileDistance = (a: number, b: number) =>
    Math.max(Math.abs((a % COAST_GRID) - (b % COAST_GRID)), Math.abs(Math.floor(a / COAST_GRID) - Math.floor(b / COAST_GRID)));

/** Whether a tile counts as standing on the hill: its marker or any touching tile. */
export const onHill = (hill: HillDef, tile: number | undefined | null) =>
    typeof tile === 'number' && Number.isInteger(tile) && tile >= 0 && tile < COAST_GRID * COAST_GRID && tileDistance(hill.tile, tile) <= 1;

/** Which hill is active `elapsedMs` into the match. */
export const activeHillIndex = (elapsedMs: number) =>
    Math.min(HILLS.length - 1, Math.max(0, Math.floor(elapsedMs / HILL_ACTIVE_MS)));

export type HillSide = 'challenger' | 'defender';
export const HILL_SIDES: readonly HillSide[] = ['challenger', 'defender'];
export const otherSide = (side: HillSide): HillSide => side === 'challenger' ? 'defender' : 'challenger';

export type HillScore = {
    points: Record<HillSide, number>;
    hill: number;
    holder: HillSide | null;
    /** A side alone on the hill that does not hold it, and how long it has stood there. */
    capturing: { side: HillSide; ms: number } | null;
    /** Time the holder has scored toward its next point. */
    holdMs: number;
};

export const freshHillScore = (): HillScore => ({ points: { challenger: 0, defender: 0 }, hill: 0, holder: null, capturing: null, holdMs: 0 });

/**
 * One scoring step: `present` is how many of each side's players stood on the
 * active hill over the last `dtMs`. A new active hill starts neutral.
 */
export function stepHill(score: HillScore, hill: number, present: Record<HillSide, number>, dtMs: number): HillScore {
    const dt = Math.max(0, Math.min(HILL_MAX_STEP_MS, Math.floor(dtMs)));
    let next: HillScore = { ...score, points: { ...score.points } };
    if (hill !== next.hill) next = { ...next, hill, holder: null, capturing: null, holdMs: 0 };
    const here = HILL_SIDES.filter((side) => present[side] > 0);
    if (here.length !== 1) {
        // Empty or contested: no capture progress, no scoring. The holder keeps the hill.
        return { ...next, capturing: null };
    }
    const side = here[0]!;
    let carry = dt;
    if (next.holder !== side) {
        const ms = (next.capturing?.side === side ? next.capturing.ms : 0) + carry;
        if (ms < HILL_CAPTURE_MS) return { ...next, capturing: { side, ms } };
        next = { ...next, holder: side, capturing: null, holdMs: 0 };
        carry = ms - HILL_CAPTURE_MS;
    }
    const held = next.holdMs + carry;
    const earned = Math.floor(held / HILL_POINT_MS);
    next.points[side] = Math.min(HILL_WIN_POINTS, next.points[side] + earned);
    return { ...next, capturing: null, holdMs: held % HILL_POINT_MS };
}

/** The result once a match is over: a side at 60, or the higher score at the bell. */
export function hillWinner(score: HillScore): HillSide | 'draw' {
    if (score.points.challenger === score.points.defender) return 'draw';
    return score.points.challenger > score.points.defender ? 'challenger' : 'defender';
}

export const hillReachedWin = (score: HillScore) => HILL_SIDES.some((side) => score.points[side] >= HILL_WIN_POINTS);

export type HillStatus = 'challenged' | 'scheduled' | 'live' | 'done' | 'declined' | 'cancelled' | 'expired';
