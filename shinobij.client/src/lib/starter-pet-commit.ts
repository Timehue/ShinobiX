import type { Character } from "../types/character";
import { reconcileOwnedStarter } from "./pet-acquisition-api";
import { saveConflictAccountKey } from "./save-conflict";
import type { AcademyVow } from "./academy-narrative";
import { ACADEMY_FIRST_COACH_STEP } from "./onboarding-step";

/** The starter commits when the player confirms it, while the cinematic is still
 * playing on the pre-grant step, and an autosave can persist that step. A reload
 * then finds an owned starter on a summon step: resume at the companion beat,
 * because the summon's picker would only be refused as already chosen. */
export function resumedStarterStep(character: Pick<Character, "onboardingStep" | "pets">): "companionIntro" | null {
    const onSummonStep = character.onboardingStep === "academyIntro" || character.onboardingStep === "starter";
    return onSummonStep && character.pets.length > 0 ? "companionIntro" : null;
}

/** Undo a refused or unreachable starter commit so the picker can run again. */
export function abandonStarterPet(current: Character | null, accountName: string): Character | null {
    if (!current || current.name !== accountName) return current;
    // The picker no longer installs an optimistic pet. A failed request must
    // not remove ownership that arrived through a concurrent authoritative read.
    if (current.pets.length) return current;
    return {
        ...current,
        onboardingStep: "academyIntro",
    };
}

/** Cinematic completion advances only an already-owned companion. Late or
 * failed callbacks cannot mint a template pet or reopen finished onboarding.
 *
 * `scene` names the pass that finished. The summon's white-out can land after a
 * server read has already moved the save to the companion beat (the starter
 * receipt says companionIntro); a summon completion then leaves that step alone
 * instead of skipping the companion scene the player has not seen. */
export function finishStarterPetHandoff(current: Character | null, accountName: string, petId: string, vow: AcademyVow,
    scene?: "summon" | "companion"): Character | null {
    if (!current || current.name !== accountName
        || !["academyIntro", "starter", "companionIntro"].includes(current.onboardingStep ?? "")
        || !current.pets.some(pet => pet.id === petId)) return current;
    const onCompanion = current.onboardingStep === "companionIntro";
    if (scene === "summon" && onCompanion) {
        return current.activePetId === petId && current.academyVow === vow ? current
            : { ...current, activePetId: petId, academyVow: vow };
    }
    if (scene === "companion" && !onCompanion) return current;
    return { ...current, activePetId: petId, academyVow: vow,
        onboardingStep: onCompanion ? ACADEMY_FIRST_COACH_STEP : "companionIntro" };
}

/** A committed grant can be superseded by another authoritative mutation before
 * its response arrives. Keep rejecting that older character while allowing the
 * cinematic to persist its handoff against the current save version. */
export function completeStarterPetCommit(
    current: Character,
    result: { character?: Character; _saveVersion?: number },
    optimisticPetId: string,
    authority: {
        activeAccountKey: string;
        latestVersion: number;
        commitCharacter: (character: Character, version: unknown) => boolean;
    },
): boolean {
    const ownerKey = saveConflictAccountKey(current.name);
    if (!ownerKey || ownerKey !== authority.activeAccountKey || !result.character
        || saveConflictAccountKey(result.character.name) !== ownerKey || !result.character.pets?.length) return false;
    const reconciled = reconcileOwnedStarter(current, result.character, optimisticPetId);
    if (authority.commitCharacter(reconciled, result._saveVersion)) return true;
    // A later save can supersede the starter receipt while its response is in
    // flight. Keep that newer character state, but still merge the one pet
    // minted by this receipt at the latest accepted version so its server-rolled
    // trait and stats replace the optimistic template copy.
    if (typeof result._saveVersion !== "number" || !Number.isSafeInteger(result._saveVersion)
        || result._saveVersion <= 0 || result._saveVersion >= authority.latestVersion) return false;
    return authority.commitCharacter(reconciled, authority.latestVersion);
}
