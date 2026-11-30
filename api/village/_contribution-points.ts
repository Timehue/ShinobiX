// Village `contributionPoints`: a village-wide display stat that the Town
// Hall overview shows. Nothing pays out or gates on it (the Kage challenge
// reads each player's `villageMerit` instead).
//
// It used to be credited by the client: Town Hall added the points to its own
// copy of the village state and wrote the whole blob back through
// /api/game-state, where the validator accepted up to +5,000 a write. It is
// now counted only here, by the server endpoints whose actions earned it, with
// the same amounts the client used to add. The village-state validator pins
// the stored value against every non-admin blob write.

import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { invalidateProcCache } from '../_proc-cache.js';
import { safeLogValue } from '../_safe-log.js';
import type { TreasuryCreditPlan } from '../_treasury-donate.js';

/** Points per action. These are the amounts Town Hall credited before. */
export const CONTRIBUTION_POINTS = {
    upgrade: 10,
    hollowGateUnlock: 25,
    elderFocus: 10,
    dailyAgenda: 15,
    /** Seals, charms, stores items and other non-ryo donations. */
    otherDonation: 5,
} as const;

/** One point per 1,000 ryo donated, and at least one. */
export function ryoDonationContribution(amount: number): number {
    return Math.max(1, Math.floor(Math.max(0, Math.floor(Number(amount) || 0)) / 1000));
}

/** The points a committed village donation earns, read from its credit plan. */
export function donationContribution(plan: TreasuryCreditPlan): number {
    if (plan.kind === 'currency' && plan.currency === 'ryo') return ryoDonationContribution(plan.amount);
    return CONTRIBUTION_POINTS.otherDonation;
}

function stored(value: unknown): number {
    const n = Math.floor(Number(value) || 0);
    return n > 0 ? n : 0;
}

/** `state` with `points` added to its contributionPoints. Pure. */
export function withContributionPoints<T extends Record<string, unknown>>(state: T, points: number): T {
    const add = Math.max(0, Math.floor(Number(points) || 0));
    if (add === 0) return state;
    return { ...state, contributionPoints: stored(state.contributionPoints) + add };
}

export const villageStateKey = (village: unknown) =>
    `game:village-state:${String(village ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')}`;

/**
 * Add points to a village row that this request has not otherwise written.
 * Takes the row's lock unless the caller already holds it (`locked: true`);
 * the lock is not re-entrant. A display stat, so a failure is logged and
 * swallowed: the action that earned the points has already committed and
 * must not be reported as failed.
 */
export async function creditVillageContribution(
    village: unknown,
    points: number,
    opts: { locked?: boolean } = {},
): Promise<void> {
    const add = Math.max(0, Math.floor(Number(points) || 0));
    const key = villageStateKey(village);
    if (add === 0 || key === 'game:village-state:') return;
    const write = async () => {
        const state = await kv.get<Record<string, unknown>>(key);
        // Never create a village row just to hold a counter.
        if (!state || typeof state !== 'object') return;
        await kv.set(key, withContributionPoints(state, add));
        invalidateProcCache('game-state:frame');
    };
    try {
        if (opts.locked) await write();
        else await withKvLock(key, write, { failClosed: true });
    } catch (error) {
        console.error('[village/contribution-points] credit failed', safeLogValue(error));
    }
}
