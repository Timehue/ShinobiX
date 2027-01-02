import assert from 'node:assert/strict';
import test from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'coast-roundtrip-local-test';
delete process.env.ADMIN_PASSWORD;

test('a dropped Coast checkpoint reply spends Spoils once and a later deliberate purchase can still go through', async t => {
    const { kv } = await import('../api/_storage.js');
    const { issuePlayerToken } = await import('../api/_auth.js');
    const { default: expedition } = await import('../api/coast/expedition.js');
    const { default: room } = await import('../api/coast/expedition-party.js');
    const { coastExpActiveKey, coastExpRunKey, newCoastExpRunId } = await import('../api/coast/_expedition.js');
    const client = await import('../shinobij.client/src/lib/coast-expedition-api.js');
    const player = 'riverpilot';
    const id = newCoastExpRunId();
    await kv.set(`save:${player}`, {
        _saveVersion: 1, character: { name: player, level: 85, tideCoins: 5 },
        questLines: { v: 1, active: {}, done: { 'crossing-war-1': { at: 1, marks: 1, opensRegion: 2 } } },
    });
    await kv.set(coastExpActiveKey(player), id);
    await kv.set(coastExpRunKey(id), {
        id, expedition: 'relay-ford', leader: player, members: [{ slug: player, displayName: 'RiverPilot' }],
        startedAt: Date.now() - 30_000, endsAt: Date.now() + 600_000,
        status: 'active', infamy: 0, infamyIds: [], level: 85, stage: 'check1', fightIndex: 0,
        spoils: 40, boons: [], shop: {}, hpPct: { [player]: 20 }, beaten: [], recentRequests: [],
    });
    const orders: string[] = [];
    const failures = ['truncated', 'busy', 'incomplete'];
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body ?? '{}'));
        const isParty = url.startsWith('/api/coast/expedition-party');
        assert.equal(isParty || url === '/api/coast/expedition', true);
        const buying = body.action === 'shop';
        if (buying) orders.push(body.requestId);
        const failure = buying && failures.shift();
        if (failure === 'busy') return Response.json({ error: 'Try again' }, { status: 429 });
        let status = 200;
        let payload: unknown;
        const res = {
            setHeader() { return this; },
            status(code: number) { status = code; return this; },
            json(value: unknown) { payload = value; return this; },
            end() { return this; },
        };
        await (isParty ? room : expedition)({
            method: init.method ?? 'GET', query: { playerName: player }, body,
            headers: { 'x-player-name': player, 'x-player-token': issuePlayerToken(player) },
            socket: { remoteAddress: '127.0.0.186' },
        } as never, res as never);
        if (status !== 200) return Response.json(payload, { status });
        if (failure === 'truncated') return new Response('{"ok":true,"run":');
        if (failure === 'incomplete') return Response.json({ ok: true, run: { id } });
        return Response.json(payload);
    });
    const state = () => client.fetchCoastExpedition(player, id);
    const buy = (runId = id) => client.actCoastExpedition(player, 'shop', { item: 'field-dressing', runId });
    assert.equal((await client.fetchCoastExpParty(player)).party, null);
    assert.equal((await state()).run?.spoils, 40);
    const first = await buy().then(() => 'succeeded', () => 'retry');
    assert.equal((await state()).run?.spoils, 25);
    await assert.rejects(buy(), /Try again/);
    const second = await buy().then(() => 'succeeded', () => 'retry');
    const recovered = await buy();
    assert.equal(recovered.run.spoils, 25);
    assert.equal(recovered.run.members[0].hpPct, 55);
    assert.equal(recovered.run.shop.find(entry => entry.id === 'field-dressing')?.left, 1);
    assert.deepEqual([first, second], ['retry', 'retry']);
    assert.equal(new Set(orders).size, 1);
    await assert.rejects(buy(newCoastExpRunId()), /expedition has ended/);
    assert.equal((await state()).run?.spoils, 25);
    assert.equal((await buy()).run.spoils, 10);
    assert.notEqual(orders.at(-1), orders[0]);
    assert.equal((await state()).run?.members[0].hpPct, 90);
    assert.equal((await client.settleCoastExpedition(player, id)).outcome, 'none');
    const key = coastExpRunKey(id);
    const original = await kv.get<Record<string, unknown>>(key);
    const changed = { ...original, fight: { id: 'new-fight', seed: 1, startedAt: Date.now(), stage: 'act1', foeKey: 'courier' } };
    await kv.set(key, changed);
    await assert.rejects(client.settleCoastExpedition(player, id, 'previous-fight'), /battle has ended/);
    assert.deepEqual(await kv.get(key), changed);
});

