/**
 * The five elemental Dungeon Key ids, in the shared element order (Fire, Water,
 * Wind, Earth, Lightning). Kept apart from shared/elemental-dungeons.ts so the
 * item tables (pet-config, item-category) and the pet worker do not bundle the
 * whole dungeon catalog just to know which items are keys.
 * shared/elemental-dungeons.test.ts pins this list to the catalog's keyIds.
 */
export const ELEMENTAL_DUNGEON_KEY_IDS: readonly string[] = Object.freeze(
    ['fire', 'water', 'wind', 'earth', 'lightning'].map((element) => `dungeon-key-${element}`),
);
