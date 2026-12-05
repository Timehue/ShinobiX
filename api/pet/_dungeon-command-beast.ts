import type { Pet } from '../_pet-sim/pet-types.js';
import { isDungeonElement, type DungeonElement } from '../../shared/elemental-dungeons.js';
import { PET_CATALOG } from './_catalog.js';
import { buildDungeonRareBeast } from './_dungeon-battle.js';

/**
 * The Pet guardian of each Elemental Relic Dungeon: a rare assassin of that
 * element. Earth keeps the Night Panther the seal has always used; the other
 * four are the assassin of their element whose stats sit closest to it
 * (rare-2 is 322 HP / 42 ATK / 29 DEF / 39 SPD). The Showdown kit carries the
 * species' element, so each guardian fights with its own nature's moves.
 * `scripts/dungeon-pet-guardian-audit.ts` checks each one against the old
 * beast. Wind is the Pearl Crane: the Squall Plover's kit won about 80% of
 * those matches, against about 25% for the old beast.
 */
export const DUNGEON_GUARDIAN_BEAST_TEMPLATES: Readonly<Record<DungeonElement, string>> = Object.freeze({
    Fire: 'rare-26',
    Water: 'rare-34',
    Wind: 'rare-14',
    Earth: 'rare-2',
    Lightning: 'rare-42',
});

/**
 * The command boss of a run's Pet seal. A run with an element faces that
 * element's guardian; a run without one keeps the Earth beast it always had.
 * Historical cinematic snapshots stay immutable.
 */
export function buildDungeonCommandBeast(element?: unknown): Pet {
    const elemental = isDungeonElement(element);
    const templateId = elemental ? DUNGEON_GUARDIAN_BEAST_TEMPLATES[element] : 'rare-2';
    const archetype = PET_CATALOG[templateId];
    const expected = elemental ? element : 'Earth';
    if (!archetype || archetype.rarity !== 'rare' || archetype.element !== expected) throw new Error('The Dungeon command archetype is unavailable.');
    const authored = buildDungeonRareBeast();
    // Use the same stat/growth budget as a rare companion. The old cinematic
    // 900/110/100 frame overwhelms this resolver even with level-65 opponents.
    return {
        ...archetype, ...authored, templateId: String(archetype.id), role: 'tracker',
        ...(elemental ? { element, name: `Relic ${String(archetype.name)}` } : {}),
        hp: Number(archetype.hp), attack: Number(archetype.attack), defense: Number(archetype.defense), speed: Number(archetype.speed),
        growthBaseStats: { hp: Number(archetype.hp), attack: Number(archetype.attack), defense: Number(archetype.defense), speed: Number(archetype.speed) },
        growthAllocation: { vitality: 14, power: 14, guard: 13, agility: 13 },
    };
}
