import { test } from 'node:test';
import assert from 'node:assert/strict';
import { _makeMemoryKv, jsonValueEqual } from './_storage.js';
import { DURABLE_SETTLEMENT_INDEX, durableSettlementKey, listDurableSettlements } from './_durable-settlement.js';

test('settlement listing includes unindexed records once and ignores missing entries', async () => {
    const kv = _makeMemoryKv();
    assert.deepEqual(await listDurableSettlements({ kv }), []);
    await kv.set(DURABLE_SETTLEMENT_INDEX, ['first', 'gone', 'first']);
    await kv.set(durableSettlementKey('first'), { transactionId: 'first' });
    await kv.set(durableSettlementKey('recovered'), { transactionId: 'recovered' });
    await kv.set(durableSettlementKey('invalid'), { transactionId: 17 });
    const rows = await listDurableSettlements({ kv });
    assert.deepEqual(rows.map(row => row.transactionId).sort(), ['first', 'recovered']);
    assert.deepEqual(await kv.get(DURABLE_SETTLEMENT_INDEX), ['first', 'gone', 'first']);
});

test('saved values compare by nested content, type and array order', () => {
    const original = { items: [{ id: 'a', count: 17 }, null], ready: false };
    assert.equal(jsonValueEqual(original, { ready: false, items: [{ count: 17, id: 'a' }, null] }), true);
    assert.equal(jsonValueEqual(original, { ...original, items: [null, original.items[0]] }), false);
    assert.equal(jsonValueEqual(original, { ...original, items: [{ id: 'a', count: '17' }, null] }), false);
    assert.equal(jsonValueEqual(original, { ...original, ready: 'false' }), false);
});
