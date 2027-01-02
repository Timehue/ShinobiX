import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PET_CATALOG } from '../../../api/pet/_catalog';
import { PET_FIELD_NOTES } from '../data/pet-field-notes';
import { petCrySamples, stepSamples, type StepGround } from './pet-cry';
import { petGrowlSamples, RATE } from './pet-voice';

const species = Object.entries(PET_CATALOG).map(([id, pet]) => ({ id, element: String(pet.element), rarity: String(pet.rarity) }));

test('a waiting companion has a short individual rumble with a silent attack and release', () => {
    const heard = new Set<string>();
    for (const { id, rarity } of species) {
        const breath = petGrowlSamples(id, rarity);
        assert.deepEqual(breath, petGrowlSamples(id, rarity));
        assert.ok(breath.length / RATE < 1 && breath.length / RATE > .4);
        const peak = breath.reduce((top, value) => Math.max(top, Math.abs(value)), 0);
        assert.ok(peak > .11 && peak < 1, id + ' clipped or silent');
        assert.ok(Math.abs(breath[0]) < .002 && Math.abs(breath.at(-1)!) < .002);
        heard.add(breath.slice(304, 320).join());
    }
    assert.equal(heard.size, species.length);
});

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
