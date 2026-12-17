// Keep availability checkable without initializing the private hideout maps.
// The one switch for the whole feature: the server route and both client
// entry points read it, so they can never disagree. When false, Vite drops the
// Compact chunks from the build and the API answers 404. The server also
// honours COMPACT_STORY_PREVIEW=0 as an optional kill switch; nothing needs
// to be set for the feature to run.
export const COMPACT_ENABLED = true;
export const COMPACT_MIN_LEVEL = 15;
export const COMPACT_CHECKPOINT_SECTOR = 59; // Northroad Saddle's old split-flame toll beam.
export const COMPACT_CHECKPOINT_TILE = 85; // Two rows south of the painted 58/59 crossing.
export function compactAcademyLevel(level: number) {
    return level >= 1 && level <= 10;
}
