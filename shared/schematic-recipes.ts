import { FUEL_IDS } from './cooking-recipes.js';
import { craftMaterialName, gradedCraftMaterial, planCraftIngredients, type CraftIngredient } from './crafting-recipes.js';
import { resourceItemId, type ResourceGrade } from './resource-items.js';
import { resourceIngredientCount } from './resource-material-cost.js';
import { WEEKLY_BOSS_CORE_ID } from './stacked-materials.js';
import type { SchematicArmorSlot, SchematicKind, SchematicTier } from './schematic-roll.js';

/*
 * What one schematic build spends besides the schematic itself
 * (docs/plans/gear-schematics-plan.md B2, B5, B7). A build draws on every
 * gathering job: Iron Sand from mining, Timber from woodcutting, Binding Fiber
 * from harvesting, and hides from hunting for armor. The grade needed rises
 * with the tier, and a higher grade always stands in, spent lowest first.
 *
 * Every number is an owner-review proposal and lives here.
 */

const TIER_GRADE: Readonly<Record<SchematicTier, ResourceGrade>> = { rare: 1, epic: 2, legendary: 3, mythic: 3 };
const row = (ids: readonly string[], count: number, label: string): CraftIngredient => ({ ids, count: resourceIngredientCount(ids, count), label });
const one = (id: string, count: number) => row([id], count, craftMaterialName(id));
const RELICS = ['dungeon-legendary-relic', 'warforged-relic', 'veil-of-the-hollow'] as const;
const relicOrCore = () => row([...RELICS, WEEKLY_BOSS_CORE_ID], 1, 'Dungeon / Warforged / Hollow relic or Weekly Boss Core');
const ELEMENTAL = ['gather-rime-crystal', 'gather-ember-ore', 'gather-stormglass-shard'] as const;

/** The ryo fee paid with the build. Rare to legendary are the Crafter's old fees. */
export const SCHEMATIC_BUILD_FEE: Readonly<Record<SchematicTier, number>> = { rare: 24_000, epic: 56_000, legendary: 140_000, mythic: 220_000 };

/**
 * What a shop pays for a built piece. Built gear has cost 0, so the half-cost
 * rule would pay nothing. Always below the build fee, so no loop exists.
 */
export const SCHEMATIC_GEAR_SELL_RYO: Readonly<Record<SchematicTier, number>> = { rare: 1_500, epic: 4_000, legendary: 10_000, mythic: 20_000 };

/** Shop price of a basic schematic. Fate Shard shelves show the odds first. The Fate Shard prices are the owner's (2026-12-25). */
export const SCHEMATIC_SHOP_PRICE: Readonly<Record<SchematicTier, { currency: 'ryo' | 'fateShards'; amount: number }>> = {
    rare: { currency: 'ryo', amount: 12_000 }, epic: { currency: 'ryo', amount: 25_000 },
    legendary: { currency: 'fateShards', amount: 50 }, mythic: { currency: 'fateShards', amount: 60 },
};

/**
 * What a shop pays for an unbuilt basic schematic: half of this, like any shelf
 * item (owner, 2026-11-05: what the shop sells, it buys back). Kept far below
 * the shelf price because drops hand schematics out for free. Legendary and
 * mythic ones cost Fate Shards and sell for half that number in ryo, as every
 * Fate Shard item does. Inscribed schematics cost 0 and do not sell.
 */
export const SCHEMATIC_SALE_BASIS: Readonly<Partial<Record<SchematicTier, number>>> = { rare: 1_000, epic: 2_500 };

/** Catacombs prices, in Hollow Shards. No purchase limits (owner ruling). */
export const SCHEMATIC_HOLLOW_SHARD_PRICE = { rare: 150, epic: 300, legendary: 600, mythic: 900, inscribedLegendary: 1_500, statSeal: 200 } as const;

