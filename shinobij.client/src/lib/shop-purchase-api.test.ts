import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pendingShopQuantity, purchaseShopItem, readShopPurchaseReply } from './shop-purchase-api';

const request = { playerName: 'PurchaseQA', requestId: 'purchase-0001', itemId: 'shinobi-vest', qty: 1 };
const reply = {
    ok: true, replayed: true, purchase: { id: request.itemId, currency: 'ryo', qty: 1, unitCost: 100, totalCost: 100 },
    character: { name: 'purchaseqa', ryo: 40, inventory: [] }, _saveVersion: 8,
};

test('a replay returns the current character even when its receipt describes an older purchase', () => {
    assert.deepEqual(readShopPurchaseReply({ ok: true }, reply, request), reply);
});

test('unconfirmed purchase replies cannot reach the character coordinator', () => {
    for (const raw of [null, { character: reply.character, _saveVersion: 999 },
        { ...reply, _saveVersion: '8' }, { ...reply, character: { ...reply.character, name: 'OtherPlayer' } },
        { ...reply, purchase: { ...reply.purchase, id: 'another-item' } }]) {
        assert.equal(readShopPurchaseReply({ ok: true }, raw, request), null);
    }
});

test('only a validated error is a confirmed refusal', () => {
    assert.deepEqual(readShopPurchaseReply({ ok: false }, { error: 'hold-cap' }, request), { error: 'hold-cap' });
    for (const raw of [null, [], { error: 4 }, reply]) assert.equal(readShopPurchaseReply({ ok: false }, raw, request), null);
});

test('lost and incomplete replies retain the exact shop ticket until confirmed', async t => {
    const ids: string[] = [];
    const line = { playerName: request.playerName, itemId: request.itemId };
    const send = () => purchaseShopItem({ ...line, qty: 3 });
    t.mock.method(globalThis, 'fetch', async (_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        ids.push(body.requestId);
        assert.equal(body.qty, 3);
        if (ids.length === 1) throw new TypeError('Disconnected');
        if (ids.length === 2) return Response.json({ error: 'Throttled' }, { status: 429 });
        if (ids.length === 3) return new Response('{"ok":true,');
        if (ids.length === 4) return Response.json({ ...reply, character: { ...reply.character, name: 'SomeoneElse' } });
        return Response.json(reply);
    });
    await assert.rejects(send(), /Disconnected/);
    assert.equal(pendingShopQuantity(line.playerName, line.itemId, false), 3);
    assert.equal(pendingShopQuantity('SomeoneElse', line.itemId, false), null);
    assert.equal(pendingShopQuantity(line.playerName, line.itemId, true), null);
    assert.equal(pendingShopQuantity(line.playerName, 'another-item', false), null);
    await assert.rejects(purchaseShopItem({ ...line, qty: 1 }), /original quantity/i);
    assert.equal((await send()).response.status, 429);
    assert.equal((await send()).result, null);
    assert.equal((await send()).result, null);
    assert.deepEqual((await send()).result, reply);
    assert.equal(new Set(ids).size, 1);
    assert.equal(pendingShopQuantity(line.playerName, line.itemId, false), null);
    await send();
    assert.notEqual(ids[5], ids[0]);
});

test('the Lowbank order keeps its single-seal payload and retires on a confirmed refusal', async t => {
    const line = { playerName: 'SealTest', itemId: 'beast-seal-worn', merchant: 'lowbank' as const };
    const ids: string[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        assert.deepEqual(body, { ...line, requestId: body.requestId });
        ids.push(body.requestId);
        if (ids.length === 1) return Response.json({}, { status: 408 });
        return Response.json({ error: 'hold-cap' }, { status: 409 });
    });
    await purchaseShopItem(line);
    assert.equal(pendingShopQuantity(line.playerName, line.itemId, true), 1);
    assert.equal((await purchaseShopItem(line)).result?.error, 'hold-cap');
    assert.equal(pendingShopQuantity(line.playerName, line.itemId, true), null);
    await purchaseShopItem(line);
    assert.equal(ids[0], ids[1]);
    assert.notEqual(ids[1], ids[2]);
});

test('an existing explicit shop request id is sent unchanged', async t => {
    t.mock.method(globalThis, 'fetch', async (_url: string | URL | Request, init?: RequestInit) => {
        assert.deepEqual(JSON.parse(String(init?.body)), request);
        return Response.json(reply);
    });
    assert.deepEqual((await purchaseShopItem(request)).result, reply);
});
