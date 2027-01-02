import assert from 'node:assert/strict';
import test from 'node:test';
import { LOADOUT_CAP_BASE, maxLoadout } from '../api/_entitlements.js';
import { JUTSU_CATALOG } from '../api/pvp/_jutsu-catalog.js';
import { kageAcceptanceSave } from './pve-kage-acceptance.js';

test('the finale fixtures keep the historical control and can fill a standard loadout', () => {
    for (const build of ['offense', 'maxed'] as const) {
        const control = kageAcceptanceSave(build).character;
        const full = kageAcceptanceSave(build, LOADOUT_CAP_BASE).character;
        assert.equal(control.equippedJutsuIds.length, 12);
        assert.deepEqual(full.equippedJutsuIds.slice(0, 12), control.equippedJutsuIds);
        assert.equal(new Set(full.equippedJutsuIds).size, maxLoadout(full));
        assert.deepEqual(full.jutsuMastery.map(entry => entry.jutsuId), full.equippedJutsuIds);
        for (const id of full.equippedJutsuIds) {
            const jutsu = JUTSU_CATALOG[id];
            assert.ok(jutsu, id);
            assert.ok(!jutsu.element || jutsu.element === 'None' || full.elements.includes(jutsu.element), id);
        }
        assert.deepEqual(full.equipment, control.equipment);
        assert.deepEqual(full.stats, control.stats);
        assert.throws(() => kageAcceptanceSave(build, LOADOUT_CAP_BASE + 1), /slots/);
    }
});
