import type { GameItem } from '../types/combat';
import { GATHERING_TOOLS } from '../../../shared/gathering-tool-items';
import { COOK_RECIPES } from '../../../shared/cooking-recipes';
import { RESOURCE_GRADES, RESOURCE_ITEMS, resourceItemArt, resourceItemRarity } from '../../../shared/resource-items';
import { gatheringToolArtwork } from '../lib/gathering-tool-art';

function fishDescription(id: string, grade: number) {
    const recipe = COOK_RECIPES.find(row => row.materials.includes(id));
    if (!recipe) return `${RESOURCE_GRADES[grade]} fish. Make Treats at the Crafter.`;
    return `${RESOURCE_GRADES[grade]} fish. Cook ${recipe.materialCount} with ${recipe.herbs} Field Herbs, ${recipe.fuel} fuel and ${recipe.ryo} ryo at the Noodle Den for ${recipe.rations} Ration Packs. Any grade also works in Treats at the Crafter.`;
}

export const outpostItems: GameItem[] = [
    ...GATHERING_TOOLS.map(tool => ({
        id: tool.id, name: tool.name, slot: tool.slot, cost: tool.cost, rarity: tool.rarity,
        serviceItem: true, levelReq: 1, bonuses: {}, image: gatheringToolArtwork(tool.id),
        description: `${tool.slot === 'pickaxe' ? 'Equip to mine rock formations with Veinbreaking.' : tool.slot === 'kama' ? 'Equip to harvest meadow plants with Kama Reaping.' : tool.slot === 'axe' ? 'Equip to fell trees with Skysplit.' : 'Equip to fish at water nodes.'} ${tool.durability === null ? 'Permanent tool. Same gathering rates as a basic tool.' : `Breaks after ${tool.durability} attempts, including unsuccessful attempts.`}`,
    })),
    // Common minerals already exist; their ids and exploration uses stay compatible.
    // Timber is new, so all four of its grades are listed here.
    ...RESOURCE_ITEMS.filter(item => item.grade > 0 || item.activity === 'fishing' || item.activity === 'woodcutting').map(item => ({
        id: item.id, name: item.name, slot: 'item' as const, cost: 0, rarity: resourceItemRarity(item.family, item.grade),
        bonuses: {}, image: item.activity === 'fishing' ? '/items/gather-river-fish.svg' : resourceItemArt(item.family, item.grade),
        description: item.activity === 'fishing'
            ? fishDescription(item.id, item.grade)
            : item.activity === 'woodcutting'
            ? `${['The everyday wood', 'A better wood than pine', 'A hard, heavy wood', 'The finest wood there is'][item.grade]}, split from a felled tree with Skysplit. ${['Any stand gives it, and it burns as forge and cooking fuel.','Any stand can give it.', 'Rich and Master stands give it.', 'Only Master stands give it.'][item.grade]}`
            : `${['Common', 'Fine', 'Superior', 'Pristine'][item.grade]} mineral. Used in grade-specific forging recipes at the Crafter${item.grade > 0 ? '; the Shinobi Outpost refinery breaks it down into Common grade' : ''}.`,
    })),
];
