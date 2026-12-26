import assert from 'node:assert/strict';
import test from 'node:test';
import { medallionDrop, spendMedallion } from './_model-medallions.js';
import { MEDALLION_CHANCE, MODEL_MEDALLIONS, MODEL_WEAPONS, medallionName } from '../shared/model-medallions.js';
import { heldUnits } from '../shared/stacked-materials.js';
import { preserveMedallions } from './save/_sanitize-inventory.js';

test('each source awards at most one repeatable bonus, shared evenly between weapons', () => {
    const rolls = 12_000;
    assert.deepEqual(MEDALLION_CHANCE, {dungeon:0.10, weekly:0.20, world:0.20});
    for (const source of ['dungeon', 'weekly', 'world'] as const) {
        const counts = new Map<string, number>();
        for (let i = 0; i < rolls; ++i) {
            const seed = 'reward-test-' + i;
            const id = medallionDrop(source, seed);
            if (i < 50) assert.equal(medallionDrop(source, seed), id);
            if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
        }
        assert.equal(counts.size, MODEL_WEAPONS.length);
        const expected = MEDALLION_CHANCE[source] / MODEL_WEAPONS.length;
        for (const {id, name} of Object.values(MODEL_MEDALLIONS)) {
            assert.equal(medallionName(id), name + ' Medallion');
            assert.ok(Math.abs((counts.get(id) ?? 0) / rolls - expected) < .012, source + ' ' + id);
        }
    }
});

test('a stale backpack can neither lose a new drop nor resurrect a spent medallion', () => {
    const dropped = {inventory:['herb','sword-medallion'],itemStacks:[{itemId:'axe-medallion',count:2}]};
    const stale = {inventory:['herb','spear-medallion']};
    preserveMedallions(stale, dropped);
    assert.deepEqual(stale, dropped);
    const spent = spendMedallion(dropped, 'sword')!;
    assert.equal(spendMedallion(spent, 'sword'), undefined);
    assert.equal(heldUnits(dropped, 'sword-medallion'), 1);
    const forged = {inventory:['sword-medallion','herb'],itemStacks:[{itemId:'axe-medallion',count:10}]};
    preserveMedallions(forged, spent);
    assert.deepEqual(forged, spent);
    assert.equal(heldUnits(spendMedallion(spent,'axe')!, 'axe-medallion'), 1);
    assert.equal(heldUnits(spent,'axe-medallion'), 2);
});
