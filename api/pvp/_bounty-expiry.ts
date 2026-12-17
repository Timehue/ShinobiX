/*
 * Bounty head expiry (BOUNTY_EXPIRY_DAYS in ./_bounty.ts).
 *
 * A head used to leave the board only when its target lost a duel or deleted
 * their account, so one player could post the minimum stake on 50 inactive
 * accounts and fill the board for good. A head is now taken down
 * BOUNTY_EXPIRY_DAYS after it was first posted and every backer gets their
 * recorded stake back.
 *
 * The head comes down through the deleted-target reservation
 * (./_bounty-deleted-target.ts) unchanged: in ONE transaction the head leaves
 * the board and a durable, account-bound refund escrow row is published. Unlike
 * a deleted target, an aged-out head is owed to its backers outright, so this
 * module pays the row itself and does NOT wait on the deletion path's
 * BOUNTY_OWNER_REFUNDS_ENABLED cutover gate. Each credit is
 * payPendingBountyClaim: a ledgered save write carrying an in-save receipt keyed
 * per head + backer, so a retry or a second sweep never pays twice. A head whose
 * pool is not fully backed by recorded stakes (a legacy head) never expires:
 * it stays on the board and claimable, as before expiry existed
 * (expiredBounties in ./_bounty.ts). An entry whose backer's save is gone is
 * still held for an operator. Posting fees are NOT refunded: the fee is a sink
 * and was burned at placement.
 *
 * Before reserving, an intent `<target>:<at>` is written to EXPIRY_REFUNDS_KEY;
 * the reservation stamps the escrow row with the same `at`, which is how an
 * expiry row is told apart from a deletion row. Every run finishes the open
 * intents first, so a payout interrupted by a crash or a lost write resumes.
 *
 * Runs lazily on board reads and placements (api/pvp/bounty.ts) under the
 * board lock; no cron. Lock order is the existing BOUNTY_KEY -> refund row ->
 * save:<backer>, the same order the claim sweep uses.
 */
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { safeName } from '../_utils.js';
import { BOUNTY_KEY, expiredBounties, normalizeBoard } from './_bounty.js';
import { payPendingBountyClaim } from './_bounty-claim.js';
import { BOUNTY_OWNER_REFUND_PREFIX, refundBountyOnDeletedTarget, type BountyOwnerRefund } from './_bounty-deleted-target.js';
import { pushOfflineNotice } from '../player/_offline-notices.js';

export type BountyExpiryResult = {
    expired: string[];
    refunded: Record<string, number>;
    failures: string[];
    /** Each stake credited by this run, for the backer's notice. */
    paidOut: Array<{ owner: string; target: string; amount: number }>;
};

/** Open expiry payouts: field `<targetSlug>:<at>`, value `at`. */
export const EXPIRY_REFUNDS_KEY = 'pvp:bounty-expiry-refunds';
/** An intent with no escrow row after this long never reserved (the head stayed up); drop it. */
const ORPHAN_INTENT_MS = 60 * 60 * 1000;

function fail(result: BountyExpiryResult, where: string, error: unknown) {
    result.failures.push(`${where}: ${error instanceof Error ? error.message : String(error)}`);
}

