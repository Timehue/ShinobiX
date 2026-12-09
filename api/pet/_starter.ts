import { createHash } from 'node:crypto';
import { applyOwnedPetTrait, createOwnedPet, rollOwnedPetTrait, type SecureInt } from './_owned-pet.js';

const STARTER_DIGESTS: Record<string, string> = {
    'starter-fire': 'ebe6d88ae39f1d603161d9c4d41769dd5530e7f0a6f9ed6d5a3fc42b6d99e9af',
    'starter-water': '2d8359c1221bdc6d531c6d69cd8f45af2eeae1b1bfa32c86594529b142cecc17',
    'starter-wind': '770ab6d1e213ea3234b04d734706038d821e21566af2b8c6c37cce62cd3a02f9',
    'starter-lightning': 'cd055ab32c1a58a9777917d2d86ae6ffe5bd078d460adfb7b54828a388d592df',
    'starter-earth': 'e103378d666fc5073f43d27cfde8733dfece745578d4fc45dc7d10a8ff23380c',
};

export function validateStarterPet(raw: unknown): Record<string, unknown> | null {
    if (!raw || typeof raw !== 'object') return null;
    const pet = raw as Record<string, unknown>;
    const id = typeof pet.id === 'string' ? pet.id : '';
    const expected = STARTER_DIGESTS[id];
    if (!expected) return null;
    const digest = createHash('sha256').update(JSON.stringify(pet)).digest('hex');
    return digest === expected ? structuredClone(pet) : null;
}

export function chooseStarterPet(character: Record<string, unknown>, rawPet: unknown, secureInt?: SecureInt) {
    const pets = Array.isArray(character.pets) ? character.pets : [];
    if (pets.length > 0 || character.starterPetClaimed === true) return { ok: false as const, reason: 'starter-already-chosen' as const };
    const onboardingStep = character.onboardingStep;
    // The generic autosave can persist the cinematic's companionIntro step a
    // moment before this entitlement request commits. With no pets and no
    // prior claim, that is the same in-progress starter selection—not a replay.
    if (onboardingStep !== 'starter' && onboardingStep !== 'academyIntro' && onboardingStep !== 'companionIntro') {
        return { ok: false as const, reason: 'starter-not-available' as const };
    }
    const validated = validateStarterPet(rawPet);
    if (!validated) return { ok: false as const, reason: 'invalid-starter' as const };
    // The client submits the signed, unchanged starter template. Roll the
    // actual trait here so a selected starter gets an independent trait, and
    // apply its stat bonus once to the canonical base stats.
    const trait = rollOwnedPetTrait('standard', secureInt);
    const traitApplied = applyOwnedPetTrait({ ...validated, trait }, trait);
    const pet = createOwnedPet(String(validated.id), {
        origin: 'starter',
        instanceId: String(validated.id),
        existingIds: pets.map((entry) => String((entry as Record<string, unknown>)?.id ?? '')),
        basePet: traitApplied,
        trait,
        traitAlreadyApplied: true,
        secureInt,
    });
    return {
        ok: true as const,
        character: {
            ...character,
            pets: [pet],
            activePetId: pet.id,
            // The current cinematic has a companion-introduction pass after
            // the summon. The legacy picker skips it and goes straight to the
            // first coach beat (starter gear, then the first fight).
            onboardingStep: onboardingStep === 'starter' ? 'inventory' : 'companionIntro',
            starterPetClaimed: true,
        },
    };
}
