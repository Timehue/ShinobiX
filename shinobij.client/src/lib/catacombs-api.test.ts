import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CatacombsError, buyCatacombsShop, fetchCatacombsShop, fetchCatacombsParty, fetchCatacombsRun, leaveCatacombsRun, pendingCatacombsOrder, postCatacombsParty } from './catacombs-api';

test('an incomplete party does not replace the lobby and the next request can recover', async (t) => {
    const emptyLobby = {
        party: null, invitations: [],
        entry: { slug: 'cedar', minLevel: 50, level: 72, eligible: true, clan: '', runsToday: 0, runsPerDay: 2, activeRunId: null },
    };
    let reply: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    for (reply of [{}, { ...emptyLobby, invitations: null }, { ...emptyLobby, party: { members: [] } }]) {
        const incomplete = (err: unknown) => err instanceof CatacombsError && err.code === 'incomplete-party';
        await assert.rejects(fetchCatacombsParty('Cedar'), incomplete);
        await assert.rejects(postCatacombsParty('Cedar', 'create'), incomplete);
    }
    reply = emptyLobby;
    assert.deepEqual(await fetchCatacombsParty('Cedar'), emptyLobby);
    assert.deepEqual(await postCatacombsParty('Cedar', 'leave'), emptyLobby);
});

test('a damaged shelf cannot take down the shop, and the next read can recover', async t => {
    const shelf = { id: 'shuriken', name: 'Shuriken', description: 'Five Shuriken.', cost: 20, bought: 1, remaining: 9,
        reward: { kind: 'items', itemId: 'thrown-shuriken', count: 5 }, limit: { kind: 'weekly', count: 10 } };
    let reply: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    for (reply of [{}, { items: [], shards: -1 }, ...[null, { ...shelf, reward: null }, { ...shelf, limit: {} },
        { ...shelf, cost: '20' }, { ...shelf, description: {} }, { ...shelf, remaining: -1 },
        { ...shelf, reward: { kind: 'cardPack', pack: {} } }].map(row => ({ shards: 80, items: [row] }))]) {
        await assert.rejects(fetchCatacombsShop('Cedar'), /incomplete/);
    }
    reply = { shards: 80, items: [shelf] };
    assert.deepEqual(await fetchCatacombsShop('Cedar'), reply);
});

test('a damaged shop reply, a rate limit and a lost connection retain the purchase until its actual receipt', async t => {
    const ids: string[] = [], order = { itemId: 'shuriken' };
    const receipt = { ok: true, replayed: false, item: { id: order.itemId, reward: { kind: 'items' } }, bought: 1, remaining: 9, shards: 80,
        character: { name: 'Cedar', hollowShards: 80 }, _saveVersion: 2,
        reveal: { kind: 'items', itemId: 'thrown-shuriken', count: 5 } };
    let reply: unknown = null;
    t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        ids.push(JSON.parse(String(init.body)).requestId);
        if (reply instanceof Error) throw reply;
        if (reply instanceof Response) return reply;
        return Response.json(reply);
    });
    for (reply of [new Error('offline'), {}, { ...receipt, character: { name: 'Vale', hollowShards: 80 } },
        { ...receipt, shards: 90 }, { ...receipt, _saveVersion: 0 }, { ...receipt, item: { id: 'titan-bone' } },
        { ...receipt, reveal: { kind: 'cardPack' } }, { ...receipt, remaining: null },
        { ...receipt, reveal: { kind: 'namedRoll', item: null } }, { ...receipt, replayed: 'false' },
        Response.json({ error: 'Busy.' }, { status: 429 }), new Response('<html>')]) {
        await assert.rejects(buyCatacombsShop('Cedar', order));
    }
    const openedRetry = pendingCatacombsOrder('Cedar', order.itemId);
    assert.ok(openedRetry);
    reply = { ...receipt, replayed: true };
    assert.equal((await buyCatacombsShop('Cedar', order)).shards, 80);
    assert.equal(pendingCatacombsOrder('Cedar', order.itemId), null);
    // A second shop already showed the confirmation before the reply reached the first.
    await buyCatacombsShop('Cedar', order, openedRetry);
    assert.equal(new Set(ids).size, 1);
    assert.ok(ids[0]);
    reply = Response.json({ error: 'Out of stock.' }, { status: 409 });
    await assert.rejects(buyCatacombsShop('Cedar', order), /Out of stock/);
    assert.notEqual(ids.at(-1), ids[0]);
    reply = receipt;
    await buyCatacombsShop('Cedar', order);
    assert.notEqual(ids.at(-1), ids.at(-2));
});

test('a partial run read or an unconfirmed leave cannot dismiss the current Catacombs visit', async t => {
    let reply: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
    for (reply of [null, {}, { run: {} }, { run: { status: 'active' } }, { ok: false }]) {
        await assert.rejects(fetchCatacombsRun('Cedar', 'run-1'));
        await assert.rejects(leaveCatacombsRun('Cedar', 'run-1'));
    }
    reply = { run: null };
    assert.deepEqual(await fetchCatacombsRun('Cedar', 'run-1'), reply);
    reply = { ok: true, run: null };
    assert.equal((await leaveCatacombsRun('Cedar', 'run-1')).ok, true);
});
