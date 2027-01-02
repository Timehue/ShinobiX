import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COOK_RECIPES, FUEL_IDS } from '../../../shared/cooking-recipes';
import { outpostItems } from '../data/outpost-items';
import type { GameItem } from "../types/combat";
import { formatItemBonus, presentItem } from "./item-presentation";
import { MODEL_MEDALLIONS } from "../../../shared/model-medallions";

function item(overrides: Partial<GameItem>): GameItem {
    return {
        id: "test-item",
        name: "Test Item",
        slot: "item",
        rarity: "common",
        cost: 0,
        description: "A test item.",
        bonuses: {},
        ...overrides,
    };
}

describe("item detail presentation", () => {
    it("points every medallion at new model creation without offering a gear slot", () => {
        for (const {id} of Object.values(MODEL_MEDALLIONS)) {
            const view = presentItem(item({id}));
            assert.equal(view.category, "Weapon Medallion");
            assert.match(view.use, /Make Model.*New models only/);
            assert.equal(view.showPlayerSlot, false);
        }
    });

    it("gives player equipment decision-focused labels", () => {
        assert.equal(presentItem(item({ slot: "hand", name: "Kunai" })).category, "Weapon");
        assert.equal(presentItem(item({ slot: "body", name: "Vest" })).category, "Armor");
        assert.equal(presentItem(item({ slot: "aura", name: "Chakra Ring" })).category, "Aura Equipment");
        assert.equal(presentItem(item({ slot: "thrown", name: "Shuriken" })).category, "Throwable");
        assert.equal(presentItem(item({ slot: "potion", name: "Potion" })).category, "Combat Potion");
        assert.equal(presentItem(item({ slot: "item", name: "Attack Pill", apCost: 20 })).category, "Battle Item");
    });

    it("does not describe activity items as player equipment", () => {
        const petFood = presentItem(item({ id: "pet-treat", name: "Treats" }), 100);
        const petGear = presentItem(item({ name: "Pet Harness", description: "Pet companion gear for a pet's PVE slot." }));
        const material = presentItem(item({ name: "Torn Hide", description: "A crafting material used in the Crafter." }));
        const terseHuntDrop = presentItem(item({ id: "hunt-titan-bone", name: "Titan Bone", description: "Near-indestructible." }));
        const key = presentItem(item({ name: "Dungeon Key", description: "A key that opens a dungeon." }));
        const crate = presentItem(item({ id: "legendary-war-crate", name: "Legendary War Crate" }));

        assert.deepEqual(
            [petFood.category, petGear.category, material.category, terseHuntDrop.category, key.category, crate.category],
            ["Pet Training Item", "Pet Gear", "Crafting Material", "Crafting Material", "Key Item", "Reward Crate"],
        );
        for (const presentation of [petFood, petGear, material, terseHuntDrop, key, crate]) {
            assert.equal(presentation.showPlayerSlot, false);
        }
    });

    it("formats percentage traits without changing flat stat bonuses", () => {
        assert.equal(formatItemBonus("Increase Damage", 10), "+10%");
        assert.equal(formatItemBonus("PvE Damage", 1.8), "+1.8%");
        assert.equal(formatItemBonus("PvE Damage Reduction", 0.7), "+0.7%");
        assert.equal(formatItemBonus("Taijutsu Defense", 20), "+20");
    });

    it('routes every accepted fuel to both kitchens and keeps graded timber out of the refinery', () => {
        for (const id of FUEL_IDS) {
            const hint = presentItem(item({ id }));
            assert.match(hint.use, /fuel.*Crafter.*Noodle Den/, id);
            assert.equal(hint.showPlayerSlot, false);
        }
        for (const grade of ['fine', 'superior', 'pristine']) {
            assert.equal(presentItem(item({ id: `gather-timber-${grade}` })).use, 'Spend in the Crafter');
        }
    });

    it('shows the actual batch requirements and yield for each grade of fish', () => {
        const fish = outpostItems.filter(entry => entry.id.startsWith('gather-river-fish'));
        assert.equal(fish.length, 4);
        for (const row of fish) {
            const recipe = COOK_RECIPES.find(candidate => candidate.materials.includes(row.id));
            assert.ok(recipe, row.id);
            assert.ok(row.description.includes(`${recipe.materialCount} with ${recipe.herbs} Field Herbs, ${recipe.fuel} fuel and ${recipe.ryo} ryo`), row.id);
            assert.ok(row.description.includes(`${recipe.rations} Ration Packs`), row.id);
        }
    });

    it('sends schematics and Stat Seals to the right Crafter tab', () => {
        for (const id of ['schematic-legendary-weapon', 'schematic-stat-seal']) {
            assert.equal(presentItem(item({ id })).use, 'Crafter → Weapons');
        }
        assert.equal(presentItem(item({ id: 'schematic-epic-armor' })).use, 'Crafter → Armor');
    });

    it('routes gathering tools, fish and graded ore to their actual uses', () => {
        for (const slot of ['fishingPole', 'pickaxe'] as const) {
            const tool = presentItem(item({ slot }));
            assert.equal(tool.category, 'Gathering Tool');
            assert.match(tool.use, /world map/);
            assert.equal(tool.showPlayerSlot, true);
            assert.doesNotMatch(tool.use, /passive|battle/);
        }
        const fish = presentItem(item({ id: 'gather-river-fish-superior' }));
        assert.equal(fish.category, 'Cooking Ingredient');
        assert.equal(fish.use, 'Cook at the Noodle Den or make Treats in the Crafter');
        const ore = presentItem(item({ id: 'gather-iron-sand-pristine' }));
        assert.equal(ore.category, 'Crafting Material');
        assert.match(ore.use, /Crafter.*Shinobi Outpost/);
        assert.equal(ore.showPlayerSlot, false);
        // The refinery takes Fine grade and up only, so Common ore is never sent there.
        assert.equal(presentItem(item({ id: 'gather-iron-sand' })).use, 'Spend in the Crafter');
    });
});
