import assert from 'node:assert/strict';
import test from 'node:test';
import { createDuelSender } from '../shinobij.client/src/lib/duel-challenge.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'duel-selection-offline-fixture';
delete process.env.ADMIN_PASSWORD;

const selection = { fromName: 'reed', toName: 'stone', mode: 'standard' } as const;

test('a lost response can recover one live spar with a server-owned team and no uploaded save', async t => {
    const { kv } = await import('../api/_storage.js');
    const { issuePlayerToken } = await import('../api/_auth.js');
    const { isChallengeId, loadChallengeRecord, reserveChallengeForPvpSession } = await import('../api/pvp/_challenge-authorization.js');
    const handler = (await import('../api/player/challenge.js')).default;
    for (const name of ['reed', 'stone']) {
        await kv.set('save:' + name, { _saveVersion: 1, character: { name, level: 35, pets: [] } });
    }
    const posted: Record<string, unknown>[] = [];
    const receipts: Record<string, unknown>[] = [];
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
        assert.equal(url, '/api/player/challenge');
        assert.equal(init.method, 'POST');
        const body = JSON.parse(String(init.body));
        posted.push(body);
        let status = 200;
        const res = {
            setHeader() {}, end() {},
            status(code: number) { status = code; return this; },
            json(data: Record<string, unknown>) { receipts.push(data); return this; },
        };
        await handler({
            method: 'POST', body, headers: { 'x-player-token': issuePlayerToken('reed') },
            socket: { remoteAddress: '127.0.0.37' },
        } as never, res as never);
        if (posted.length === 1) throw new Error('Interrupted after dispatch');
        return Response.json(receipts.at(-1), { status });
    });
    const send = createDuelSender();
    const localPreview = { ...selection, challenger: { level: 100 }, challengerJutsus: ['local'], clanWarPoints: 8000 };
    const first = await send(localPreview);
    assert.equal(first.outcome, 'unknown');
    const id = first.challenge.id;
    assert.ok(isChallengeId(id));
    const confirmed = await send(selection);
    assert.equal(confirmed.outcome, 'sent', JSON.stringify(receipts));
    assert.equal(confirmed.challenge.id, id);
    const issuedAt = (await loadChallengeRecord(id))?.createdAt;
    assert.ok(issuedAt);
    assert.equal(confirmed.createdAt, issuedAt, "a replay must keep the original three-minute window");
    const expected = { targetName: 'stone', challenge: { ...selection, id } };
    assert.deepEqual(posted, [expected, expected]);
    assert.equal(receipts.at(-1)?.replay, true);
    const inbox = await kv.get<Array<{ id: string; challenger: { level: number } }>>('challenges:stone');
    assert.deepEqual(inbox?.map(item => item.id), [id]);
    assert.equal(inbox?.[0].challenger.level, 35);
    assert.equal((await loadChallengeRecord(id))?.status, 'pending');
    assert.ok(await reserveChallengeForPvpSession({
        challengeId: id, battleId: 'spar-start-01', creator: 'stone', p1: 'reed', p2: 'stone', mode: 'standard',
    }));
});

test('unconfirmed delivery keeps the ID, an explicit refusal releases it, and a pet retry keeps its seed', async t => {
    const send = createDuelSender();
    const party = { ...selection, mode: 'clanWarPet' as const, petParty: true, challengerPetIds: ['one', 'two'] as [string, string] };
    const replies = [
        new Response('{'), Response.json({ ok: true }), Response.json({ ok: true, challengeId: 'wrong' }),
        Response.json({ error: 'Interrupted' }, { status: 503 }),
        Response.json({ error: 'The earlier fight ended' }, { status: 409 }),
    ];
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        const { challenge } = JSON.parse(String(init.body));
        return replies.shift() ?? Response.json({ ok: true, challengeId: challenge.id });
    });
    const first = await send({ ...party, petBattleSeed: 91 });
    assert.equal(first.outcome, 'unknown');
    for (let seed = 92; seed <= 94; seed++) {
        const retry = await send({ ...party, petBattleSeed: seed });
        assert.equal(retry.outcome, 'unknown');
        assert.deepEqual(retry.challenge, first.challenge);
    }
    const refused = await send({ ...party, petBattleSeed: 95 });
    assert.equal(refused.outcome, 'rejected');
    assert.equal(refused.error, 'The earlier fight ended');
    const next = await send({ ...party, petBattleSeed: 96 });
    assert.equal(next.outcome, 'sent');
    assert.notEqual(next.challenge.id, first.challenge.id);
    assert.equal(next.challenge.petBattleSeed, 96);
    assert.deepEqual(next.challenge.challengerPetIds, ['one', 'two']);
});

test('browsers without randomUUID still produce valid invitation IDs and a new target starts a separate order', async t => {
    const { isChallengeId } = await import('../api/pvp/_challenge-authorization.js');
    const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!;
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {} });
    t.after(() => { Object.defineProperty(globalThis, 'crypto', original); });
    t.mock.method(globalThis, 'fetch', async () => Response.json(null));
    const send = createDuelSender();
    const a = await send(selection);
    const b = await send({ ...selection, toName: 'pine' });
    assert.ok(isChallengeId(a.challenge.id) && isChallengeId(b.challenge.id));
    assert.notEqual(a.challenge.id, b.challenge.id);
});
