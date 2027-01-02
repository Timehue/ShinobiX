import { NON_STORY_RELICS } from '../../../shared/relics';
import { MODEL_MEDALLIONS } from '../../../shared/model-medallions';
import { outpostItems } from './outpost-items';
import { schematicItems } from './schematic-items';
import { buildGearSteps } from '../../../shared/gear-steps';
import { withShopPrice } from '../../../shared/shop-pricing';
/*
 * starterItems — the full catalog of canonical game items (armor / weapons /
 * consumables / event-specific drops / hunting materials).
 *
 * Pure data. The only non-literal reference is AURA_SPHERE_ITEM_ID which
 * lives in ./constants/game so it stays consistent across the codebase.
 *
 * Extracted from App.tsx as a Pass-3 / data-table move so the monolith
 * shrinks without behavior change.
 */

import { VILLAGE_TRANSFER_SCROLL_ID, VILLAGE_TRANSFER_SCROLL_NAME, VILLAGE_TRANSFER_SCROLL_IMAGE, VILLAGE_TRANSFER_COST, VILLAGE_TRANSFER_LEVEL } from "../../../shared/village-transfer";
import type { GameItem } from "../types/combat";
import { AURA_SPHERE_ITEM_ID, HOLLOW_BEAST_CACHE_ID } from "../constants/game";
import { petCollars, petPvpGear, petPveGear, petConsumables } from "./pet-config";
import {
    PROFESSION_CHANGE_APPROVAL_COST,
    PROFESSION_CHANGE_APPROVAL_ID,
    PROFESSION_CHANGE_APPROVAL_NAME,
    PROFESSION_CHANGE_LEVEL,
    PROFESSION_CHANGE_SCROLL_IMAGE,
} from "../../../shared/profession-change";

const petItemImage = (id: string) => `/items/item-${id}-v1.webp`;

type LegendarySetEffect = "damagePercent" | "pveDamagePercent" | "absorbPercent" | "lifeStealPercent" | "shield" | "reflectPercent";

/** The same bonus on all eight offense and defense stats (standard armor tiers). */
function allStats(n: number): GameItem["bonuses"] {
    return { ninjutsuOffense: n, taijutsuOffense: n, bukijutsuOffense: n, genjutsuOffense: n, ninjutsuDefense: n, taijutsuDefense: n, bukijutsuDefense: n, genjutsuDefense: n };
}

function legendarySetBonuses(effect: LegendarySetEffect, value: number, offense = 30): GameItem["bonuses"] {
    return {
        ninjutsuOffense: offense,
        taijutsuOffense: offense,
        bukijutsuOffense: offense,
        genjutsuOffense: offense,
        ninjutsuDefense: 30,
        taijutsuDefense: 30,
        bukijutsuDefense: 30,
        genjutsuDefense: 30,
        [effect]: value,
    };
}

const damageSetDescription = "Adds 1% to your damage bonus. Applies while this piece is equipped.";
const absorbSetDescription = "Heals you for 1% of incoming post-shield damage. Applies while this piece is equipped.";
const lifestealSetDescription = "Heals you for 1% of damage dealt by damaging attacks. Applies while this piece is equipped.";
const shieldSetDescription = "Adds 100 shield at the start of combat, up to your shield cap. Applies while this piece is equipped.";
const reflectSetDescription = "Reflects 1% of incoming post-shield damage back at the attacker. Applies while this piece is equipped.";
const pveSetDescription = "Adds 1.5% damage against PvE enemies, with no bonus against players. Applies while this piece is equipped.";

// Save IDs use slot names, while the art follows the displayed piece.
// Keep the shop order stable, including Sennin's five-piece set.
function legendarySet(prefix: string, title: string, description: string, effect: LegendarySetEffect, value: number, art = prefix): GameItem[] {
    function piece(suffix: string, label: string, slot: GameItem["slot"]): GameItem {
        const id = prefix + "-" + suffix;
        const name = title + " " + label;
        const image = "/items/shop-" + art + "-" + label.toLowerCase() + "-v1.webp";
        if (slot === "hand") {
            return { id, name, image, slot, rarity: "legendary", cost: 150, description, levelReq: 40,
                weaponCooldown: 5, bonuses: legendarySetBonuses(effect, value, 75) };
        }
        return { id, name, image, slot, rarity: "legendary", cost: 150, description, armorQuality: "Legendary",
            levelReq: 40, bonuses: legendarySetBonuses(effect, value) };
    }
    const set = [piece("crown", "Crown", "head")];
    if (prefix !== "sennin") set.push(piece("gloves", "Gauntlets", "hand"));
    set.push(piece("chest", "Mantle", "body"), piece("waist", "Obi", "waist"), piece("legs", "Greaves", "legs"),
        piece("feet", prefix === "sennin" ? "Sandals" : "Sabatons", "feet"));
    return set;
}

// The shop uses a fixed progression for each tier. Individual pieces retain
// their own names, costs, effects and artwork.
function armorTier(rarity: GameItem["rarity"], armorQuality: GameItem["armorQuality"], levelReq: number, stat: number, revision = 2) {
    return (id: string, name: string, slot: GameItem["slot"], cost: number, description: string): GameItem => ({
        id, name, slot, rarity, cost, image: "/items/shop-" + id + "-v" + revision + ".webp",
        description, armorQuality, levelReq, bonuses: allStats(stat),
    });
}

const standardArmor = armorTier("common", "Standard", 1, 10);
const reinforcedArmor = armorTier("uncommon", "Reinforced", 5, 14);
const rareArmor = armorTier("rare", "Rare", 20, 20);
const eliteArmor = armorTier("epic", "Elite", 25, 25, 1);

function weaponTier(rarity: GameItem["rarity"], weaponEp: number, levelReq: number, revision: number) {
    return (id: string, name: string, cost: number, weaponEffect: GameItem["weaponEffect"], weaponEffectValue: number,
        bonuses: GameItem["bonuses"], description: string, image = "/items/shop-" + id + "-v" + revision + ".webp"): GameItem => ({
        id, name, slot: "hand", rarity, cost, image, description,
        weaponRange: 4, weaponCooldown: 5, weaponEp, levelReq, weaponEffect, weaponEffectValue, bonuses,
    });
}

const commonWeapon = weaponTier("common", 14, 1, 2);
const rareWeapon = weaponTier("rare", 17, 10, 2);
const epicWeapon = weaponTier("epic", 19, 25, 2);
const legendaryWeapon = weaponTier("legendary", 22, 40, 1);
const mythicWeapon = weaponTier("mythic", 25, 55, 1);

