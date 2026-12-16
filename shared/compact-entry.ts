// Keep availability checkable without initializing the private hideout maps.
export const COMPACT_MIN_LEVEL = 15;
export function compactAcademyLevel(level: number) {
    return level >= 1 && level <= 10;
}
