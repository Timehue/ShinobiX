import { petAbilitySpeciesId, resolvePetAbilityProgression, type AuthoredPetAbility, type PetAbilityUpgrade } from '../../../shared/pet-ability-progression';
import { showdownAbilityKind, showdownKitFor } from '../../../shared/pet-showdown-kits';
import { petBattleTechniques } from '../../../shared/pet-battle-loadout';
import { rankedBuildForPet } from '../../../shared/pet-tactics-build';
import { TACTICS_MOVES, tacticsSpecies } from '../../../shared/pet-tactics-roster';
import type { Pet } from '../types/pet';

export const PET_MASTERY_LABELS: Record<PetAbilityUpgrade, string> = {
    'utility-mastery': 'Utility mastery',
    'offense-mastery': 'Advanced mastery',
    'signature-mastery': 'Signature mastery',
};

/** Presentation uses the same eligibility/default resolver as battle admission.
 * Reading a preview must never replace a saved, currently locked preference. */
export function petProgressionPresentation(pet: Pet) {
    const build = pet.rankedBuild && rankedBuildForPet(pet);
    const species = build && tacticsSpecies(build.speciesId);
    const selected = build?.moveIds ?? [];
    const override = showdownKitFor(petAbilitySpeciesId(pet) ?? String(pet.templateId || pet.id));
    const progression = resolvePetAbilityProgression<AuthoredPetAbility>({ ...pet, abilities: override ?? pet.jutsus });
    const preferences = species ? resolvePetAbilityProgression<AuthoredPetAbility>({ ...pet,
        abilities: species.pool.map(id => TACTICS_MOVES[id]),
    }, { abilitySource: 'tactics' }) : progression;
    // Showdown fills ordinary slots from saved preferences, including its
    // low-level fallback. It always takes the Final Art from the form's kit.
    const saved = petBattleTechniques(pet, { forceProgression: true });
    const available = saved
        ? [...saved.filter(move => !move.signature), ...progression.abilities.filter(move => move.signature)]
        : progression.abilities;
    const active = available.map(move => ({ ...move, kind: showdownAbilityKind(move.kind) }));
    const activeIds = new Set(active.map(move => move.baseAbilityId));
    return { ...progression, active, savedLocked: preferences.allAbilities.filter(move =>
        !move.upgrade && move.unlockLevel > progression.level && selected.includes(String(move.id))),
        savedInactive: preferences.abilities.filter(move => selected.includes(String(move.id)) && !activeIds.has(move.baseAbilityId)),
    };
}
