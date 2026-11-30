import assert from 'node:assert/strict';
import { test } from 'node:test';
process.env.NODE_ENV = 'test'; process.env.SHINOBIX_QA_MEMORY_KV = '1'; process.env.SHINOBIX_QA_PIN_RESOURCE_NODES = '1';

import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { onlineStore } from '../_realtime/online-store.js';
import { resourceNode } from '../../shared/resource-nodes.js';
import * as nodes from './_shared-resource-nodes.js';

const NODE = 'resource-17', SECTOR = resourceNode(NODE)!.sector;
const key = nodes.sharedResourceNodeKey(NODE);

/** Count kv.mget calls for this sector's view. */
function countReads() {
    const original = kv.mget.bind(kv); let reads = 0;
    (kv as { mget: typeof kv.mget }).mget = ((...keys: string[]) => { if (keys.includes(key)) reads++; return original(...keys); }) as typeof kv.mget;
    return { get reads() { return reads; }, restore() { (kv as { mget: typeof kv.mget }).mget = original; } };
}

test('a sector\'s players share one row read a second', async (t) => {
    nodes.resetSharedResourceRowCacheForTests();
    t.mock.timers.enable({ apis: ['Date'], now: 1_900_000_000_000 });
    const counter = countReads(); t.after(() => counter.restore());
    for (let i = 0; i < 5; i++) await nodes.sharedResourceViews(SECTOR, Date.now());
    assert.equal(counter.reads, 1, 'five polls inside a second read the rows once');
    t.mock.timers.tick(1_000);
    await nodes.sharedResourceViews(SECTOR, Date.now());
    assert.equal(counter.reads, 2, 'the next second reads again');
});

test('a write through the module is visible on the very next view', async (t) => {
    nodes.resetSharedResourceRowCacheForTests();
    t.mock.timers.enable({ apis: ['Date'], now: 1_900_000_100_000 });
    await kv.set(key, { generation: 0, attempts: 0, refillAt: 0, reservations: {} });
    assert.equal((await nodes.sharedResourceViews(SECTOR, Date.now()))[NODE].remaining, 3);
    // Seat a gatherer on the approach tile and reserve through the module.
    const node = resourceNode(NODE)!;
    onlineStore.upsert({ name: 'cachegatherer', sector: SECTOR, tile: node.approach, character: { level: 100 } });
    const player = onlineStore.get('cachegatherer')!;
    const seal = { id: 'cache-seal', expiresAt: Date.now() + 60_000, movementSequence: player.movementSeq ?? 0, authorityEpoch: player.resourceEpoch ?? 0 };
    const refused = await withKvLock(key, () => nodes.reserveSharedResourceNode(NODE, 'cachegatherer', 'cache-tx', seal as never, Date.now()), { failClosed: true });
    assert.equal(refused, null);
    const after = (await nodes.sharedResourceViews(SECTOR, Date.now()))[NODE];
    assert.equal(after.remaining, 2, 'the cached rows were cleared by the write');
    assert.equal(after.gatherer, 'cachegatherer');
    // Claim liveness is not cached: the gatherer being pulled into a fight clears it at once.
    onlineStore.setInBattle('cachegatherer', true);
    assert.equal((await nodes.sharedResourceViews(SECTOR, Date.now()))[NODE].gatherer, undefined,
        'served from the same cached rows, yet the claim is re-checked against the live player');
});
