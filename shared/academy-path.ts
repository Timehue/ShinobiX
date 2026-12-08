/** Canonical persisted Academy Path steps, shared by runtime and telemetry. */
export const ACADEMY_PATH_STEPS = [
    'academyIntro', 'starter', 'companionIntro', 'inventory', 'academySpar', 'cafeteria',
    'training', 'jutsu', 'jutsuLoadout', 'firstMission', 'logbook', 'sectorReturn', 'done',
] as const;

export type AcademyPathStep = typeof ACADEMY_PATH_STEPS[number];
