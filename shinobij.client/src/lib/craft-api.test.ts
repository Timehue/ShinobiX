import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { forgeElementalCoreServer, forgeHollowGateKeyServer, hasPendingGateForge } from './hollow-gate-forge-api';
import { buildSchematicServer, pendingSchematicOrder, forgeServer, pendingSupplyOrders, hasPendingForgeCraft, hasPendingNamedForgeRoll, rollNamedForgeServer } from './craft-api';

test('a five-treat retry preserves the exact batch and material selection', async () => {
    const original = globalThis.fetch;
    const bodies: Array<Record<string, unknown>> = [];
    const materials = [{ 'gather-heartwood-bark': 20 }, { 'gather-medicinal-herb': 10 }];
    globalThis.fetch = async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        if (bodies.length === 1) throw new TypeError('Lost batch acknowledgement');
        return new Response(JSON.stringify({ character: { name: 'treatbatchclient', ryo: 1000 }, _saveVersion: 2, replayed: true }));
    };
    try {
        await forgeServer('treatbatchclient', 'supply', 'pet-treat', 5, materials);
        const result = await forgeServer('treatbatchclient', 'supply', 'pet-treat', 5, materials);
        assert.deepEqual(bodies[0], bodies[1]);
        assert.equal(bodies[0].quantity, 5);
        assert.deepEqual(bodies[0].materials, materials);
        assert.equal(result.character?.ryo, 1000);
    } finally { globalThis.fetch = original; }
});
import { canPayNamedForge } from '../../../shared/named-forge-economy';
import { namedForgeShortfall } from '../../../shared/named-forge-materials';

const originalFetch = globalThis.fetch;
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
beforeEach(() => {
    const entries = new Map<string, string>();
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
        getItem: (key: string) => entries.get(key) ?? null,
        setItem: (key: string, value: string) => { entries.set(key, value); },
        removeItem: (key: string) => { entries.delete(key); },
    } });
});
afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalStorage) Object.defineProperty(globalThis, 'sessionStorage', originalStorage);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
});

test('exact-material crafts reuse their request identity after lost or malformed replies and release it after success', async () => {
    const original = globalThis.fetch;
    const sent: Array<{ requestId: string; materials: unknown; quantity: number }> = [];
    const materials = [{ 'gather-iron-sand': 2 }, { 'gather-heartwood-bark': 1 }, { 'gather-binding-fiber': 1 }];
    globalThis.fetch = async (_input, init) => {
        sent.push(JSON.parse(String(init?.body)));
        if (sent.length === 1) throw new TypeError('Response lost after settlement');
        if (sent.length === 2) return new Response('invalid json', { status: 200 });
        return new Response(JSON.stringify({ character: { name: 'exactretry' }, _saveVersion: 2 }), { status: 200 });
    };
    try {
        assert.equal(hasPendingForgeCraft('exactretry', 'supply', 'thrown-shuriken', 1, materials), false);
        for (let attempt = 0; attempt < 4; attempt++) {
            await forgeServer('exactretry', 'supply', 'thrown-shuriken', 1, materials);
            assert.equal(hasPendingForgeCraft('exactretry', 'supply', 'thrown-shuriken', 1, materials), attempt < 2);
            assert.equal(hasPendingForgeCraft('another-player', 'supply', 'thrown-shuriken', 1, materials), false);
            assert.equal(hasPendingForgeCraft('exactretry', 'supply', 'thrown-shuriken', 2, materials), false);
        }
        assert.equal(sent[0].requestId, sent[1].requestId);
        assert.equal(sent[1].requestId, sent[2].requestId);
        assert.notEqual(sent[2].requestId, sent[3].requestId, 'a later deliberate craft gets a fresh receipt');
        for (const body of sent) { assert.deepEqual(body.materials, materials); assert.equal(body.quantity, 1); }
    } finally { globalThis.fetch = original; }
});

