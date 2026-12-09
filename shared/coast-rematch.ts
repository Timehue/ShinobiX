/*
 * The coast rematch: Avenge the Clan against a clan that took your coast land
 * (docs/coast-of-exiles-plan.md, section 8; deck page 8).
 *
 * When a clan picks Avenge the Clan and its rival took a contestable coast
 * sector from it, three depots open on that sector a day later, for two days.
 *
 *   Raiders (the avenging clan): beat the depot guard. The first win at a depot
 *   is that depot's raid mark.
 *   Holders (the rival): deliver binding fiber to a depot, then beat the ambush
 *   there. The first such win at a depot is its defense mark.
 *
 * When the depots close, more raid marks than defense marks hangs the rival's
 * banner on the raiders' trophy wall. A tie, or more defense marks, keeps it.
 * Depot fights score marks only: they pay no purse and give no land points.
 *
 * Pure: the browser reads this for text, the server for the rules.
 */

/** Notice before the depots open. */
export const COAST_REMATCH_NOTICE_MS = 24 * 60 * 60_000;
/** How long they stay open. */
export const COAST_REMATCH_OPEN_MS = 48 * 60 * 60_000;
/** How long a rematch row is kept after it opens (server storage TTL). */
export const COAST_REMATCH_ROW_TTL_SEC = 30 * 24 * 60 * 60;
export const COAST_REMATCH_DEPOTS = 3;
/** Binding fiber a holder delivers to a depot before its ambush can be fought. */
export const COAST_REMATCH_FIBER = 10;
export const COAST_REMATCH_FIBER_ITEM = 'gather-binding-fiber';

export type CoastRematchSide = 'raiders' | 'holders';
export type CoastRematchPhase = 'notice' | 'open' | 'closed';

/** One depot as either clan sees it. */
export interface CoastRematchDepotView {
    index: number;
    tile: number;
    /** Who took the raid mark, by display name, if anyone has. */
    raidedBy: string | null;
    /** Who delivered the fiber here, if anyone has. */
    suppliedBy: string | null;
    /** Who took the defense mark, if anyone has. */
    defendedBy: string | null;
}

export interface CoastRematchView {
    id: string;
    sector: number;
    sectorName: string;
    raiders: string;
    holders: string;
    /** Which side the viewer fights on. */
    side: CoastRematchSide;
    phase: CoastRematchPhase;
    opensAt: number;
    closesAt: number;
    now: number;
    depots: CoastRematchDepotView[];
    raidMarks: number;
    defenseMarks: number;
    /** Once closed: who won the rematch. */
    winner: CoastRematchSide | null;
}

export function coastRematchPhase(window: { opensAt: number; closesAt: number }, now: number): CoastRematchPhase {
    if (now < window.opensAt) return 'notice';
    return now < window.closesAt ? 'open' : 'closed';
}

/** The rematch's result from its marks: the raiders need strictly more. */
export function coastRematchWinner(raidMarks: number, defenseMarks: number): CoastRematchSide {
    return raidMarks > defenseMarks ? 'raiders' : 'holders';
}

/** The sourceId of a depot fight: `<rematch id>:<depot index>`. */
export const coastRematchFightSource = (rematchId: string, depot: number) => `${rematchId}:${depot}`;
export function parseCoastRematchFightSource(sourceId: string): { rematchId: string; depot: number } | null {
    const match = /^(crm-[a-f0-9]{24}):([0-2])$/.exec(String(sourceId ?? ''));
    return match ? { rematchId: match[1]!, depot: Number(match[2]) } : null;
}
