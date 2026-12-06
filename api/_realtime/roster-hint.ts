/**
 * `roster:rev` hints and early roster rebuilds (architecture item 2).
 *
 * The roster is rebuilt at most once a minute. When a build produces a new
 * revision, every connected socket gets `{ rev }` (a few bytes) and asks for
 * the delta at once instead of on its next 60 s poll. A login or logout asks
 * for a rebuild a few seconds later (debounced, and never sooner than
 * `MIN_REBUILD_GAP_MS` after the last build) so the change reaches others
 * without waiting for the cache to expire.
 *
 * Best-effort only: without a socket layer nothing is sent, and the HTTP poll
 * stays the reconcile.
 */
import { ROSTER_REV_EVENT } from '../../shared/roster-hint.js';

export const REBUILD_DEBOUNCE_MS = 3_000;
/** A rebuild still visits every account, so early ones are at most twice a minute. */
export const MIN_REBUILD_GAP_MS = 30_000;

type Broadcast = (event: string, payload: unknown) => void;
type Rebuild = () => Promise<unknown> | unknown;

let broadcast: Broadcast | null = null;
let rebuild: Rebuild | null = null;
let lastRev: string | null = null;
let lastBuildAt = -Infinity;
let timer: ReturnType<typeof setTimeout> | null = null;
let now: () => number = Date.now;

/** socket.ts: send to every connected socket. */
export function setRosterHintBroadcast(fn: Broadcast | null): void { broadcast = fn; }

/** roster.ts: how to rebuild the cached roster outside a request. */
export function setRosterRebuild(fn: Rebuild | null): void { rebuild = fn; }

/** Called after each roster build. Sends the hint only when the revision moved. */
export function noteRosterBuilt(rev: string): void {
    lastBuildAt = now();
    if (rev === lastRev) return;
    const first = lastRev === null;
    lastRev = rev;
    // The first build after boot has nothing older to compare against on any
    // client (their revisions are from the previous process), so they will get
    // a full reply either way; a hint would only make them all fetch it at once.
    if (first || !broadcast) return;
    try { broadcast(ROSTER_REV_EVENT, { rev }); } catch { /* best-effort */ }
}

/** A player came online or went offline: rebuild soon. */
export function requestRosterRebuild(): void {
    if (!rebuild || timer) return;
    const wait = Math.max(REBUILD_DEBOUNCE_MS, lastBuildAt + MIN_REBUILD_GAP_MS - now());
    timer = setTimeout(() => {
        timer = null;
        try { void Promise.resolve(rebuild?.()).catch(() => undefined); } catch { /* best-effort */ }
    }, wait);
    (timer as { unref?: () => void }).unref?.();
}

/** Test hook. Keeps the rebuild roster.ts registered when it was imported. */
export function __resetRosterHintForTests(clock: () => number = Date.now): void {
    if (timer) clearTimeout(timer);
    broadcast = null; lastRev = null; lastBuildAt = -Infinity; timer = null; now = clock;
}
