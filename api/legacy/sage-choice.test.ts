import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import type { SageOffer, PityState } from '../_legacy-sage-roll.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ENABLE_LEGACY = '1';
process.env.ADMIN_PASSWORD = 'sage-choices-test';
let kv: typeof import('../_storage.js').kv;
let sage: typeof import('./sage.js').default;
let status: typeof import('./stats.js').default;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    sage = (await import('./sage.js')).default as unknown as typeof sage;
    status = (await import('./stats.js')).default as unknown as typeof status;
});

after(() => {
    delete process.env.SHINOBIX_QA_MEMORY_KV;
    delete process.env.ENABLE_LEGACY;
    delete process.env.ADMIN_PASSWORD;
});

async function choice(playerName: string, body?: Record<string, unknown>, handler = sage) {
    let code = 200;
    let reply: { ok?: boolean; reason?: string; offer?: SageOffer | null; legacy?: { legacyId: string } } = {};
    const req = {
        method: body ? 'POST' : 'GET', query: { playerName }, body: { ...body, playerName },
        headers: { 'x-admin-password': 'sage-choices-test' }, socket: { remoteAddress: '127.0.0.1' },
    };
    const res = {
        setHeader: () => res, end: () => res,
        status: (value: number) => { code = value; return res; },
        json: (data: typeof reply) => { reply = data; return res; },
    };
    await handler(req as unknown as VercelRequest, res as unknown as VercelResponse);
    return { code, ...reply };
}

async function visit(player: string) {
    const { LEGACY_DEFS } = await import('../_legacy-defs.js');
    const { sageOfferKey, sagePityKey, attemptSageRoll } = await import('../_legacy-sage-roll.js');
    const stats = Object.fromEntries(LEGACY_DEFS.flatMap(def => def.reqs.flatMap(req =>
        'stat' in req ? [req.stat] : req.anyOf.map(r => r.stat))).map(stat => [stat, 1_000_000]));
    const character = { name: player, level: 100, village: 'Stormveil', rank: 'Jonin', auraStones: 0 };
    await kv.set(`save:${player}`, { character });
    await kv.set(`legacy:stats:${player}`, { ...stats, bootstrappedAt: Date.now(), updatedAt: Date.now() });
    const { offer } = await attemptSageRoll(player, { character, stats, forced: true });
    assert.ok(offer);
    const { spawnedAt } = offer;
    const legacyId = offer.offers[0].legacyId;
    return {
        offer, key: sageOfferKey(player), pity: sagePityKey(player), seal: `legacy:accepted:${player}`,
        accept: { action: 'accept', spawnedAt, legacyId }, decline: { action: 'decline', spawnedAt },
    };
}

test('both reads hide expired offers and neither choice can consume one at its deadline', async t => {
    const player = 'sageexpiry';
    const { offer, key, pity, accept, decline, seal } = await visit(player);
    const prior = await kv.get(pity);
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    await kv.set(key, { ...offer, expiresAt: now });
    assert.equal((await choice(player)).offer, null);
    assert.equal((await choice(player, undefined, status)).offer, null);
    assert.equal((await choice(player, decline)).reason, 'no-offer');
    assert.equal((await choice(player, accept)).reason, 'no-offer');
    assert.equal(await kv.get(seal), null);
    assert.deepEqual(await kv.get(pity), prior);
});

test('an older tab cannot answer a replacement offer even when the path is offered again', async () => {
    const player = 'sagereplace';
    const { offer, key, pity, accept, decline, seal } = await visit(player);
    const prior = await kv.get(pity);
    const next = { ...offer, spawnedAt: offer.spawnedAt + 1 };
    await kv.set(key, next);
    assert.equal((await choice(player, decline)).reason, 'offer-changed');
    assert.equal((await choice(player, accept)).reason, 'offer-changed');
    assert.deepEqual(await kv.get(key), next);
    assert.deepEqual(await kv.get(pity), prior);
    assert.equal(await kv.get(seal), null);
});

test('decline writes cooldown and departure together or leaves both available to retry', async t => {
    const player = 'sageretry';
    const { offer, key, pity, accept, decline, seal } = await visit(player);
    const prior = await kv.get(pity);
    const compare = kv.compareSet.bind(kv);
    const fault = t.mock.method(kv, 'compareSet', (...args: Parameters<typeof compare>) =>
        args[0] === pity ? Promise.resolve(false) : compare(...args));
    const refused = await choice(player, decline);
    assert.equal(refused.code, 503);
    assert.deepEqual(await kv.get(key), offer);
    assert.deepEqual(await kv.get(pity), prior);
    fault.mock.restore();
    const replies = await Promise.all([choice(player, decline), choice(player, decline)]);
    assert.equal(replies.filter(reply => reply.ok).length, 1);
    assert.equal((await choice(player, accept)).reason, 'no-offer');
    assert.equal((await kv.get<SageOffer>(key))?.status, 'declined');
    assert.ok(Number((await kv.get<PityState>(pity))?.declinedUntil) > Date.now());
    assert.equal(await kv.get(seal), null);
});

test('an existing seal wins even while the offering is awaiting repair', async () => {
    const player = 'sagerepair';
    const { key, pity, accept, decline, seal } = await visit(player);
    const prior = await kv.get(pity);
    await kv.set(seal, { legacyId: accept.legacyId, ts: Date.now(), eraBorn: 1, actor: player });
    assert.equal((await choice(player, decline)).reason, 'sealed');
    assert.deepEqual(await kv.get(pity), prior);
    const recovered = await choice(player, { ...accept, spawnedAt: accept.spawnedAt - 1 });
    assert.equal(recovered.legacy?.legacyId, accept.legacyId);
    assert.equal((await kv.get<SageOffer>(key))?.status, 'accepted');
    const saved = await kv.get(`save:${player}`);
    assert.equal((await choice(player, accept)).ok, true);
    assert.deepEqual(await kv.get(`save:${player}`), saved);
});

function barrier() {
    let resolve!: () => void;
    const promise = new Promise<void>(ready => { resolve = ready; });
    return { promise, resolve };
}

for (const first of ['accept', 'decline'] as const) {
    test(`simultaneous answers give the first reader (${first}) the only decision`, async t => {
        const player = 'sagerace' + first;
        const visitData = await visit(player);
        const { key, pity, seal } = visitData;
        const get = kv.get.bind(kv);
        const read = barrier();
        const resume = barrier();
        let held = false;
        t.mock.method(kv, 'get', async (target: string) => {
            const value = await get(target);
            if (target === key && !held) {
                held = true;
                read.resolve();
                await resume.promise;
            }
            return value;
        });
        const leader = choice(player, visitData[first]);
        await Promise.race([read.promise, leader]);
        assert.ok(held);
        const follower = choice(player, visitData[first === 'accept' ? 'decline' : 'accept']);
        await new Promise<void>(resolve => setImmediate(resolve));
        resume.resolve();
        const replies = await Promise.all([leader, follower]);
        assert.equal(replies[0].ok, true);
        assert.equal(replies[1].ok, false);
        assert.equal(!!await kv.get(seal), first === 'accept');
        assert.equal(!!(await kv.get<PityState>(pity))?.declinedUntil, first === 'decline');
        assert.equal((await kv.get<SageOffer>(key))?.status, first === 'accept' ? 'accepted' : 'declined');
    });
}