/** Pay every unpaid, unheld entry of the expiry escrow rows for one intent. True when nothing is left to pay. */
async function payExpiryIntent(target: string, at: number, now: number, result: BountyExpiryResult): Promise<boolean> {
    const prefix = `${BOUNTY_OWNER_REFUND_PREFIX}${target}:`;
    const keys = (await kv.keys(`${prefix}*`)).filter(key => key.startsWith(prefix));
    let found = false;
    let settled = true;
    for (const key of keys) {
        const peek = await kv.get<BountyOwnerRefund>(key);
        if (!peek || peek.version !== 1 || peek.at !== at || peek.target !== target || !Array.isArray(peek.entries)) continue;
        found = true;
        try {
            await withKvLock(key, async () => {
                const raw = await kv.get<BountyOwnerRefund>(key);
                if (!raw || raw.at !== at || !Array.isArray(raw.entries)) return;
                const next: BountyOwnerRefund = { ...raw, entries: raw.entries.map(entry => ({ ...entry })) };
                let changed = false;
                for (const entry of next.entries) {
                    if (entry.paidAt !== undefined || entry.hold) continue;
                    try {
                        const paid = await payPendingBountyClaim(entry.claim);
                        if (paid.status === 'paid') {
                            entry.paidAt = now;
                            if (paid.creditedNow) {
                                result.refunded[entry.claim.winner] = (result.refunded[entry.claim.winner] ?? 0) + entry.claim.head.amount;
                                result.paidOut.push({ owner: entry.claim.winner, target, amount: entry.claim.head.amount });
                            }
                        } else entry.hold = paid.status === 'missing-save' ? 'missing-owner' : paid.reason;
                        changed = true;
                    } catch (error) { settled = false; fail(result, key, error); }
                }
                if (changed && !await kv.compareSet(key, raw, next)) throw new Error('Refund escrow changed before completion; retry');
            }, { failClosed: true });
        } catch (error) { settled = false; fail(result, key, error); }
    }
    return found ? settled : now - at > ORPHAN_INTENT_MS;
}

async function finishOpenIntents(now: number, result: BountyExpiryResult): Promise<void> {
    const intents = await kv.hgetall<Record<string, number>>(EXPIRY_REFUNDS_KEY) ?? {};
    for (const field of Object.keys(intents)) {
        const split = field.lastIndexOf(':');
        const target = field.slice(0, split);
        const at = Number(field.slice(split + 1));
        if (!target || !Number.isSafeInteger(at)) { await kv.hdel(EXPIRY_REFUNDS_KEY, field); continue; }
        try {
            if (await payExpiryIntent(target, at, now, result)) await kv.hdel(EXPIRY_REFUNDS_KEY, field);
        } catch (error) { fail(result, field, error); }
    }
}

export async function expireStaleBounties(now: number = Date.now()): Promise<BountyExpiryResult> {
    const result: BountyExpiryResult = { expired: [], refunded: {}, failures: [], paidOut: [] };
    // Cheap unlocked look first: almost every read finds nothing to expire or
    // finish and must not queue on the board lock for it.
    const open = Object.keys(await kv.hgetall<Record<string, number>>(EXPIRY_REFUNDS_KEY) ?? {}).length > 0;
    if (!open && expiredBounties(normalizeBoard(await kv.get(BOUNTY_KEY)), now).length === 0) return result;
    await withKvLock(BOUNTY_KEY, async () => {
        // Re-read under the lock; the reentrant reservation re-reads it again
        // and removes exactly this target's head.
        const board = normalizeBoard(await kv.get(BOUNTY_KEY));
        for (const head of expiredBounties(board, now)) {
            const target = safeName(head.target);
            try {
                await kv.hset(EXPIRY_REFUNDS_KEY, { [`${target}:${now}`]: now });
                // With the deletion gate on, this already pays; with it off it only
                // reserves, and finishOpenIntents below pays the backers.
                const refund = await refundBountyOnDeletedTarget(target, now);
                if (refund.removedHead) result.expired.push(target);
                for (const [owner, amount] of Object.entries(refund.refunded)) {
                    result.refunded[owner] = (result.refunded[owner] ?? 0) + amount;
                    result.paidOut.push({ owner, target, amount });
                }
                result.failures.push(...refund.failures);
            } catch (error) { fail(result, target, error); }
        }
        await finishOpenIntents(now, result);
    }, { failClosed: true });
    // Tell each backer, after the board lock is released. Only a stake this run
    // credited is reported (a replayed receipt pays and notifies nothing), and a
    // lost notice never touches the refund itself.
    // One notice per backer per head, however many stakes they put on it.
    const perHead = new Map<string, { owner: string; target: string; amount: number }>();
    for (const paid of result.paidOut) {
        const key = `${paid.owner}\u0000${paid.target}`;
        const seen = perHead.get(key);
        if (seen) seen.amount += paid.amount;
        else perHead.set(key, { ...paid });
    }
    for (const { owner, target, amount } of perHead.values()) {
        try {
            await pushOfflineNotice(safeName(owner), { kind: 'bounty-refunded', by: target, sector: 0, amount, at: now });
        } catch { /* best-effort */ }
    }
    return result;
}
