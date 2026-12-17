/*
 * The join window of a free-play Chronicle showdown (api/card-clash/match.ts).
 *
 * After matchmaking, the duel only starts once BOTH duelists have handed in a
 * deck. A duelist who never arrived used to leave the other on "Waiting for
 * your opponent" for the session's whole two-hour life, and a late arrival
 * could start the match against someone who had long since left, who then
 * lost on missed turns. The PvP rule applies here too (shared/pvp-cancellation.ts):
 *
 *   - the window is PVP_JOIN_WINDOW_MS (90 s) from the moment the table opened;
 *   - past it, a duelist who handed in a deck wins against one who did not, and
 *     the win pays nothing (no Legacy, Chronicle Points, Circuit or clan credit);
 *   - only within PVP_NO_SHOW_CLAIM_MS of the deadline: a table nobody looked at
 *     for that long means the waiting duelist left as well, so it is simply void;
 *   - neither duelist arriving, or a duelist calling it off from the waiting
 *     screen, voids the table with no result.
 *
 * Tournament rounds are exempt: their pairing lives for the whole round and the
 * bracket settles no-shows itself (api/card-clash/_tournament-duel.ts).
 * Resolution is lazy: the next request from either side settles it.
 */
import { PVP_JOIN_WINDOW_MS, PVP_NO_SHOW_CLAIM_MS } from '../../shared/pvp-cancellation.js';

export const FREEPLAY_JOIN_WINDOW_MS = PVP_JOIN_WINDOW_MS;
export const FREEPLAY_NO_SHOW_CLAIM_MS = PVP_NO_SHOW_CLAIM_MS;

export type FreePlayTerminalReason = 'no-show' | 'cancelled-unjoined';

export type FreePlayJoinWindowSession = {
    p1Name: string;
    p2Name: string;
    p1Deck?: string[];
    p2Deck?: string[];
    state?: unknown;
    status: 'awaiting-opponent' | 'active' | 'done';
    createdAt: number;
    updatedAt: number;
    tournament?: unknown;
    terminalReason?: FreePlayTerminalReason;
    /** The duelist who waited out a no-show. Unpaid. */
    noShowWinner?: string;
};

/** When an unstarted table stops waiting, or null when it has no window. */
export function freePlayJoinDeadline(session: FreePlayJoinWindowSession): number | null {
    if (session.status !== 'awaiting-opponent' || session.state || session.tournament) return null;
    const createdAt = Number(session.createdAt);
    return Number.isFinite(createdAt) && createdAt > 0 ? createdAt + FREEPLAY_JOIN_WINDOW_MS : null;
}

/** Ends a table that never started. Returns true when it changed the session. */
function endUnstarted(session: FreePlayJoinWindowSession, reason: FreePlayTerminalReason, winner: string | null, now: number): boolean {
    session.status = 'done';
    session.terminalReason = reason;
    if (winner) session.noShowWinner = winner;
    else delete session.noShowWinner;
    session.updatedAt = now;
    return true;
}

/**
 * Settles a lapsed join window: the duelist with a deck wins (unpaid) against
 * the one without, inside the claim window; otherwise the table is void.
 */
export function settleFreePlayJoinWindow(session: FreePlayJoinWindowSession, now = Date.now()): boolean {
    const deadline = freePlayJoinDeadline(session);
    if (deadline === null || now < deadline) return false;
    const p1In = Boolean(session.p1Deck), p2In = Boolean(session.p2Deck);
    const claimable = now < deadline + FREEPLAY_NO_SHOW_CLAIM_MS && p1In !== p2In;
    if (!claimable) return endUnstarted(session, 'cancelled-unjoined', null, now);
    return endUnstarted(session, 'no-show', p1In ? session.p1Name : session.p2Name, now);
}

/** A duelist leaving the waiting screen calls the table off: void, no result. */
export function cancelUnstartedFreePlay(session: FreePlayJoinWindowSession, now = Date.now()): boolean {
    if (session.status !== 'awaiting-opponent' || session.state || session.tournament) return false;
    return endUnstarted(session, 'cancelled-unjoined', null, now);
}

/** A table that ended before it started: it has no match and pays nothing. */
export function isUnstartedFreePlayEnd(session: FreePlayJoinWindowSession): boolean {
    return session.status === 'done' && !session.state && session.terminalReason !== undefined;
}
