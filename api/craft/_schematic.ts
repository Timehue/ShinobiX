import { randomInt, randomUUID } from 'node:crypto';
import { ITEM_CATALOG } from '../pvp/_item-catalog.js';
import { weaponTagEffectText } from '../pvp/_weapon-tags.js';
import { withGearTierUnlock } from '../_gear-drops.js';
import { countOwned, removeOwned } from './_forge.js';
import {
    parseSchematicItemId, rollSchematicArmor, rollSchematicWeapon, SCHEMATIC_ARMOR_SLOTS, SCHEMATIC_LEVEL,
    SCHEMATIC_WEAPON_STATS, schematicArmorSlots, STAT_SEAL_ID,
    type SchematicArmorSlot, type SchematicItem, type SchematicRandom, type SchematicRoll, type SchematicWeaponStat,
} from '../../shared/schematic-roll.js';
import { planSchematicMaterials, SCHEMATIC_BUILD_FEE, schematicShortfall } from '../../shared/schematic-recipes.js';

/*
 * One schematic build, as pure steps the endpoint runs inside a single save
 * write (docs/plans/gear-schematics-plan.md B2, B8). Every roll is kept: there
 * is no re-roll and no discard.
 */

const whole = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));
const STAT_KEYS = ['ninjutsu', 'taijutsu', 'bukijutsu', 'genjutsu'] as const;

export type SchematicRequest = {
    schematic: SchematicItem;
    schematicId: string;
    slot: SchematicArmorSlot | null;
    /** Set only when the player adds a Stat Seal. */
    stat: SchematicWeaponStat | null;
};

/**
 * Read a build request. The tier, kind and any guaranteed effect come from the
 * schematic id, which the debit then proves the player owns; nothing about the
 * outcome is taken from the request.
 */
export function readSchematicRequest(body: Record<string, unknown>): SchematicRequest | { error: string } {
    const schematicId = String(body.schematicId ?? '');
    const schematic = parseSchematicItemId(schematicId);
    if (!schematic) return { error: 'That is not a schematic.' };
    let slot: SchematicArmorSlot | null = null;
    if (schematic.kind === 'armor') {
        slot = SCHEMATIC_ARMOR_SLOTS.find(candidate => candidate === body.slot) ?? null;
        if (!slot || !schematicArmorSlots(schematic.tier, schematic.effect).includes(slot)) return { error: 'This schematic cannot build that piece.' };
    }
    let stat: SchematicWeaponStat | null = null;
    if (body.stat !== undefined && body.stat !== null) {
        if (schematic.kind !== 'weapon') return { error: 'A Stat Seal only works on a weapon schematic.' };
        stat = SCHEMATIC_WEAPON_STATS.find(candidate => candidate === `${String(body.stat)}Offense` || candidate === body.stat) ?? null;
        if (!stat) return { error: 'Choose Ninjutsu, Taijutsu, Bukijutsu or Genjutsu for the Stat Seal.' };
    }
    return { schematic, schematicId, slot, stat };
}

/** Why this build cannot be paid, in the player's words; null when it can. */
export function schematicCostError(character: Record<string, unknown>, request: SchematicRequest): string | null {
    const { tier, kind } = request.schematic;
    if (whole(character.level) < SCHEMATIC_LEVEL[tier]) return `Building ${tier} gear unlocks at level ${SCHEMATIC_LEVEL[tier]}.`;
    if (countOwned(character, request.schematicId) < 1) return 'You do not have that schematic.';
    if (request.stat && countOwned(character, STAT_SEAL_ID) < 1) return 'You do not have a Stat Seal.';
    if (whole(character.ryo) < SCHEMATIC_BUILD_FEE[tier]) return `This build costs ${SCHEMATIC_BUILD_FEE[tier].toLocaleString('en-US')} ryo.`;
    const short = schematicShortfall(tier, kind, request.slot, id => countOwned(character, id));
    return short ? `This build needs ${short.count} ${short.label}.` : null;
}

