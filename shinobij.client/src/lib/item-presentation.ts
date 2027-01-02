import { HOLLOW_BEAST_CACHE_ID, LEGENDARY_WAR_CRATE_ID } from "../constants/game";
import { VILLAGE_TRANSFER_SCROLL_ID } from "../../../shared/village-transfer";
import { PROFESSION_CHANGE_APPROVAL_ID, PROFESSION_CHANGE_APPROVAL_NAME } from "../../../shared/profession-change";
import type { GameItem } from "../types/combat";
import { isCombatConsumable, isGloveItem, normalizeEquipmentSlot } from "./equipment";
import { parseSchematicItemId, STAT_SEAL_ID } from '../../../shared/schematic-roll';
import { FUEL_IDS } from '../../../shared/cooking-recipes';
import { RESOURCE_ITEMS } from '../../../shared/resource-items';
import { medallionWeapon } from '../../../shared/model-medallions';

export type ItemPresentation = {
    category: string;
    use: string;
    showPlayerSlot: boolean;
    effectLabel: string;
};

export function presentItem(item: GameItem, petFoodXp?: number): ItemPresentation {
    if (medallionWeapon(item.id)) {
        return { category: "Weapon Medallion", use: "Profile → Make Model · New models only",
            showPlayerSlot: false, effectLabel: "Combat style" };
    }
    if (item.id === PROFESSION_CHANGE_APPROVAL_ID) {
        return { category: PROFESSION_CHANGE_APPROVAL_NAME, use: "Choose a new profession in the Grand Marketplace", showPlayerSlot: false, effectLabel: "Change profession" };
    }
    if (item.id === VILLAGE_TRANSFER_SCROLL_ID) {
        return { category: "Village Transfer Scroll", use: "Choose a new village in the Grand Marketplace", showPlayerSlot: false, effectLabel: "Transfer" };
    }
    const schematic = parseSchematicItemId(item.id);
    if (schematic || item.id === STAT_SEAL_ID) {
        const tab = schematic?.kind === 'armor' ? 'Armor' : 'Weapons';
        return { category: schematic ? 'Gear Schematic' : 'Stat Seal', use: `Crafter → ${tab}`, showPlayerSlot: false, effectLabel: 'Crafting Use' };
    }
    const slot = normalizeEquipmentSlot(item.slot);
    if (slot === 'fishingPole' || slot === 'pickaxe' || slot === 'kama' || slot === 'axe') {
        const use = slot === 'pickaxe' ? 'Equip, then mine rock formations on the world map'
            : slot === 'axe' ? 'Equip, then fell trees on the world map'
            : slot === 'kama' ? 'Equip, then harvest meadow plants on the world map'
            : 'Equip, then fish at water nodes on the world map';
        return { category: 'Gathering Tool', use, showPlayerSlot: true, effectLabel: 'Gathering Use' };
    }
    if (FUEL_IDS.some(id => id === item.id)) {
        return { category: 'Crafting Material', use: 'Use as fuel at the Crafter or Noodle Den', showPlayerSlot: false, effectLabel: 'Ingredient Use' };
    }
    const resource = RESOURCE_ITEMS.find(candidate => candidate.id === item.id);
    if (resource) {
        // Every fish grade also makes Treats; only graded (Fine+) minerals refine.
        return { category: resource.activity === 'fishing' ? 'Cooking Ingredient' : 'Crafting Material',
            use: resource.activity === 'fishing' ? 'Cook at the Noodle Den or make Treats in the Crafter'
                : resource.activity === 'mining' && resource.grade > 0 ? 'Spend in the Crafter or refine at the Shinobi Outpost'
                : 'Spend in the Crafter',
            showPlayerSlot: false, effectLabel: 'Ingredient Use' };
    }
    const searchable = `${item.id} ${item.name} ${item.description}`.toLowerCase();
    const weapon = slot === "hand" && !isGloveItem(item);
    const armor = item.armorQuality != null
        || isGloveItem(item)
        || ["head", "body", "waist", "legs", "feet"].includes(slot);
    const petGear = slot === "item" && /pet battle|pet companion|pet's .*slot|pet collar/.test(searchable);
    const craftingMaterial = slot === "item" && (/^hunt-/.test(searchable)
        || /crafting material|used (?:in|to) (?:the )?(?:crafter|forge)|forg(?:e|ing) .*weapon|craft points|combine fragments/.test(searchable));
    const keyItem = slot === "item" && /\bkey\b|\bscroll\b|evolution|awakening stone|ascension stone/.test(searchable);

    if (item.id === LEGENDARY_WAR_CRATE_ID || item.id === HOLLOW_BEAST_CACHE_ID) {
        return { category: "Reward Crate", use: "Open from backpack", showPlayerSlot: false, effectLabel: "Contents" };
    }
    if (petFoodXp) {
        return { category: "Pet Training Item", use: "Feed in Pet Yard", showPlayerSlot: false, effectLabel: "Training Effect" };
    }
    if (slot === "potion") {
        return { category: "Combat Potion", use: "Equip, then drink in battle", showPlayerSlot: true, effectLabel: "Effect" };
    }
    if (slot === "thrown") {
        return { category: "Throwable", use: "Equip, then use in battle", showPlayerSlot: true, effectLabel: "Impact Effect" };
    }
    if (isCombatConsumable(item)) {
        return { category: "Battle Item", use: "Equip to a battle-item slot", showPlayerSlot: true, effectLabel: "Effect" };
    }
    if (weapon) {
        return { category: "Weapon", use: "Equip to fight in PvE and PvP", showPlayerSlot: true, effectLabel: "Weapon Trait" };
    }
    if (armor) {
        return { category: "Armor", use: "Wear for passive protection", showPlayerSlot: true, effectLabel: "Armor Trait" };
    }
    if (slot === "aura") {
        return { category: "Aura Equipment", use: "Equip for passive bonuses", showPlayerSlot: true, effectLabel: "Aura Effect" };
    }
    if (slot === "relic") {
        return { category: "Relic", use: "Equip for passive bonuses", showPlayerSlot: true, effectLabel: "Relic Effect" };
    }
    if (petGear) {
        return { category: "Pet Gear", use: "Manage in Pet Yard", showPlayerSlot: false, effectLabel: "Pet Effect" };
    }
    if (craftingMaterial) {
        return { category: "Crafting Material", use: "Spend in the Crafter", showPlayerSlot: false, effectLabel: "Crafting Use" };
    }
    if (keyItem) {
        return { category: "Key Item", use: "Spend at its related activity", showPlayerSlot: false, effectLabel: "Unlocks" };
    }
    if (slot === "item") {
        return { category: "Utility Item", use: "Used by its related activity", showPlayerSlot: false, effectLabel: "Effect" };
    }
    return { category: "Equipment", use: "Equip for passive bonuses", showPlayerSlot: true, effectLabel: "Equipment Effect" };
}

export function itemBonusIsPercent(stat: string) {
    return /^(Absorb|Reflect|Life Steal|Increase Damage|PvE Damage|PvE Damage Reduction)$/.test(stat) || stat.endsWith(' %');
}

export function formatItemBonus(stat: string, value: number) {
    const isPercent = itemBonusIsPercent(stat);
    return `${value > 0 ? "+" : ""}${value}${isPercent ? "%" : ""}`;
}
