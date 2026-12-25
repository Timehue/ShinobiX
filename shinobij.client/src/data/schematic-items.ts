import type { GameItem } from '../types/combat';
import { SCHEMATIC_SALE_BASIS, SCHEMATIC_SHOP_PRICE } from '../../../shared/schematic-recipes';
import { allSchematicItems, SCHEMATIC_LEVEL, schematicItemId, STAT_SEAL_ID } from '../../../shared/schematic-roll';

const TITLE = { rare: 'Rare', epic: 'Epic', legendary: 'Legendary', mythic: 'Mythic' } as const;
const label = (effect: string) => effect === 'Lifesteal' ? 'Life Steal' : effect;

/**
 * Gear schematics and the Stat Seal (docs/plans/gear-schematics-plan.md B1).
 * A basic schematic is sold: its rarity picks the currency, so rare and epic
 * cost ryo and legendary and mythic cost Fate Shards. An Inscribed schematic
 * guarantees one effect and only ever drops, so it costs 0 and does not sell.
 * A basic one sells back to the shop for a small price (SCHEMATIC_SALE_BASIS):
 * drops hand them out, so buy-back stays far below the shelf price.
 */
export const schematicItems: GameItem[] = [
    ...allSchematicItems().map(({ tier, kind, effect }): GameItem => ({
        id: schematicItemId(tier, kind, effect),
        name: effect ? `Inscribed ${TITLE[tier]} ${kind === 'weapon' ? 'Weapon' : 'Armor'} Schematic: ${label(effect)}` : `${TITLE[tier]} ${kind === 'weapon' ? 'Weapon' : 'Armor'} Schematic`,
        slot: 'item', rarity: tier, cost: effect ? 0 : SCHEMATIC_SHOP_PRICE[tier].amount,
        ...(!effect && SCHEMATIC_SALE_BASIS[tier] ? { saleBasis: SCHEMATIC_SALE_BASIS[tier] } : {}), levelReq: SCHEMATIC_LEVEL[tier], bonuses: {},
        image: `/items/schematic-${tier}${kind === 'armor' ? '-armor' : ''}${effect ? '-inscribed' : ''}-v1.webp`,
        description: `Build it at the Crafter into ${tier === 'epic' ? 'an' : 'a'} ${tier} ${kind === 'weapon' ? 'weapon' : 'armor piece of your choice'}. ${effect
            ? `It always carries ${label(effect)}; its numbers are rolled.`
            : kind === 'armor' && tier !== 'legendary' ? 'Its protection and stats are rolled.' : 'Its effect and numbers are rolled.'} The build also takes ore, timber, fiber${kind === 'armor' ? ', hide' : ''} and ryo. Every roll is kept.`,
    })),
    {
        id: STAT_SEAL_ID, name: 'Stat Seal', slot: 'item', rarity: 'epic', cost: 0, bonuses: {},
        image: '/items/schematic-stat-seal-v1.webp',
        description: 'Add it to a weapon schematic at the Crafter to choose the stat the weapon trains: Ninjutsu, Taijutsu, Bukijutsu or Genjutsu. Without one the stat is rolled. One seal is spent per build.',
    },
];
