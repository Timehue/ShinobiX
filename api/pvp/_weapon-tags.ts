/*
 * What a weapon swing's tags really do, in words, for the server's own item
 * text: the forged Named Weapon description (api/craft/_named.ts) and the Sunscar
 * Exchange listing (api/festival/_exchange-assets.ts).
 *
 * The numbers come from the same formulas applyJutsu uses for a swing
 * (api/pvp/move.ts). A swing has no bloodline rank and resolves its tag percents
 * at JUTSU_MAX_LEVEL, so:
 *   - Heal, Shield and Drain are flat. A Named Weapon follows its distinct tag
 *     count (450 / 225, Drain 150 / 75), a built-in uses its authored amount, and
 *     anything else gets the mastery-0 amount.
 *   - A Named Weapon's percent tags apply as rolled (owner ruling 2026-10-16),
 *     bounded only by the forge's top roll. Other weapons' amp tags answer to
 *     WEAPON_AMP_TAG_CAP and their Wound to the basic-rank Wound cap. Poison
 *     answers to WEAPON_POISON_TAG_CAP everywhere.
 * The text used to print the stored percent, so an Exchange listing read
 * "Heal 37%" for a flat 450 HP.
 * The client mirror is shinobij.client/src/lib/weapon-effect-display.ts.
 */
import { ITEM_CATALOG } from './_item-catalog.js';
import { CAPPED_AMP_TAGS, TAG_ALIASES } from './_tags.js';
import { isForgedNamedWeaponId } from '../../shared/named-forge-roll.js';
import { parseMintedGearId, SCHEMATIC_WEAPONS } from '../../shared/schematic-roll.js';
import {
    drainTick,
    healAmountForMastery,
    HEAL_FLAT,
    JUTSU_MAX_LEVEL,
    poisonPercentForTag,
    scaledTagPercent,
    shieldAmountForMastery,
    SHIELD_FLAT,
    WEAPON_POISON_TAG_CAP,
    WOUND_HARD_CAP_PCT,
    weaponAmpTagCap,
    weaponDrainTick,
    weaponFlatTagAmount,
    woundCapForJutsu,
} from '../combat-core/formulas.js';

export type CatalogWeaponFlat = Partial<Record<'Heal' | 'Shield', number>>;

/**
 * A BUILT-IN catalog weapon's authored flat Heal/Shield (owner ruling 2026-10-06):
 * built-ins sit on a rarity/level ladder, so the Frostfang Oathblade (legendary)
 * shields 300 and the Glacier King Cleaver (mythic) 400, as their cards say. Only
 * ITEM_CATALOG entries qualify — a player-authored item's value is a clamped
 * percent, not a flat amount — and the jutsu ceiling (HEAL_FLAT/SHIELD_FLAT) bounds it.
 */
export function catalogWeaponFlatTags(itemId: unknown, definition?: { weaponEffect?: unknown; weaponEffectValue?: unknown } | null): CatalogWeaponFlat | undefined {
    // A schematic-built weapon is not in the catalog: its Shield is the amount
    // it rolled, held to its tier's range by the tier in its server-minted id.
    const minted = parseMintedGearId(itemId);
    if (minted) {
        const range = minted.kind === 'weapon' ? SCHEMATIC_WEAPONS[minted.tier].shield : null;
        const rolled = Number(definition?.weaponEffectValue);
        if (!range || definition?.weaponEffect !== 'Shield' || !(rolled > 0)) return undefined;
        return { Shield: Math.min(SHIELD_FLAT, range.max, Math.max(range.min, Math.floor(rolled))) };
    }
    const item = typeof itemId === 'string' ? ITEM_CATALOG[itemId] : undefined;
    const tag = item?.weaponEffect;
    const value = Number(item?.weaponEffectValue);
    if ((tag !== 'Heal' && tag !== 'Shield') || !(value > 0)) return undefined;
    return { [tag]: Math.min(tag === 'Heal' ? HEAL_FLAT : SHIELD_FLAT, value) };
}

type WeaponLike = { id?: unknown; weaponEffect?: unknown; weaponTags?: unknown };

const canonical = (name: string) => TAG_ALIASES[name] ?? name;

/** Tags applyJutsu resolves without reading a percent: the text names them, no number. */
export const WEAPON_TAGS_WITHOUT_MAGNITUDE: ReadonlySet<string> = new Set([
    'Pierce', 'Stun', 'Barrier', 'Push', 'Pull',
    'Debuff Prevent', 'Buff Prevent', 'Cleanse Prevent', 'Clear Prevent', 'Stun Prevent',
]);

/** Distinct tags a swing carries: its weaponTags plus a legacy weaponEffect. */
export function weaponDistinctTagCount(item: WeaponLike): number {
    const names = new Set<string>();
    for (const tag of Array.isArray(item.weaponTags) ? item.weaponTags : []) {
        const name = tag && typeof tag === 'object' ? (tag as { name?: unknown }).name : undefined;
        if (typeof name === 'string' && name) names.add(canonical(name));
    }
    if (typeof item.weaponEffect === 'string' && item.weaponEffect) names.add(canonical(item.weaponEffect));
    return names.size;
}

/** One tag on a swing of `item`, as the player should read it ("Wound 25% of damage dealt"). */
export function weaponTagEffectText(item: WeaponLike, rawName: string, rawPercent: unknown): string {
    const name = canonical(rawName);
    const percent = Number(rawPercent) || 0;
    const named = isForgedNamedWeaponId(item.id);
    const count = weaponDistinctTagCount(item);
    const builtIn = named ? undefined : catalogWeaponFlatTags(item.id, item as { weaponEffect?: unknown; weaponEffectValue?: unknown });
    if (name === 'Heal') return `Heal ${named ? weaponFlatTagAmount(count) : builtIn?.Heal ?? healAmountForMastery(0, 1)} HP`;
    if (name === 'Shield') return `Shield ${named ? weaponFlatTagAmount(count) : builtIn?.Shield ?? shieldAmountForMastery(0)}`;
    if (name === 'Drain') return `Drain ${named ? weaponDrainTick(count) : drainTick(0)} HP + chakra per turn`;
    if (WEAPON_TAGS_WITHOUT_MAGNITUDE.has(name)) return name;
    // A missing percent resolves like combat: 30 on the amp scale, 6 for Poison.
    if (name === 'Poison') return `Poison ${poisonPercentForTag(percent, JUTSU_MAX_LEVEL, {}, WEAPON_POISON_TAG_CAP)}%`;
    // The same caps combat reads: a named blade applies its roll, the rest 35 / 25.
    const swing = { weaponSwing: true, isUtility: false, namedWeaponSwing: named };
    const pct = Math.floor(scaledTagPercent(percent, JUTSU_MAX_LEVEL, name, undefined, CAPPED_AMP_TAGS, weaponAmpTagCap(swing)));
    if (name === 'Wound') return `Wound ${Math.min(pct, woundCapForJutsu(swing), WOUND_HARD_CAP_PCT)}% of damage dealt`;
    return `${name} ${pct}%`;
}
