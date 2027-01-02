import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'relic-war-crate-integration';
let kv: typeof import('../_storage.js').kv;
let handler: (req: never, res: never) => Promise<unknown>;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    handler = (await import('./open-war-crate.js')).default as unknown as typeof handler;
});
beforeEach(async () => {
    await kv.set('save:relic-winner', { _saveVersion: 1, character: {
        name: 'relic-winner', level: 100, inventory: ['legendary-war-crate'],
        ryo: 100, honorSeals: 0, boneCharms: 0, fateShards: 2,
    } });
});
async function open(extra: Record<string, unknown> = {}) {
    const out: { status: number; body: Record<string, unknown> } = { status: 200, body: {} };
    const res = {
        setHeader() { return res; }, status(code: number) { out.status = code; return res; },
        json(body: Record<string, unknown>) { out.body = body; return res; }, end() { return res; },
    };
    await handler({ method: 'POST', body: { playerName: 'relic-winner', ...extra },
        headers: { 'x-admin-password': process.env.ADMIN_PASSWORD }, socket: { remoteAddress: '127.0.0.1' },
    } as never, res as never);
    return out;
}
async function character() {
    return (await kv.get<{ character: Record<string, unknown> }>('save:relic-winner'))!.character;
}

test('concurrent opens consume one authoritative crate and publish one bonus relic', async () => {
    const random = Math.random;
    Math.random = () => 0;
    try {
        const replies = await Promise.all([open(), open()]);
        assert.deepEqual(replies.map(reply => reply.status).sort(), [200, 400]);
        const winner = replies.find(reply => reply.status === 200)!;
        assert.equal((winner.body.rewards as Record<string, unknown>).equippableRelicId, 'relic-duelists-red-cord');
        const saved = await character();
        assert.deepEqual(saved.inventory, ['relic-duelists-red-cord']);
        assert.equal(saved.ryo, 600);
        assert.equal(saved.fateShards, 2);
        // Math.random() = 0 also rolls the key's element: Fire (owner ruling 2026-12-03).
        assert.deepEqual(saved.itemStacks, [{ itemId: 'warforged-relic', count: 1 }, { itemId: 'dungeon-key-fire', count: 1 }]);
        assert.equal((await open()).status, 400);
        assert.deepEqual(await character(), saved);
    } finally { Math.random = random; }
});

test('an equipped duplicate publishes shard compensation in the locked snapshot', async () => {
    const before = await character();
    await kv.set('save:relic-winner', { _saveVersion: 1, character: { ...before, equipment: { relic: 'relic-duelists-red-cord' } } });
    const random = Math.random;
    Math.random = () => 0;
    try {
        const reply = await open();
        assert.equal(reply.status, 200);
        assert.equal((reply.body.rewards as Record<string, unknown>).fateShards, 15);
        assert.equal((reply.body.rewards as Record<string, unknown>).equippableRelicId, undefined);
        assert.equal((await character()).fateShards, 17);
        assert.deepEqual((await character()).inventory, []);
    } finally { Math.random = random; }
});

test('request fields cannot override a losing roll or the stored level gate', async () => {
    const random = Math.random;
    try {
        Math.random = () => 0.9;
        const miss = await open({ relicRoll: 0, equippableRelicId: 'relic-duelists-red-cord' });
        assert.equal(miss.status, 200);
        assert.equal((miss.body.rewards as Record<string, unknown>).equippableRelicId, undefined);
        await kv.set('save:relic-winner', { _saveVersion: 2, character: { ...await character(), level: 99, inventory: ['legendary-war-crate'] } });
        Math.random = () => 0;
        const locked = await open({ level: 100, relicRoll: 0 });
        assert.equal(locked.status, 200);
        assert.equal((locked.body.rewards as Record<string, unknown>).equippableRelicId, undefined);
        assert.deepEqual((await character()).inventory, []);
    } finally { Math.random = random; }
});

test('two crates, one opening retried concurrently and again after a newer save consume one reward', async () => {
    const crate = 'legendary-war-crate';
    const requestId = 'retry-same-opening-01';
    await kv.set('save:relic-winner', { _saveVersion: 1, character: {
        ...await character(), inventory: [crate, crate],
    } });
    const [first, retry] = await Promise.all([open({ requestId }), open({ requestId })]);
    assert.equal(first.status, 200);
    assert.equal(retry.status, 200);
    assert.equal(first.body._saveVersion, 2);
    assert.equal(retry.body._saveVersion, 2);
    assert.deepEqual(first.body.rewards, retry.body.rewards);
    assert.deepEqual(first.body.character, retry.body.character);
    const paid = await character();
    assert.equal(paid.ryo, 600);
    assert.equal((paid.inventory as string[]).filter(id => id === crate).length, 1);

    await kv.set('save:relic-winner', { _saveVersion: 3, character: { ...paid, ryo: 525 } });
    const later = await open({ requestId, ryo: 2000 });
    assert.equal(later.status, 200);
    assert.deepEqual(later.body.rewards, first.body.rewards);
    assert.equal(later.body._saveVersion, 3);
    assert.equal((later.body.character as { ryo: number }).ryo, 525);
    assert.equal((await character()).ryo, 525);

    const another = await open({ requestId: 'another-opening-02' });
    assert.equal(another.status, 200);
    assert.equal(another.body._saveVersion, 4);
    assert.equal((await character()).ryo, 1025);
    assert.ok(!((await character()).inventory as string[]).includes(crate));
});

test('an invalid supplied war crate ID cannot fall through to a legacy opening', async () => {
    for (const requestId of [null, '', 'tiny', {}, 'x'.repeat(81)]) {
        assert.equal((await open({ requestId })).status, 400);
    }
    assert.equal((await character()).ryo, 100);
    assert.deepEqual((await character()).inventory, ['legendary-war-crate']);
});

test('an ID already spent on a different action cannot consume a war crate', async () => {
    const requestId = 'opening-conflict-01';
    const before = { ...await character(), serverSettlementReceipts: [
        { requestId, fingerprint: 'other-action', value: {}, settledAt: 100 },
    ] };
    await kv.set('save:relic-winner', { _saveVersion: 1, character: before });
    const reply = await open({ requestId });
    assert.equal(reply.status, 409);
    assert.deepEqual(await character(), before);
});
