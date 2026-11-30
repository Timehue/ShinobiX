/**
 * Roster deltas (architecture item 2, 2026-11-29).
 *
 * Every client used to download the WHOLE public roster every minute: every
 * player ever registered, offline ones included, though between two polls only
 * the online players' rows (and the few who logged in or out) change. The
 * roster is rebuilt at most once a minute (the process cache in roster.ts), so
 * each build gets a revision, and a client that sends the revision it holds
 * (`?since=<rev>`) gets only the rows that differ from it, plus the names that
 * left. Every client asks from the same few revisions, so the edge cache still
 * shares one answer per revision.
 *
 * The full list stays the fallback: an unknown revision (a restart, or one older
 * than the kept history) gets the full roster, as before. Nothing is persisted.
 */
import { safeName } from '../_utils.js';
import { countGameMetric } from '../_game-metrics.js';

/** About fifteen minutes of one-a-minute builds. */
export const ROSTER_DELTA_HISTORY = 15;

type Row = { name: string };
type Revision = { rev: string; hashes: Map<string, number> };

const bootId = Math.floor(Math.random() * 36 ** 4).toString(36);
let counter = 0;
let history: Revision[] = [];
let lastPlayers: readonly Row[] | null = null;

/** FNV-1a over the row's JSON: a cheap fingerprint, compared only within one process. */
function rowHash(row: Row): number {
    const text = JSON.stringify(row);
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return h >>> 0;
}

/** The revision for this exact built array (one per cache build, never per request). */
export function rosterRevision(players: readonly Row[]): Revision {
    if (players === lastPlayers && history.length) return history[history.length - 1]!;
    lastPlayers = players;
    countGameMetric('roster.build');
    const hashes = new Map<string, number>();
    for (const row of players) hashes.set(safeName(row.name), rowHash(row));
    // A rebuild with identical rows keeps its revision: no `roster:rev` hint, no client poll.
    const prev = history[history.length - 1];
    if (prev && prev.hashes.size === hashes.size && [...hashes].every(([slug, h]) => prev.hashes.get(slug) === h)) return prev;
    const revision = { rev: `${bootId}.${++counter}`, hashes };
    history = [...history.slice(-(ROSTER_DELTA_HISTORY - 1)), revision];
    return revision;
}

export type RosterReply<T extends Row> =
    | { rev: string; players: T[]; partial?: true }
    | { rev: string; delta: true; players: T[]; removed: string[] };

/**
 * A first load (no usable `since`) carries the players who are online or were
 * seen in this window, and says `partial`. Older accounts come with `?all=1`,
 * which the screens that list or rank everyone ask for once. Revisions still
 * fingerprint every row, so a later delta brings an old account the moment it
 * changes (it logged in).
 */
export const ROSTER_ACTIVE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** Full roster, or (for a known `since`) only what changed since it. */
export function rosterReply<T extends Row & { online?: boolean; lastSeenAt?: number }>(
    players: readonly T[], since: unknown, opts: { all?: boolean; now?: number } = {},
): RosterReply<T> {
    const current = rosterRevision(players);
    const base = typeof since === 'string' ? history.find(r => r.rev === since) : undefined;
    countGameMetric(base ? 'roster.delta' : opts.all ? 'roster.full' : 'roster.active');
    if (!base) {
        if (opts.all) return { rev: current.rev, players: [...players] };
        const cutoff = (opts.now ?? Date.now()) - ROSTER_ACTIVE_WINDOW_MS;
        const active = players.filter(row => row.online || (row.lastSeenAt ?? 0) >= cutoff);
        return active.length === players.length ? { rev: current.rev, players: active } : { rev: current.rev, players: active, partial: true };
    }
    const changed = players.filter(row => base.hashes.get(safeName(row.name)) !== current.hashes.get(safeName(row.name)));
    const removed = [...base.hashes.keys()].filter(slug => !current.hashes.has(slug));
    return { rev: current.rev, delta: true, players: changed, removed };
}

/** Test hook. */
export function __resetRosterDeltaForTests(): void {
    history = []; lastPlayers = null; counter = 0;
}
