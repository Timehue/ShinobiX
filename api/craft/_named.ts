import { randomInt, randomUUID } from 'node:crypto';
import { NAMED_ITEM_LEVEL_REQ } from '../../shared/item-level-gate.js';
import { debitNamedForgeWallet, NAMED_FORGE_FATE_SHARD_COST } from '../../shared/named-forge-economy.js';
import { namedForgeShortfall, planNamedForgeMaterials } from '../../shared/named-forge-materials.js';
import { countOwned, removeOwned } from './_forge.js';
import {
    NAMED_WEAPON_EP_VALUES, NAMED_WEAPON_TAGS as WEAPON_TAGS,
    NAMED_WEAPON_RANGES, NAMED_WEAPON_OFFENSE, NAMED_WEAPON_TAG_COUNTS, namedWeaponTagStrength,
    NAMED_ARMOR_STATS, NAMED_GAUNTLET_OFFENSE, NAMED_ARMOR_QUALITIES, NAMED_ARMOR_SPECIALS as ARMOR_SPECIALS,
    NAMED_ARMOR_SLOTS as SLOTS,
} from '../../shared/named-forge-roll.js';
import { WEAPON_POISON_TAG_CAP } from '../combat-core/formulas.js';
import { weaponTagEffectText } from '../pvp/_weapon-tags.js';

// The named forge's weapon EP roll, inclusive at both ends.
export { NAMED_WEAPON_EP_MIN, NAMED_WEAPON_EP_MAX } from '../../shared/named-forge-roll.js';

export { NAMED_FORGE_COST } from '../../shared/named-forge-economy.js';

/**
 * Receipts stay string-only for save-schema compatibility, but new entries also
 * carry the minted definition id. That gives a lost-response retry enough data
 * to return the exact item without re-rolling or charging the player again.
 */
export function makeNamedForgeReceipt(token: string, itemId: string): string {
    return `${token}:${itemId}`;
}

export function resolveNamedForgeReplay(
    receiptsRaw: unknown,
    token: string,
    creatorItemsRaw: unknown,
): { matched: boolean; item: Record<string, unknown> | null } {
    const receipts = Array.isArray(receiptsRaw) ? receiptsRaw.filter((value): value is string => typeof value === 'string') : [];
    const receipt = receipts.find((value) => value === token || value.startsWith(`${token}:`));
    if (!receipt) return { matched: false, item: null };

    // Legacy receipts contain only the token. They remain recognized as spent,
    // while every receipt minted from this version onward is fully recoverable.
    const itemId = receipt.slice(token.length + 1);
    if (!itemId) return { matched: true, item: null };
    const creatorItems = Array.isArray(creatorItemsRaw) ? creatorItemsRaw : [];
    const item = creatorItems.find((value): value is Record<string, unknown> =>
        !!value && typeof value === 'object' && !Array.isArray(value) && (value as Record<string, unknown>).id === itemId,
    );
    return { matched: true, item: item ?? null };
}

export type NamedRoll =
    | { kind: 'weapon'; ep: number; range: 3 | 4 | 5; offenseVal: number; tags: Array<{ name: string; percent: number }> }
    | { kind: 'armor'; slot: typeof SLOTS[number]; armorQuality: 'Elite' | 'Legendary' | 'Mythic'; offenseVal: number; defenseVal: number; special: { kind: string; bonusKey: string; value: number } };

const pick = <T>(values: readonly T[]): T => values[randomInt(values.length)];

/**
 * Fisher–Yates. This replaced `[...values].sort(() => randomInt(3) - 1)`, which
 * is the classic broken shuffle: a random comparator does not produce a uniform
 * permutation, and the actual bias depends on V8's sort internals rather than on
 * anything anyone designed. Weapon tags were measurably skewed as a result — a
 * bug, not a balance choice, since the code plainly intended an even draw.
 *
 * Keep it exact. If a paid randomized roll is ever put behind this, Play
 * requires the odds to be disclosed before purchase, and odds cannot be stated
 * for a distribution that depends on a sort implementation.
 */
