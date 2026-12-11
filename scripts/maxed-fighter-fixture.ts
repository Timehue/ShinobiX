/**
 * A fully maxed level 100 player for balance sims, copied from the owner's own
 * account (Rill) on 2026-12-08 at the owner's request: every stat at 2,500, 15
 * equipped jutsu, an A-rank forged bloodline, Legendary named weapon and armour.
 * The only addition is a full pouch, because Rill carries no consumables
 * (shuriken, attack and defence pills, smoke bombs, potions, at the prepared NPC
 * kit counts). The save is in `fixtures/maxed-fighter-2026-12-08.json`.
 *
 * Each fighter is sealed through `sealTowerFighter` and `sealTowerItemCharges`,
 * the same path an expedition fight uses for a real player.
 */
import { readFileSync } from 'node:fs';
import { sealTowerFighter, sealTowerItemCharges } from '../api/towers/_seal.js';
import { NPC_KIT_COUNTS } from '../api/_npc-kit.js';
import type { SquadMemberInput } from '../api/towers/_encounter.js';
import { ENDGAME_POUCH } from './endgame-fighter-fixture.js';
import { bestLegalGear, npcStatWeights, npcStatsForBudget } from '../api/_npc-player-body.js';
import { earnedForLevel, maxHpForLevel, maxChakraForLevel, maxStaminaForLevel, CHAKRA_BASE_V2, STAMINA_BASE_V2, STAT_KEYS } from '../api/_xp-engine.js';
import { COMBAT_RESOURCES_V2 } from '../api/_combat-resources.js';
import { jutsuLevelCapForLevel } from '../api/combat-core/formulas.js';

const SAVE_JSON = readFileSync(new URL('./fixtures/maxed-fighter-2026-12-08.json', import.meta.url), 'utf8');

/** A fresh copy of the maxed save, with or without the added pouch. */
export function maxedSave(withPouch = true): { character: Record<string, unknown>; [key: string]: unknown } {
    const save = JSON.parse(SAVE_JSON);
    if (withPouch) {
        Object.assign(save.character.equipment, ENDGAME_POUCH);
        save.character.itemStacks = Object.values(ENDGAME_POUCH)
            .map((itemId) => ({ itemId, count: NPC_KIT_COUNTS[itemId] ?? 2 }));
    }
    return save;
}

/**
 * Rill scaled to a fight's level, for a fair "level 50 against level 50" sim
 * (owner, 2026-12-10). She keeps her 15 jutsu, her A-rank forged bloodline and
 * the pouch. Everything a level decides is that level's: stats are the level's
 * earned points spread evenly (as hers are at 100), HP/chakra/stamina come from
 * the level tables, mastery is capped, and she wears the same best legal catalog
 * gear an NPC of that level wears. Her named Legendary gear has no level gate,
 * so it would make any lower-level fight one-sided.
 */
export function maxedSaveAtLevel(level: number, withPouch = true, build: 'focused' | 'even' | string = 'focused'): { character: Record<string, unknown>; [key: string]: unknown } {
    const save = maxedSave(withPouch);
    const c = save.character as Record<string, unknown> & { equipment: Record<string, string>; jutsuMastery: Array<{ jutsuId: string; level: number }> };
    const lvl = Math.max(1, Math.min(100, Math.floor(level)));
    c.level = lvl;
    c.maxHp = c.hp = maxHpForLevel(lvl);
    c.maxChakra = c.chakra = COMBAT_RESOURCES_V2 ? CHAKRA_BASE_V2 : maxChakraForLevel(lvl);
    c.maxStamina = c.stamina = COMBAT_RESOURCES_V2 ? STAMINA_BASE_V2 : maxStaminaForLevel(lvl);
    // Below the level where every stat can be capped, a maxed player focuses:
    // the same school-focused split an NPC of her school gets. 'even' is the
    // all-round spread Rill has at 100; a school name focuses that school.
    const school = build === 'focused' ? String(c.specialty ?? 'Ninjutsu') : build;
    c.stats = npcStatsForBudget(build === 'even' ? Object.fromEntries(STAT_KEYS.map((key) => [key, 1])) : npcStatWeights({}, school), lvl);
    c.earnedStatPoints = earnedForLevel(lvl);
    const cap = jutsuLevelCapForLevel(lvl);
    c.jutsuMastery = c.jutsuMastery.map((row) => ({ ...row, level: Math.min(row.level, cap) }));
    const pouch = Object.fromEntries(Object.entries(c.equipment).filter(([slot]) => !['hand', 'head', 'body', 'waist', 'legs', 'feet', 'gloves', 'aura'].includes(slot)));
    c.equipment = { ...pouch, ...bestLegalGear(build === 'even' ? String(c.specialty ?? 'Ninjutsu') : school, lvl, 'rill') };
    return save;
}

/** One sealed squad member, exactly as an expedition fight would receive it. */
export function maxedFighter(index = 0, withPouch = true): SquadMemberInput {
    const save = maxedSave(withPouch);
    const character = save.character;
    character.name = index ? `Maxed ${index + 1}` : 'Maxed';
    return {
        id: `sq-${index}`, name: String(character.name), ownerSlug: `maxed-${index}`, ai: false,
        character: sealTowerFighter(character, save, {}, null),
        itemCharges: sealTowerItemCharges(character),
    };
}

export const maxedSquad = (size: number, withPouch = true): SquadMemberInput[] =>
    Array.from({ length: size }, (_, index) => maxedFighter(index, withPouch));
