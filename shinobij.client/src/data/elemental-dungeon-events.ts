import { DUNGEON_ELEMENTS, type DungeonElement } from "../../../shared/elemental-dungeons";

/**
 * The element each relic dungeon event opens, keyed by its event id. The five
 * events keep their old craft-dungeon ids so their art and VN slots carry over
 * (see craftDungeonEvents in ./vn-events). Kept out of vn-events because every
 * export there is read as a scene list.
 */
export const ELEMENTAL_DUNGEON_EVENT_IDS: Readonly<Record<DungeonElement, string>> = Object.freeze({
    Fire: "craft-dungeon-volcano",
    Water: "craft-dungeon-snow",
    Wind: "craft-dungeon-forest",
    Earth: "craft-dungeon-central",
    Lightning: "craft-dungeon-shadow",
});

/** The element a relic dungeon event opens, or null for any other event. */
export function dungeonElementForEvent(eventId: string): DungeonElement | null {
    return DUNGEON_ELEMENTS.find((element) => ELEMENTAL_DUNGEON_EVENT_IDS[element] === eventId) ?? null;
}
