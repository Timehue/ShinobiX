import test from 'node:test';
import { tacticsPreset } from '../../../shared/pet-tactics-roster';
import assert from 'node:assert/strict';
import { pendingPetCare, requestPetEvolution, requestPetProgress } from './pet-progress-request';
import { evolutionLineFor } from '../data/pet-evolutions';

type Body = Record<string, unknown>;
const player = 'ForestRoad';
const id = 'ember';
const treat = { itemId: 'pet-treat' };
function reply(body: Body) {
    const pet = { id, nickname: body.nickname, level: 50 };
    return {
        ok: true, action: body.forAction ?? body.action, character: { name: player, pets: [pet] },
        pet, _saveVersion: 6, requestId: body.requestId, replayed: body.action === 'check-receipt',
    };
}
function serve(respond: (body: Body) => Response | Promise<Response>) {
    const calls: Body[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
        assert.equal(url, '/api/pet/progress');
        const body = JSON.parse(String(init?.body)) as Body;
        calls.push(body);
        return respond(body);
    };
    return { calls, restore: () => { globalThis.fetch = original; } };
}

test('a missing nickname reply can only be checked for the same player, pet and name', async () => {
    const rename = { nickname: 'Sunbeam' };
    const server = serve(body => {
        if (body.action !== 'check-receipt') throw new Error('Connection interrupted');
        const result = reply(body);
        result.pet.nickname = 'Later';
        return Response.json(result);
    });
    try {
        await assert.rejects(requestPetProgress(player, id, 'nickname', rename), /unconfirmed/);
        const [order] = pendingPetCare(player.toUpperCase(), id);
        assert.deepEqual(order, { action: 'nickname', value: 'Sunbeam', requestId: server.calls[0].requestId });
        assert.deepEqual(pendingPetCare('Other', id), []);
        assert.deepEqual(pendingPetCare(player, 'other'), []);
        await assert.rejects(requestPetProgress(player, id, 'release'), /receipt/);
        await assert.rejects(requestPetProgress(player, id, 'nickname', rename), /receipt/);
        await assert.rejects(requestPetProgress(player, id, 'feed', treat), /receipt/);
        await assert.rejects(requestPetProgress(player, id, 'nickname', { nickname: 'Renamed' }, order.requestId), /receipt/);
        await assert.rejects(requestPetProgress('Other', id, 'nickname', rename, order.requestId), /receipt/);
        await assert.rejects(requestPetProgress(player, 'other', 'nickname', rename, order.requestId), /receipt/);
        const result = await requestPetProgress(player, id, 'nickname', rename, order.requestId);
        assert.equal(result.pet?.nickname, 'Later');
        assert.equal(server.calls.length, 2);
        assert.deepEqual(server.calls[1], { ...server.calls[0], action: 'check-receipt', forAction: 'nickname' });
        assert.deepEqual(pendingPetCare(player, id), []);
        await assert.rejects(requestPetProgress(player, id, 'nickname', rename, order.requestId), /receipt/);
        assert.equal(server.calls.length, 2);
    } finally { server.restore(); }
});

test('a damaged success, missing confirmation or delayed server cannot turn a check into a second meal', async () => {
    const mismatches: Body[] = [
        { ok: false }, { action: 'pet' }, { pet: { id: 'unrelated' } }, { character: { name: player, pets: [] } },
        { character: { name: 'Another', pets: [{ id }] } }, { requestId: 'different' }, { replayed: undefined },
        { replayed: false }, { _saveVersion: 0 }, { _saveVersion: 1.5 }, { missionsCompleted: {} },
    ];
    let send = (body: Body) => Response.json({ ...reply(body), requestId: 'wrong' });
    const server = serve(body => send(body));
    try {
        await assert.rejects(requestPetProgress(player, id, 'feed', treat), /unconfirmed/);
        const [order] = pendingPetCare(player, id);
        const check = () => requestPetProgress(player, id, 'feed', treat, order.requestId);
        for (const patch of mismatches) {
            send = body => Response.json({ ...reply(body), ...patch });
            await assert.rejects(check(), /unconfirmed/);
        }
        for (const status of [401, 429, 503]) {
            send = () => Response.json({ error: 'Unavailable' }, { status });
            await assert.rejects(check(), /Unavailable/);
        }
        send = () => new Response('incomplete', { status: 409 });
        await assert.rejects(check(), /unconfirmed/);
        send = body => Response.json(reply(body));
        assert.equal((await check()).replayed, true);
        assert.equal(new Set(server.calls.map(body => body.requestId)).size, 1);
        assert.ok(server.calls.slice(1).every(body => body.action === 'check-receipt' && body.forAction === 'feed'));
        assert.deepEqual(pendingPetCare(player, id), []);
        await requestPetProgress(player, id, 'feed', treat);
        assert.notEqual(server.calls.at(-1)?.requestId, order.requestId);
    } finally { server.restore(); }
});

