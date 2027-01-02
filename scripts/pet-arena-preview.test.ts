import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { PET_CATALOG } from '../api/pet/_catalog.ts';
import { createOwnedPet } from '../api/pet/_owned-pet.ts';
import { sealArenaTeam } from '../api/_pet-tactics/arena-showdown.ts';
import { tacticsPreset } from '../shared/pet-tactics-roster.ts';
import { showdownKitFor } from '../shared/pet-showdown-kits.ts';
import { petProgressionPresentation } from '../shinobij.client/src/lib/pet-progression-presentation.ts';
import { petPreviewDelivery } from '../shinobij.client/src/lib/pet-preview-motion.ts';
import type { Pet } from '../shinobij.client/src/types/pet.ts';

test('the Yard previews the same unlocked moves and Final Art as the live Arena', () => {
    for (const id of Object.keys(PET_CATALOG)) {
        const companion = createOwnedPet(id, {
            instanceId: id + '-1000000000000', origin: id.startsWith('starter-') ? 'starter' : 'wild',
            trait: 'Loyal', secureInt: min => min,
        });
        // Check each form at full mastery and each override through its
        // first attack, utility, advanced move and signature unlock.
        for (const level of showdownKitFor(id) ? [1, 5, 10, 19, 20, 30, 50, 75, 100] : [100]) {
            for (const preset of [undefined, 0, 1]) {
                const pet = { ...companion, level, ...(preset === undefined ? {} : {
                    rankedBuild: tacticsPreset(id, preset), battleLoadoutVersion: 'progression-v3',
                }) };
                const saved = structuredClone(pet);
                const { active } = petProgressionPresentation(pet as unknown as Pet);
                const [battle] = sealArenaTeam([pet], 'a');
                const sealed = [...battle.moves.slice(1), battle.signatureMove].filter(m => (m.unlockLevel ?? 1) <= level);
                const label = [id, level, preset ?? 'native'].join(' ');
                assert.deepEqual(active.map(m => [m.abilityId, m.name, m.kind]),
                    sealed.map(m => [m.abilityId, m.name, m.kind]), label);
                assert.deepEqual(active.map(petPreviewDelivery), sealed.map(petPreviewDelivery), label);
                assert.deepEqual(pet, saved, label);
            }
        }
    }
});

test('kit lookup supports clone and timestamp suffixes and ignores inherited keys', () => {
    const actual = showdownKitFor('mythic-4');
    assert.equal(actual?.find(move => move.signature)?.name, 'Oni Gate Requiem');
    assert.deepEqual(showdownKitFor('mythic-4-1000000000000'), actual);
    assert.deepEqual(showdownKitFor('mythic-4:copy'), actual);
    assert.equal(showdownKitFor('constructor'), undefined);
    assert.equal(showdownKitFor('__proto__'), undefined);
});