// Raised by the owner on 2026-12-25, against what a maxed player gathers in a
// day. Pristine Iron Sand kept its counts: it already took days. Iron, Timber,
// Binding Fiber and fuel here are before the 1.5x gathered-material cost.
const WEAPON = {
    rare: { iron: 24, timber: 24, fiber: 16, fuel: 2 },
    epic: { iron: 42, timber: 30, fiber: 24, fuel: 2 },
    legendary: { iron: 24, timber: 30, fiber: 32, fuel: 3 },
    mythic: { iron: 30, timber: 42, fiber: 40, fuel: 4 },
} as const;
/** Counts are body / legs / smaller slots. */
const ARMOR = {
    rare: { iron: [24, 20, 16], hide: [8, 6, 4], fiber: 12, timber: 12, thread: 0 },
    epic: { iron: [36, 28, 24], hide: [8, 6, 4], fiber: 16, timber: 16, thread: 1 },
    legendary: { iron: [18, 14, 12], hide: [8, 6, 4], fiber: 24, timber: 16, thread: 2 },
} as const;
const HIDES = {
    rare: ['hunt-torn-hide', 'hunt-frost-pelt', 'hunt-shadow-pelt'],
    epic: ['hunt-frost-pelt', 'hunt-shadow-pelt'],
    legendary: ['hunt-shadow-pelt'],
} as const;

/** The ingredient rows of one build. Empty when the tier cannot build that kind. */
export function schematicIngredients(tier: SchematicTier, kind: SchematicKind, slot?: SchematicArmorSlot | null): CraftIngredient[] {
    const grade = TIER_GRADE[tier];
    if (kind === 'weapon') {
        const need = WEAPON[tier];
        const rows = [
            gradedCraftMaterial('gather-iron-sand', grade, need.iron),
            gradedCraftMaterial('gather-timber', grade, need.timber),
            one('gather-binding-fiber', need.fiber),
            row(FUEL_IDS, need.fuel, 'Forge fuel'),
        ];
        if (tier === 'epic') {
            const minerals = ([2, 3] as ResourceGrade[]).flatMap(g => ELEMENTAL.map(family => resourceItemId(family, g)));
            rows.push(row([...minerals, WEEKLY_BOSS_CORE_ID], 1, 'Superior Rime Crystal / Ember Ore / Stormglass (or better), or a Weekly Boss Core'));
        }
        if (tier === 'legendary') rows.push(relicOrCore());
        if (tier === 'mythic') rows.push(row(RELICS, 1, 'Dungeon / Warforged / Hollow relic'), one('hunt-legendary-material', 1));
        return rows;
    }
    if (tier === 'mythic') return [];
    const need = ARMOR[tier];
    const size = slot === 'body' ? 0 : slot === 'legs' ? 1 : 2;
    const hides = HIDES[tier];
    const rows = [
        gradedCraftMaterial('gather-iron-sand', grade, need.iron[size]),
        row(hides, need.hide[size], hides.map(craftMaterialName).join(' / ')),
        one('gather-binding-fiber', need.fiber),
        gradedCraftMaterial('gather-timber', grade, need.timber),
    ];
    if (need.thread) rows.push(one('gather-shadow-thread', need.thread));
    if (tier === 'legendary') rows.push(relicOrCore());
    return rows;
}

/** The exact items one build would spend, or null when something is short. */
export function planSchematicMaterials(tier: SchematicTier, kind: SchematicKind, slot: SchematicArmorSlot | null, owned: (id: string) => number): Record<string, number> | null {
    const rows = schematicIngredients(tier, kind, slot);
    return rows.length ? planCraftIngredients(rows, owned, 1) : null;
}

/** The first ingredient row the player is short on, for a precise refusal. */
export function schematicShortfall(tier: SchematicTier, kind: SchematicKind, slot: SchematicArmorSlot | null, owned: (id: string) => number): CraftIngredient | null {
    for (const ingredient of schematicIngredients(tier, kind, slot)) {
        const have = ingredient.ids.reduce((sum, id) => sum + Math.max(0, Math.floor(owned(id))), 0);
        if (have < ingredient.count) return ingredient;
    }
    return null;
}