test('an unconfirmed named roll can replay with depleted shards and materials and keeps the same request ID', async () => {
    const player = 'named-retry-wallet';
    const options = { name: 'Kept Blade', flavorText: 'The original roll.' };
    const sent: Array<{ requestId: string; kind: string; slot?: string }> = [];
    const depleted = { fateShards: 0 };
    assert.equal(canPayNamedForge(depleted), false);
    assert.ok(namedForgeShortfall('weapon', () => 0));
    assert.equal(hasPendingNamedForgeRoll(player, 'weapon'), false, 'inspection must not create a fresh intent');
    assert.equal(hasPendingNamedForgeRoll(player, 'weapon'), false);
    globalThis.fetch = async (_input, init) => {
        sent.push(JSON.parse(String(init?.body)));
        if (sent.length === 1) throw new TypeError('Paid roll response was lost');
        if (sent.length === 2) return new Response(JSON.stringify({ error: 'Retry this forge with the same roll.' }), { status: 503 });
        if (sent.length === 3) return new Response('malformed success', { status: 200 });
        return new Response(JSON.stringify({ character: { name: player, ...depleted }, _saveVersion: 2, replayed: true, item: null }), { status: 200 });
    };
    for (let attempt = 0; attempt < 3; attempt++) {
        await rollNamedForgeServer(player, 'weapon', options);
        assert.equal(hasPendingNamedForgeRoll(player, 'weapon'), true, 'retry must reach the existing receipt despite the refreshed wallet');
        assert.equal(hasPendingNamedForgeRoll(player, 'armor', 'body'), false);
        assert.equal(hasPendingNamedForgeRoll('another-player', 'weapon'), false);
    }
    const replay = await rollNamedForgeServer(player, 'weapon', options);
    assert.equal(replay.replayed, true);
    assert.equal(new Set(sent.map((body) => body.requestId)).size, 1);
    assert.match(sent[0].requestId, /^[a-f0-9]{32}$/i);
    assert.equal(hasPendingNamedForgeRoll(player, 'weapon'), false, 'confirmed payment releases the retry exemption');
    await rollNamedForgeServer(player, 'weapon', options);
    assert.notEqual(sent[4].requestId, sent[0].requestId, 'a subsequent intentional roll gets a new ID');
});

test('a retained named-roll intent is restricted to its armor slot and survives a tab reload', async () => {
    const player = 'named-reload-slot';
    const requestId = '12345678-1234-4234-8234-123456789abc';
    // A previous tab attempt persisted this ID; no new roll has been sent here.
    sessionStorage.setItem(`shinobix.economy-intent:named-roll:${JSON.stringify([player, 'armor', 'body'])}`, requestId);
    assert.equal(hasPendingNamedForgeRoll(player, 'armor', 'body'), true);
    assert.equal(hasPendingNamedForgeRoll(player, 'armor', 'hand'), false);
    assert.equal(hasPendingNamedForgeRoll(player, 'armor'), false);
    assert.equal(hasPendingNamedForgeRoll(player, 'weapon'), false);
    let sent: { requestId: string; slot: string } | undefined;
    globalThis.fetch = async (_input, init) => {
        sent = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({ character: { name: player, fateShards: 0 }, _saveVersion: 3, replayed: true }), { status: 200 });
    };
    await rollNamedForgeServer(player, 'armor', { slot: 'body', name: 'Kept Vestige', flavorText: '' });
    assert.deepEqual(sent && { requestId: sent.requestId, slot: sent.slot }, { requestId: requestId.replace(/-/g, ''), slot: 'body' });
    assert.equal(hasPendingNamedForgeRoll(player, 'armor', 'body'), false);
});

test('terminal named-roll refusals remove the exemption while authentication and malformed successes retain it', async () => {
    const player = 'named-refusal';
    const replies = [new Response('{}', { status: 401 }), new Response('{}', { status: 200 }),
        new Response(JSON.stringify({ error: 'Not enough Fate Shards.' }), { status: 409 })];
    const sent: string[] = [];
    globalThis.fetch = async (_input, init) => {
        sent.push(JSON.parse(String(init?.body)).requestId);
        return replies.shift()!;
    };
    for (let attempt = 0; attempt < 3; attempt++) {
        await rollNamedForgeServer(player, 'armor', { slot: 'feet', name: 'Original', flavorText: '' });
        assert.equal(hasPendingNamedForgeRoll(player, 'armor', 'feet'), attempt < 2);
    }
    assert.equal(new Set(sent).size, 1);
});

