import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { createWorldBossReader, fetchWorldBossEvent, worldBossServerNow, hasPendingShardDeposit, depositWorldBossHollowShards, mutateWorldBossQueue, settleWorldBossEvent } from '../shinobij.client/src/lib/world-boss-event-api.js';
import { WORLD_BOSS_HOLLOW_SHARD_POINTS } from '../shared/world-boss-event.js';
import type { WorldBossEventRecord } from '../api/world-boss-event/_event.js';

let store: typeof import('../api/world-boss-event/_event.js');
let kv: typeof import('../api/_storage.js').kv;
let handler: typeof import('../api/world-boss-event.js').default;
let queueHandler: typeof import('../api/world-boss-event/queue.js').default;
let token: typeof import('../api/_auth.js').issuePlayerToken;
const playerName = 'shardrunner';

before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.SHINOBIX_QA_MEMORY_KV = '1';
    process.env.SESSION_SECRET = 'shard-claim-recovery-local-test-only';
    store = await import('../api/world-boss-event/_event.js');
    ({ kv } = await import('../api/_storage.js'));
    handler = (await import('../api/world-boss-event.js')).default;
    queueHandler = (await import('../api/world-boss-event/queue.js')).default;
    ({ issuePlayerToken: token } = await import('../api/_auth.js'));
});

async function seed(eventId: string, count: number) {
    const now = Date.now();
    const event: WorldBossEventRecord = {
        version: 1, eventId, bossId: 'hollow-beast', bossName: 'Chicxulub', status: 'roaming',
        startedAt: now - 1_000, roamEndsAt: now + 600_000, endsAt: now + 900_000,
        endedAt: null, hpMax: 100_000, hp: 100_000, participants: {}, settledMatchIds: [],
        hollowShardsHeldByPlayer: { [playerName]: count }, updatedAt: now,
    };
    await store.writeWorldBossEvent(event);
    await kv.set(store.WORLD_BOSS_ACTIVE_KEY, eventId);
}

async function post(body: Record<string, unknown>, queue = false) {
    let status = 200;
    let data: unknown;
    const response = {
        setHeader() { return response; },
        status(code: number) { status = code; return response; },
        json(result: unknown) { data = result; return response; }, end() { return response; },
    };
    await (queue ? queueHandler : handler)({
        method: 'POST', query: {}, body, socket: { remoteAddress: '127.0.0.84' },
        headers: { 'x-player-name': playerName, 'x-player-token': token(playerName) },
    } as never, response as never);
    return Response.json(data, { status });
}

test('retrying a lost deposit cannot spend the shards mined afterward', async t => {
    const eventId = 'shards-recover';
    await seed(eventId, 2);
    const ids: string[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        ids.push(body.requestId);
        if (ids.length === 2) return Response.json({ error: 'Please wait.' }, { status: 429 });
        const response = await post(body);
        assert.equal(response.status, 200);
        if (ids.length === 1) throw new Error('lost after commit');
        if (ids.length === 3) return new Response('{');
        if (ids.length === 4) return Response.json({ ok: true, deposited: 2 });
        if (ids.length === 5) return Response.json({ ...await response.json(), points: 0 });
        return response;
    });
    const deposit = (expectedHeld: number) => depositWorldBossHollowShards({ eventId, playerName, expectedHeld });
    assert.equal((await deposit(2)).ok, false);
    assert.equal(hasPendingShardDeposit(playerName, eventId), true);
    const saved = await store.readWorldBossEvent(eventId);
    assert.equal(saved?.hollowShardsDeposited, 2);
    await store.writeWorldBossEvent({ ...saved!, hollowShardsHeldByPlayer: { [playerName]: 1 } });
    for (let attempt = 0; attempt < 4; attempt++) assert.equal((await deposit(1)).ok, false);
    const recovered = await deposit(1);
    assert.equal(new Set(ids).size, 1);
    assert.equal(hasPendingShardDeposit(playerName, eventId), false);
    assert.deepEqual([recovered.replayed, recovered.deposited, recovered.heldHollowShards, recovered.points],
        [true, 2, 1, 2 * WORLD_BOSS_HOLLOW_SHARD_POINTS]);
    const next = await deposit(1);
    assert.notEqual(ids[5], ids[6]);
    assert.deepEqual([next.replayed, next.deposited, next.totalDeposited, next.heldHollowShards], [false, 1, 3, 0]);
    const final = await store.readWorldBossEvent(eventId);
    assert.equal(final?.participants[playerName]?.crystalPoints, 3 * WORLD_BOSS_HOLLOW_SHARD_POINTS);
});