export function shuffled<T>(values: readonly T[]): T[] {
    const out = [...values];
    for (let i = out.length - 1; i > 0; i -= 1) {
        const j = randomInt(i + 1);
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

// Poison's percent is a potency on its own lower scale, and combat caps a weapon's
// at WEAPON_POISON_TAG_CAP, so store that instead of a 12-40 roll the blade could
// never deliver. Only the stored magnitude changes: which tags are drawn, the draw
// odds, and every other tag's roll are untouched.
const forgedTag = (name: string, percent: number) => ({ name, percent: name === 'Poison' ? Math.min(percent, WEAPON_POISON_TAG_CAP) : percent });

/**
 * `tagCount` is the Fate Cord's choice (docs/coast-of-exiles-plan.md section 7):
 * it fixes how many tags a weapon rolls, one of the counts forging can already
 * roll. Which tags, and every percentage, are still rolled as normal.
 */
export function rollNamedForge(kind: 'weapon' | 'armor', slotRaw?: unknown, options: { tagCount?: number } = {}): NamedRoll {
    if (kind === 'weapon') {
        const tags = shuffled(WEAPON_TAGS);
        const chosen = NAMED_WEAPON_TAG_COUNTS.find((count) => count === options.tagCount);
        const tagCount = chosen ?? pick(NAMED_WEAPON_TAG_COUNTS);
        // 24-27 EP (owner ruling 2026-09-25): around the mythic tier's 25, so a
        // named blade lands 73-80% of a fully maxed 60-AP jutsu. Rolled in
        // half-point steps (owner ruling 2026-10-06), 7 values. Named weapons
        // forged before this keep their 32-34 EP until the reset, which is why
        // WEAPON_EP_CEILING (36) still bounds a player's saved weapon.
        // Tag strengths (owner ruling 2026-10-16): 30-40 alone, 12-22 beside another;
        // Wound 22-30 alone, 15-20 beside another. Combat applies them as rolled.
        return { kind, ep: pick(NAMED_WEAPON_EP_VALUES), range: pick(NAMED_WEAPON_RANGES), offenseVal: randomInt(NAMED_WEAPON_OFFENSE.min, NAMED_WEAPON_OFFENSE.max + 1), tags: tags.slice(0, tagCount).map((name) => {
            const strength = namedWeaponTagStrength(name, tagCount);
            return forgedTag(name, randomInt(strength.min, strength.max + 1));
        }) };
    }
    const slot = SLOTS.includes(slotRaw as typeof SLOTS[number]) ? slotRaw as typeof SLOTS[number] : 'body';
    const special = pick(ARMOR_SPECIALS);
    const raw = special.decimals === 0 ? randomInt(special.min, special.max + 1) : special.min + (randomInt(1_000_000) / 1_000_000) * (special.max - special.min);
    const offense = slot === 'hand' ? NAMED_GAUNTLET_OFFENSE : NAMED_ARMOR_STATS;
    return { kind, slot, armorQuality: pick(NAMED_ARMOR_QUALITIES), offenseVal: randomInt(offense.min, offense.max + 1), defenseVal: randomInt(NAMED_ARMOR_STATS.min, NAMED_ARMOR_STATS.max + 1), special: { kind: special.kind, bonusKey: special.bonusKey, value: Number(raw.toFixed(special.decimals)) } };
}

/**
 * One named roll's full price: the Fate Shards plus every material in
 * shared/named-forge-materials.ts. Null when anything is short — nothing is
 * debited unless everything is.
 */
export function debitNamedForge(character: Record<string, unknown>, kind?: 'weapon' | 'armor'): Record<string, unknown> | null {
    const paid = debitNamedForgeWallet(character);
    if (!paid || !kind) return paid;
    const spend = planNamedForgeMaterials(kind, (id) => countOwned(character, id));
    if (!spend) return null;
    let next = paid;
    for (const [id, amount] of Object.entries(spend)) next = removeOwned(next, id, amount);
    return next;
}

/** Why a roll cannot be paid, in the player's words. */
export function namedForgeCostError(character: Record<string, unknown>, kind: 'weapon' | 'armor'): string | null {
    if (!debitNamedForgeWallet(character)) return `A named ${kind} roll costs ${NAMED_FORGE_FATE_SHARD_COST} Fate Shards.`;
    const short = namedForgeShortfall(kind, (id) => countOwned(character, id));
    return short ? `A named ${kind} roll needs ${short.count} ${short.label}.` : null;
}

export function buildNamedItem(roll: NamedRoll, nameRaw: string, flavorRaw: string) {
    const id = `named-${roll.kind}-${randomUUID().replace(/-/g, '')}`;
    if (roll.kind === 'weapon') {
        const name = nameRaw || 'Named Weapon';
        // What each tag does in combat, not the stored roll: Heal/Shield/Drain are
        // flat by tag count, and the percents are shown after the weapon caps.
        const tagDesc = roll.tags.map((tag) => weaponTagEffectText({ id, weaponTags: roll.tags }, tag.name, tag.percent)).join(', ');
        return { id, name, slot: 'hand', rarity: 'legendary', cost: 0, levelReq: NAMED_ITEM_LEVEL_REQ, description: flavorRaw || `A master-forged weapon. Tags: ${tagDesc}.`, weaponEp: roll.ep, apCost: 40, weaponRange: roll.range, weaponCooldown: 5, weaponTags: roll.tags, flavorText: flavorRaw || undefined, bonuses: { ninjutsuOffense: roll.offenseVal, taijutsuOffense: roll.offenseVal, bukijutsuOffense: roll.offenseVal, genjutsuOffense: roll.offenseVal } };
    }
    const slotLabel = roll.slot === 'hand' ? 'Gloves' : roll.slot[0].toUpperCase() + roll.slot.slice(1);
    let name = nameRaw || `Named ${slotLabel}`; if (roll.slot === 'hand' && !/glove|gauntlet/i.test(name)) name += ' Gauntlets';
    // Hand gear (gauntlets/gloves) grants stats + its special roll — NEVER damage
    // reduction. Owner ruling 2026-08-16, and it matches the built-in gloves, which
    // carry no armorQuality at all. The `gloves` equip slot is deliberately absent
    // from BOTH armour-DR sums (getCharacterArmorRawDR client-side, ARMOR_SLOTS in
    // api/pvp/_multipliers.ts), so stamping armorQuality on a gauntlet only ever
    // produced a description promising a reduction that nothing applied.
    const isGauntlet = roll.slot === 'hand';
    const reduction = roll.armorQuality === 'Elite' ? 6 : roll.armorQuality === 'Legendary' ? 7 : 8;
    // Every special but Shield is a percent ("Absorb 1.2%" heals 1.2% of a hit);
    // without the sign, "Increase Damage 1.2" read as ×1.2.
    const special = `${roll.special.kind} ${roll.special.value}${roll.special.bonusKey === 'shield' ? '' : '%'}`;
    const description = flavorRaw || (isGauntlet
        ? `A master-forged pair of gauntlets. ${special}.`
        : `A master-forged ${slotLabel.toLowerCase()} piece. ${reduction}% armor protection, combined with other armor and defensive effects with diminishing returns. ${special}.`);
    // Forged gear sits ABOVE mythic on the ladder — it is the last equipment a
    // character earns, so it is gated at 90 (owner ruling 2026-08-17). The
    // `rarity` string stays 'legendary' because the rarity vocabulary is shared
    // with the shop/pack tables and a new value would ripple through both; the
    // `named-*` id prefix is what marks the tier, and shared/item-level-gate.ts
    // resolves it to NAMED_ITEM_LEVEL_REQ. Was 30.
    return { id, name, slot: roll.slot, rarity: 'legendary', ...(isGauntlet ? {} : { armorQuality: roll.armorQuality }), cost: 0, levelReq: NAMED_ITEM_LEVEL_REQ, description, flavorText: flavorRaw || undefined, bonuses: { ninjutsuOffense: roll.offenseVal, taijutsuOffense: roll.offenseVal, bukijutsuOffense: roll.offenseVal, genjutsuOffense: roll.offenseVal, ninjutsuDefense: roll.defenseVal, taijutsuDefense: roll.defenseVal, bukijutsuDefense: roll.defenseVal, genjutsuDefense: roll.defenseVal, [roll.special.bonusKey]: roll.special.value } };
}
