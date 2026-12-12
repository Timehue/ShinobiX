import { DUNGEON_ELEMENTS, ELEMENTAL_DUNGEONS, type DungeonElement } from './elemental-dungeons.js';

/** The element a presentation id names, or null when it names none. */
export function dungeonElementForPresentation(value: unknown): DungeonElement | null {
    return DUNGEON_ELEMENTS.find((element) => ELEMENTAL_DUNGEONS[element].id === value) ?? null;
}