test('happiness care has a separate receipt and definitive refusals allow another order', async () => {
    const server = serve(body => Response.json({ error: 'No recent receipt found.' }, { status: body.action === 'check-receipt' ? 409 : 503 }));
    try {
        await assert.rejects(requestPetProgress(player, id, 'care-feed', { itemId: 'golden-apple' }), /Invalid/);
        await assert.rejects(requestPetProgress(player, id, 'feed', { itemId: 'toString' }), /Invalid/);
        await assert.rejects(requestPetProgress(player, id, 'nickname', { nickname: ' ' }), /Invalid/);
        assert.equal(server.calls.length, 0);
        await assert.rejects(requestPetProgress(player, id, 'care-feed', treat), /receipt/);
        const [order] = pendingPetCare(player, id);
        assert.equal(order.action, 'care-feed');
        await assert.rejects(requestPetProgress(player, id, 'feed', treat, order.requestId), /no longer pending/);
        await assert.rejects(requestPetProgress(player, id, 'care-feed', treat, order.requestId), /No recent/);
        assert.deepEqual(pendingPetCare(player, id), []);
        assert.equal(server.calls.length, 2);
    } finally { server.restore(); }
});

test('role selection and release require the resulting roster even though their pet field is null', async () => {
    let changed = false;
    const server = serve(body => Response.json({ ...reply(body), pet: null, character: {
        name: player, pets: changed && body.action === 'release' ? [] : [{ id }],
        activePetId: changed && body.action !== 'release' ? id : 'other', activePetId2v2: changed ? undefined : id,
    } }));
    try {
        for (const action of ['set-active', 'set-partner', 'release']) {
            const send = () => requestPetProgress(player, id, action, { assign: false });
            changed = false;
            await assert.rejects(send(), /unconfirmed/);
            changed = true;
            assert.equal((await send()).pet, null);
        }
        assert.ok(server.calls.every(body => !body.requestId && !body.forAction));
    } finally { server.restore(); }
});

test('receipt IDs survive a browser without randomUUID', async t => {
    const own = Object.getOwnPropertyDescriptor(crypto, 'randomUUID');
    Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: undefined });
    t.after(() => {
        if (own) Object.defineProperty(crypto, 'randomUUID', own);
        else Reflect.deleteProperty(crypto, 'randomUUID');
    });
    const server = serve(body => Response.json(reply(body)));
    try {
        await requestPetProgress(player, id, 'feed', treat);
        assert.match(String(server.calls[0].requestId), /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
    } finally { server.restore(); }
});

test('a training notice needs a readable name and XP award', async () => {
    let notice: unknown;
    const server = serve(body => Response.json({ ...reply(body), missionsCompleted: [notice] }));
    try {
        for (notice of [null, {}, { name: '', xpReward: 1 }, { name: 'Bond', xpReward: -1 }]) {
            await assert.rejects(requestPetProgress(player, id, 'pet'), /unconfirmed/);
        }
        notice = { id: 'walk', name: 'First Walk', xpReward: 30 };
        const data = await requestPetProgress(player, id, 'pet');
        assert.deepEqual(data.missionsCompleted, [notice]);
    } finally { server.restore(); }
});

test('training needs the requested timer or a confirmed settlement at the level cap', async () => {
    const plan = { focus: 'bond', durationMs: 900_000 };
    const session = { type: 'bond', endsAt: 1_000_000, durationMs: plan.durationMs, sealedXp: 42 };
    let state: Body = {};
    let settledTraining: string | null = null;
    const server = serve(body => {
        const pet = { id, level: 50, maxLevel: 100, ...state };
        return Response.json({ ...reply(body), pet, character: { name: player, pets: [pet] }, settledTraining });
    });
    const start = (extra = {}) => requestPetProgress(player, id, 'start-training', { ...plan, ...extra });
    const collect = () => requestPetProgress(player, id, 'complete-training');
    try {
        await assert.rejects(start(), /unconfirmed/);
        await assert.rejects(collect(), /unconfirmed/);
        for (const patch of [{ endsAt: null }, { sealedXp: 0 }, { durationMs: 123 }, { type: 'other' }, { prodigy: true }]) {
            state = { training: { ...session, ...patch } };
            await assert.rejects(start(), /unconfirmed/);
        }
        state = { training: session };
        await assert.rejects(start({ prodigy: true }), /unconfirmed/);
        assert.equal((await start()).pet?.training?.sealedXp, 42);
        state = { training: { ...session, prodigy: true, sealedXp: 84 } };
        assert.equal((await start({ prodigy: true })).pet?.training?.sealedXp, 84);
        settledTraining = 'strength';
        await assert.rejects(collect(), /unconfirmed/);
        state = {};
        assert.equal((await collect()).settledTraining, 'strength');
        await assert.rejects(start(), /unconfirmed/);
        state = { level: 100 };
        assert.equal((await start()).pet?.level, 100);
    } finally { server.restore(); }
});