test('a fresh request cannot spend a different balance and a late queue change cannot target the next event', async t => {
    const eventId = 'shards-current';
    await seed(eventId, 3);
    t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) =>
        post(JSON.parse(String(init.body)), url.endsWith('/queue')));
    const old = await depositWorldBossHollowShards({ playerName, eventId, expectedHeld: 2 });
    assert.equal(old.ok, false);
    assert.equal((await store.readWorldBossEvent(eventId))?.hollowShardsHeldByPlayer?.[playerName], 3);
    const result = await mutateWorldBossQueue({ action: 'leave', playerName, eventId: 'shards-previous' });
    assert.equal(result.ok, false);
    assert.match(result.error ?? '', /event changed/i);
    const next = await depositWorldBossHollowShards({ playerName, eventId, expectedHeld: 3 });
    assert.equal(next.deposited, 3);
});

test('damaged queue, deposit and settlement replies cannot confirm success', async t => {
    let reply: unknown;
    t.mock.method(globalThis, 'fetch', () => Response.json(reply));
    for (const body of [null, {}, { ok: false }, { ok: true, queue: {} }]) {
        reply = body;
        assert.equal((await mutateWorldBossQueue({ playerName, action: 'join' })).ok, false);
        assert.equal((await depositWorldBossHollowShards({ playerName, eventId: 'broken-deposit' })).ok, false);
        await assert.rejects(settleWorldBossEvent('broken-run', playerName), /confirm/i);
    }
    reply = { ok: true, serverNow: Date.now(), queue: { queued: true, waitingCount: 1 } };
    assert.equal((await mutateWorldBossQueue({ playerName, action: 'join' })).ok, true);
});

test('a delayed event poll cannot restore the old queue or reopen a dismissed fight', async t => {
    const replies: ((r: Response) => void)[] = [];
    t.mock.method(globalThis, 'fetch', () => new Promise<Response>(resolve => replies.push(resolve)));
    const reader = createWorldBossReader();
    const stale = reader.read(playerName);
    const current = reader.read(playerName);
    const response = (queued: boolean) => Response.json({ event: currentEvent,
        serverNow: Date.now(), queue: { queued, waitingCount: queued ? 1 : 0 } });
    replies[1](response(false));
    assert.equal((await current)?.queue?.queued, false);
    replies[0](response(true));
    assert.equal(await stale, null);

    const previous = reader.read(playerName);
    reader.invalidate();
    replies[2](response(true));
    assert.equal(await previous, null);
    const fresh = reader.read(playerName);
    replies[3](response(false));
    assert.equal((await fresh)?.queue?.queued, false);
});

const currentEvent = {
    eventId: "current", hp: 625, hpMax: 1_000, participantCount: 3, nextHopInMs: 20_000,
    endsAt: 1_810_750_000_000, active: true,
};

test("stale event reads and cancelled queue reads cannot rewind the world patrol clock", async t => {
    const now = Date.UTC(2026, 11, 31, 12);
    t.mock.timers.enable({ apis: ["Date"], now });
    const replies: ((r: Response) => void)[] = [];
    t.mock.method(globalThis, "fetch", () => new Promise<Response>(resolve => replies.push(resolve)));
    const reader = createWorldBossReader();
    const older = reader.read(playerName);
    const newer = reader.read(playerName);
    const send = (i: number, serverNow: number, age = "0") =>
        replies[i](Response.json({ ok: true, event: currentEvent, serverNow }, { headers: { age } }));
    send(1, now);
    assert.ok(await newer);
    assert.equal(worldBossServerNow(), now);
    send(0, now - 60_000);
    assert.equal(await older, null);
    assert.equal(worldBossServerNow(), now);

    const dismissed = reader.read(playerName);
    reader.invalidate();
    send(2, now - 30_000);
    assert.equal(await dismissed, null);
    assert.equal(worldBossServerNow(), now);

    const publicPoll = fetchWorldBossEvent();
    const queuePoll = reader.read(playerName);
    send(4, now);
    assert.ok(await queuePoll);
    send(3, now - 15_000);
    assert.ok(await publicPoll);
    assert.equal(worldBossServerNow(), now);

    const cached = fetchWorldBossEvent();
    send(5, now - 3000, "3");
    assert.ok(await cached);
    assert.equal(worldBossServerNow(), now);
});