test('both named forge buttons and handlers share a scoped retry gate before fresh affordability checks', () => {
    const source = readFileSync('shinobij.client/src/screens/CentralHub.tsx', 'utf8');
    const start = source.indexOf('function namedRollBlocker(');
    const gate = source.slice(start, source.indexOf('\n    }', start));
    assert.ok(gate.indexOf('if (namedForgeLocked)') < gate.indexOf('hasPendingNamedForgeRoll('), 'the level gate still applies to a retry');
    assert.match(gate, /hasPendingNamedForgeRoll\(character\.name, kind, kind === "armor" \? namedArmorSlot : undefined\)/);
    assert.ok(gate.indexOf('hasPendingNamedForgeRoll(') < gate.indexOf('if (!namedForgePaymentReady)'), 'only a retained request bypasses the fresh shard gate');
    assert.ok(gate.indexOf('hasPendingNamedForgeRoll(') < gate.indexOf('namedForgeShortfall('), 'retained requests bypass the fresh material gate too');
    for (const kind of ['weapon', 'armor']) {
        assert.ok(source.includes(`const blocker = namedRollBlocker("${kind}")`));
        assert.ok(source.includes(`disabled={!!namedRollBlocker("${kind}") || namedForgeBusy || namedForgeAnimation !== null}`));
    }
});

test('a lost fragment-only relic confirmation reuses the same id until a versioned response', async () => {
    const requests: string[] = [];
    globalThis.fetch = async (_url, init) => {
        requests.push(JSON.parse(String(init?.body)).requestId);
        if (requests.length === 1) throw new TypeError('Lost acknowledgment');
        return Response.json({ character: { name: 'retryrelic' }, _saveVersion: 2 });
    };
    for (let i = 0; i < 3; i++) await forgeServer('retryrelic', 'relic', 'dungeon-legendary-relic', 1);
    assert.equal(requests[1], requests[0]);
    assert.notEqual(requests[2], requests[0]);
});

test('a key or core retry belongs to the same player, payment and confirmed save', async () => {
    const player = 'keycraft';
    const ids: string[] = [];
    const other = { character: { name: 'different' }, _saveVersion: 3 };
    const success = { character: { name: player, fateShards: 0 }, _saveVersion: 3 };
    for (const source of ['dungeonKeys', 'fateShards', 'hollowShards', 'elementalCore'] as const) {
        const core = source === 'elementalCore';
        const submit = () => core ? forgeElementalCoreServer(player) : forgeHollowGateKeyServer(player, source);
        const sent: Array<{ requestId: string; source?: string; url: string }> = [];
        const answers = [new Response('outage', { status: 503 }), new Response('...'), Response.json(other),
            Response.json({ ...success, _saveVersion: 0 }), Response.json({ ...success, replayed: true }),
            Response.json({ error: 'No ingredients' }, { status: 409 })];
        globalThis.fetch = async (input, init) => {
            sent.push({ url: String(input), ...JSON.parse(String(init?.body)) });
            return answers.shift()!;
        };
        for (let i = 0; i < 4; i++) {
            assert.ok((await submit()).error);
            assert.equal(hasPendingGateForge(player, source), true);
            assert.equal(hasPendingGateForge('different', source), false);
            assert.equal(hasPendingGateForge(player, core ? 'fateShards' : 'elementalCore'), false);
        }
        assert.equal((await submit()).replayed, true);
        assert.equal(hasPendingGateForge(player, source), false);
        assert.equal((await submit()).error, 'No ingredients');
        assert.equal(hasPendingGateForge(player, source), false);
        assert.deepEqual(sent.slice(0, 5), Array(5).fill(sent[0]));
        assert.notEqual(sent[5].requestId, sent[0].requestId);
        assert.equal(sent[0].source, core ? undefined : source);
        assert.equal(sent[0].url, core ? '/api/weapon/forge-elemental-core' : '/api/hollow-gate/forge-key');
        ids.push(sent[0].requestId);
    }
    assert.equal(new Set(ids).size, ids.length);
});

