import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { COOK_RECIPES } from '../shared/cooking-recipes.js';

const player = 'cedarpantry';
const key = 'save:' + player;
const recipe = COOK_RECIPES.find(row => row.id === 'field-rations')!;
let kv: typeof import('../api/_storage.js').kv;
let serve: typeof import('../api/player/cafeteria.js').default;
let tokenFor: typeof import('../api/_auth.js').issuePlayerToken;

before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.SHINOBIX_QA_MEMORY_KV = '1';
    process.env.SESSION_SECRET = 'noodle-den-retry-test-session-only';
    delete process.env.DISABLE_VILLAGE_STORES;
    ({ kv } = await import('../api/_storage.js'));
    ({ issuePlayerToken: tokenFor } = await import('../api/_auth.js'));
    serve = (await import('../api/player/cafeteria.js')).default;
});

beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    await kv.set(key, { _saveVersion: 1, character: {
        name: player, level: 5, hp: 10, maxHp: 100, chakra: 10, maxChakra: 100, stamina: 10, maxStamina: 100,
        ryo: 50, itemStacks: [
            { itemId: 'hunt-beast-meat', count: 1 },
            { itemId: 'gather-field-herb', count: recipe.herbs },
            { itemId: 'gather-heartwood-bark', count: recipe.fuel },
        ],
    } });
});

async function post(body: Record<string, unknown>) {
    let status = 200;
    let data: Record<string, unknown> = {};
    const res = {
        setHeader: () => res, end: () => res,
        status: (code: number) => { status = code; return res; },
        json: (value: Record<string, unknown>) => { data = value; return res; },
    };
    await serve({ method: 'POST', headers: { 'x-player-name': player, 'x-player-token': tokenFor(player) },
        socket: { remoteAddress: '127.0.0.1' }, body: { playerName: player, ...body } } as never, res as never);
    return { status, data };
}

for (const action of ['order', 'cook'] as const) {
    test(action + ' survives losing a committed receipt and applies the purchase once', async t => {
        // Separate the meal from passive recovery on a later receipt read.
        let now = Date.now();
        t.mock.method(Date, 'now', () => now);
        const { buyCafeteriaMeal, cookRations } = await import('../shinobij.client/src/lib/cafeteria.js');
        const send = () => action === 'order' ? buyCafeteriaMeal(player, 'small-ramen') : cookRations(player, recipe.id);
        const sent: string[] = [];
        t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
            const body = JSON.parse(String(init.body));
            sent.push(body.requestId);
            const result = await post(body);
            return Response.json(sent.length === 1 ? { ok: true } : result.data, { status: result.status });
        });
        assert.equal((await send()).ok, false, 'an incomplete response is not a confirmation');
        const paid = await kv.get(key);
        const retry = await send();
        assert.ok(retry.ok);
        assert.ok(sent[0]);
        assert.deepEqual(sent, [sent[0], sent[0]]);
        assert.equal(retry._saveVersion, 2);
        assert.equal(retry.character?.ryo, action === 'order' ? 30 : 20);
        if (action === 'order') assert.equal(retry.character?.hp, 35);
        else assert.deepEqual(retry.character?.itemStacks, [{ itemId: 'ration-pack', count: recipe.rations }]);
        assert.deepEqual(await kv.get(key), paid);
        if (action === 'order') {
            now += 4_000;
            const delayed = await post({ mealId: 'small-ramen', requestId: sent[0] });
            assert.equal(delayed.status, 200);
            assert.equal(delayed.data.replayed, true);
            assert.equal(delayed.data._saveVersion, 2);
            const current = delayed.data.character as { hp: number; ryo: number };
            assert.equal(current.hp, 39, '35 after lunch and four ticks of recovery');
            assert.equal(current.ryo, 30);
            assert.deepEqual(await kv.get(key), paid);
        }
    });
}

test('meal identity cannot buy a second meal or switch to another purchase', async () => {
    const requestId = 'cedar-pantry-order-01';
    const body = { mealId: 'small-ramen', requestId };
    assert.equal((await post(body)).status, 200);
    const settled = await kv.get(key);
    assert.equal((await post(body)).status, 200);
    assert.equal((await post({ mealId: 'feast', requestId })).status, 409);
    assert.equal((await post({ recipeId: recipe.id, requestId })).status, 409);
    assert.deepEqual(await kv.get(key), settled);
    assert.equal((await post({ mealId: 'small-ramen', requestId: 'cedar-pantry-order-02' })).data._saveVersion, 3);
});

test('bad identifiers decline the purchase, while an older client can still order', async () => {
    const initial = await kv.get(key);
    assert.equal((await post({ recipeId: recipe.id, requestId: 'bad' })).status, 400);
    assert.equal((await post({ mealId: 'small-ramen', requestId: 'bad' })).status, 400);
    assert.deepEqual(await kv.get(key), initial);
    assert.equal((await post({ mealId: 'small-ramen' })).status, 200);
});

test('matches the displayed gains at the flat minimum, percentage range and pool cap', async () => {
    const { CAFETERIA_MEALS, mealRecovery } = await import('../shinobij.client/src/lib/cafeteria.js');
    const { applyCafeteriaMeal, cafeteriaMeal } = await import('../api/player/_cafeteria.js');
    for (const choice of CAFETERIA_MEALS) {
        const meal = cafeteriaMeal(choice.id);
        assert.deepEqual(choice, meal);
        for (const max of [30, 100, 255, 1111, 10_000]) for (const before of [0, 1, max - 20, max]) {
            const player = { hp: before, chakra: before, stamina: before, maxHp: max, maxChakra: max, maxStamina: max, ryo: choice.cost };
            const applied = applyCafeteriaMeal(player, meal!);
            assert.ok(applied.ok);
            const preview = mealRecovery(player, choice);
            for (const pool of ['hp', 'chakra', 'stamina'] as const) {
                assert.equal(preview[pool], Number(applied.character[pool]) - before);
            }
        }
    }
});
