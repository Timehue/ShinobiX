import assert from 'node:assert/strict';
import test from 'node:test';
import { sectorBuilding } from '../../shared/sector-buildings.js';
import { HARVEST_BLOOM_MS, HARVEST_NODES, resourceNodeOffer } from '../../shared/resource-nodes.js';
import { buildingResourceLead } from './_building-resource-guide.js';
import type { KvLike } from '../_storage.js';

const now = Date.UTC(2026, 11, 2, 15);
const open: Pick<KvLike, 'mget'> = { mget: async (...keys) => keys.map(() => null) };

test('Ume identifies a currently blooming meadow, skips exhausted stock and refreshes at the next bloom', async () => {
    const shelter = sectorBuilding('flower-pickers-shelter')!;
    const lead = await buildingResourceLead(open, shelter, now);
    assert.ok(lead);
    const patch = HARVEST_NODES.find(node => node.sector === lead.target.sector && node.approach === lead.target.tile)!;
    assert.equal(resourceNodeOffer(patch, now).dormant, undefined);
    assert.equal(lead.target.label, resourceNodeOffer(patch, now).name);
    const empty = {mget: async (...keys: string[]) => keys.map(() => ({attempts:3, refillAt:now + HARVEST_BLOOM_MS}))} as Pick<KvLike, 'mget'>;
    assert.equal(await buildingResourceLead(empty, shelter, now), null);
    const nextTime = now + HARVEST_BLOOM_MS;
    const next = await buildingResourceLead(empty, shelter, nextTime);
    assert.ok(next);
    assert.ok(next.validUntil > lead.validUntil);
    const current = HARVEST_NODES.find(node => node.sector === next.target.sector && node.approach === next.target.tile)!;
    assert.equal(resourceNodeOffer(current, nextTime).dormant, undefined);
    assert.equal(resourceNodeOffer(current, nextTime).name, next.target.label);
});

test('Rin looks up a selected gatherable row from a workshop recipe, including incidental bark', async () => {
    const yard = sectorBuilding('esplanade-work-yard')!;
    const herbs = await buildingResourceLead(open, yard, now, 'consum-cleansing-incense', 0);
    assert.equal(herbs?.material, 'Field Herb');
    const bark = await buildingResourceLead(open, yard, now, 'consum-cleansing-incense', 1);
    assert.equal(bark?.incidental, true);
    assert.equal(await buildingResourceLead(open, yard, now, 'village-supply-bundle', 0), null);
    assert.equal(await buildingResourceLead(open, sectorBuilding('stronghold-2')!, now), null);
});
