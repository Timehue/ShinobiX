import { randomUUID } from 'node:crypto';
import { kv } from '../_storage.js';
import type { PlayerSaveMutationContext, PlayerSaveMutation } from './_mutate-player-save.js';
import { saveUnchangedSince } from './_save-unchanged.js';

type TimedClaim = Pick<Extract<PlayerSaveMutation<unknown>, { ok: true }>,
    'atomicProof' | 'onConflict' | 'onUnconfirmedWrite'>;

/**
 * Call under the player's save lock after validating the action, then
 * spread the result into that save decision. Null means the benefit is on cooldown.
 * Keep the existing key, value shape and expiry across mixed server versions.
 */
export async function claimTimedBenefit(
    { saveKey, record }: Pick<PlayerSaveMutationContext, 'saveKey' | 'record'>,
    key: string,
    ex: number,
    token: string | { at: number } = `${Date.now()}:${randomUUID()}`,
): Promise<TimedClaim | null> {
    if (kv.compareSetMany) {
        // The read gives a repeat its usual message. The transaction itself
        // requires an absent key, so even a race cannot spend the benefit twice.
        if (await kv.get(key) != null) return null;
        return { atomicProof: { key, expected: null, value: token, ex } };
    }

    // The single-key adapter reserves first. Undo only our own reservation.
    // Retrying a lost delete acknowledgement is safe even after a later claim.
    const release = async () => {
        try { await kv.delIfEqual(key, token); }
        catch { await kv.delIfEqual(key, token); }
    };
    try {
        if (!(await kv.set(key, token, { nx: true, ex }))) return null;
    } catch (error) {
        // The reservation itself may have landed. No save has been attempted.
        await release();
        throw error;
    }
    return {
        onConflict: release,
        onUnconfirmedWrite: async () => {
            if (await saveUnchangedSince(saveKey, record)) await release();
        },
    };
}
