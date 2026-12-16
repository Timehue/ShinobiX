// Keep availability checkable without initializing the private hideout maps.
export const COMPACT_MIN_LEVEL = 15;
export const COMPACT_CHECKPOINT_SECTOR = 59; // Northroad Saddle's old split-flame toll beam.
export const COMPACT_CHECKPOINT_TILE = 85; // Two rows south of the painted 58/59 crossing.
export function compactAcademyLevel(level: number) {
    return level >= 1 && level <= 10;
}
