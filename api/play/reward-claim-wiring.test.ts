process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { beforeEach, test } from 'node:test';
import { kv } from '../_storage.js';
import { claimPlayGamesReward, PlayRewardClaimError, type PlayRewardClaimDependencies } from './_rewards-core.js';
import { defaultDependencies, readSaveBornAt } from './reward-claim.js';

// _rewards-core.test.ts proves the receipt logic with fakes. This runs the REAL
// production wiring (save reads, locks and save writes through
// mutatePlayerSave); only the Google Play calls are faked.

const TOKEN = 'play-token-'.padEnd(40, 'x');
const RECEIPT_KEY = `play:reward:purchase:${createHash('sha256').update(TOKEN, 'utf8').digest('hex')}`;
const BOX = 'sj_prereg_first_shinobi_box';

const deps: PlayRewardClaimDependencies = {
    ...defaultDependencies,
    verifyPurchase: async () => ({ purchaseState: 0, acknowledged: false, consumed: false }) as never,
    acknowledgePurchase: async () => {},
    consumePurchase: async () => {},
};

beforeEach(async () => {
    for (const key of await kv.keys('*')) await kv.del(key);
});

async function seedSave(createdAt: number, extra: Record<string, unknown> = {}) {
    await kv.set('save:raven', { _saveVersion: 1, character: { name: 'raven', level: 5, ryo: 100, createdAt, ...extra } });
}

test('the real born-at reader returns the save\'s createdAt, or null', async () => {
    await seedSave(1_700_000_000_000);
    assert.equal(await readSaveBornAt('raven'), 1_700_000_000_000);
    await kv.set('save:raven', { _saveVersion: 1, character: { name: 'raven' } });
    assert.equal(await readSaveBornAt('raven'), null);
    assert.equal(await readSaveBornAt('nobody'), null);
});

test('a first claim pays the box into the save and binds the receipt to the account', async () => {
    await seedSave(1_700_000_000_000);
    const out = await claimPlayGamesReward({ playerName: 'raven', productId: BOX, purchaseToken: TOKEN }, deps);
    assert.equal(out.granted, true);
    const save = await kv.get<{ character: Record<string, unknown> }>('save:raven');
    assert.equal(save?.character.ryo, 10_100);
    const receipt = await kv.get<Record<string, unknown>>(RECEIPT_KEY);
    assert.equal(receipt?.bornAt, 1_700_000_000_000);
});

test('a legacy receipt (no account stamp) on a re-registered name pays nothing', async () => {
    // The old account opened the box, was deleted, and a new account took the
    // name. The new save holds none of the old save's purchase receipts.
    await seedSave(1_800_000_000_000);
    await kv.set(RECEIPT_KEY, { version: 1, playerName: 'raven', productId: BOX, rewardLabel: 'box', state: 'acknowledged' });
    await assert.rejects(
        claimPlayGamesReward({ playerName: 'raven', productId: BOX, purchaseToken: TOKEN }, deps),
        (error: unknown) => error instanceof PlayRewardClaimError && error.status === 409,
    );
    const save = await kv.get<{ character: Record<string, unknown> }>('save:raven');
    assert.equal(save?.character.ryo, 100, 'the new account was not paid');
});

test('a legacy receipt on the account it paid replays the grant it already holds', async () => {
    const digest = createHash('sha256').update(TOKEN, 'utf8').digest('hex');
    await seedSave(1_700_000_000_000, { ryo: 10_100, playRewardPurchaseReceipts: [digest] });
    await kv.set(RECEIPT_KEY, { version: 1, playerName: 'raven', productId: BOX, rewardLabel: 'box', state: 'acknowledged' });
    const out = await claimPlayGamesReward({ playerName: 'raven', productId: BOX, purchaseToken: TOKEN }, deps);
    assert.equal(out.granted, false);
    assert.equal(out.alreadyOwned, true);
    const save = await kv.get<{ character: Record<string, unknown> }>('save:raven');
    assert.equal(save?.character.ryo, 10_100, 'not paid twice');
});