for (const kind of ['weapon', 'armor', 'schematic'] as const) {
    test(kind + ' forge keeps the order when a receipt belongs to someone else or has no valid save', async () => {
        const player = 'Blacksmith';
        const submit = kind === 'schematic'
            ? () => buildSchematicServer(player, 'target', { slot: 'body', stat: 'speed' })
            : () => rollNamedForgeServer(player, kind, { slot: kind === 'armor' ? 'body' : undefined, name: 'Ember', flavorText: '' });
        const good = { character: { name: player.toLowerCase() }, _saveVersion: 8, replayed: true, item: null };
        const answers = [Response.json({ ...good, character: { name: 'other' } }), Response.json({ ...good, _saveVersion: 0 }),
            Response.json({}), Response.json(good, { status: 503 }), Response.json(good), Response.json({ error: 'Out of ore.' }, { status: 409 })];
        const sent: string[] = [];
        globalThis.fetch = async (_, init) => {
            sent.push(JSON.parse(String(init?.body)).requestId);
            return answers.shift()!;
        };
        for (let i = 0; i < 4; i++) {
            const refused = await submit();
            assert.ok(refused.error);
            assert.equal(refused.character, undefined);
        }
        assert.equal((await submit()).replayed, true);
        assert.equal((await submit()).error, 'Out of ore.');
        assert.ok(sent[0]);
        assert.deepEqual(sent.slice(0, 5), Array(5).fill(sent[0]));
        assert.notEqual(sent[5], sent[0]);
    });
}

test('a stale schematic retry cannot become a fresh purchase', async () => {
    const player = 'SchematicBuyer';
    const options = { stat: 'taijutsuOffense' };
    const id = 'schematic-legendary-weapon-absorb';
    const attempts: string[] = [];
    globalThis.fetch = async (_, init) => {
        attempts.push(JSON.parse(String(init?.body)).requestId);
        return attempts.length === 1 ? new Response('{') : Response.json({
            character: { name: player, inventory: ['absorb-blade'] }, _saveVersion: 5,
            item: { id: 'absorb-blade', name: 'Absorb Blade', slot: 'hand' },
        });
    };
    const build = (retryId?: string) => buildSchematicServer(player, id, options, retryId);
    assert.ok((await build()).error);
    const pending = pendingSchematicOrder(player, id, options);
    assert.ok(pending);
    assert.equal(pendingSchematicOrder(player, id, {}), undefined);
    assert.equal(pendingSchematicOrder('Other', id, options), undefined);
    assert.ok((await buildSchematicServer(player, id, {}, pending)).error);
    assert.equal((await build(pending))._saveVersion, 5);
    assert.ok((await build(pending)).error);
    assert.deepEqual(attempts, [pending.replace(/-/g, ''), pending.replace(/-/g, '')]);
});

test('supply orders recover only this player’s original batch and cannot turn into fresh purchases', async () => {
    const player = 'relaykeeper';
    const materials = [{ 'hunt-beast-meat': 30 }, { 'gather-field-herb': 15 }];
    const calls: Array<Record<string, unknown>> = [];
    globalThis.fetch = async (_url, init) => {
        calls.push(JSON.parse(String(init?.body)));
        if (calls.length === 1) throw new TypeError('Missing confirmation');
        return Response.json({ character: { name: player, ryo: 0 }, _saveVersion: 9, replayed: true });
    };
    await forgeServer(player, 'supply', 'pet-treat', 5, materials);
    const requestId = String(calls[0].requestId);
    assert.deepEqual(pendingSupplyOrders('relaykeeper2'), []);
    const order = { recipeId: 'pet-treat', quantity: 5, materials, requestId };
    assert.deepEqual(pendingSupplyOrders(player), [order]);
    const retry = () => forgeServer(player, 'supply', 'pet-treat', 5, materials, requestId);
    for (const wrong of [
        forgeServer(player, 'supply', 'pet-treat', 1, materials, requestId),
        forgeServer(player, 'supply', 'pet-treat', 5, [], requestId),
        forgeServer('other', 'supply', 'pet-treat', 5, materials, requestId),
        forgeServer(player, 'supply', 'pet-treat', 5, materials, ''),
    ]) assert.match((await wrong).error ?? '', /no longer pending/);
    assert.equal((await retry()).replayed, true);
    assert.deepEqual(calls[1], calls[0]);
    assert.deepEqual(pendingSupplyOrders(player), []);
    assert.match((await retry()).error ?? '', /no longer pending/);
    assert.equal(calls.length, 2);
});