test('Coast ready-room retries retain one ID through damaged and late replies', async t => {
    const { actCoastExpParty, fetchCoastExpParty } = await import('../shinobij.client/src/lib/coast-expedition-api.js');
    const me = 'coastmender';
    const envelope = {
        invitations: [], rallies: [], party: null,
        entry: { slug: me, minLevel: 75, level: 85, runsToday: 0, runsPerDay: 1, activeRunId: null, pledge: null, rallyFaction: 'banner' },
    };
    const requests: string[] = [];
    let finish!: (response: Response) => void;
    const late = new Promise<Response>(resolve => { finish = resolve; });
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        if (!init.body) return Response.json({ party: null });
        requests.push(JSON.parse(String(init.body)).requestId);
        if (requests.length === 1) return late;
        if (requests.length === 2) return Response.json({ ...envelope, entry: { ...envelope.entry, slug: 'elsewhere' } });
        if (requests.length === 3) return Response.json({ ...envelope, party: { id: 'incomplete' } });
        if (requests.length === 5) throw new Error('connection lost');
        return Response.json(envelope);
    });
    const leave = () => actCoastExpParty(me, 'leave', { partyId: 'coast-room-1', expectedVersion: 2 });
    await assert.rejects(fetchCoastExpParty(me), /party did not answer/);
    const first = leave();
    await assert.rejects(leave(), /party did not answer/);
    await assert.rejects(leave(), /party did not answer/);
    assert.equal((await leave()).party, null);
    assert.equal(new Set(requests).size, 1);
    await assert.rejects(leave(), /connection lost/);
    assert.notEqual(requests[4], requests[0]);
    finish(Response.json(envelope));
    await first;
    await leave();
    assert.equal(requests[5], requests[4]);
});

test('a stale battle or foreign party cannot replace the current Coast run', async t => {
    const client = await import('../shinobij.client/src/lib/coast-expedition-api.js');
    const member = 'saltpilot';
    const run = {
        id: 'exp-3', expedition: 'relay-ford', stage: 'act1', status: 'active', endsAt: 1200, now: 1000,
        spoils: 0, bankWorth: { tideCoins: 0, standing: 0 }, members: [{ slug: member }], boons: [], prep: [], shop: [],
        fightId: 'fight-3',
    };
    const receipts: string[] = [];
    const valid = { ok: true, foe: 'Courier', fightId: run.fightId, run };
    const responses = [
        { ...valid, fightId: 'earlier' }, { ...valid, run: { ...run, id: 'other-run' } },
        { ...valid, run: { ...run, members: [{ slug: 'unrelated' }] } }, valid,
    ];
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        receipts.push(JSON.parse(String(init.body)).requestId);
        return Response.json(responses.shift());
    });
    for (let i = 0; i < 3; i++) await assert.rejects(client.fightCoastExpedition(member, run.id), /expedition did not answer/);
    assert.equal((await client.fightCoastExpedition(member, run.id)).fightId, run.fightId);
    assert.equal(new Set(receipts).size, 1);
});

test('Coast battle results keep their receipt until the run releases the fight', async t => {
    const { settleCoastExpedition } = await import('../shinobij.client/src/lib/coast-expedition-api.js');
    const member = 'saltrower';
    const run = {
        id: 'run-4', expedition: 'relay-ford', stage: 'act1', status: 'active', endsAt: 1200, now: 1000,
        spoils: 0, bankWorth: { tideCoins: 0, standing: 0 }, members: [{ slug: member }], boons: [], prep: [], shop: [],
        fightId: 'courier-fight',
    };
    const attempts: string[] = [];
    const advanced = { ...run, fightId: null, spoils: 15 };
    const replies = [
        { outcome: 'pending', run }, { outcome: 'won', run }, { outcome: 'none', run },
        { outcome: 'won', run: advanced }, { outcome: 'none', run: advanced },
    ];
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        const request = JSON.parse(String(init.body));
        assert.equal(request.fightId, run.fightId);
        attempts.push(request.requestId);
        return Response.json({ ok: true, ...replies.shift() });
    });
    const settle = () => settleCoastExpedition(member, run.id, run.fightId);
    for (let i = 0; i < 3; i++) await assert.rejects(settle(), /expedition did not answer/);
    assert.equal((await settle()).run.spoils, 15);
    assert.ok(attempts[0]);
    assert.equal(new Set(attempts).size, 1);
    // Another party member may already have settled it.
    assert.equal((await settle()).outcome, 'none');
    assert.notEqual(attempts[4], attempts[0]);
});
