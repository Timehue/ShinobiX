/** Canonical persisted Academy Path steps, shared by runtime and telemetry. */
export const ACADEMY_PATH_STEPS = [
    'academyIntro', 'starter', 'companionIntro', 'inventory', 'academySpar', 'cafeteria',
    'training', 'jutsu', 'jutsuLoadout', 'firstMission', 'logbook', 'sectorReturn', 'done',
] as const;

export type AcademyPathStep = typeof ACADEMY_PATH_STEPS[number];

/** Resolve the same stored aliases in coaching, milestone writes and telemetry.
 * Callers decide how to handle missing steps, including pre-Academy characters. */
export function resolveAcademyStep(step: AcademyPathStep | "spar" | "tour" | "storyUnlocked"): AcademyPathStep;
export function resolveAcademyStep(step: string): string;
export function resolveAcademyStep(step: string): string {
    if (step === "spar") return "academySpar";
    if (step === "tour") return "training";
    if (step === "storyUnlocked") return "sectorReturn";
    return step;
}
