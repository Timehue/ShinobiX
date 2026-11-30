/**
 * Requests a session restore makes, each finishing inside a fixed deadline.
 *
 * The boot restore gives up after 12 s (`boot-restore.ts`) and tells the player
 * their session timed out. Before this deadline existed, a request that simply
 * hung (a dead mobile connection after a tab resume) used all 12 s, so the one
 * retry never ran and a valid session was sent to the login form. Now the first
 * attempt is capped, a hung attempt is retried at once, and the whole request
 * settles before the restore's backstop.
 *
 * A transient failure (network error or 5xx) is retried once. A 4xx (401/404)
 * is authoritative and is never retried.
 */
export const SAVE_PULL_DEADLINE_MS = 10_500;
export const SAVE_PULL_FIRST_ATTEMPT_MS = 6_500;
export const SAVE_PULL_RETRY_BACKOFF_MS = 1_500;
/** An attempt with less time than this left is not worth starting. */
const MIN_ATTEMPT_MS = 500;

type PullDeps = {
    /** Defaults to the global fetch, read at call time. */
    fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
    timeoutSignal?: (ms: number) => AbortSignal;
};

type Settled<T> = { settled: true; value: T } | { settled: false };

/**
 * Run `attempt` with the restore deadline: a definite answer (`settled`) ends
 * it; a thrown error, a timeout or `{ settled: false }` (a 5xx) is transient
 * and retried once. Returns null when no attempt settled in time.
 */
async function withinRestoreDeadline<T>(attempt: (signal: AbortSignal) => Promise<Settled<T>>, {
    now = Date.now,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    timeoutSignal = (ms) => AbortSignal.timeout(ms),
}: Omit<PullDeps, 'fetchImpl'>): Promise<Settled<T>> {
    const deadline = now() + SAVE_PULL_DEADLINE_MS;
    for (let tries = 0; tries < 2; tries++) {
        const remaining = deadline - now();
        if (remaining < MIN_ATTEMPT_MS) break;
        const signal = timeoutSignal(tries === 0 ? Math.min(SAVE_PULL_FIRST_ATTEMPT_MS, remaining) : remaining);
        try {
            const result = await attempt(signal);
            if (result.settled) return result;
        } catch {
            // network error or timeout — fall through and retry once
        }
        // A hung attempt already spent its time; a fast failure waits briefly.
        if (tries === 0 && !signal.aborted) {
            const wait = Math.min(SAVE_PULL_RETRY_BACKOFF_MS, deadline - now() - MIN_ATTEMPT_MS);
            if (wait > 0) await sleep(wait);
        }
    }
    return { settled: false };
}

const globalFetch = (url: string, init: RequestInit) => fetch(url, init);

export async function pullSaveWithinDeadline<T>(name: string, { fetchImpl = globalFetch, ...deps }: PullDeps = {}): Promise<T | null> {
    const url = `/api/save/${encodeURIComponent(name.toLowerCase())}`;
    const result = await withinRestoreDeadline<T | null>(async (signal) => {
        const res = await fetchImpl(url, { signal });
        if (res.ok) return { settled: true, value: await res.json() as T };
        if (res.status < 500) return { settled: true, value: null }; // not transient — don't retry
        return { settled: false };
    }, deps);
    return result.settled ? result.value : null;
}

/**
 * The same pull with no deadline: one retry on a transient failure, and no
 * attempt is cut short. Shared admin content is read beside the restore, not
 * as part of it, so a slow read must finish rather than be aborted and re-sent.
 */
export const pullSaveNoDeadline = <T>(name: string): Promise<T | null> =>
    pullSaveWithinDeadline<T>(name, { now: () => 0, timeoutSignal: () => new AbortController().signal });

/** Thrown when the battle-lock status could not be read in time; the restore fails. */
export class RestoreLockUnavailable extends Error {
    constructor() { super('Battle lock status unavailable.'); this.name = 'RestoreLockUnavailable'; }
}

/**
 * The battle-lock status for a restore, under the same deadline and retry as the
 * save. The lock decides whether the player is put back into an unfinished
 * fight, so an unreadable status must FAIL the restore (owner ruling 2026-11-29)
 * rather than read as "no lock", which would let a refresh skip a fight. A 4xx is
 * an authoritative answer and reads as no lock, as before.
 */
export async function fetchBattleLockWithinDeadline<Lock>(playerName: string, { fetchImpl = globalFetch, ...deps }: PullDeps = {}): Promise<Lock | null> {
    const result = await withinRestoreDeadline<Lock | null>(async (signal) => {
        const res = await fetchImpl('/api/battle/lock', {
            method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'status', playerName }),
        });
        if (res.ok) return { settled: true, value: ((await res.json()) as { lock?: Lock | null })?.lock ?? null };
        if (res.status < 500) return { settled: true, value: null };
        return { settled: false };
    }, deps);
    if (!result.settled) throw new RestoreLockUnavailable();
    return result.value;
}
