/**
 * Generic KV-backed lock with retry — serializes concurrent read-modify-write
 * operations on a single key so two writers can't silently overwrite each
 * other's changes.
 *
 * Pattern:
 *   await withKvLock('chat:village:foo', async () => {
 *       const existing = await kv.get('chat:village:foo') ?? [];
 *       const next = [...existing, newMessage];
 *       await kv.set('chat:village:foo', next);
 *   });
 *
 * The lock key is `lock:<target>` with a short TTL (default 5s) so a crashed
 * or redeployed server process can't deadlock the key forever. Acquire is attempted up to
 * `maxAttempts` times with exponential backoff (25ms → 50ms → 100ms → 200ms).
 *
 * By default, if the lock cannot be acquired in time, we still run the
 * function — losing a single chat message under sustained contention is better
 * than dropping the write entirely. The race window is much smaller than before
 * because most concurrent writers serialize through the lock; only the tail end
 * of a contention burst will race.
 *
 * That fall-through is WRONG for economy / currency / war critical sections,
 * where a silent unlocked read-modify-write can mint or lose currency or
 * corrupt shared state. Pass `{ failClosed: true }` on those call sites: if the
 * lock can't be acquired, `withKvLock` THROWS (LockContendedError) instead of
 * running `fn` unlocked. Because the lock wraps the whole RMW, the throw lands
 * BEFORE any mutation, so the operation aborts cleanly and the caller's outer
 * try/catch turns it into a 500 the client retries — strictly safer than racing
 * (audit item #10).
 */

import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { kv, type KvLike } from './_storage.js';
import { alreadyHoldsKvLock, withKvLeaseContext } from './_kv-lock-context.js';
import { countGameMetric, observeGameMetric } from './_game-metrics.js';
export { LockOwnershipLostError } from './_kv-lock-context.js';

export type LockOptions = {
    /** TTL (seconds) for the lock key. Default 5. */
    ttlSec?: number;
    /** Max number of attempts to acquire the lock. Default 5. */
    maxAttempts?: number;
    /** Base backoff delay in ms (doubled each attempt). Default 25. */
    baseBackoffMs?: number;
    /**
     * When true, THROW {@link LockContendedError} if the lock can't be acquired
     * within `maxAttempts` instead of running `fn` unlocked. Use for
     * economy/currency/war critical sections. Default false (social/non-critical
     * paths keep the fall-through-and-run behavior).
     */
    failClosed?: boolean;
};

/**
 * Thrown by {@link withKvLock} / {@link withLockCore} when `failClosed` is set
 * and the lock could not be acquired (sustained contention or KV unavailable).
 * Callers let it propagate to their generic catch, which returns a 500/503.
 */
export class LockContendedError extends Error {
    constructor(public readonly lockTarget: string) {
        super(`Could not acquire lock for "${lockTarget}" — contended or KV unavailable.`);
        this.name = 'LockContendedError';
    }
}

/**
 * Minimal lock-store primitives, injected so the orchestration in
 * {@link withLockCore} is unit-testable without a real KV backend.
 */
export type LockPrimitives = {
    /** Attempt to claim `lockKey` with the given TTL. Return owner token iff claimed. */
    tryAcquire: (lockKey: string, ttlSec: number) => Promise<string | null>;
    /** Release `lockKey` for this owner token (best-effort; errors are swallowed by the core). */
    release: (lockKey: string, ownerToken: string) => Promise<void>;
};

function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Lock orchestration over injected primitives. Acquire `lock:<target>` with
 * retry + backoff, run `fn`, release. See {@link LockOptions.failClosed} for the
 * acquire-failure policy. Public entry point is {@link withKvLock}, which binds
 * the real KV store; tests exercise this directly with fake primitives.
 */
