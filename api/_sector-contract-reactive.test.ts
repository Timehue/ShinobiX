import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
process.env.NODE_ENV = 'test'; process.env.SHINOBIX_QA_MEMORY_KV = '1';

import { kv } from './_storage.js';
import { computeReactiveContracts, reactiveContractsFor, reactiveContractsKey, __resetReactiveContractsForTests } from './_sector-contract-reactive.js';
import { PLAYABLE_WILD_SECTOR_IDS } from '../shared/sector-geo.js';
import { sectorExits } from '../shared/sector-links.js';
import { utcDayOf } from '../shared/sector-contracts.js';
import { SECTOR_POOL_CAPS, sectorPoolKey } from './world/_sector-pool.js';

const NOW = Date.UTC(2026, 10, 29, 12);
beforeEach(async () => {
    __resetReactiveContractsForTests();
    for (const key of await kv.keys('*')) await kv.del(key);
});

test('a sector gathered out yesterday hands its slot to its quietest playable neighbour', async () => {
    const spent = PLAYABLE_WILD_SECTOR_IDS.find((s) => sectorExits(s).some((e) => PLAYABLE_WILD_SECTOR_IDS.includes(e.destinationSector)))!;
    await kv.set(sectorPoolKey(spent, NOW - 86_400_000), { explores: SECTOR_POOL_CAPS.explores, chests: 0 });
    const picked = await computeReactiveContracts(NOW);
    assert.equal(picked.length, 1);
    assert.equal(picked[0].reason, 'spent-ground');
    assert.notEqual(picked[0].sector, spent, 'never the spent ground itself');
    assert.ok(sectorExits(spent).some((e) => e.destinationSector === picked[0].sector), 'a neighbour of it');
});

test('a quiet world posts no reacting sectors', async () => {
    assert.deepEqual(await computeReactiveContracts(NOW), []);
});

test('the list is sealed for the day: a later change in the world does not move today\'s board', async () => {
    const first = await reactiveContractsFor(NOW);
    assert.deepEqual(first, []);
    assert.deepEqual(await kv.get(reactiveContractsKey(utcDayOf(NOW))), [], 'the first reader stored the day');
    // Yesterday's ground is now recorded as spent, but today is already sealed.
    const spent = PLAYABLE_WILD_SECTOR_IDS[0];
    await kv.set(sectorPoolKey(spent, NOW - 86_400_000), { explores: SECTOR_POOL_CAPS.explores, chests: 0 });
    __resetReactiveContractsForTests(); // even a fresh process reads the stored seal
    assert.deepEqual(await reactiveContractsFor(NOW + 60_000), []);
});

test('a stored seal is read back through the same cleaning as anything else', async () => {
    const sector = PLAYABLE_WILD_SECTOR_IDS[3];
    await kv.set(reactiveContractsKey(utcDayOf(NOW)), [{ sector, reason: 'war' }, { sector: -1, reason: 'war' }]);
    assert.deepEqual(await reactiveContractsFor(NOW), [{ sector, reason: 'war' }]);
});
