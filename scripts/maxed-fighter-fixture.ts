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
