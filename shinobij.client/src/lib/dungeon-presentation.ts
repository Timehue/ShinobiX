import type { Character } from '../types/character';
import type { CreatorEvent } from '../types/vn';
import { craftDungeonEvents, hiddenDungeonVnEvent } from '../data/vn-events';
import { dungeonElementForEvent, ELEMENTAL_DUNGEON_EVENT_IDS } from '../data/elemental-dungeon-events';
import { dungeonElementForPresentation } from '../../../shared/dungeon-presentation';
import { isDungeonElement } from '../../../shared/elemental-dungeons';
import { canonicalNarrativeEvent } from './canonical-narrative';

/**
 * The scene a relic dungeon run is shown with. Every run (keyed or found while
 * exploring) records its element on the server; that element picks the
 * dungeon. A run without one falls back to the door the player chose this
 * session, then to the hidden gate.
 */
export function dungeonEventForRun(run: Character['activeDungeonRun'], edited: CreatorEvent[], legacy?: CreatorEvent): CreatorEvent {
    const element = isDungeonElement(run?.element) ? run.element
        : dungeonElementForPresentation(run?.presentationEventId)
            ?? (legacy ? dungeonElementForEvent(legacy.id) : null);
    const id = element ? ELEMENTAL_DUNGEON_EVENT_IDS[element] : hiddenDungeonVnEvent.id;
    const base = craftDungeonEvents.find(event => event.id === id) ?? hiddenDungeonVnEvent;
    return canonicalNarrativeEvent(base, edited.find(event => event.id === base.id));
}
