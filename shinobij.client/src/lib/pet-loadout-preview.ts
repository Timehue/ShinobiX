import { rankedBuildForPet, sameTacticsBuild, tacticsBuildIssue } from '../../../shared/pet-tactics-build';
import type { TacticsBuild } from '../../../shared/pet-tactics-contract';
import type { Pet } from '../types/pet';

export type PetLoadoutDraft = { baseKey: string; build: TacticsBuild };

/** An editor preset is a choice to save, not an owned preference. Keep current
 * native admission visible until a matching, valid local draft is edited. */
export function petLoadoutPreview(pet: Pet, draft: PetLoadoutDraft | null = null) {
    const committed = rankedBuildForPet(pet);
    // A prior form's preferences can still be present while battle admission
    // uses the current species preset. Saving that preset must remain possible.
    const hasSavedBuild = !!pet.rankedBuild && pet.rankedBuild.speciesId === committed?.speciesId
        && tacticsBuildIssue(pet.rankedBuild) === null;
    const usingPreset = !!pet.rankedBuild && !hasSavedBuild;
    const baseKey = JSON.stringify({ petId: pet.id, hasSavedBuild, usingPreset, build: committed });
    const matchingDraft = draft?.baseKey === baseKey ? draft : null;
    const build = matchingDraft?.build ?? committed;
    const unsaved = !!matchingDraft && (!hasSavedBuild || !sameTacticsBuild(committed, build));
    const previewingDraft = unsaved && !!build && tacticsBuildIssue(build) === null;
    return { committed, baseKey, build, unsaved, previewingDraft, usingPreset,
        savedBuild: hasSavedBuild && committed ? committed : undefined,
        previewPet: previewingDraft ? { ...pet, rankedBuild: build! } : pet,
        preferenceState: unsaved ? 'draft' as const : hasSavedBuild ? 'saved' as const : usingPreset ? 'preset' as const : 'default' as const,
    };
}
