/**
 * The Hollow Shard shop: what a player can buy with the Hollow Shards a
 * Catacombs run pays. The server owns this list; the browser only names an id.
 *
 * Owner rulings 2026-12-04: the material shelves "are good", named rolls stay
 * at 4,200, the card packs were to be "higher" (300 and 900, then "Keep them"),
 * and small shelves "like throwables" were added (also "Keep them").
 *
 * Every limit is per player. A weekly limit resets with the ISO week and a
 * monthly limit with the calendar month (UTC), the same periods the Clan
 * Exchange uses.
 */

export type CatacombsShopLimit = { kind: 'weekly' | 'monthly'; count: number };

export type CatacombsShopReward =
    /** Materials, by their item catalog id. */
    | { kind: 'items'; itemId: string; count: number }
    /** One Grand Marketplace card pack. `epic` is the pack the game calls Elite. */
    | { kind: 'cardPack'; pack: 'epic' | 'legendary' }
    /** One named-forge roll, kept as rolled. */
    | { kind: 'namedRoll'; gear: 'weapon' | 'armor' };

export type CatacombsShopItem = {
    id: string;
    name: string;
    description: string;
    /** Hollow Shards. */
    cost: number;
    limit: CatacombsShopLimit;
    reward: CatacombsShopReward;
};

const weekly = (count: number): CatacombsShopLimit => ({ kind: 'weekly', count });
const monthly = (count: number): CatacombsShopLimit => ({ kind: 'monthly', count });

export const CATACOMBS_SHOP_ITEMS: readonly CatacombsShopItem[] = [
    // Small shelves (owner 2026-12-04: "smaller priced items like throwables").
    { id: 'shuriken', name: 'Shuriken', description: 'Five Shuriken.',
        cost: 20, limit: weekly(10), reward: { kind: 'items', itemId: 'thrown-shuriken', count: 5 } },
    { id: 'senbon', name: 'Senbon', description: 'Five Senbon.',
        cost: 25, limit: weekly(10), reward: { kind: 'items', itemId: 'thrown-senbon', count: 5 } },
    { id: 'serpent-dust', name: 'Serpent Dust', description: 'Five pouches of Serpent Dust.',
        cost: 25, limit: weekly(10), reward: { kind: 'items', itemId: 'thrown-serpent-dust', count: 5 } },
    { id: 'smoke-bomb', name: 'Smoke Bombs', description: 'Three Smoke Bombs.',
        cost: 25, limit: weekly(10), reward: { kind: 'items', itemId: 'item-smoke-bomb', count: 3 } },
    // Graded gathered materials. The ids are the literal catalog ids, so this file imports nothing.
    { id: 'pristine-iron-sand', name: 'Pristine Iron Sand', description: 'Five measures of Pristine Iron Sand.',
        cost: 150, limit: weekly(4), reward: { kind: 'items', itemId: 'gather-iron-sand-pristine', count: 5 } },
    { id: 'superior-rime-crystal', name: 'Superior Rime Crystal', description: 'One Superior Rime Crystal.',
        cost: 120, limit: weekly(2), reward: { kind: 'items', itemId: 'gather-rime-crystal-superior', count: 1 } },
    { id: 'superior-ember-ore', name: 'Superior Ember Ore', description: 'One Superior Ember Ore.',
        cost: 120, limit: weekly(2), reward: { kind: 'items', itemId: 'gather-ember-ore-superior', count: 1 } },
    { id: 'superior-stormglass', name: 'Superior Stormglass Shard', description: 'One Superior Stormglass Shard.',
        cost: 120, limit: weekly(2), reward: { kind: 'items', itemId: 'gather-stormglass-shard-superior', count: 1 } },
    // Hunt materials.
    { id: 'shadow-pelt', name: 'Shadow Pelts', description: 'Two Shadow Pelts.',
        cost: 150, limit: weekly(2), reward: { kind: 'items', itemId: 'hunt-shadow-pelt', count: 2 } },
    { id: 'legendary-material', name: 'Legendary Material', description: 'One Legendary Material.',
        cost: 250, limit: weekly(2), reward: { kind: 'items', itemId: 'hunt-legendary-material', count: 1 } },
    { id: 'ancient-beast-core', name: 'Ancient Beast Core', description: 'One Ancient Beast Core.',
        cost: 250, limit: weekly(1), reward: { kind: 'items', itemId: 'hunt-ancient-beast-core', count: 1 } },
    { id: 'titan-bone', name: 'Titan Bone', description: 'One Titan Bone.',
        cost: 250, limit: weekly(1), reward: { kind: 'items', itemId: 'hunt-titan-bone', count: 1 } },
    // Card packs, opened the moment they are bought.
    { id: 'elite-card-pack', name: 'Elite Card Pack', description: 'One Elite card pack, opened at once: a top Rare or an Epic card.',
        cost: 300, limit: weekly(3), reward: { kind: 'cardPack', pack: 'epic' } },
    { id: 'legendary-card-pack', name: 'Legendary Card Pack', description: 'One Legendary card pack, opened at once: a Legendary card.',
        cost: 900, limit: weekly(1), reward: { kind: 'cardPack', pack: 'legendary' } },
    // Named rolls. The piece is rolled when it is bought, and every roll is kept.
    { id: 'named-weapon-roll', name: 'Named Weapon Roll', description: 'One named weapon, rolled and kept. Needs level 90.',
        cost: 4200, limit: monthly(1), reward: { kind: 'namedRoll', gear: 'weapon' } },
    { id: 'named-armor-roll', name: 'Named Armor Roll', description: 'One named armor piece for the slot you pick, rolled and kept. Needs level 90.',
        cost: 4200, limit: monthly(1), reward: { kind: 'namedRoll', gear: 'armor' } },
];

export const catacombsShopItem = (id: unknown): CatacombsShopItem | undefined =>
    typeof id === 'string' ? CATACOMBS_SHOP_ITEMS.find((item) => item.id === id) : undefined;
