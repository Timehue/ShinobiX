import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = randomUUID();

let kv: typeof import('../_storage.js').kv;
let settle: typeof import('./settle.js').default;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    const endpoint = (await import('./settle.js')).default;
    settle = typeof endpoint === 'function' ? endpoint : endpoint.default;
});

type Receipt = { ok: boolean; _saveVersion: number; character: { fateShards: number }; cost: number; changed: boolean };

async function request(name: string, action: Record<string, unknown>) {
    let status = 200;
    let receipt: Receipt | undefined;
    const res = {
        setHeader() {}, end() {},
        status(code: number) { status = code; return this; },
        json(data: Receipt) { receipt = data; return this; },
    };
    await settle({ method: 'POST', body: { playerName: name, action },
        headers: { 'x-player-token': issuePlayerToken(name) } } as never, res as never);
    return { status, receipt };
}

const cases = [
    { name: 'windbell', action: { type: 'purchase-title', title: '  Stone Traveler  ' }, price: 10 },
    { name: 'snowhill', action: { type: 'purchase-title-style', styleId: 'frost' }, price: 40 },
    { name: 'nightlake', action: { type: 'purchase-title-icon', icon: '⭐' }, price: 25 },
];

for (const { name, action, price } of cases) {
    test(`${action.type} replays the saved choice without another debit or save version`, async () => {
        const key = 'save:' + name;
        await kv.set(key, { _saveVersion: 7, character: { name, fateShards: price } });
        async function buy() {
            const { status, receipt } = await request(name, action);
            assert.equal(status, 200);
            assert.ok(receipt?.ok);
            return receipt;
        }
        const first = await buy();
        assert.equal(first.cost, price);
        assert.equal(first.changed, true);
        assert.equal(first._saveVersion, 8);
        assert.equal(first.character.fateShards, 0);
        const saved = await kv.get(key);
        const again = await buy();
        assert.equal(again.cost, 0);
        assert.equal(again.changed, false);
        assert.equal(again._saveVersion, first._saveVersion);
        assert.deepEqual(again.character, first.character);
        assert.deepEqual(await kv.get(key), saved);
    });
}

test('silence prevents a new paid title without disabling a stat reset', async () => {
    const name = 'mistalder';
    const key = 'save:' + name;
    const { PROFILE_STAT_KEYS } = await import('./_settlement.js');
    const stats = Object.fromEntries(PROFILE_STAT_KEYS.map(stat => [stat, 12]));
    const original = { _saveVersion: 21, character: { name, fateShards: 60, stats, unspentStats: 1 } };
    await kv.set(key, original);
    await kv.set('mod:silence:' + name, { until: Date.now() + 60_000, reason: 'Fixture' });
    try {
        const title = { type: 'purchase-title', title: 'Stone Traveler' };
        assert.equal((await request(name, title)).status, 403);
        assert.deepEqual(await kv.get(key), original);
        const reset = await request(name, { type: 'respec-stats' });
        assert.equal(reset.status, 200);
        assert.equal(reset.receipt?.cost, 50);
        assert.equal(reset.receipt?.character.fateShards, 10);
        const saved = await kv.get<{ character: { unspentStats: number } }>(key);
        assert.equal(saved?.character.unspentStats, 25);
        assert.equal((await request(name, { type: 'respec-stats' })).status, 400);
        assert.deepEqual(await kv.get(key), saved);

        await kv.set('mod:silence:' + name, { until: Date.now() - 1, reason: 'Expired' });
        const allowed = await request(name, title);
        assert.equal(allowed.status, 200);
        assert.equal(allowed.receipt?.character.fateShards, 0);
    } finally {
        await kv.del('mod:silence:' + name);
    }
});