test('a companion loadout receipt must confirm the submitted techniques and their order for this pet', async () => {
    const preset = tacticsPreset('starter-water');
    const expected = { ...preset, ownedPetId: id };
    let confirmed: unknown = expected;
    const server = serve(body => {
        const result = reply(body);
        // A later update may already be reflected in the character snapshot.
        return Response.json({ ...result, pet: { id, rankedBuild: confirmed } });
    });
    try {
        await requestPetProgress(player, id, 'ranked-build', { build: expected });
        await requestPetProgress(player, id, 'ranked-build', { build: preset });
        for (const bad of [undefined, preset, { ...expected, ownedPetId: 'unrelated' },
            { ...expected, moveIds: [...expected.moveIds].reverse() },
            { ...expected, moveIds: expected.moveIds.slice(1) }]) {
            confirmed = bad;
            await assert.rejects(requestPetProgress(player, id, 'ranked-build', { build: expected }), /unconfirmed/);
        }
        confirmed = expected;
        await assert.rejects(requestPetProgress(player, id, 'ranked-build', { build: { ...expected, ownedPetId: 'other' } }), /unconfirmed/);
    } finally { server.restore(); }
});

test('evolution uses the committed pet and inventory for a fresh or recovered stage', async t => {
    const id = 'starter-fire';
    const next = evolutionLineFor(id)!.stages[1];
    const pet = { id, rarity: 'rare', evolutionStage: 1, name: next.name };
    const character = { name: 'Pine', pets: [pet], inventory: [next.requiredItem, 'evo-stone-ascension'] };
    const receipt = { ok: true, character, pet, _saveVersion: 9, stage: 1 };
    let payload: unknown = receipt;
    const requests: RequestInit[] = [];
    t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
        assert.equal(path, '/api/pet/evolve');
        requests.push(init);
        if (payload instanceof Error) throw payload;
        return Response.json(payload);
    });
    const evolve = () => requestPetEvolution('pine', id, next);
    for (const patch of [
        { character: undefined }, { character: { ...character, name: 'Cedar' } },
        { character: { ...character, inventory: undefined } }, { character: { ...character, pets: [] } },
        { character: { ...character, pets: [{ ...pet, evolutionStage: 2 }] } },
        { pet: { ...pet, id: 'starter-water' } }, { pet: { ...pet, rarity: 'standard' } },
        { pet: { ...pet, evolutionStage: 0 } }, { stage: 2 }, { _saveVersion: 0 }, { _saveVersion: '9' },
        { ok: false }, { error: 'Interrupted.' }, { replayed: 'false' },
    ]) {
        payload = { ...receipt, ...patch };
        await assert.rejects(evolve, /unconfirmed/);
    }
    payload = new TypeError('Failed to fetch');
    await assert.rejects(evolve, /Evolution unconfirmed.*Refresh/);
    payload = receipt;
    const first = await evolve();
    assert.deepEqual(first.character, character);
    assert.deepEqual(first.pet, pet);
    payload = { ...receipt, replayed: true };
    assert.deepEqual(await evolve(), { ...first, replayed: true });
    for (const request of requests) {
        assert.ok(request.signal instanceof AbortSignal);
        assert.deepEqual(JSON.parse(String(request.body)), { playerName: 'pine', petId: id, targetStage: 1 });
    }
});

test('equipment needs the changed slot on both the returned pet and the saved roster', async () => {
    const itemId = 'pve-hunters-bond-harness';
    let save: Body = {};
    let reported: Body = {};
    const server = serve(body => Response.json({ ...reply(body),
        pet: { id, loadout: reported }, character: { name: player, pets: [{ id, loadout: save }] } }));
    const equip = (item?: string) => requestPetProgress(player, id, 'equip', { slot: 'pve', itemId: item });
    try {
        await assert.rejects(equip(itemId), /unconfirmed/);
        reported = { pve: itemId, pveDurability: 20 };
        await assert.rejects(equip(itemId), /unconfirmed/);
        save = { ...reported, pveDurability: 3 };
        await assert.rejects(equip(itemId), /unconfirmed/);
        save = reported;
        await equip(itemId);
        await assert.rejects(equip(), /unconfirmed/);
        save = reported = {};
        await equip();
        save = reported = { pve: itemId, pveDurability: 1 };
        await equip(itemId);
        save = reported = { pve: itemId, pveDurability: -1 };
        await assert.rejects(equip(itemId), /unconfirmed/);
    } finally { server.restore(); }
});
