import type { Pet, PetGrowthAllocation } from "../types/pet";
import { petGrowthPointsEarned, petXpNeeded } from "./pet-balance";
import { PET_MASTERY_LABELS, petProgressionPresentation } from "./pet-progression-presentation";

type MilestoneMove = ReturnType<typeof petProgressionPresentation>["allAbilities"][number];

function unlockNames(moves: MilestoneMove[]): string[] {
    return [...new Set(moves.map(move => move.upgrade ? PET_MASTERY_LABELS[move.upgrade] : move.name))];
}

/** Describe only gains confirmed by the server. A single training session
 * can cross several level boundaries and more than one unlock. */
export function petLevelGains(before: Pet, after?: Pet): string {
    if (!after || before.id !== after.id || !(after.level > before.level)) return "";
    const { level, allAbilities } = petProgressionPresentation(after);
    const points = petGrowthPointsEarned(level) - petGrowthPointsEarned(before.level);
    const names = unlockNames(allAbilities.filter(move => move.unlockLevel > before.level && move.unlockLevel <= level));
    const learned = names.length ? ` Unlocked ${names.join(", ")}.` : "";
    return ` Now Level ${level} (+${points} Growth Points).${learned}`;
}

/** A read-only view of this form's next level and native ability milestone.
 * XP on a companion is the remainder since the last level. */
export function petLevelProgress(pet: Pet) {
    const { level, nextUnlock, allAbilities } = petProgressionPresentation(pet);
    const capped = level >= (pet.maxLevel ?? 100);
    const target = petXpNeeded(level);
    const current = capped ? target : Math.max(0, Math.min(target, Math.floor(pet.xp || 0)));
    const points = capped ? 0 : petGrowthPointsEarned(level + 1) - petGrowthPointsEarned(level);
    let milestone = null;
    if (!capped && nextUnlock && nextUnlock.level <= (pet.maxLevel ?? 100)) {
        const names = unlockNames(allAbilities.filter(move => nextUnlock.abilityIds.includes(move.abilityId)));
        let xp = target - current;
        for (let i = level + 1; i < nextUnlock.level; i++) xp += petXpNeeded(i);
        if (names.length) milestone = { level: nextUnlock.level, names, xp };
    }
    return { level, current, target, remaining: target - current, points, capped, milestone };
}

const attributes = ["vitality", "power", "guard", "agility"] as const;

/** Top up the least invested attributes, keeping every committed and staged point.
 * At most 297 points are earned, so a single pass per point stays small. */
export function spreadPetGrowth(current: PetGrowthAllocation, level: number): PetGrowthAllocation {
    const next = { ...current };
    const earned = petGrowthPointsEarned(level);
    const spent = attributes.reduce((total, key) => total + next[key], 0);
    if (!Number.isSafeInteger(spent) || spent < 0) return next;
    for (let i = spent; i < earned; i++) {
        const lowest = attributes.reduce((a, b) => next[b] < next[a] ? b : a);
        next[lowest]++;
    }
    return next;
}