export async function withLockCore<T>(
    target: string,
    fn: () => Promise<T>,
    primitives: LockPrimitives,
    opts: LockOptions = {},
): Promise<T> {
    // The lease bounds crash recovery, not callback duration. Supported shared
    // adapters check its exact owner and database expiry in the same transaction
    // as each KV operation. An overrun aborts further protected storage work;
    // it cannot resume writing after another holder takes over. Release removes
    // only this owner's token. The whole callback remains a multi-step workflow.
    const ttlSec = opts.ttlSec ?? 5;
    const maxAttempts = opts.maxAttempts ?? 5;
    const base = opts.baseBackoffMs ?? 25;
    const lockKey = `lock:${target}`;

    let ownerToken: string | null = null;
    const waitStartedAt = Date.now();
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
            ownerToken = await primitives.tryAcquire(lockKey, ttlSec);
            if (ownerToken) break;
        } catch {
            // Lock acquire failed (KV hiccup) — fall through, retry
        }
        // A fail-closed caller is about to throw; sleeping after its LAST attempt
        // only delays that answer (the longest backoff step, ~400ms by default),
        // and a 503 the client retries is the whole point of failing closed. The
        // fall-through path keeps the pause: it gives the holder time to finish
        // before the unlocked run below.
        if (opts.failClosed && attempt === maxAttempts - 1) break;
        // Backoff with jitter so contending writers don't synchronize their retries.
        const delay = base * Math.pow(2, attempt) + Math.floor(Math.random() * base);
        await sleep(delay);
    }

    // Critical sections opt into failing closed: abort BEFORE running `fn`
    // (which holds the unlocked RMW) rather than racing.
    // Live load counters (api/_game-metrics.ts): how long acquisition waited, and
    // how often a lock was contended (fail-closed) or ran unlocked (fall-through).
    if (ownerToken) { countGameMetric('lock.acquired'); observeGameMetric('lock.waitMs', Date.now() - waitStartedAt); }
    else countGameMetric(opts.failClosed ? 'lock.contended' : 'lock.unlockedRun');
    if (!ownerToken && opts.failClosed) {
        throw new LockContendedError(target);
    }

    try {
        return await (ownerToken ? withKvLeaseContext(lockKey, ownerToken, fn) : fn());
    } finally {
        if (ownerToken) {
            await primitives.release(lockKey, ownerToken).catch(() => undefined);
        }
    }
}

/**
 * Build lock primitives backed by a KV store. `tryAcquire` claims `lockKey` with
 * an NX write (atomic on the Postgres/Supabase backends), stamping a random owner
 * token; `release` deletes the lock ONLY if that token still matches, via an
 * atomic compare-and-delete.
 *
 * The compare-and-delete is load-bearing: the old release did a `get` then a
 * `del`, and between the two the lock's short TTL could expire and a NEW holder
 * re-acquire it — the stale holder would then delete the new holder's lock,
 * collapsing mutual exclusion. `delIfEqual` performs the value check and the
 * delete in one row-locked operation, so a holder can only ever delete the lock
 * it still owns. Exported so tests can back it with an in-memory KV.
 */
export function makeKvLockPrimitives(store: Pick<KvLike, 'set' | 'delIfEqual'>): LockPrimitives {
    return {
        tryAcquire: async (lockKey, ttlSec) => {
            const ownerToken = randomUUID();
            return (await store.set(lockKey, ownerToken, { nx: true, ex: ttlSec })) ? ownerToken : null;
        },
        release: async (lockKey, ownerToken) => {
            await store.delIfEqual(lockKey, ownerToken);
        },
    };
}

// Real KV-backed primitives.
const kvLockPrimitives: LockPrimitives = makeKvLockPrimitives(kv);

const nonWaitingLocks = new AsyncLocalStorage<boolean>();

/**
 * Cleanup may already hold a save lock while visiting shared settlements whose
 * normal order is shared row -> budget gate -> save. It must not WAIT in the
 * reverse order. Try each new lock once and fail closed if busy; the caller
 * retains its retry anchor and retries the cleanup after releasing its locks.
 * This scope also covers deeper recovery/receipt cleanup locks. It preserves
 * the existing lease context and reentrant ownership; it never runs unlocked.
 */
export function withNonWaitingKvLocks<T>(fn: () => Promise<T>): Promise<T> {
    return nonWaitingLocks.run(true, fn);
}

/**
 * Acquire a short-lived KV lock around `target`, run `fn`, release the lock.
 * Falls through to running `fn` unlocked if the lock can't be acquired in
 * time (better to race occasionally than to drop the write) — UNLESS
 * `{ failClosed: true }` is passed, in which case it throws (see module docs).
 */
export async function withKvLock<T>(
    target: string,
    fn: () => Promise<T>,
    opts: LockOptions = {},
): Promise<T> {
    if (alreadyHoldsKvLock(target)) return fn();
    return withLockCore(target, fn, kvLockPrimitives, nonWaitingLocks.getStore()
        ? { ...opts, maxAttempts: 1, failClosed: true }
        : opts);
}
