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
    const revision = { rev: `${bootId}.${++counter}`, hashes };
    history = [...history.slice(-(ROSTER_DELTA_HISTORY - 1)), revision];
    return revision;
}

export type RosterReply<T extends Row> =
    | { rev: string; players: T[] }
    | { rev: string; delta: true; players: T[]; removed: string[] };

/** Full roster, or (for a known `since`) only what changed since it. */
export function rosterReply<T extends Row>(players: readonly T[], since: unknown): RosterReply<T> {
    const current = rosterRevision(players);
    const base = typeof since === 'string' ? history.find(r => r.rev === since) : undefined;
    countGameMetric(base ? 'roster.delta' : 'roster.full');
    if (!base) return { rev: current.rev, players: [...players] };
    const changed = players.filter(row => base.hashes.get(safeName(row.name)) !== current.hashes.get(safeName(row.name)));
    const removed = [...base.hashes.keys()].filter(slug => !current.hashes.has(slug));
    return { rev: current.rev, delta: true, players: changed, removed };
}

/** Test hook. */
export function __resetRosterDeltaForTests(): void {
    history = []; lastPlayers = null; counter = 0;
}