test("the World Boss screen only receives usable vitals and complete standings", async t => {
    const view = { ok: true, event: currentEvent, serverNow: Date.now() };
    let value: unknown;
    t.mock.method(globalThis, "fetch", () => Response.json(value));
    for (const broken of [
        { ...view, ok: false }, { ...view, event: { eventId: "partial" } },
        { ...view, event: { ...currentEvent, hp: null } }, { ...view, event: { ...currentEvent, hpMax: 0 } },
        { ...view, event: { ...currentEvent, participantCount: undefined } },
        { ...view, queue: { waitingCount: -1 } }, { ...view, queue: { waitingCount: 1, queued: 'false' } },
        { ...view, queue: { waitingCount: 1, match: { status: 'missing' } } },
        { ...view, queue: { waitingCount: 1, queueClosesAt: 'unknown' } },
        { ...view, personal: { hollowShardsHeld: -1 } }, { ...view, personal: { matches: {} } },
        { ...view, personalRank: [] }, { ...view, event: { ...currentEvent, nextHopInMs: 'soon' } },
        { ...view, standings: {} }, { ...view, standings: { individual: [null], clans: [], villages: [] } },
        { ...view, standings: { individual: [], clans: [{ name: "River" }], villages: [] } },
    ]) {
        value = broken;
        assert.equal(await fetchWorldBossEvent(), null, JSON.stringify(broken));
    }
    const row = { rank: 1, name: "River", points: 30, damage: 18, crystalPoints: 10, supportPoints: 2 };
    value = { ...view, standings: { individual: [row], clans: [row], villages: [row] } };
    assert.deepEqual(await fetchWorldBossEvent(), value);
    value = { ...view, event: null };
    assert.deepEqual(await fetchWorldBossEvent(), value);
});

test('public map and signed-in event reads accept the server response and keep personal standings private', async t => {
    await seed('patrol-read', 2);
    t.mock.method(globalThis, 'fetch', async (url: string) => {
        const query = new URL(url, 'http://localhost').searchParams;
        let status = 200;
        let data: unknown;
        const response = {
            setHeader() { return response; },
            status(code: number) { status = code; return response; },
            json(result: unknown) { data = result; return response; },
        };
        await handler({
            method: 'GET', query: Object.fromEntries(query), socket: { remoteAddress: '127.0.0.85' },
            headers: query.has('playerName') ? { 'x-player-name': playerName, 'x-player-token': token(playerName) } : {},
        } as never, response as never);
        return Response.json(data, { status });
    });
    const map = await fetchWorldBossEvent();
    assert.equal(map?.event?.eventId, 'patrol-read');
    assert.equal(map?.personal, undefined);
    assert.equal(map?.character, undefined);
    const event = await createWorldBossReader().read(playerName);
    assert.equal(event?.event?.eventId, 'patrol-read');
    assert.ok(Array.isArray(event?.standings?.individual));
    assert.equal(event?.personal?.hollowShardsHeld, 2);
});

