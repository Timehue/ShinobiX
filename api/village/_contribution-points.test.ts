process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

import { beforeEach, describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { kv } from '../_storage.js';
import {
    CONTRIBUTION_POINTS,
    creditVillageContribution,
    donationContribution,
    ryoDonationContribution,
    villageStateKey,
    withContributionPoints,
} from './_contribution-points.js';
import { HOLLOW_GATE_UNLOCK_SAGA, VILLAGE_DONATION_SAGA } from '../_save-debit-kinds.js';

// The village's contributionPoints are counted only by the server endpoints
// whose actions earn them. These are the amounts Town Hall used to add on the
// client before the village-state validator stopped accepting them.

const KEY = villageStateKey('Leaf');

beforeEach(async () => {
    const keys = [...await kv.keys('game:village-state:*'), ...await kv.keys('lock:*')];
    if (keys.length) await kv.del(...keys);
});

describe('contribution point amounts', () => {
    it('keeps the amounts Town Hall used to credit', () => {
        assert.deepEqual(CONTRIBUTION_POINTS, { upgrade: 10, hollowGateUnlock: 25, elderFocus: 10, dailyAgenda: 15, otherDonation: 5 });
        assert.equal(ryoDonationContribution(7_500), 7);
        assert.equal(ryoDonationContribution(200_000), 200);
        assert.equal(ryoDonationContribution(400), 1);
        assert.equal(ryoDonationContribution(Number.NaN), 1);
    });

    it('reads a donation from its credit plan', () => {
        assert.equal(donationContribution({ kind: 'currency', currency: 'ryo', amount: 3_000 }), 3);
        assert.equal(donationContribution({ kind: 'currency', currency: 'honorSeals', amount: 50_000 }), 5);
        assert.equal(donationContribution({ kind: 'item', itemId: 'x', count: 900 }), 5);
        assert.equal(donationContribution({ kind: 'store', store: 'provisions', amount: 40 }), 5);
    });

    it('adds to a stored value and repairs a bad one', () => {
        assert.equal(withContributionPoints({ contributionPoints: 40 }, 10).contributionPoints, 50);
        assert.equal(withContributionPoints({ contributionPoints: 'x' }, 10).contributionPoints, 10);
        assert.equal(withContributionPoints({ contributionPoints: -3 }, 10).contributionPoints, 10);
        const state = { contributionPoints: 40 };
        assert.equal(withContributionPoints(state, 0), state, 'nothing to add leaves the row untouched');
        assert.equal(withContributionPoints(state, -50), state);
    });
});

describe('credits that land with the action', () => {
    it('a village donation adds its points with the treasury credit', () => {
        const next = VILLAGE_DONATION_SAGA.applyCredit({ treasury: { ryo: 10 }, contributionPoints: 2 }, { treasury: { kind: 'currency', currency: 'ryo', amount: 5_000 } }, Date.now());
        assert.deepEqual(next, { treasury: { ryo: 5_010 }, contributionPoints: 7 });
    });

    it('a rolled-forward Hollow Gate unlock adds 25', () => {
        const next = HOLLOW_GATE_UNLOCK_SAGA.applyCredit({ contributionPoints: 1 }, { windowMs: 1_000, cost: 10_000 }, 5_000);
        assert.equal(next.contributionPoints, 26);
        assert.equal(next.hollowGateUnlockedUntil, 6_000);
    });
});

describe('creditVillageContribution', () => {
    it('adds points to the village row and keeps every other field', async () => {
        await kv.set(KEY, { treasury: { ryo: 9 }, contributionPoints: 4, notices: ['a'] });
        await creditVillageContribution('Leaf', 3);
        assert.deepEqual(await kv.get(KEY), { treasury: { ryo: 9 }, contributionPoints: 7, notices: ['a'] });
    });

    it('works under a lock the caller already holds', async () => {
        await kv.set(KEY, { contributionPoints: 4 });
        const { withKvLock } = await import('../_lock.js');
        await withKvLock(KEY, () => creditVillageContribution('Leaf', CONTRIBUTION_POINTS.elderFocus, { locked: true }), { failClosed: true });
        assert.equal((await kv.get<{ contributionPoints: number }>(KEY))?.contributionPoints, 14);
    });

    it('creates no row, and writes nothing for zero points', async () => {
        await creditVillageContribution('Leaf', 5);
        assert.equal(await kv.get(KEY), null);
        await kv.set(KEY, { contributionPoints: 4 });
        await creditVillageContribution('Leaf', 0);
        await creditVillageContribution('', 5);
        assert.equal((await kv.get<{ contributionPoints: number }>(KEY))?.contributionPoints, 4);
    });

    it('swallows a storage failure: the earning action already committed', async (t) => {
        await kv.set(KEY, { contributionPoints: 4 });
        t.mock.method(kv, 'set', async () => { throw new Error('storage down'); });
        t.mock.method(console, 'error', () => undefined);
        await creditVillageContribution('Leaf', 5, { locked: true });
        t.mock.restoreAll();
        assert.equal((await kv.get<{ contributionPoints: number }>(KEY))?.contributionPoints, 4);
    });
});
