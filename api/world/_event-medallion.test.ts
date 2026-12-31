import assert from 'node:assert/strict';
import { it } from 'node:test';
import { ITEM_CATALOG } from '../pvp/_item-catalog.js';
import { MEDALLION_CHANCE, medallionWeapon } from '../../shared/model-medallions.js';
import { heldUnits } from '../../shared/stacked-materials.js';
import { eventMedallion, withMedallion } from './_event-medallion.js';

it('adds a medallion at the shared chance, and rolls the same for the same player and event', () => {
    for (const source of ['world', 'weekly'] as const) {
        let hits = 0;
        for (let index = 0; index < 4_000; index += 1) {
            const items = eventMedallion(source, `event-${index}`, 'ann');
            assert.deepEqual(eventMedallion(source, `event-${index}`, 'ann'), items);
            if (!items.length) continue;
            hits += 1;
            assert.ok(medallionWeapon(items[0].itemId));
            assert.equal(ITEM_CATALOG[items[0].itemId]?.name, items[0].name);
        }
        assert.ok(Math.abs(hits / 4_000 - MEDALLION_CHANCE[source]) < 0.03, `${source}: ${hits} of 4000`);
    }
});

it('credits the medallion to the pack', () => {
    const item = { itemId: 'sword-medallion', name: 'Sword Medallion', count: 1 };
    const once = withMedallion({ inventory: [], itemStacks: [] }, [item]);
    assert.equal(heldUnits(once, item.itemId), 1);
    assert.equal(heldUnits(withMedallion(once, [item]), item.itemId), 2);
    assert.equal(withMedallion(once, []), once);
});