test('a world boss result belongs to the sealed match and event, including a replay without a run id', async t => {
    const binding = { eventId: 'storm-week', matchId: 'party-seven', matchHpAtStart: 15000 };
    const result = { settled: true, runId: 'storm07', eventId: binding.eventId, matchId: binding.matchId, hpRemaining: 5000,
        bankedDamage: 15000, contribution: null, reward: null, rewardSummary: 'Contribution recorded.' };
    let reply: unknown = result;
    t.mock.method(globalThis, 'fetch', () => Response.json(reply));
    const settle = () => settleWorldBossEvent(result.runId, playerName, binding);
    assert.deepEqual(await settle(), result);
    reply = { ...result, runId: undefined };
    assert.equal((await settle()).bankedDamage, 15000);
    for (const patch of [
        { runId: 'storm08' }, { matchId: 'party-eight' }, { eventId: 'desert-week' },
        { eventId: ['storm-week'] }, { matchId: true }, { hpRemaining: -1 },
        { character: { name: 'someoneelse' }, _saveVersion: 12 },
    ]) {
        reply = { ...result, ...patch };
        await assert.rejects(settle(), /confirm/i);
    }
});

test('only the current failed read reports an outage and an empty event is a confirmed answer', async t => {
    const replies: ((r: Response) => void)[] = [];
    t.mock.method(globalThis, 'fetch', () => new Promise<Response>(resolve => replies.push(resolve)));
    const reader = createWorldBossReader();
    let failures = 0;
    const read = () => reader.read(playerName, () => { failures++; });
    const old = read();
    const fresh = read();
    replies[1](Response.json({ ok: true, event: null, serverNow: Date.now() }));
    assert.equal((await fresh)?.event, null);
    replies[0](new Response(null, { status: 503 }));
    assert.equal(await old, null);
    assert.equal(failures, 0);
    const offline = read();
    replies[2](new Response(null, { status: 503 }));
    assert.equal(await offline, null);
    assert.equal(failures, 1);
    const retired = read();
    reader.invalidate();
    replies[3](Response.json({}));
    assert.equal(await retired, null);
    assert.equal(failures, 1);
});

test('raid actions hold the poll, block repeat clicks and retire with their own screen', async t => {
    const reader = createWorldBossReader();
    let submissions = 0;
    let reads = 0;
    t.mock.method(globalThis, 'fetch', () => {
        reads++;
        return Response.json({ event: currentEvent, serverNow: Date.now() });
    });
    let finish!: (receipt: string) => void;
    const click = () => reader.change(() => new Promise<string>(resolve => {
        submissions++;
        finish = resolve;
    }));
    const first = click();
    assert.equal(await click(), null);
    assert.equal(submissions, 1);
    assert.equal(await reader.read(playerName), null);
    assert.equal(reads, 0);
    finish('joined');
    assert.equal(await first, 'joined');
    assert.ok(await reader.read(playerName));
    assert.equal(reads, 1);
    const retired = click();
    const resolveOld = finish;
    reader.invalidate();
    const current = click();
    resolveOld('stale');
    assert.equal(await retired, null);
    assert.equal(await click(), null);
    finish('left');
    assert.equal(await current, 'left');
    await assert.rejects(reader.change(async () => { throw new Error('lost'); }), /lost/);
    assert.ok(await reader.read(playerName));
});

test('a raid request that never gets a response cannot block the next poll or shard retry', async t => {
    const signals = new Set<AbortSignal>();
    let requestId: string | undefined;
    t.mock.method(AbortSignal, 'timeout', (ms: number) => {
        assert.ok(ms > 0 && ms <= 60_000);
        return AbortSignal.abort(new DOMException('Late request', 'TimeoutError'));
    });
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        if (typeof init.body === 'string') {
            const body = JSON.parse(init.body);
            if (body.action === 'depositHollowShards') requestId = body.requestId;
        }
        if (init.signal) signals.add(init.signal);
        init.signal?.throwIfAborted();
        return Response.json({});
    });
    const eventId = 'cold-signal';
    assert.equal(await fetchWorldBossEvent(playerName), null);
    assert.equal((await mutateWorldBossQueue({ playerName, eventId, action: 'join' })).ok, false);
    const deposit = () => depositWorldBossHollowShards({ playerName, eventId, expectedHeld: 1 });
    assert.equal((await deposit()).ok, false);
    const original = requestId;
    assert.ok(original);
    assert.ok(hasPendingShardDeposit(playerName, eventId));
    assert.equal((await deposit()).ok, false);
    assert.equal(requestId, original);
    await assert.rejects(settleWorldBossEvent('late-raid', playerName), /confirm/i);
    assert.equal(signals.size, 5);
});