/** Spend the schematic, the Stat Seal if used, the materials and the fee. Null when anything is short. */
export function debitSchematicBuild(character: Record<string, unknown>, request: SchematicRequest): Record<string, unknown> | null {
    if (schematicCostError(character, request)) return null;
    const { tier, kind } = request.schematic;
    const spend = planSchematicMaterials(tier, kind, request.slot, id => countOwned(character, id));
    if (!spend) return null;
    let next: Record<string, unknown> = { ...character, ryo: whole(character.ryo) - SCHEMATIC_BUILD_FEE[tier] };
    for (const [id, amount] of Object.entries(spend)) next = removeOwned(next, id, amount);
    next = removeOwned(next, request.schematicId, 1);
    if (request.stat) next = removeOwned(next, STAT_SEAL_ID, 1);
    return next;
}

export function rollSchematicBuild(request: SchematicRequest, random: SchematicRandom = randomInt): SchematicRoll | null {
    const { tier, kind, effect } = request.schematic;
    return kind === 'weapon'
        ? rollSchematicWeapon(tier, random, { effect, stat: request.stat })
        : rollSchematicArmor(tier, request.slot ?? 'body', random, { effect });
}

/**
 * The minted piece. It takes the name of the built-in it looks like and stores
 * that id as `lookId`, which the client uses to draw the built-in's art.
 */
export function buildSchematicItem(roll: SchematicRoll): Record<string, unknown> {
    const id = `forged-${roll.tier}-${roll.kind}-${randomUUID().replace(/-/g, '')}`;
    const look = ITEM_CATALOG[roll.look];
    const base = { id, name: look?.name ?? 'Forged Gear', rarity: roll.tier, cost: 0, levelReq: SCHEMATIC_LEVEL[roll.tier], lookId: roll.look };
    if (roll.kind === 'weapon') {
        const weapon = { id, weaponEffect: roll.effect, weaponEffectValue: roll.effectValue };
        const effect = weaponTagEffectText(weapon, roll.effect, roll.effectValue);
        const stat = roll.stat.replace('Offense', '');
        return {
            ...base, slot: 'hand', weaponEp: roll.ep, apCost: 40, weaponRange: roll.range, weaponCooldown: 5,
            weaponEffect: roll.effect, weaponEffectValue: roll.effectValue,
            description: `Built from a schematic. Trains ${stat[0].toUpperCase()}${stat.slice(1)}. [Damage ${roll.ep} EP | ${effect} | 40 AP | Range ${roll.range} | CD 5]`,
            bonuses: { [roll.stat]: roll.offense },
        };
    }
    const gloves = roll.slot === 'hand';
    const special = roll.special ? `${roll.special.kind} ${roll.special.value}${roll.special.bonusKey === 'shield' ? '' : '%'}` : '';
    const bonuses: Record<string, number> = {};
    for (const key of STAT_KEYS) { bonuses[`${key}Offense`] = roll.offense; bonuses[`${key}Defense`] = roll.defense; }
    if (roll.special) bonuses[roll.special.bonusKey] = roll.special.value;
    return {
        ...base, slot: roll.slot,
        // Gloves grant stats and a special, never protection (owner ruling 2026-08-16).
        ...(gloves ? { weaponCooldown: 5 } : { armorQuality: roll.armorQuality, armorReduction: Number(((roll.protection ?? 0) / 100).toFixed(3)) }),
        description: gloves
            ? `Built from a schematic.${special ? ` ${special}.` : ''}`
            : `Built from a schematic. ${roll.protection}% armor protection, combined with other armor and defensive effects with diminishing returns.${special ? ` ${special}.` : ''}`,
        bonuses,
    };
}

/** Building raises gear step unlocks the way buying the look did, or its step drops would stop. */
export function withSchematicGearUnlock(character: Record<string, unknown>, roll: SchematicRoll): Record<string, unknown> {
    const look = ITEM_CATALOG[roll.look];
    return look ? withGearTierUnlock(character, look) : character;
}