const baseStarterItems: GameItem[] = [
    {
        id: "shinobi-vest",
        name: "Shinobi Vest",
        slot: "body",
        rarity: "common",
        // 2026-10 rebalance: 60 (was 180). At 180 the vest cost more than the
        // 150-ryo robe while giving a quarter of its stats.
        cost: 60,
        image: "/items/starter-shinobi-vest-v2.webp",
        description: "Light armor for rookie shinobi.",
        bonuses: { taijutsuDefense: 20 },
    },
    {
        id: AURA_SPHERE_ITEM_ID,
        name: "Aura Sphere",
        slot: "aura",
        rarity: "legendary",
        cost: 0,
        image: "/items/shop-aura-sphere-v1.webp",
        description: "An elder-gifted sphere that unlocks the Aura Sphere menu while equipped.",
        bonuses: {},
    },
    ...NON_STORY_RELICS,
    {
        id: "pet-treat",
        name: "Treats",
        slot: "item",
        rarity: "common",
        cost: 400,
        image: "/items/shop-pet-treats-v1.webp",
        description: "A simple pet snack. Feed to a selected pet for +100 pet XP.",
        bonuses: {},
    },
    {
        id: "elemental-pet-treat",
        name: "Elemental Treats",
        slot: "item",
        rarity: "rare",
        cost: 0,
        image: "/items/shop-elemental-pet-treats-v1.webp",
        description: "Crafted only at the Crafter. A chakra-infused pet snack. Feed to a selected pet for +250 pet XP.",
        bonuses: {},
    },
    {
        id: "ancient-pet-treat",
        name: "Ancient Treats",
        slot: "item",
        rarity: "epic",
        cost: 0,
        image: "/items/shop-ancient-pet-treats-v1.webp",
        description: "Crafted only at the Crafter. An old-world pet delicacy. Feed to a selected pet for +500 pet XP.",
        bonuses: {},
    },
    // Wild binding seals. Their battle thresholds and bonuses live in the
    // shared wild-binding contract; the item catalog owns acquisition only.
    {
        id: "beast-seal-worn",
        name: "Worn Beast Seal",
        slot: "item",
        rarity: "common",
        cost: 80,
        serviceItem: true,
        levelReq: 1,
        image: "/items/beast-seal-worn.webp",
        description: "A weathered binding talisman. Binds a wild companion at base odds. It holds better the weaker the pet is.",
        bonuses: {},
    },
    {
        id: "beast-seal-reinforced",
        name: "Reinforced Beast Seal",
        slot: "item",
        rarity: "uncommon",
        cost: 240,
        serviceItem: true,
        levelReq: 1,
        image: "/items/beast-seal-reinforced.webp",
        description: "A layered binding talisman. Binds a wild companion at 1.3x odds. It holds better the weaker the pet is.",
        bonuses: {},
    },
    {
        id: "beast-seal-tempered",
        name: "Tempered Beast Seal",
        slot: "item",
        rarity: "rare",
        cost: 0,
        serviceItem: true,
        image: "/items/beast-seal-tempered.webp",
        description: "A heat-set binding talisman found in Ancient Chests. Binds at 1.6x odds.",
        bonuses: {},
    },
    {
        id: "beast-seal-master",
        name: "Master Beast Seal",
        slot: "item",
        rarity: "epic",
        cost: 0,
        serviceItem: true,
        image: "/items/beast-seal-master.webp",
        description: "A masterwork binding talisman of Stormglass, Heartwood Bark and Shadow Thread or a hunted Shadow Pelt. Binds at 2x odds.",
        bonuses: {},
    },
    {
        id: "beast-seal-ancient",
        name: "Ancient Beast Seal",
        slot: "item",
        rarity: "legendary",
        cost: 15,
        serviceItem: true,
        levelReq: 1,
        image: "/items/beast-seal-ancient.webp",
        description: "An old-world binding talisman sold in the Grand Marketplace for Fate Shards. Binds at 2.5x odds.",
        bonuses: {},
    },
    {
        id: "territory-control-scroll",
        name: "Territory Control Scroll",
        slot: "item",
        rarity: "rare",
        // cost: 0 → not sold in the shop. Its one source is a Clan War PvP win.
        cost: 0,
        image: "/items/item-territory-control-scroll-v1.webp",
        description: "A clan territory scroll used to claim sectors, restore sector HP, and reinforce control. Earned through finalized Clan War shinobi PvP battles.",
        bonuses: {},
    },
    {
        id: "golden-apple",
        name: "Golden Apple",
        slot: "item",
        rarity: "legendary",
        cost: 40,
        image: "/items/shop-golden-apple-v1.webp",
        description: "A Grand Marketplace pet feast. Feed to a selected pet for +2000 pet XP.",
        bonuses: {},
    },
    {
        id: PROFESSION_CHANGE_APPROVAL_ID,
        name: PROFESSION_CHANGE_APPROVAL_NAME,
        slot: "item",
        rarity: "legendary",
        cost: PROFESSION_CHANGE_APPROVAL_COST,
        levelReq: PROFESSION_CHANGE_LEVEL,
        serviceItem: true,
        image: PROFESSION_CHANGE_SCROLL_IMAGE,
        description: "Requires level 20 and a chosen profession. Use in the Grand Marketplace to switch to either other profession. Consumes one scroll and starts the new profession at Rank 1 with 0 XP and no mastery. Previous profession progress does not carry over.",
        bonuses: {},
    },
    {
        id: VILLAGE_TRANSFER_SCROLL_ID,
        name: VILLAGE_TRANSFER_SCROLL_NAME,
        slot: "item",
        rarity: "legendary",
        cost: VILLAGE_TRANSFER_COST,
        levelReq: VILLAGE_TRANSFER_LEVEL,
        serviceItem: true,
        image: VILLAGE_TRANSFER_SCROLL_IMAGE,
        description: "Requires level 100 and a completed village story. Use in the Grand Marketplace to choose a new home village. Consumes one scroll; preserves your character and story progress.",
        bonuses: {},
    },
    // -- Evolution stones (Grand Marketplace — Fate Shards) --------------------
    // Consumed by /api/pet/evolve to evolve a starter pet one rarity tier. The
    // Awakening Stone powers the first evolution (Lv 50, Standard→Rare); the
    // Ascension Stone the second (Lv 90, Rare→Legendary). Legendary/mythic
    // rarity keeps them in the Grand Marketplace (bought with Fate Shards). See
    // data/pet-evolutions.ts + docs/pet-starter-evolution-plan.md.
    {
        id: "evo-stone-awakening",
        name: "Awakening Stone",
        slot: "item",
        rarity: "legendary",
        cost: 150,
        image: "/items/shop-awakening-stone-v1.webp",
        description: "A pulsing chakra stone. Use it in the Pet Yard to evolve a Level 50+ starter pet from Standard to Rare.",
        bonuses: {},
    },
    {
        id: "evo-stone-ascension",
        name: "Ascension Stone",
        slot: "item",
        rarity: "mythic",
        cost: 400,
        image: "/items/shop-ascension-stone-v1.webp",
        description: "A radiant chakra stone. Use it in the Pet Yard to evolve a Level 90+ Rare starter pet to Legendary.",
        bonuses: {},
    },
    // Glow collars — one buyable item per collar color (see petCollars). Each
    // wraps the pet in a differently colored battle aura when equipped in the
    // Pet Yard. Cosmetic only (no bonuses); buy once with Fate Shards in the
    // Grand Marketplace, then equip on any pet. Legendary/mythic rarity keeps
    // them in the Grand Marketplace; cost is in Fate Shards.
    ...petCollars.map((collar): GameItem => ({
        id: collar.id,
        image: petItemImage(collar.id),
        name: collar.name,
        slot: "item",
        rarity: collar.rarity,
        cost: collar.cost,
        description: `A chakra-threaded pet collar. Equip it in a pet's Collar slot to wrap the pet in a glow colored ${collar.tint} during pet battles and when it's summoned into a PvE fight.`,
        bonuses: {},
    })),
    // PVP battle gear — one buyable item per gear (see petPvpGear). Each grants
    // stat modifiers applied to the pet in pet arena battles when equipped in
    // the PVP slot. Sold for Fate Shards in the Grand Marketplace; buy once, equip
    // on any pet (the last copy stays while a pet wears it: api/pet/_pet-unlocks.ts).
    ...petPvpGear.map((gear): GameItem => ({
        id: gear.id,
        image: petItemImage(gear.id),
        name: gear.name,
        slot: "item",
        rarity: gear.rarity,
        cost: gear.cost,
        description: `Pet battle gear. ${gear.desc} while equipped in a pet's PVP slot. Boosts your pet in pet arena battles.`,
        bonuses: {},
    })),
    // PVE companion gear — boosts the pet when summoned into a PvE ninja fight
    // (see petPveGear). Consumable: equip it in a pet's PVE slot and it breaks
    // after 20 summons. Sold here for ryo and craftable in the Crafter.
    ...petPveGear.map((gear): GameItem => ({
        id: gear.id,
        image: petItemImage(gear.id),
        name: gear.name,
        slot: "item",
        rarity: gear.rarity,
        cost: gear.cost,
        description: `Pet companion gear (PVE slot). While summoned into a PvE fight: ${gear.desc}. Wears out after 20 summons.`,
        bonuses: {},
    })),
    // Battle consumables — one-use boosts equipped in a pet's Consumable slot,
    // spent the next time the pet fights (pet battle or PvE summon).
    ...petConsumables.map((c): GameItem => ({
        id: c.id,
        image: petItemImage(c.id),
        name: c.name,
        slot: "item",
        rarity: c.rarity,
        cost: c.cost,
        description: `Pet battle consumable (Consumable slot). ${c.desc}. Consumed for the pet battle even if its effect never triggers. When summoned in PvE instead, the pet consumes it to restore 25% of your max HP. Single use.`,
        bonuses: {},
    })),
    // -- Hunting materials ----------------------------------------------------
    { id: "hunt-beast-meat", name: "Beast Meat", slot: "item", rarity: "common", cost: 0, image: "/items/hunt-beast-meat-v1.webp", description: "Coarse meat carved from a wild beast. Cooks into rations at the Noodle Den, goes into pet treats, Attack Pills and Thornmail Oil at the Crafter, and is the first Hunter rank turn-in.", bonuses: {} },
    { id: "hunt-torn-hide", name: "Torn Hide", slot: "item", rarity: "common", cost: 0, image: "/items/hunt-torn-hide-v1.webp", description: "Ragged hide stripped from a forest creature. Crafting material.", bonuses: {} },
    { id: "hunt-small-fang", name: "Small Fang", slot: "item", rarity: "common", cost: 0, image: "/items/hunt-small-fang-v1.webp", description: "A sharp fang from a minor beast. Crafting material.", bonuses: {} },
    { id: "hunt-cracked-horn", name: "Cracked Horn", slot: "item", rarity: "common", cost: 0, image: "/items/hunt-cracked-horn-v1.webp", description: "A broken horn from a wild animal. Crafting material.", bonuses: {} },
    { id: "hunt-wild-feather", name: "Wild Feather", slot: "item", rarity: "common", cost: 0, image: "/items/hunt-wild-feather-v1.webp", description: "A large feather from a forest bird of prey. Crafting material.", bonuses: {} },
    { id: "hunt-wolf-fang", name: "Wolf Fang", slot: "item", rarity: "rare", cost: 0, image: "/items/hunt-wolf-fang-v1.webp", description: "A serrated fang from a Frost Wolf. Crafting material for fang charms and pet gear; also used for Hunter rank turn-ins.", bonuses: {} },
    { id: "hunt-frost-pelt", name: "Frost Pelt", slot: "item", rarity: "rare", cost: 0, image: "/items/hunt-frost-pelt-v1.webp", description: "Ice-laced pelt from a snow-region beast. Crafting material.", bonuses: {} },
    { id: "hunt-ash-scale", name: "Ash Scale", slot: "item", rarity: "rare", cost: 0, image: "/items/hunt-ash-scale-v1.webp", description: "A heat-blackened scale from a volcanic lizard. Crafting material for armor and protective pet gear; also used for Hunter rank turn-ins.", bonuses: {} },
    { id: "hunt-shadow-claw", name: "Shadow Claw", slot: "item", rarity: "rare", cost: 0, image: "/items/hunt-shadow-claw-v1.webp", description: "A razor-sharp claw from a shadow-region predator. Crafting material.", bonuses: {} },
    { id: "hunt-shadow-pelt", name: "Shadow Pelt", slot: "item", rarity: "epic", cost: 0, image: "/items/hunt-shadow-pelt-v1.webp", description: "Dark, chakra-absorbing pelt from the Shadow Panther. Crafting material for stealth armor and pet harnesses, a stand-in for Shadow Thread at the Crafter, and a Hunter rank turn-in.", bonuses: {} },
    { id: "hunt-ember-scale", name: "Ember Scale", slot: "item", rarity: "epic", cost: 0, image: "/items/hunt-ember-scale-v1.webp", description: "A glowing scale from the Ember Drake, still warm to the touch. Crafting material for protective pet gear that also burns as forge and cooking fuel in place of Heartwood Bark.", bonuses: {} },
    { id: "hunt-ancient-beast-core", name: "Ancient Beast Core", slot: "item", rarity: "epic", cost: 0, image: "/items/hunt-ancient-beast-core-v1.webp", description: "The crystallized chakra core of an ancient beast. Extremely rare crafting material for named gear and the strongest pet gear and Second Wind, where a Titan Bone or Legendary Material can stand in for it.", bonuses: {} },
    { id: "hunt-titan-bone", name: "Titan Bone", slot: "item", rarity: "epic", cost: 0, image: "/items/hunt-titan-bone-v1.webp", description: "A massive bone fragment from the Worldstorm Dragon. Near-indestructible. Crafting material for named weapons and apex pet gear, where an Ancient Beast Core or Legendary Material can stand in for it.", bonuses: {} },
    { id: "hunt-legendary-material", name: "Legendary Material", slot: "item", rarity: "legendary", cost: 0, image: "/items/hunt-legendary-material-v1.webp", description: "A rare trophy from S-rank beasts. Feeds every named-gear roll and the highest Hunter rank, stands in for a core or bone in apex pet gear, and surplus trophies supply the Village Stores.", bonuses: {} },
    // Village Stores: cooked at the Noodle Den from hunt materials, donated 1:1 into
    // the village's Provisions (api/_village-stores.ts). cost 0 — never a ryo faucet.
    { id: "gather-field-herb", name: "Field Herb", slot: "item", rarity: "common", cost: 0, image: "/items/gather-field-herb-v1.webp", description: "Gathered while exploring. A crafting material used in recipes and village supplies.", bonuses: {} },
    { id: "gather-binding-fiber", name: "Binding Fiber", slot: "item", rarity: "common", cost: 0, image: "/items/gather-binding-fiber-v1.webp", description: "Gathered while exploring. A crafting material used in recipes and village supplies.", bonuses: {} },
    { id: "gather-iron-sand", name: "Iron Sand", slot: "item", rarity: "common", cost: 0, image: "/items/gather-iron-sand-v1.webp", description: "Found while exploring or mining. A crafting material used in forging and village supplies.", bonuses: {} },
    { id: "gather-heartwood-bark", name: "Heartwood Bark", slot: "item", rarity: "rare", cost: 0, image: "/items/gather-heartwood-bark-v1.webp", description: "A regional crafting material found in the forest. Fuels the forge and the Noodle Den, and goes into legendary weapons, pills, potions, smoke, Master Beast Seals and pet gear.", bonuses: {} },
    { id: "gather-shadow-thread", name: "Shadow Thread", slot: "item", rarity: "rare", cost: 0, image: "/items/gather-shadow-thread-v1.webp", description: "A regional crafting material found in the shadow country. Woven into Master Beast Seals, Serpent Dust, Phantom Charms, Bloodbond Totems and the Black Lotus Dagger.", bonuses: {} },
    { id: "gather-rime-crystal", name: "Rime Crystal", slot: "item", rarity: "rare", cost: 0, image: "/items/gather-rime-crystal-v1.webp", description: "A regional crafting material found in the snowfields, also struck while mining there. Used in legendary weapons, Rejuvenation Potions, Lifeline Elixirs and Elemental and Ancient Treats.", bonuses: {} },
    { id: "gather-ember-ore", name: "Ember Ore", slot: "item", rarity: "rare", cost: 0, image: "/items/gather-ember-ore-v1.webp", description: "A regional crafting material found in the volcanic region, also struck while mining there. Used in legendary weapons and Elemental and Ancient Treats, and burns as forge and cooking fuel in place of Heartwood Bark.", bonuses: {} },
    { id: "gather-stormglass-shard", name: "Stormglass Shard", slot: "item", rarity: "rare", cost: 0, image: "/items/gather-stormglass-shard-v1.webp", description: "A regional crafting material found in the central region, also struck while mining there. Used in epic and legendary weapons, Aura Dust, Bone Charms and Elemental and Ancient Treats.", bonuses: {} },
    { id: "village-supply-bundle", name: "Village Supply Bundle", slot: "item", rarity: "common", cost: 0, image: "/items/village-supply-bundle-v1.webp", description: "Donate at your village Town Hall for 10 provisions. Shares the 40-provisions daily limit. Cannot be sold or donated to clans.", bonuses: {} },
    { id: "village-supply-crate", name: "Village Supply Crate", slot: "item", rarity: "uncommon", cost: 0, image: "/items/village-supply-crate-v1.webp", description: "Donate at your village Town Hall for 40 provisions. Shares the 40-provisions daily limit. Cannot be sold or donated to clans.", bonuses: {} },
    { id: "ration-pack", name: "Ration Pack", slot: "item", rarity: "common", cost: 0, image: "/items/hunt-beast-meat-v1.webp", description: "Donate at your village Town Hall for 1 provision per pack. Village provision donations share a limit of 40 per day.", bonuses: {} },
    // -- Anbu Vault Infiltration war caches (hushInfiltration.v1) ---------------
    // Server-minted ONLY (raid settle; the save sanitizer blocks client mints).
    // Ids KEEP IN SYNC with api/_hush-infiltration.ts CACHE_ITEM_IDS.
    { id: "war-supply-cache", name: "War Supply Cache", slot: "item", rarity: "rare", cost: 0, image: "/items/war-supply-cache.webp", description: "War supplies skimmed from an enemy sector's vault. Turn in at your Clan Hall. 2 caches earn 1 clan point.", bonuses: {} },
    { id: "war-resource-cache", name: "War Resource Cache", slot: "item", rarity: "rare", cost: 0, image: "/items/war-resource-cache.webp", description: "War resources bled from an enemy village's war chest. Turn in at your Town Hall for 1 village merit each.", bonuses: {} },
    // -- Weapon forging materials ----------------------------------------------
    { id: "weekly-boss-core", name: "Weekly Boss Core", image: "/items/item-weekly-boss-core-v1.webp", slot: "item", rarity: "legendary", cost: 0, description: "A core earned from boss rewards. A crafting material used to forge epic and legendary weapons: it stands in for an epic weapon's Stormglass catalyst or a legendary weapon's relic at the Crafter. The Village Stores take it for 150 materials.", bonuses: {} },
    { id: HOLLOW_BEAST_CACHE_ID, name: "Hollow Beast Cache", slot: "item", rarity: "legendary", cost: 0, image: "/items/war-supply-cache.webp", description: "A sealed reward cache earned by the top 15 contributors when The Hollow Beast is defeated. Open it from your backpack.", bonuses: {} },
    ...Object.values(MODEL_MEDALLIONS).map(({ id, name, strike }): GameItem => ({
        id, name: name + " Medallion", slot: "item", rarity: "rare", cost: 0,
        image: "/items/" + id + "-v1.webp", bonuses: {},
        description: `Choose ${name} in Profile → Make Model for ${strike} and a legendary design inspired by your portrait. Binds to one new model. Spent only on success. Cosmetic only. Drops from Relic Dungeons, weekly bosses and world bosses.`,
    })),
    { id: "dungeon-key", name: "Dungeon Key", slot: "item", rarity: "rare", cost: 0, image: "/items/starter-dungeon-key-v2.webp", description: "An old unattuned key. It opens a Relic Dungeon of any element. Five of them, or any mix with elemental keys, forge a Hollow Gate Key at the Crafter.", bonuses: {} },
    // Elemental Relic Dungeon keys (shared/elemental-dungeons.ts). Their own painted icons arrive with the dungeon art; until then they share the Dungeon Key icon.
    { id: "dungeon-key-fire", name: "Ember Key", slot: "item", rarity: "rare", cost: 0, image: "/items/dungeon-key-fire-v1.webp", description: "A warm iron key. It opens one Fire Relic Dungeon run. Drops from weekly bosses, war crates and Hollow Beast Caches.", bonuses: {} },
    { id: "dungeon-key-water", name: "Tide Key", slot: "item", rarity: "rare", cost: 0, image: "/items/dungeon-key-water-v1.webp", description: "A key that is always wet. It opens one Water Relic Dungeon run. Drops from weekly bosses, war crates and Hollow Beast Caches.", bonuses: {} },
    { id: "dungeon-key-wind", name: "Gale Key", slot: "item", rarity: "rare", cost: 0, image: "/items/dungeon-key-wind-v1.webp", description: "A light key that hums in a draft. It opens one Wind Relic Dungeon run. Drops from weekly bosses, war crates and Hollow Beast Caches.", bonuses: {} },
    { id: "dungeon-key-earth", name: "Stone Key", slot: "item", rarity: "rare", cost: 0, image: "/items/dungeon-key-earth-v1.webp", description: "A heavy key cut from one piece of rock. It opens one Earth Relic Dungeon run. Drops from weekly bosses, war crates and Hollow Beast Caches.", bonuses: {} },
    { id: "dungeon-key-lightning", name: "Storm Key", slot: "item", rarity: "rare", cost: 0, image: "/items/dungeon-key-lightning-v1.webp", description: "A copper key that sparks when you touch it. It opens one Lightning Relic Dungeon run. Drops from weekly bosses, war crates and Hollow Beast Caches.", bonuses: {} },
    { id: "dungeon-legendary-relic", name: "Dungeon Legendary Relic", image: "/items/item-dungeon-legendary-relic-v1.webp", slot: "item", rarity: "legendary", cost: 0, description: "A relic recovered from a Hidden Dungeon. Used to forge legendary weapons.", bonuses: {} },
    { id: "dungeon-legendary-fragment", name: "Dungeon Legendary Fragment", image: "/items/item-dungeon-legendary-fragment-v1.webp", slot: "item", rarity: "epic", cost: 0, description: "A chakra-burnt fragment shed by a Hollow Gate or Rift boss. Combine fragments to forge a Dungeon Legendary Relic.", bonuses: {} },
    { id: "veil-of-the-hollow", name: "Veil of the Hollow", image: "/items/item-veil-of-the-hollow-v1.webp", slot: "item", rarity: "legendary", cost: 0, description: "A relic claimed from a Hollow Gate Hidden Chamber or final Alpha, or earned by closing a Rift report. It still smells of the Hollow Hounds. Substitutes for a Warforged Relic when forging legendary weapons.", bonuses: {} },
    { id: "hollow-gate-key", name: "Hollow Gate Key", image: "/items/item-hollow-gate-key-v1.webp", slot: "item", rarity: "rare", cost: 0, description: "A bone-pale key etched with Hollow Gate sigils. Starting an ordinary five-floor run consumes one key and requires your village's active 30-day access seal. Resuming that run spends no new key; accepted rift assignments are free. Crafted at the Crafter from 5 Dungeon Keys or 15 Fate Shards; granted on completing your village story.", bonuses: {} },
    { id: "warforged-relic", name: "Warforged Relic", image: "/items/item-warforged-relic-v2.webp", slot: "item", rarity: "legendary", cost: 0, description: "A battle-marked relic from a war crate. Used to forge legendary weapons.", bonuses: {} },
    { id: "legendary-war-crate", name: "Legendary War Crate", image: "/items/item-legendary-war-crate-v1.webp", slot: "item", rarity: "legendary", cost: 0, description: "A crate awarded for major clan or village war victories. Open for a Warforged Relic and a chance at a Dungeon Key. At level 100, each of the four +14% PvE offense relics has a 0.10% bonus chance.", bonuses: {} },
    // -- Elemental attunement (Shards → Core → weapon element) ------------------
    { id: "elemental-shard", name: "Elemental Shard", slot: "item", rarity: "epic", cost: 0, image: "/item-elemental-shard.webp", description: "A jagged mote of crystallized elemental chakra shed by a Hollow Gate boss. Combine 10 at the Crafter to forge an Elemental Core.", bonuses: {} },
    { id: "elemental-core", name: "Elemental Core", slot: "item", rarity: "legendary", cost: 0, image: "/item-elemental-core.webp", description: "Forged from 10 Elemental Shards at the Crafter. Use it to attune a legendary or mythic weapon to an element you have awakened. Matching attunement allows the weapon to use your bloodline damage bonus.", bonuses: {} },
    // -- Throwable weapons -------------------------------------------------------
    {
        id: "thrown-shuriken",
        name: "Shuriken",
        slot: "thrown",
        rarity: "common",
        cost: 400,
        image: "/items/shop-shuriken-v1.webp",
        description: "A throwing star with 18 EP and range 4. Deals immediate damage with no lingering effect. Costs 20 AP, has a 5-round cooldown, and consumes one Shuriken per throw.",
        weaponRange: 4,
        weaponEp: 18,
        apCost: 20,
        weaponCooldown: 5,
        bonuses: {},
    },
    {
        id: "thrown-senbon",
        name: "Senbon",
        slot: "thrown",
        rarity: "rare",
        cost: 400,
        image: "/items/shop-senbon-v1.webp",
        description: "Throwing needles with 10 EP and range 4. A damaging hit applies Wound: starting next round, the target bleeds for 25% of the damage dealt at turn end for 2 rounds. Cleanse can remove the bleed. Costs 20 AP, has a 5-round cooldown, and consumes one Senbon per throw.",
        weaponRange: 4,
        weaponEp: 10,
        weaponEffect: "Wound",
        weaponEffectValue: 25,
        apCost: 20,
        weaponCooldown: 5,
        bonuses: {},
    },
    {
        id: "thrown-serpent-dust",
        name: "Serpent Dust",
        slot: "thrown",
        rarity: "rare",
        cost: 400,
        image: "/items/shop-serpent-dust-v1.webp",
        description: "Poison powder that deals a light hit at range 4 and applies 6% Poison for 2 rounds, starting next round. Poison damage scales with chakra or stamina spent on jutsu. Cleanse can remove the poison. Costs 20 AP, has a 5-round cooldown, and consumes one Serpent Dust per throw.",
        weaponRange: 4,
        weaponEp: 0,
        weaponEffect: "Poison",
        // Exertion-based potency: 6% × POISON_SPEND_FACTOR (12) = 72% of
        // resources spent as HP damage before mitigation, not 6% of max HP.
        weaponEffectValue: 6,
        apCost: 20,
        weaponCooldown: 5,
        bonuses: {},
    },
    // Ranked Format's fixed neutral throwable (api/pvp/_ranked-format.ts). Not
    // shop-purchasable (cost 0) — every ranked fighter is equipped with this
    // regardless of what they own. The ranked hand weapons (the legendary
    // tier, 22 EP) sit 2 EP above this 20 EP throw, so the hand swing stays the
    // stronger hit while the Kunai trades a little damage for half the AP and
    // its Wound rider.
    {
        id: "ranked-format-kunai",
        name: "Kunai",
        image: "/items/ranked-format-kunai-v1.webp",
        slot: "thrown",
        rarity: "legendary",
        cost: 0,
        description: "The Ranked Format's throwable kunai. Deals 20 EP damage and applies Wound for 25% of the damage dealt per turn for 2 rounds, starting next round.",
        weaponEp: 20,
        weaponEffect: "Wound",
        // A weapon's Wound is capped at the basic rank's 25% (api/combat-core/formulas.ts
        // woundCapForJutsu), so the old stored 300 bled exactly this and read "300%".
        weaponEffectValue: 25,
        apCost: 20,
        weaponCooldown: 5,
        bonuses: {},
    },
    // -- Combat items ------------------------------------------------------------
    {
        id: "item-smoke-bomb",
        name: "Smoke Bomb",
        slot: "item",
        rarity: "rare",
        cost: 360,
        image: "/items/shop-smoke-bomb-v1.webp",
        description: "Next round, both fighters deal no ordinary direct damage.",
        weaponEffect: "Decrease Damage Given",
        weaponEffectValue: 100,
        weaponEffectTarget: "both",
        apCost: 20,
        weaponCooldown: 9,
        bonuses: {},
    },
    {
        id: "item-attack-pill",
        name: "Attack Pill",
        slot: "item",
        rarity: "rare",
        cost: 320,
        image: "/items/shop-attack-pill-v1.webp",
        description: "Starting next round, your ordinary direct attacks deal 15% more damage for 2 rounds.",
        weaponEffect: "Increase Damage Given",
        weaponEffectValue: 15,
        apCost: 20,
        weaponCooldown: 5,
        bonuses: {},
    },
    {
        id: "item-defense-pill",
        name: "Defense Pill",
        slot: "item",
        rarity: "rare",
        cost: 320,
        image: "/items/shop-defense-pill-v1.webp",
        description: "Starting next round, ordinary direct attacks against you deal 15% less damage for 2 rounds.",
        weaponEffect: "Decrease Damage Taken",
        weaponEffectValue: 15,
        apCost: 20,
        weaponCooldown: 5,
        bonuses: {},
    },
    // -- Potions -----------------------------------------------------------------
    {
        id: "potion-rejuvenation",
        name: "Rejuvenation Potion",
        slot: "potion",
        rarity: "rare",
        cost: 1800,
        image: "/items/shop-rejuvenation-potion-v1.webp",
        description: "Quaff to restore 1000 chakra and 1000 stamina. 20 AP. Up to 2 per battle; each sip is consumed from your supply.",
        apCost: 20,
        restoreChakra: 1000,
        restoreStamina: 1000,
        bonuses: {},
    },
    // -- Legendary armor sets (Grand Marketplace — fate shards) -------------------
    // Set 1: Void Sovereign — +1% damage given per piece (6% max)
    ...legendarySet("legendary", "Void Sovereign's", damageSetDescription, "damagePercent", 1, "void-sovereign"),
    // Set 2: Eternal Bulwark — +1% absorb per piece (6% max)
    ...legendarySet("bulwark", "Eternal Bulwark's", absorbSetDescription, "absorbPercent", 1),
    // Set 3: Crimson Tide — +1% lifesteal per piece (6% max)
    ...legendarySet("crimson", "Crimson Tide", lifestealSetDescription, "lifeStealPercent", 1),
    // Set 4: Ironwall — +100 shield per piece (600 total shield at combat start)
    ...legendarySet("ironwall", "Ironwall", shieldSetDescription, "shield", 100),
    // Set 5: Mirror Soul — +1% reflect per piece (6% max)
    ...legendarySet("mirror", "Mirror Soul", reflectSetDescription, "reflectPercent", 1),
    // Set 6: Sennin God — +1.5% damage against PvE enemies per piece (7.5% max), none
    // in PvP. The PvE twin of Void Sovereign, whose 1% applies everywhere (2026-10
    // item-use pass: the two sets were identical, piece for piece).
    ...legendarySet("sennin", "Sennin God's", pveSetDescription, "pveDamagePercent", 1.5),
    // Set 7: Ranked Seal — Ranked Format's fixed neutral armor
    // (api/pvp/_ranked-format.ts). Not shop-purchasable (cost 0). Same
    // +30-all-stats magnitude as every other legendary set, but deliberately
    // carries NO passive: ranked equalizes gear without adding a new always-on
    // combat effect that doesn't exist anywhere else in the game.
    { id: "ranked-format-crown", name: "Ranked Seal Crown", image: "/items/ranked-seal-crown-v1.webp", slot: "head", rarity: "legendary", cost: 0, description: "Ceremonial headpiece worn by every combatant entering a ranked match.", armorQuality: "Legendary", levelReq: 65, bonuses: allStats(30) },
    { id: "ranked-format-mantle", name: "Ranked Seal Mantle", image: "/items/ranked-seal-mantle-v1.webp", slot: "body", rarity: "legendary", cost: 0, description: "Ceremonial armor worn by every combatant entering a ranked match.", armorQuality: "Legendary", levelReq: 65, bonuses: allStats(30) },
    { id: "ranked-format-obi", name: "Ranked Seal Obi", image: "/items/ranked-seal-obi-v1.webp", slot: "waist", rarity: "legendary", cost: 0, description: "Ceremonial sash worn by every combatant entering a ranked match.", armorQuality: "Legendary", levelReq: 65, bonuses: allStats(30) },
    { id: "ranked-format-greaves", name: "Ranked Seal Greaves", image: "/items/ranked-seal-greaves-v1.webp", slot: "legs", rarity: "legendary", cost: 0, description: "Ceremonial leg guards worn by every combatant entering a ranked match.", armorQuality: "Legendary", levelReq: 65, bonuses: allStats(30) },
    { id: "ranked-format-sabatons", name: "Ranked Seal Sabatons", image: "/items/ranked-seal-sabatons-v1.webp", slot: "feet", rarity: "legendary", cost: 0, description: "Ceremonial footwear worn by every combatant entering a ranked match.", armorQuality: "Legendary", levelReq: 65, bonuses: allStats(30) },
    // -- Head armor ----------------------------------------------------------
    standardArmor("cloth-hood", "Cloth Hood", "head", 120,
        "A simple cloth hood. Offers minimal protection."),
    reinforcedArmor("leather-headband", "Leather Headband", "head", 270,
        "Reinforced leather headband worn by field shinobi."),
    rareArmor("iron-kabuto", "Iron Kabuto", "head", 400,
        "A fitted iron helmet offering solid protection."),
    // Epic "Tempered War" ryo armor (owner 2026-11-29, docs/epic-ryo-armor-plan.md): +25 all, no passive.
    eliteArmor("epic-war-helm", "Tempered War Helm", "head", 600,
        "A blued-steel helm with a laced neck guard, made for long campaigns."),
    // -- Chest armor ---------------------------------------------------------
    standardArmor("cloth-robe", "Cloth Robe", "body", 150,
        "A basic robe offering minimal defense."),
    reinforcedArmor("reinforced-vest", "Reinforced Vest", "body", 330,
        "Padded vest with metal plating sewn in."),
    rareArmor("rare-chest-plate", "Rare Chest Plate", "body", 500,
        "Polished rare-alloy plate for veteran shinobi."),
    eliteArmor("epic-war-cuirass", "Tempered War Cuirass", "body", 730,
        "Layered blued-steel plates laced with red cord over worn leather."),
    // -- Waist armor ---------------------------------------------------------
    standardArmor("cloth-sash", "Cloth Sash", "waist", 90,
        "A plain cloth sash worn around the waist."),
    reinforcedArmor("leather-belt", "Leather Belt", "waist", 210,
        "Sturdy leather belt reinforced at the core."),
    rareArmor("chain-obi", "Chain Obi", "waist", 320,
        "A woven chain obi that absorbs impact at the midsection."),
    eliteArmor("epic-war-obi", "Tempered War Obi", "waist", 620,
        "A wide obi of riveted steel bands that guards the midsection."),
    // -- Leg armor -----------------------------------------------------------
    standardArmor("cloth-pants", "Cloth Pants", "legs", 105,
        "Light cloth trousers offering basic leg coverage."),
    reinforcedArmor("padded-leggings", "Padded Leggings", "legs", 240,
        "Reinforced leggings for extended field missions."),
    rareArmor("rare-greaves", "Rare Greaves", "legs", 360,
        "Fitted rare-metal greaves protecting the thighs and shins."),
    eliteArmor("epic-war-greaves", "Tempered War Greaves", "legs", 660,
        "Banded blued-steel greaves with knee plates, built for the march."),
    // -- Footwear ------------------------------------------------------------
    standardArmor("cloth-sandals", "Cloth Sandals", "feet", 75,
        "Simple sandals offering minimal protection."),
    reinforcedArmor("shinobi-boots", "Shinobi Boots", "feet", 195,
        "Reinforced boots worn by chuunin-rank shinobi."),
    rareArmor("rare-tabi", "Rare Tabi", "feet", 300,
        "Rare-crafted tabi with embedded guard plating."),
    eliteArmor("epic-war-sabatons", "Tempered War Sabatons", "feet", 600,
        "Blued-steel sabatons with riveted shin plates and a tasselled cord."),
    // -- Gloves below legendary. Built from schematics only; never sold. --------
    {
        id: "rare-gloves",
        name: "Rare Handwraps",
        slot: "hand",
        rarity: "rare",
        cost: 340,
        image: "/items/shop-rare-gloves-v1.webp",
        description: "Plum cloth handwraps with copper guards and a red cord at the wrist.",
        levelReq: 20, weaponCooldown: 5,
        bonuses: { ...allStats(20), ninjutsuOffense: 50, taijutsuOffense: 50, bukijutsuOffense: 50, genjutsuOffense: 50 },
    },
    {
        id: "epic-war-gauntlets",
        name: "Tempered War Gauntlets",
        slot: "hand",
        rarity: "epic",
        cost: 640,
        image: "/items/shop-epic-war-gauntlets-v1.webp",
        description: "Blued-steel gauntlets with flower rivets, bound at the wrist with dark cord.",
        levelReq: 25, weaponCooldown: 5,
        bonuses: { ...allStats(25), ninjutsuOffense: 62, taijutsuOffense: 62, bukijutsuOffense: 62, genjutsuOffense: 62 },
    },
    // -- Common Weapons / Standard tier (Shop — ryo) — 14 EP -------------------------
    commonWeapon("rustfang-kunai", "Rustfang Kunai", 225, "Increase Damage Given", 10, { bukijutsuOffense: 55 },
        "A chipped kunai. Deals damage. Starting next round, strengthens your damage dealt for 2 rounds. [Damage 14 EP | Increase Damage Given 10% | 40 AP | Range 4 | CD 5]", "/items/starter-rustfang-kunai-v3.webp"),
    commonWeapon("training-katana", "Training Katana", 240, "Decrease Damage Taken", 10, { taijutsuOffense: 58 },
        "An academy practice blade. Deals damage. Starting next round, reduces your damage taken for 2 rounds. [Damage 14 EP | Decrease Damage Taken 10% | 40 AP | Range 4 | CD 5]"),
    commonWeapon("ash-wrapped-tanto", "Ash-Wrapped Tanto", 220, "Decrease Damage Given", 10, { genjutsuOffense: 54 },
        "A blade wrapped in ash cloth. Deals damage. Starting next round, reduces the target's damage dealt for 2 rounds. [Damage 14 EP | Decrease Damage Given 10% | 40 AP | Range 4 | CD 5]"),
    commonWeapon("rookie-chain-sickle", "Rookie Chain Sickle", 210, "Increase Damage Taken", 10, { ninjutsuOffense: 52 },
        "A beginner's chain sickle. Deals damage. Starting next round, the target takes more damage for 2 rounds. [Damage 14 EP | Increase Damage Taken 10% | 40 AP | Range 4 | CD 5]"),
    commonWeapon("cracked-bone-dagger", "Cracked Bone Dagger", 235, "Wound", 10, { bukijutsuOffense: 53 },
        "A bone dagger. Deals damage and applies Wound for 10% of the damage dealt per turn for 2 rounds, starting next round. [Damage 14 EP | Wound 10% | 40 AP | Range 4 | CD 5]"),
    // -- Rare Weapons / Reinforced tier (Shop — ryo) — 17 EP -------------------------
    rareWeapon("mistfang-tanto", "Mistfang Tanto", 450, "Increase Damage Given", 15, { ninjutsuOffense: 88 },
        "A mist-wreathed blade. Deals damage. Starting next round, strengthens your damage dealt for 2 rounds. [Damage 17 EP | Increase Damage Given 15% | 40 AP | Range 4 | CD 5]"),
    rareWeapon("ashen-leaf-saber", "Ashen Leaf Saber", 480, "Decrease Damage Taken", 15, { bukijutsuOffense: 90 },
        "A fire-forged sword. Deals damage. Starting next round, reduces your damage taken for 2 rounds. [Damage 17 EP | Decrease Damage Taken 15% | 40 AP | Range 4 | CD 5]"),
    rareWeapon("riverbone-spear", "Riverbone Spear", 430, "Decrease Damage Given", 15, { taijutsuOffense: 86 },
        "A riverbone spear. Deals damage. Starting next round, reduces the target's damage dealt for 2 rounds. [Damage 17 EP | Decrease Damage Given 15% | 40 AP | Range 4 | CD 5]"),
    rareWeapon("iron-fang-knuckles", "Iron Fang Knuckles", 510, "Increase Damage Taken", 15, { genjutsuOffense: 93 },
        "Heavy iron knuckles. Deal damage. Starting next round, the target takes more damage for 2 rounds. [Damage 17 EP | Increase Damage Taken 15% | 40 AP | Range 4 | CD 5]"),
    rareWeapon("blue-thread-dagger", "Blue Thread Dagger", 420, "Wound", 15, { ninjutsuOffense: 84 },
        "A dagger bound with chakra thread. Deals damage and applies Wound for 15% of the damage dealt per turn for 2 rounds, starting next round. [Damage 17 EP | Wound 15% | 40 AP | Range 4 | CD 5]"),
    // -- Epic Weapons / Rare tier (Shop — ryo) — 19 EP --------------------------------
    epicWeapon("stormcoil-kusarigama", "Stormcoil Kusarigama", 950, "Decrease Damage Taken", 20, { taijutsuOffense: 113 },
        "A storm-charged chain sickle. Deals damage. Starting next round, reduces your damage taken for 2 rounds. [Damage 19 EP | Decrease Damage Taken 20% | 40 AP | Range 4 | CD 5]"),
    epicWeapon("moonshadow-needleblade", "Moonshadow Needleblade", 900, "Increase Damage Taken", 20, { genjutsuOffense: 109 },
        "A shadow-coated blade. Deals damage. Starting next round, the target takes more damage for 2 rounds. [Damage 19 EP | Increase Damage Taken 20% | 40 AP | Range 4 | CD 5]"),
    epicWeapon("frostbite-cleaver", "Frostbite Cleaver", 980, "Decrease Damage Given", 20, { ninjutsuOffense: 115 },
        "A frozen heavy blade. Deals damage. Starting next round, reduces the target's damage dealt for 2 rounds. [Damage 19 EP | Decrease Damage Given 20% | 40 AP | Range 4 | CD 5]"),
    epicWeapon("ashglass-katana", "Ashglass Katana", 1050, "Increase Damage Given", 20, { bukijutsuOffense: 118 },
        "A volcanic-glass katana. Deals damage. Starting next round, strengthens your damage dealt for 2 rounds. [Damage 19 EP | Increase Damage Given 20% | 40 AP | Range 4 | CD 5]"),
    epicWeapon("spirit-leech-wakizashi", "Spirit Leech Wakizashi", 850, "Wound", 20, { taijutsuOffense: 104 },
        "A spirit blade. Deals damage and applies Wound for 20% of the damage dealt per turn for 2 rounds, starting next round. [Damage 19 EP | Wound 20% | 40 AP | Range 4 | CD 5]"),
    // -- Legendary Weapons (Grand Marketplace — fate shards) — 22 EP ------------------
    // Built-in weapon swings use their authored flat Shield amount (300).
    legendaryWeapon("frostfang-oathblade", "Frostfang Oathblade", 100, "Shield", 300, { taijutsuOffense: 136 },
        "A ceremonial Frostfang sword. Deals damage and immediately grants 300 shield, up to your shield cap. [Damage 22 EP | Shield 300 | 40 AP | Range 4 | CD 5]"),
    legendaryWeapon("tempest-fang-blade", "Tempest Fang Blade", 100, "Reflect", 30, { bukijutsuOffense: 141 },
        "A Stormveil blade. Deals damage. Starting next round, reflects 30% of post-shield damage for 2 rounds. [Damage 22 EP | Reflect 30% | 40 AP | Range 4 | CD 5]"),
    legendaryWeapon("black-lotus-dagger", "Black Lotus Dagger", 100, "Lifesteal", 30, { genjutsuOffense: 131 },
        "A Moonshadow dagger. Deals damage. Starting next round, damaging attacks heal you for 30% of damage dealt for 2 rounds. [Damage 22 EP | Lifesteal 30% | 40 AP | Range 4 | CD 5]"),
    legendaryWeapon("elderbranch-katana", "Elderbranch Katana", 100, "Absorb", 30, { ninjutsuOffense: 134 },
        "A blade carved from chakra wood. Deals damage. Starting next round, converts 30% of post-shield damage into healing for 2 rounds. [Damage 22 EP | Absorb 30% | 40 AP | Range 4 | CD 5]"),
    legendaryWeapon("embercoil-scythe", "Embercoil Scythe", 100, "Lifesteal", 30, { taijutsuOffense: 128 },
        "A scythe wrapped in burning chains. Deals damage. Starting next round, damaging attacks heal you for 30% of damage dealt for 2 rounds. [Damage 22 EP | Lifesteal 30% | 40 AP | Range 4 | CD 5]"),
    // -- Mythic Weapons (Grand Marketplace — fate shards) — 25 EP --
    mythicWeapon("worldsplitter-katana", "Worldsplitter Katana", 100, "Reflect", 35, { bukijutsuOffense: 160 },
        "A black-blue katana. Deals damage. Starting next round, reflects 35% of post-shield damage for 2 rounds. [Damage 25 EP | Reflect 35% | 40 AP | Range 4 | CD 5]"),
    mythicWeapon("eclipse-fang-dagger", "Eclipse Fang Dagger", 100, "Lifesteal", 35, { genjutsuOffense: 157 },
        "An assassin's moonlit blade. Deals damage. Starting next round, damaging attacks heal you for 35% of damage dealt for 2 rounds. [Damage 25 EP | Lifesteal 35% | 40 AP | Range 4 | CD 5]"),
    mythicWeapon("glacier-king-cleaver", "Glacier King Cleaver", 100, "Shield", 400, { taijutsuOffense: 163 },
        "A massive frozen blade. Deals damage and immediately grants 400 shield, up to your shield cap. [Damage 25 EP | Shield 400 | 40 AP | Range 4 | CD 5]"),
    mythicWeapon("ashen-dragon-katana", "Ashen Dragon Katana", 100, "Absorb", 35, { ninjutsuOffense: 166 },
        "A sword forged with dragon motifs. Deals damage. Starting next round, converts 35% of post-shield damage into healing for 2 rounds. [Damage 25 EP | Absorb 35% | 40 AP | Range 4 | CD 5]"),
    mythicWeapon("void-leech-nodachi", "Void Leech Nodachi", 100, "Lifesteal", 35, { bukijutsuOffense: 168 },
        "A long cursed blade. Deals damage. Starting next round, damaging attacks heal you for 35% of damage dealt for 2 rounds. [Damage 25 EP | Lifesteal 35% | 40 AP | Range 4 | CD 5]"),
];

/**
 * Base items plus their gear step drops (shared/gear-steps.ts). Step items use
 * the base item's art until their own art ships.
 *
 * The authored costs above are the pre-2026-10-27 prices. withShopPrice raises
 * the ryo-priced shelf items to their current price and keeps the old cost as
 * `saleBasis`, so buy-back is unchanged (shared/shop-pricing.ts). Gear steps are
 * built from the authored items and cost 0, so the order here does not matter.
 */
export const starterItems: GameItem[] = [...baseStarterItems, ...buildGearSteps(baseStarterItems), ...outpostItems, ...schematicItems].map(withShopPrice);

/** Canonical fallback for server-sealed fighters whose compact item rows omit art. */
const starterItemArtworkById = new Map(
    starterItems.flatMap((item) => item.image ? [[item.id, item.image] as const] : []),
);

export function starterItemArtworkFor(itemId: string): string {
    return starterItemArtworkById.get(itemId) ?? "";
}
