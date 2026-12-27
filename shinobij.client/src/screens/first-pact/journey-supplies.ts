import { WILD_BINDING_SEALS, wildBindingSeal } from '../../../../shared/wild-binding';
import { PET_FOOD_XP, petFoodAllowance } from '../../../../shared/pet-food';
import { effectiveItemLevelReq, meetsItemLevelReq } from '../../../../shared/item-level-gate';
import { lowbankSells } from '../../../../shared/shop-purchase-contract';
import { starterItems } from '../../data/starter-items';
import { consumableHoldCap } from '../../lib/equipment';
import { itemCountsById } from '../../lib/inventory';
import { discountCost, getShopDiscountPercent } from '../../lib/village-upgrades';
import type { Character } from '../../types/character';
import type { Pet } from '../../types/pet';

const supplies = [
    ...WILD_BINDING_SEALS.map(seal => seal.id),
    'pet-treat', 'elemental-pet-treat', 'ancient-pet-treat',
    'consum-smoke-pellet', 'consum-phantom-charm', 'consum-cleansing-incense', 'consum-thornmail-oil', 'consum-lifeline-elixir', 'consum-second-wind',
    'potion-rejuvenation',
].map(id => starterItems.find(item => item.id === id)!);

export function journeySealCount(character: Pick<Character, 'inventory' | 'itemStacks'>) {
    const held = itemCountsById(character);
    return WILD_BINDING_SEALS.reduce((total, seal) => total + (held.get(seal.id) ?? 0), 0);
}

/** The pack and the shelves both read the regular inventory and the priced item catalog.
 * Only the two everyday seals are sold for ryo here. Other seals remain usable from the bag.
 * A pedlar’s shelf adds the pet battle goods that place is known for, at the regular shop price. */
export function journeySupplies(character: Character, shelf: readonly string[] = []) {
    const held = itemCountsById(character);
    const discount = getShopDiscountPercent(character);
    const wallet = Math.floor(character.ryo);
    const items = supplies.map(item => {
        const count = held.get(item.id) ?? 0;
        const cap = consumableHoldCap(item) ?? 99;
        const seal = wildBindingSeal(item.id);
        const stocked = lowbankSells(item.id) || item.id === 'pet-treat' || item.id === 'potion-rejuvenation' || shelf.includes(item.id);
        const unit = discountCost(item.cost, discount);
        const room = Math.max(0, cap - count);
        const level = effectiveItemLevelReq(item);
        const maximum = stocked && meetsItemLevelReq(item, character.level)
            ? Math.min(room, Math.floor(wallet / unit)) : 0;
        const reason = !stocked ? 'Not sold here' : !meetsItemLevelReq(item, character.level)
            ? 'Requires character level ' + level : !room ? 'Bag full' : !maximum ? 'Not enough ryo' : '';
        return { item, count, cap, seal, stocked, unit, maximum, reason };
    });
    if (shelf.length) items.sort((a, b) => Number(shelf.includes(b.item.id)) - Number(shelf.includes(a.item.id)));
    return { items, discount, wallet };
}

export type JourneySupply = ReturnType<typeof journeySupplies>['items'][number];

export function supplyUse({ seal, item }: JourneySupply): string {
    if (seal) return 'Lower HP and Resolve to improve your odds. Each try uses one seal.';
    if (item.slot === 'potion') return 'Equip for shinobi combat. ' + item.description;
    if (item.id === 'pet-treat') return 'Give one to an owned companion in your party for real-world XP and happiness. Journey levels come from battles.';
    if (item.id.startsWith('consum-')) return 'For arena matches outside the journey. ' + item.description;
    return 'Feed in the Pet Yard. ' + item.description;
}

export const treatXp = PET_FOOD_XP['pet-treat'];

export function journeyTreat(pet: Pet, now: number) {
    const { remaining, resetsAt } = petFoodAllowance(pet,now);
    const reason = pet.level >= pet.maxLevel ? 'At max level' : remaining < treatXp ? 'Food XP resets at midnight UTC' : '';
    return { remaining, resetsAt, reason };
}

export function orderError(code?: string) {
    switch (code) {
        case 'insufficient-funds': return 'You need more ryo for that order.';
        case 'hold-cap': return 'You already carry the maximum.';
        case 'level-required': return 'Your character level is too low for this item.';
        case 'item-not-for-sale': return 'This item is no longer on the shelf.';
        default: return code || 'The shop could not take your order.';
    }
}
