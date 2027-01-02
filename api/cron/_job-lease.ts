/**
 * Distributed ownership for in-process scheduled jobs.
 *
 * Every Railway process creates the same local timers. Before a timer performs
 * work it must claim a short-lived KV lease, so only one process can execute a
 * named job at a time. The owner token makes release compare-and-delete safe:
 * a stale process can never delete a newer process's lease after TTL expiry.
 *
 * Leases deliberately fail closed. A storage outage skips background work for
 * this tick instead of allowing every process to run it concurrently.
 */
import { randomUUID } from 'node:crypto';
import { kv, type KvLike } from '../_storage.js';
import { withKvLeaseContext } from '../_kv-lock-context.js';
import { runBackgroundWork } from '../_background-work.js';
import { startupFailureKind } from '../_startup-recovery.js';

/**
 * For a recurring job whose next tick re-runs it. A deploy's container swap
 * can refuse boot-time connections (EMAXCONNSESSION: the draining container
 * still holds its pooler sessions); that only defers the job, so it is a
 * warning. Anything else keeps the "<job> threw:" error line.
 */
export function logTickFailure(job: string, err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    if (startupFailureKind(err) === 'transient') console.warn(`[cron-scheduler] ${job} deferred to the next tick (storage busy):`, message);
    else console.error(`[cron-scheduler] ${job} threw:`, message);
}

const LEASE_PREFIX = 'cron:lease:';

export type ScheduledJobLeaseResult<T> =
    | { acquired: false }
    | { acquired: true; value: T };

export type ScheduledJobLeaseOptions<T = unknown> = {
    /** Crash-recovery TTL in seconds. Must exceed the job's normal maximum runtime. */
    ttlSec: number;
    /**
     * Keep the lease until its TTL after success. Scheduled callers use this as
     * a cadence dedupe window so a slightly delayed replica cannot rerun the
     * same tick after the first process finishes.
     */
    holdUntilExpiryOnSuccess?: boolean;
    /** A completed call may still report an unsuccessful result. Release its lease so recovery can retry. */
    holdUntilExpiryWhen?: (value: T) => boolean;
};

function leaseKey(jobName: string): string {
    return `${LEASE_PREFIX}${jobName}`;
}

/**
 * Core lease operation with an injected store for deterministic concurrency
 * tests. Production callers use {@link withScheduledJobLease} below.
 */
export async function withScheduledJobLeaseCore<T>(
    store: Pick<KvLike, 'set' | 'delIfEqual'>,
    jobName: string,
    fn: () => Promise<T>,
    options: ScheduledJobLeaseOptions<T>,
): Promise<ScheduledJobLeaseResult<T>> {
    if (!/^[a-z0-9][a-z0-9:_-]{0,119}$/i.test(jobName)) {
        throw new Error(`Invalid scheduled job name: ${jobName}`);
    }
    if (!Number.isSafeInteger(options.ttlSec) || options.ttlSec < 1) {
        throw new Error(`Invalid scheduled job lease TTL: ${options.ttlSec}`);
    }

    const key = leaseKey(jobName);
    const ownerToken = randomUUID();
    const acquired = await store.set(key, ownerToken, { nx: true, ex: options.ttlSec });
    if (acquired !== 'OK') return { acquired: false };

    let holdUntilExpiry = false;
    try {
        const value = await withKvLeaseContext(key, ownerToken, fn);
        holdUntilExpiry = options.holdUntilExpiryOnSuccess === true
            && (options.holdUntilExpiryWhen?.(value) ?? true);
        return { acquired: true, value };
    } finally {
        if (!holdUntilExpiry) {
            // Compare-and-delete is load-bearing: if this process stalled past
            // the TTL, it must not release a newer owner's replacement lease.
            await store.delIfEqual(key, ownerToken).catch(() => undefined);
        }
    }
}

/** Claim distributed ownership of one scheduled-job invocation. */
export function withScheduledJobLease<T>(
    jobName: string,
    fn: () => Promise<T>,
    options: ScheduledJobLeaseOptions<T>,
): Promise<ScheduledJobLeaseResult<T>> {
    return runBackgroundWork(() => withScheduledJobLeaseCore(kv, jobName, fn, options))
        .then(result => result ?? { acquired: false });
}
