import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PET_CATALOG } from '../../../api/pet/_catalog';
import { PET_FIELD_NOTES } from '../data/pet-field-notes';
import { petCrySamples, stepSamples, type StepGround } from './pet-cry';

const species = Object.entries(PET_CATALOG).map(([id, pet]) => ({ id, element: String(pet.element), rarity: String(pet.rarity) }));

test('every species has its own steady call that neither clips nor drags on', () => {
    const heard = new Set<string>();
    for (const { id, element, rarity } of species) {
        const call = petCrySamples(id, element, rarity);
        assert.deepEqual(call, petCrySamples(id, element, rarity));
        const peak = call.reduce((top, value) => Math.max(top, Math.abs(value)), 0);
        assert.ok(peak > .1 && peak <= 1, id + ' peaks at ' + peak);
        assert.ok(call.length > 1_500 && call.length < 22_050 * 1.8, id + ' lasts ' + call.length);
        heard.add(call.slice(400, 440).join());
    }
    assert.equal(heard.size, species.length);
});

test('footsteps are short and stay in range on every ground', () => {
    for (const ground of ['earth', 'grass', 'wood', 'stone', 'snow', 'wet'] as StepGround[]) {
        const step = stepSamples(ground);
        assert.ok(step.length <= 22_050 * .11 && step.every(value => Math.abs(value) <= 1.6), ground);
    }
});

test('every species has one field note, and no two are the same', () => {
    for (const { id } of species) assert.ok(PET_FIELD_NOTES[id]?.endsWith('.'), id);
    assert.equal(new Set(Object.values(PET_FIELD_NOTES)).size, Object.keys(PET_FIELD_NOTES).length);
});
