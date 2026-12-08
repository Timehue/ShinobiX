import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { chooseStarterPet, validateStarterPet } from './_starter.js';

const FIRE = {
    id: 'starter-fire', name: 'Cinder Cub', rarity: 'standard', level: 1, xp: 0, maxLevel: 100,
    hp: 280, attack: 56, defense: 22, speed: 38, moveRange: 3, element: 'Fire', trait: 'Aggressive',
    unlockedForPve: false,
    description: "A hot-tempered fox kit whose fur smolders when it's spoiling for a fight.",
    jutsus: [
        { name: 'Cinder Pounce', power: 48, cooldown: 2, currentCooldown: 0, kind: 'damage' },
        { name: 'Searing Wound', power: 30, cooldown: 4, currentCooldown: 0, kind: 'wound', rounds: 2 },
        { name: 'Flame Burst', power: 58, cooldown: 3, currentCooldown: 0, kind: 'damage', signature: true },
        { name: 'Ember Dash', power: 0, cooldown: 3, currentCooldown: 0, kind: 'move' },
    ],
};

describe('starter pet entitlement', () => {
    it('accepts an exact canonical starter and rejects modified payloads', () => {
        assert.ok(validateStarterPet(FIRE));
        assert.equal(validateStarterPet({ ...FIRE, attack: 9999 }), null);
    });
    it('rolls the starter trait on the server and applies its bonus once', () => {
        const result = chooseStarterPet({ onboardingStep: 'starter', pets: [] }, FIRE, (min) => min);
        assert.equal(result.ok, true);
        if (result.ok) {
            const pet = (result.character.pets as Array<Record<string, unknown>>)[0];
            assert.equal(pet.trait, 'Loyal', 'the server roll may differ from the template seed trait');
            assert.equal(pet.attack, 56, 'Loyal adds no spawn stat bonus');
            assert.equal(result.character.onboardingStep, 'inventory', 'the legacy picker goes straight to gear and the first fight');
        }
    });
    it('applies the rolled Aggressive bonus to the starter base stats', () => {
        const result = chooseStarterPet({ onboardingStep: 'starter', pets: [] }, FIRE, (min) => min === 0 ? 1 : min);
        assert.equal(result.ok, true);
        if (result.ok) {
            const pet = (result.character.pets as Array<Record<string, unknown>>)[0];
            assert.equal(pet.trait, 'Aggressive');
            assert.equal(pet.attack, Math.round(56 * 1.15));
        }
    });
    it('persists the cinematic starter before the companion-introduction pass', () => {
        const result = chooseStarterPet({ onboardingStep: 'academyIntro', pets: [] }, FIRE);
        assert.equal(result.ok, true);
        if (result.ok) {
            assert.equal(result.character.activePetId, 'starter-fire');
            assert.equal(result.character.onboardingStep, 'companionIntro');
            assert.equal(result.character.starterPetClaimed, true);
        }
    });
    it('repairs a cinematic save race that advanced before the starter grant committed', () => {
        const result = chooseStarterPet({ onboardingStep: 'companionIntro', pets: [], starterPetClaimed: false }, FIRE);
        assert.equal(result.ok, true);
        if (result.ok) {
            const pets = result.character.pets as Array<Record<string, unknown>>;
            assert.equal(pets.length, 1);
            assert.equal(pets[0]?.id, 'starter-fire');
            assert.equal(result.character.activePetId, 'starter-fire');
            assert.equal(result.character.onboardingStep, 'companionIntro');
            assert.equal(result.character.starterPetClaimed, true);
        }
    });
    it('rejects replay and out-of-sequence claims', () => {
        assert.equal(chooseStarterPet({ onboardingStep: 'training', pets: [] }, FIRE).ok, false);
        assert.equal(chooseStarterPet({ onboardingStep: 'starter', pets: [{}] }, FIRE).ok, false);
    });
});
