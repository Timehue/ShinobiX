/*
 * How long a dungeon avatar takes to glide one tile.
 *
 * Strongholds and the Hollow Gate move one tile per step, and a step is only
 * issued after the last one committed (in a stronghold, after the server
 * replied). When steps arrive further apart than the fixed glide, the figure
 * reaches every tile early, brakes, and starts again. Pacing the glide to the
 * spacing of the steps keeps it moving the whole way.
 */

/** A gap this many glides long is a new walk, not a slow step. */
const NEW_WALK_GLIDES = 3;
/** The slowest the glide follows a slow link before it prefers to stop and wait. */
const SLOWEST_GLIDES = 2.5;

/**
 * The glide time to use after a step arrives `sinceLastMs` after the one before.
 * A new walk keeps the pace learned on the last one: the link has not changed.
 */
export function glidePaceMs(previousMs: number, baseMs: number, sinceLastMs: number): number {
    if (!(sinceLastMs < baseMs * NEW_WALK_GLIDES)) return Math.min(baseMs * SLOWEST_GLIDES, Math.max(baseMs, previousMs));
    // Follow a slower cadence at once and a faster one in two steps, so one
    // quick reply among slow ones does not sprint a tile and then stall.
    const observed = Math.min(baseMs * SLOWEST_GLIDES, Math.max(baseMs, sinceLastMs));
    return observed >= previousMs ? observed : (observed + previousMs) / 2;
}

/**
 * How long an avatar waits on a tile for the next step before it brakes. Two
 * display frames at the fixed pace; longer when the glide is following a slow
 * link, where the next step is less punctual.
 */
export function glideGraceMs(paceMs: number, baseMs: number): number {
    return 1000 / 30 + Math.min(120, Math.max(0, paceMs - baseMs) / 2);
}
