import assert from 'node:assert/strict';
import { before, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'isolated-gameplay-journey-test-session';

type Json = Record<string, unknown>;
type Handler = (request: never, response: never) => unknown;
let kv: typeof import('./_storage.js').kv;
let token: typeof import('./_auth.js').issuePlayerToken;
before(async () => {
    ({ kv } = await import('./_storage.js'));
    ({ issuePlayerToken: token } = await import('./_auth.js'));
});

async function seed(name: string, fields: Json = {}) {
    await kv.set(`save:${name}`, { _saveVersion: 1, character: {
        name, level: 60, village: 'Cinderhold', hp: 100, maxHp: 100, inventory: [], ...fields,
    } });
}

async function request(endpoint: Handler | { default: Handler }, name: string, data: Json = {}, method = 'POST', expected = 200) {
    const out = { status: 200, body: {} as Json };
    const res = {
        setHeader: () => res,
        status(code: number) { out.status = code; return res; },
        json(payload: Json) { out.body = payload; return res; },
        end: () => res,
    };
    const handler = typeof endpoint === 'function' ? endpoint : endpoint.default;
    await handler({
        method, query: method === 'GET' ? data : {}, body: { playerName: name, ...data },
        headers: { 'x-player-token': token(name) }, socket: { remoteAddress: '203.0.113.79' },
    } as never, res as never);
    assert.equal(out.status, expected, JSON.stringify(out.body));
    return out.body;
}

test('clan escorts end on cancellation, loss of membership, or a change of profession', async () => {
    const offer = (await import('./clan/pet-escort/offer.js')).default;
    const cancel = (await import('./clan/pet-escort/cancel.js')).default;
    const list = (await import('./clan/pet-escort/list.js')).default;
    const { clanRecordKey } = await import('./_utils.js');
    const name = 'escortqa';
    const clan = 'Quartz Lake';
    const roster = clanRecordKey(clan);
    const join = async () => {
        await seed(name, { profession: 'petTamer', clan });
        await kv.set(roster, { members: [{ name: 'EscortQA' }] });
    };
    const active = async () => (await request(list, name, { clanName: clan }, 'GET')).escorters;
    await join();
    assert.equal((await request(offer, name)).expiresInSeconds, 3600);
    assert.deepEqual(await active(), [name]);
    await request(cancel, name);
    await request(cancel, name);
    assert.deepEqual(await active(), []);

    await request(offer, name);
    await seed(name, { profession: 'healer', clan });
    assert.deepEqual(await active(), [], 'changing profession ends escort duty');
    await request(offer, name, {}, 'POST', 403);
    await join();
    assert.deepEqual(await active(), [], 'returning to the profession requires a fresh offer');
    await request(offer, name);
    await kv.set(roster, { members: [] });
    assert.deepEqual(await active(), [], 'a stale clan name on the save cannot outlive removal from the roster');
    await request(offer, name, {}, 'POST', 403);
});

test('Spire and Hollow Gate boards show the best run, honor the requested limit, and reset together', async (t) => {
    const spire = (await import('./towers/spire-leaderboard.js')).default;
    const depths = (await import('./hollow-gate/depth-board.js')).default;
    const { upsertSpireBoard } = await import('./towers/_tower-store.js');
    const { upsertHollowGateDepthBoard } = await import('./hollow-gate/_depth-board.js');
    const { weekKey, weekEndsAt } = await import('./missions/_weekly-board.js');
    const now = Date.UTC(2026, 11, 26, 15);
    t.mock.timers.enable({ apis: ['Date'], now });
    const week = weekKey(now);
    for (const [name, best] of [['Aki', 7], ['Mira', 12], ['Mira', 2]] as const) {
        const entry = { name, slug: name.toLowerCase(), at: now, level: 60, village: 'Cinderhold' };
        await upsertSpireBoard({ ...entry, tier: best }, week);
        await upsertHollowGateDepthBoard({ ...entry, floor: best }, week);
    }
    for (const [handler, field] of [[spire, 'tier'], [depths, 'floor']] as const) {
        const board = await request(handler, 'boardqa', { top: '1' }, 'GET');
        assert.equal(board.total, 2);
        assert.equal(board.weekKey, week);
        assert.equal(board.weekEndsAt, weekEndsAt(now));
        assert.deepEqual(board.leaderboard, [{ name: 'Mira', [field]: 12, level: 60, rank: 1, village: 'Cinderhold' }]);
    }
    t.mock.timers.setTime(weekEndsAt(now) + 1);
    for (const handler of [spire, depths]) {
        const fresh = await request(handler, 'boardqa', {}, 'GET');
        assert.notEqual(fresh.weekKey, week);
        assert.deepEqual(fresh.leaderboard, []);
    }
    const retired = (await import('./hollow-gate/locked-door.js')).default;
    await request(retired, 'boardqa', {}, 'POST', 410);
});

test('road events enforce progress and persist just one lane decision even after retries', async () => {
    const complete = (await import('./story/road-event.js')).default;
    const name = 'roadsqa';
    const choice = { action: 'complete', eventId: 'story-road-seat-of-scars', trait: 'rd100-set-the-ceiling' };
    await seed(name, { level: 99, storyProgress: 9 });
    assert.equal((await request(complete, name, choice)).reason, 'level');
    await seed(name, { level: 100, storyProgress: 8 });
    assert.equal((await request(complete, name, choice)).reason, 'progress');
    await seed(name, { level: 100, storyProgress: 9 });
    await request(complete, name, { ...choice, trait: 'unlisted' }, 'POST', 400);
    assert.equal((await request(complete, name, choice)).lane, 'neutral');
    assert.equal((await request(complete, name, { ...choice, trait: 'rd100-stood-at-dusk' })).reason, 'conflict');
    const retry = await request(complete, name, choice);
    assert.equal(retry.replayed, true);
    assert.deepEqual(retry.lanes, { good: 0, neutral: 1, bad: 0 });
});

test('the Chronicle opens at the scribe level, grants the starter cards once and then replays read-only', async () => {
    const claim = (await import('./card-clash/claim-starter.js')).default;
    const { STARTER_CARDS_MIN_LEVEL } = await import('./card-clash/_starter-cards.js');
    const name = 'scribeqa';
    await seed(name, { level: STARTER_CARDS_MIN_LEVEL - 1 });
    await request(claim, name, {}, 'POST', 409);
    await seed(name, { level: STARTER_CARDS_MIN_LEVEL });
    const first = await request(claim, name);
    assert.ok(Array.isArray(first.starterGranted) && first.starterGranted.length > 0);
    assert.equal((first.character as Json).starterCardsClaimed, true);
    const retry = await request(claim, name);
    assert.equal(retry.replayed, true);
    assert.deepEqual(retry.granted, []);
    assert.equal(retry._saveVersion, first._saveVersion);
});

test('guard duty settles the elapsed shift once and village effects expire at their own deadlines', async (t) => {
    const queue = (await import('./village-guard/queue.js')).default;
    const dequeue = (await import('./village-guard/dequeue.js')).default;
    const effects = (await import('./village/war-debuff.js')).default;
    const { guardRowKey, guardDutyLedgerKey } = await import('./village-guard/_duty.js');
    const now = Date.UTC(2026, 11, 26, 14);
    t.mock.timers.enable({ apis: ['Date'], now });
    const name = 'guardqa';
    const village = 'Cinderhold';
    await seed(name, { village });
    await request(queue, name, { name, village });
    assert.ok(await kv.get(guardRowKey(name)));
    t.mock.timers.setTime(now + 30_000);
    await request(dequeue, name, { name });
    await request(dequeue, name, { name });
    assert.equal(await kv.get(guardRowKey(name)), null);
    const ledger = await kv.get<Json>(guardDutyLedgerKey(name, '2026-12-26'));
    assert.equal(ledger?.servedMs, 30_000);

    await kv.set('game:village-state:cinderhold', { warLossDebuffUntil: now, warWinBuffUntil: now + 30_000, worldBossAshfallUntil: now + 60_000 });
    const live = await request(effects, name, { village }, 'GET');
    assert.deepEqual(live, { warLossDebuffUntil: 0, warWinBuffUntil: 0, worldBossAshfallUntil: now + 60_000 });
    t.mock.timers.setTime(now + 60_000);
    assert.equal((await request(effects, name, { village }, 'GET')).worldBossAshfallUntil, 0);
});

test('Legacy eligibility is opt-in and evaluation alone never awards a Legacy', async () => {
    const { default: evaluate, eligibilityKey } = await import('./legacy/evaluate.js');
    const name = 'legacyqa';
    const flag = process.env.ENABLE_LEGACY;
    await seed(name);
    const original = await kv.get(`save:${name}`);
    try {
        process.env.ENABLE_LEGACY = '0';
        await request(evaluate, name, {}, 'POST', 404);
        process.env.ENABLE_LEGACY = '1';
        const result = await request(evaluate, name);
        const saved = await kv.get<Json>(eligibilityKey(name));
        assert.ok(Array.isArray(saved?.entries));
        assert.equal(result.eligibleCount, saved.entries.filter(entry => entry.eligible).length);
        assert.deepEqual(await kv.get(`save:${name}`), original);
    } finally {
        if (flag === undefined) delete process.env.ENABLE_LEGACY;
        else process.env.ENABLE_LEGACY = flag;
    }
});

test('retrying a confirmed pet stage never spends the stone for the next stage', async (t) => {
    const evolve = (await import('./pet/evolve.js')).default;
    const name = 'evolveqa';
    const petId = 'starter-fire';
    const first = { petId, targetStage: 1 };
    const second = { petId, targetStage: 2 };
    const now = Date.now();
    t.mock.timers.enable({ apis: ['Date'], now });
    await seed(name, {
        pets: [{ id: petId, name: 'Ember Pup', element: 'Fire', rarity: 'standard', level: 100, hp: 100, attack: 10, defense: 10, speed: 10 }],
        inventory: ['evo-stone-awakening', 'evo-stone-ascension'],
    });
    const evolved = await request(evolve, name, first);
    assert.equal(evolved.stage, 1);
    const committed = await kv.get<Json>(`save:${name}`);
    assert.deepEqual((committed?.character as Json).inventory, ['evo-stone-ascension']);
    assert.deepEqual(evolved.character, committed?.character);
    assert.deepEqual((evolved.character as Json).pets, [evolved.pet]);

    // The first response was lost. A reconnect retries after the burst limit.
    t.mock.timers.setTime(now + 5_000);
    const retry = await request(evolve, name, first);
    assert.equal(retry.stage, 1);
    assert.equal(retry.replayed, true);
    assert.equal(retry._saveVersion, evolved._saveVersion);
    assert.deepEqual(retry.character, committed?.character);
    assert.deepEqual(await kv.get(`save:${name}`), committed);

    t.mock.timers.setTime(now + 10_000);
    const promoted = await request(evolve, name, second);
    assert.equal(promoted.stage, 2);
    const final = await kv.get<Json>(`save:${name}`);
    assert.deepEqual((final?.character as Json).inventory, []);
    assert.deepEqual(promoted.character, final?.character);
    t.mock.timers.setTime(now + 15_000);
    await request(evolve, name, first, 'POST', 409);
    assert.deepEqual(await kv.get(`save:${name}`), final);
});

test('evolution requires the next valid stage before spending a stone', async (t) => {
    const evolve = (await import('./pet/evolve.js')).default;
    const name = 'stoneqa';
    const petId = 'starter-fire';
    const now = Date.now();
    t.mock.timers.enable({ apis: ['Date'], now });
    await seed(name, {
        pets: [{ id: petId, rarity: 'standard', level: 100 }],
        inventory: ['evo-stone-awakening', 'evo-stone-ascension'],
    });
    const original = await kv.get(`save:${name}`);
    await request(evolve, name, { petId, targetStage: 0 }, 'POST', 400);
    t.mock.timers.setTime(now + 5_000);
    await request(evolve, name, { petId, targetStage: 2 }, 'POST', 409);
    assert.deepEqual(await kv.get(`save:${name}`), original);
});
