import { DUNGEON_ELEMENTS, ELEMENTAL_DUNGEONS, type DungeonElement } from './elemental-dungeons.js';

/**
 * The presentation id a relic dungeon run is shown as. The five elemental
 * dungeons are `relic-dungeon-<element>` (shared/elemental-dungeons.ts). Any
 * other value falls back to the hidden gate. Fights, proofs and rewards remain
 * server-owned; this only names the dungeon.
 */
export function dungeonPresentationId(value: unknown): string {
    return dungeonElementForPresentation(value) ? String(value) : 'builtin-hidden-dungeon';
}

/** The element a presentation id names, or null when it names none. */
export function dungeonElementForPresentation(value: unknown): DungeonElement | null {
    return DUNGEON_ELEMENTS.find((element) => ELEMENTAL_DUNGEONS[element].id === value) ?? null;
}