test('after reload only intact, known and correctly measured supply recipes are offered', () => {
    const player = 'boardkeeper';
    const recipeId = 'pet-treat';
    const materials = [{ 'hunt-beast-meat': 6 }, { 'gather-field-herb': 3 }];
    const requestId = '2468abcd-2468-4246-8246-abcdef123456';
    const keys = [
        [player, 'supply', recipeId, 1, materials],
        [player, 'supply', recipeId, 0, materials],
        [player, 'supply', recipeId, 5, materials],
        [player, 'supply', recipeId, 1, materials, 'extra'],
        [player, 'supply', 'missing', 1, materials],
        [player, 'supply', '__proto__', 1, materials],
        [player, 'supply', recipeId, 1, [{ 'fake': 6 }, materials[1]]],
        [player, 'armor', recipeId, 1, materials],
        [player + '2', 'supply', recipeId, 1, materials],
    ].map(parts => 'shinobix.economy-intent:craft-forge:' + JSON.stringify(parts));
    keys.unshift(keys[0].slice(0, -1));
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
        length: keys.length, key: (index: number) => keys[index],
        getItem: (key: string) => keys.includes(key) ? requestId : null,
    } });
    assert.deepEqual(pendingSupplyOrders(player), [{ recipeId, quantity: 1, materials, requestId }]);
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get() { throw Error('storage disabled'); } });
    assert.deepEqual(pendingSupplyOrders(player), [{ recipeId, quantity: 1, materials, requestId }]);
});

for (const kind of ['weapon', 'armor', 'schematic'] as const) {
    test(kind + ' retains the paid receipt until the item and its inventory entry agree', async () => {
        const player = 'Wavesmith';
        const item = { id: 'forge-blue', name: 'Blue Current', slot: kind === 'armor' ? 'body' : 'hand' };
        const submit = kind === 'schematic'
            ? () => buildSchematicServer(player, 'forge-recipe', {})
            : () => rollNamedForgeServer(player, kind, { slot: item.slot, name: item.name, flavorText: '' });
        const paid = { character: { name: player, inventory: [item.id] }, _saveVersion: 12, replayed: false };
        const replies = [paid, { ...paid, item: null }, { ...paid, item: {} }, { ...paid, item: { ...item, id: 'other' } },
            { ...paid, item, ok: false }, { ...paid, item }, { ...paid, item: null, replayed: true }];
        const ids: string[] = [];
        globalThis.fetch = async (_, init) => {
            ids.push(JSON.parse(String(init?.body)).requestId);
            return Response.json(replies.shift());
        };
        for (let i = 0; i < 5; i++) assert.ok((await submit()).error);
        assert.equal((await submit()).item?.id, item.id);
        assert.equal(new Set(ids).size, 1);
        assert.equal((await submit()).replayed, true);
        assert.notEqual(ids.at(-1), ids[0]);
    });
}

test('an unanswered forge request has a deadline, keeps its id and can recover the original order', async t => {
    const player = 'Wavekeeper';
    const orders: string[] = [];
    const waits: number[] = [];
    t.mock.method(AbortSignal, 'timeout', (ms: number) => {
        waits.push(ms);
        return AbortSignal.abort(new DOMException('Reply took too long', 'TimeoutError'));
    });
    const submit = [
        () => forgeServer(player, 'relic', 'relic', 1),
        () => forgeHollowGateKeyServer(player, 'fateShards'),
        () => forgeElementalCoreServer(player),
        () => rollNamedForgeServer(player, 'weapon', { name: 'Wave', flavorText: '' }),
        () => buildSchematicServer(player, 'foam', {}),
    ];
    globalThis.fetch = async (_, init) => {
        orders.push(JSON.parse(String(init?.body)).requestId);
        if (orders.length % 2) {
            init?.signal?.throwIfAborted();
            return Response.json({ error: 'No deadline.' }, { status: 409 });
        }
        return Response.json({ character: { name: player }, _saveVersion: 4, replayed: true, item: null });
    };
    for (const send of submit) {
        assert.ok((await send()).error);
        assert.equal((await send())._saveVersion, 4);
        assert.equal(orders.at(-1), orders.at(-2));
    }
    assert.equal(waits.length, submit.length * 2);
    assert.ok(waits.every(ms => ms > 0 && ms <= 60_000));
});
