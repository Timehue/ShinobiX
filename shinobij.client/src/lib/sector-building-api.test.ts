import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { BuildingAction } from '../../../shared/sector-building-types';
import { requestBuildings } from './sector-building-api';

const action: BuildingAction = { action: 'craft', requestId: 'order-for-the-workshop', buildingId: 'stronghold-3', recipeId: 'tea' };
const receipt = {
    id: 'order-one', requestId: action.requestId, action: action.action, buildingId: action.buildingId,
    message: 'Craft complete.', at: 10, reward: { ryo: 0, boneCharms: 0, fateShards: 0 },
};
const view = { sector: 3, buildings: [], progress: { receipts: [receipt] }, saveVersion: 8, serverNow: Date.now() };
const confirmed = { ok: true, character: { name: 'River' }, _saveVersion: 8, receipt, view };

test('a counter retry can receive a newer save and the original receipt after the player walks away', async t => {
    const response = { ...confirmed, replayed: true, _saveVersion: 11, view: { ...view, sector: 4, saveVersion: 11 } };
    t.mock.method(globalThis, 'fetch', async () => Response.json(response));
    assert.deepEqual(await requestBuildings('river', 3, undefined, action), response);
});

test('an unrelated or incomplete counter receipt cannot clear the original request', async t => {
    let body: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(body));
    for (const invalid of [
        { receipt: { ...receipt, message: '   ' } }, { receipt: { ...receipt, buildingName: {} } },
        { character: { name: 'Dawn' } }, { _saveVersion: 0 }, { _saveVersion: 7.2 },
        { receipt: { ...receipt, buildingId: 'stronghold-4' } }, { receipt: { ...receipt, requestId: 'wrong' } },
        { receipt: { ...receipt, action: 'begin' } }, { receipt: { ...receipt, reward: {} } },
        { receipt: { ...receipt, reward: { ...receipt.reward, ryo: -1 } } }, { receipt: { ...receipt, message: {} } },
        { view: { ...view, buildings: [null] } }, { view: { ...view, saveVersion: 6 } }, { replayed: 'false' },
    ]) {
        body = { ...confirmed, ...invalid };
        const result = await requestBuildings('River', 3, undefined, action);
        assert.equal(result.ok, false, JSON.stringify(invalid));
        assert.equal(result.retryable, true);
        assert.equal(result.character, undefined);
    }
});

test('a busy counter retains a request until a definitive answer', async t => {
    let status = 503;
    t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'Unavailable' }, { status }));
    for (status of [408, 429, 503, 400, 403, 409]) {
        const result = await requestBuildings('River', 3, undefined, action);
        assert.equal(result.ok, false);
        assert.equal(result.retryable, [408, 429, 503].includes(status), String(status));
    }
});

test('reads reject another sector or a broken board before rendering its controls', async t => {
    let body: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true, view: body }));
    for (body of [{ ...view, sector: 4 }, { ...view, buildings: [{}] }, { ...view, saveVersion: -1 }, null]) {
        const result = await requestBuildings('River', 3);
        assert.equal(result.ok, false);
    }
    body = view;
    assert.equal((await requestBuildings('River', 3)).ok, true);
});
