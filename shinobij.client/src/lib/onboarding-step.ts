// Onboarding step normalization — the single source of truth for mapping a
// stored `character.onboardingStep` (which may be a legacy value from an older
// save) onto the canonical "Academy Path" flow:
//
//   academyIntro -> starter -> companionIntro -> inventory -> academySpar
//   -> cafeteria -> training -> jutsu -> jutsuLoadout -> firstMission
//   -> logbook -> sectorReturn -> done
//
// Legacy saves used a shorter flow ("starter → spar → tour → training → jutsu
// -> logbook -> done"). We never want to break those, so:
//   - "spar"          -> "academySpar" (renamed beat)
//   - "tour"          -> "training" (the overwhelming menu tour was removed)
//   - "storyUnlocked" -> "sectorReturn" (Story Hall is no longer a tutorial beat)
//   - undefined / null / "" -> "done" (pre-onboarding veterans never replay)
// Every other value passes through unchanged.
//
// The first fight comes right after the intro: equip the two starter items,
// then the spar. Until 2026-12 it came after four menu lessons (training,
// jutsu, loadout, gear), and a first-time streamer quit in the Training
// Grounds before reaching it. Saves that started under that older order still
// finish: see academyStepAfterLoadout and academyStepAfterRecovery.
import { resolveAcademyStep } from "../../../shared/academy-path";
import type { Character } from "../types/character";
import { starterSavedBloodlines } from "../data/jutsu";

export type OnboardingStep = NonNullable<Character["onboardingStep"]>;

// The canonical steps the rest of the app routes on — legacy aliases removed.
export type CanonicalOnboardingStep = Exclude<OnboardingStep, "spar" | "tour" | "storyUnlocked">;

// New characters receive two complementary starter items (the Rustfang Kunai
// and Shinobi Vest). The Academy inventory beat should teach the full loadout,
// not advance after the first click and pull the player into the spar while the
// second item is still sitting in the backpack.
export const ACADEMY_STARTER_GEAR_TARGET = 2;
export const ACADEMY_STARTER_GEAR_IDS = ["rustfang-kunai", "shinobi-vest"] as const;
export const ACADEMY_JUTSU_LOADOUT_TARGET = 4;

function populatedJutsuId(id: unknown): id is string {
    return typeof id === "string" && id.length > 0 && id.trim() === id;
}

export function hasAcademyTrainedExtraJutsu(
    character: Pick<Character, "bloodline" | "jutsuMastery">,
    initialIds?: ReadonlySet<string>,
): boolean {
    const starterName = character.bloodline === "Blue Blade Eyes" ? "Ashen Eyes" : character.bloodline;
    const starterJutsuIds = new Set(
        starterSavedBloodlines.find((bloodline) => bloodline.name === starterName)?.jutsus.map((jutsu) => jutsu.id) ?? [],
    );
    const mastery = Array.isArray(character.jutsuMastery) ? character.jutsuMastery : [];
    const learned = mastery.map(entry => entry?.jutsuId).filter(populatedJutsuId);
    if (starterJutsuIds.size === 0) {
        // Legacy characters without a known starter list can still learn a
        // genuinely new move while the coach is open.
        return new Set(learned).size > ACADEMY_JUTSU_LOADOUT_TARGET
            || (initialIds !== undefined && learned.some(id => !initialIds.has(id)));
    }
    return learned.some(id => !starterJutsuIds.has(id));
}

export function hasAcademyJutsuLoadoutComplete(
    character: Pick<Character, "equippedJutsuIds">,
): boolean {
    const equipped = character.equippedJutsuIds;
    return Array.isArray(equipped) && new Set(equipped.filter(populatedJutsuId)).size >= ACADEMY_JUTSU_LOADOUT_TARGET;
}

export function academyEquippedItemCount(equipment: Record<string, string | undefined> | null | undefined): number {
    const equippedItemIds = new Set(Object.values(equipment ?? {}).filter((itemId): itemId is string => Boolean(itemId)));
    return ACADEMY_STARTER_GEAR_IDS.filter((itemId) => equippedItemIds.has(itemId)).length;
}

export function hasAcademyStarterGearEquipped(equipment: Record<string, string | undefined> | null | undefined): boolean {
    return academyEquippedItemCount(equipment) >= ACADEMY_STARTER_GEAR_TARGET;
}

export function normalizeOnboardingStep(
    step: Character["onboardingStep"] | null | "",
): CanonicalOnboardingStep {
    if (!step) return "done";
    return resolveAcademyStep(step);
}

export function isAcademyOnboardingActive(
    step: Character["onboardingStep"] | null | "",
): boolean {
    return normalizeOnboardingStep(step) !== "done";
}

export const ONBOARDING_STEP_ORDER: Record<CanonicalOnboardingStep, number> = {
    academyIntro: 0,
    starter: 1,
    companionIntro: 2,
    inventory: 3,
    academySpar: 4,
    cafeteria: 5,
    training: 6,
    jutsu: 7,
    jutsuLoadout: 8,
    firstMission: 9,
    logbook: 10,
    sectorReturn: 11,
    done: 12,
};

/** The step after the starter pet handoff: gear, then the first fight. */
export const ACADEMY_FIRST_COACH_STEP: CanonicalOnboardingStep = "inventory";

/** After recovering in the Noodle Den. A save from the old order already
 * trained and built its loadout before the spar, so it goes on to the Trial. */
export function academyStepAfterRecovery(
    character: Pick<Character, "bloodline" | "jutsuMastery" | "equippedJutsuIds">,
): CanonicalOnboardingStep {
    return hasAcademyTrainedExtraJutsu(character) && hasAcademyJutsuLoadoutComplete(character)
        ? "firstMission"
        : "training";
}

/** After the jutsu loadout. A save from the old order reaches the loadout
 * before its first fight, so it goes back to gear and the spar first. */
export function academyStepAfterLoadout(
    character: Pick<Character, "academySparClaimed">,
): CanonicalOnboardingStep {
    return character.academySparClaimed ? "firstMission" : "inventory";
}

export function onboardingStepAtLeast(
    step: Character["onboardingStep"] | null | "",
    target: CanonicalOnboardingStep,
): boolean {
    const normalized = normalizeOnboardingStep(step);
    return ONBOARDING_STEP_ORDER[normalized] >= ONBOARDING_STEP_ORDER[target];
}
