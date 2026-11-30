/**
 * `roster:rev` — a tiny socket hint that the public roster has a new revision.
 *
 * It carries only the revision string. A client that holds an older one asks
 * `GET /api/player/roster?since=<rev>` for the rows that changed; the HTTP
 * reply stays the authority, and the 60 s poll stays the reconcile for a
 * client without a socket or one that missed the hint.
 */
export const ROSTER_REV_EVENT = 'roster:rev';

export type RosterRevHint = { rev: string };

/** Revisions are short `<boot>.<counter>` strings; anything else is ignored. */
export function readRosterRevHint(data: unknown): string | null {
    const rev = (data as { rev?: unknown } | null)?.rev;
    return typeof rev === 'string' && rev.length > 0 && rev.length <= 40 ? rev : null;
}
