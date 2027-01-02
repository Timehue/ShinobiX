import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGearSteps } from './gear-steps.js';

const hood = { id: 'test-hood', name: 'Ash Hood', slot: 'head', rarity: 'common', armorQuality: 'Standard', description: '' };

test('gear generation never builds new upgrades from existing armor steps', () => {
    const steps = buildGearSteps([hood]);
    assert.equal(steps.length, 3);
    assert.equal(steps[0].name, 'Mended Ash Hood');
    assert.deepEqual(buildGearSteps([hood, ...steps]), steps);
});

test('unknown armor qualities cannot resolve to inherited object properties', () => {
    for (const armorQuality of ['constructor', 'toString', '__proto__']) {
        assert.deepEqual(buildGearSteps([{ ...hood, armorQuality }]), []);
    }
});
