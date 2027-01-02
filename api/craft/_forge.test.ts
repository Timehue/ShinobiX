import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addOwned, applyForge, countOwned, removeOwned, supplyForgeRyo } from './_forge.js';
import { ITEM_CATALOG } from '../pvp/_item-catalog.js';
import { SUPPLY_CRAFT_RECIPES, gearCraftIngredients, supplyCraftOutput } from '../../shared/crafting-recipes.js';
import { effectiveItemLevelReq } from '../../shared/item-level-gate.js';
import { GEAR_CRAFT_RYO } from '../../shared/craft-fees.js';

/** One craft's count for the recipe row that accepts `materialId`, read from the live recipe. */
const supplyNeed = (recipeId: string, materialId: string) => {
    const row = SUPPLY_CRAFT_RECIPES[recipeId]?.ingredients.find(ingredient => ingredient.ids.includes(materialId));
    assert.ok(row, `${recipeId} has a row accepting ${materialId}`);
    return row.count;
};
const gearNeed = (itemId: string, materialId: string) => {
    const row = gearCraftIngredients(ITEM_CATALOG[itemId]).find(ingredient => ingredient.ids.includes(materialId));
    assert.ok(row, `${itemId} has a row accepting ${materialId}`);
    return row.count;
};

describe('server Crafter ingredient recipes', () => {
    it('each supply recipe shows the units the forge awards for batches of 1 through 20', () => {
        for (const [id, recipe] of Object.entries(SUPPLY_CRAFT_RECIPES)) {
            for (let quantity = 1; quantity <= 20; quantity++) {
                const ingredients = new Map<string, number>();
                const selected = recipe.ingredients.map(group => {
                    const item = group.ids[0]!, count = group.count * quantity;
                    ingredients.set(item, (ingredients.get(item) ?? 0) + count);
                    return { [item]: count };
                });
                const base = { level: 100, ryo: 1_000_000, auraDust: 3, boneCharms: 4,
                    itemStacks: Array.from(ingredients, ([itemId, count]) => ({ itemId, count })) };
                const next = applyForge(base, 'supply', id, quantity, selected);
                const units = (recipe.amount ?? recipe.count ?? 1) * quantity;
                const order = `${id} × ${quantity}`;
                assert.equal(supplyCraftOutput(recipe, quantity), units, order);
                if ((id === 'potion-rejuvenation' && units > 2) || (id === 'thrown-shuriken' && units > 50)) {
                    assert.equal(next, null, order);
                    continue;
                }
                assert.ok(next, order);
                const grant = recipe.currency ? Number(next[recipe.currency]) - base[recipe.currency] : countOwned(next, id);
                assert.equal(grant, units, order);
                assert.equal(next.ryo, base.ryo - supplyForgeRyo(id, quantity), order);
                for (const material of ingredients.keys()) assert.equal(countOwned(next, material), 0, order);
            }
        }
    });

    it('the Master Beast Seal fits through 99 but a batch cannot overflow the bag', () => {
        const id = 'beast-seal-master';
        const materials = SUPPLY_CRAFT_RECIPES[id]!.ingredients.map(row => ({ itemId: row.ids[0]!, count: row.count * 2 }));
        const base = { level: 100, ryo: 1_000_000, inventory: [id], itemStacks: [...materials, { itemId: id, count: 97 }] };
        const last = applyForge(base, 'supply', id, 1);
        assert.ok(last);
        assert.equal(countOwned(last, id), 99);
        assert.equal(applyForge(last, 'supply', id, 1), null);
        assert.equal(applyForge(base, 'supply', id, 2), null);
        assert.equal(countOwned(base, id), 98);
        assert.equal(base.ryo, 1_000_000);
    });

    it('adds one grant to split stacks, and a matching spend preserves the original total', () => {
        const item = 'gather-iron-sand';
        for (const size of [1, 2, 3, 8]) {
            const base = { inventory: [item, 'unrelated'], itemStacks: [
                ...Array.from({ length: size }, (_, i) => ({ itemId: item, count: i + 1, tag: i })),
                { itemId: 'gather-iron-sand-fine', count: 4, tag: size },
            ] };
            const before = structuredClone(base);
            const granted = addOwned(base, item, 5, true);
            assert.equal(countOwned(granted, item), countOwned(base, item) + 5);
            assert.equal(countOwned(granted, 'gather-iron-sand-fine'), 4);
            assert.deepEqual(removeOwned(granted, item, 5), base);
            assert.deepEqual(base, before);
        }
    });

    it('a forged relic increments the total once even when two old stacks remain', () => {
        const fragment = 'dungeon-legendary-fragment', relic = 'dungeon-legendary-relic';
        const base = { level: 100, itemStacks: [
            { itemId: relic, count: 2 }, { itemId: fragment, count: 6 }, { itemId: relic, count: 1 },
        ] };
        const made = applyForge(base, 'relic', relic, 1);
        assert.ok(made);
        assert.equal(countOwned(made, relic), 4);
        assert.equal(countOwned(made, fragment), 1);
    });

    it('spends only selected ore grades, rejects ineligible ingredients and leaves the original save untouched', () => {
        const fuel = supplyNeed('thrown-shuriken', 'gather-heartwood-bark'), fiber = supplyNeed('thrown-shuriken', 'gather-binding-fiber');
        const base = { level: 100, ryo: 1_000_000, itemStacks: [
            { itemId: 'gather-iron-sand', count: 20 }, { itemId: 'gather-iron-sand-fine', count: 4 }, { itemId: 'gather-iron-sand-pristine', count: 10 },
            { itemId: 'gather-heartwood-bark', count: 2 * fuel }, { itemId: 'gather-binding-fiber', count: 2 * fiber },
        ] };
        const before = structuredClone(base);
        const selected = [{ 'gather-iron-sand': 16, 'gather-iron-sand-fine': 2 }, { 'gather-heartwood-bark': 2 * fuel }, { 'gather-binding-fiber': 2 * fiber }];
        const out = applyForge(base, 'supply', 'thrown-shuriken', 2, selected)!;
        assert.ok(out); assert.equal(countOwned(out, 'thrown-shuriken'), 6);
        assert.equal(countOwned(out, 'gather-iron-sand'), 4); assert.equal(countOwned(out, 'gather-iron-sand-fine'), 2);
        assert.equal(countOwned(out, 'gather-iron-sand-pristine'), 10); assert.deepEqual(base, before);
        assert.equal(applyForge(base, 'weapon', 'ashen-leaf-saber', 1, [{ 'gather-iron-sand': 10 }, { 'gather-heartwood-bark': 2 }, { 'gather-binding-fiber': 4 }]), null, 'common ore cannot satisfy a Fine recipe');
        const unavailable = [{ 'gather-iron-sand-fine': 10 }, { 'gather-heartwood-bark': 2 }, { 'gather-binding-fiber': 4 }];
        assert.equal(applyForge(base, 'weapon', 'ashen-leaf-saber', 1, unavailable), null, 'no fallback to the Pristine ore');
        assert.deepEqual(base, before);
    });
    it('makes pet food from mixed loose meat and stacked fish, preserving unrelated materials', () => {
        const base = { level: 100, ryo: 1_000_000, inventory: ['hunt-beast-meat', 'hunt-torn-hide'], itemStacks: [
            { itemId: 'gather-river-fish', count: 7 }, { itemId: 'gather-field-herb', count: supplyNeed('pet-treat', 'gather-field-herb') }, { itemId: 'weekly-boss-core', count: 10 },
        ] };
        const out = applyForge(base, 'supply', 'pet-treat', 1)!;
        assert.ok(out); assert.equal(countOwned(out, 'pet-treat'), 1);
        for (const id of ['hunt-beast-meat', 'gather-field-herb']) assert.equal(countOwned(out, id), 0);
        assert.equal(countOwned(out, 'gather-river-fish'), 2);
        assert.equal(countOwned(out, 'hunt-torn-hide'), 1); assert.equal(countOwned(out, 'weekly-boss-core'), 10);
        assert.equal(applyForge({ level: 100, ryo: 1_000_000, itemStacks: [{ itemId: 'weekly-boss-core', count: 100 }] }, 'supply', 'pet-treat', 1), null);
    });
    it('requires the complete batch before consuming anything', () => {
        // Exactly one batch of fuel and fiber, and one more iron than one batch.
        const base = { level: 100, ryo: 1_000_000, itemStacks: [{ itemId: 'gather-iron-sand', count: 10 },
            { itemId: 'gather-heartwood-bark', count: supplyNeed('thrown-shuriken', 'gather-heartwood-bark') },
            { itemId: 'gather-binding-fiber', count: supplyNeed('thrown-shuriken', 'gather-binding-fiber') }, { itemId: 'hunt-beast-meat', count: 100 }] };
        const before = structuredClone(base);
        assert.equal(applyForge(base, 'supply', 'thrown-shuriken', 2), null); assert.deepEqual(base, before);
        for (const missing of ['gather-heartwood-bark', 'gather-binding-fiber']) {
            const incomplete = { ...base, itemStacks: base.itemStacks.filter(stack => stack.itemId !== missing) };
            const snapshot = structuredClone(incomplete);
            assert.equal(applyForge(incomplete, 'supply', 'thrown-shuriken', 1), null, missing);
            assert.deepEqual(incomplete, snapshot, 'missing co-materials never spend the iron');
        }
        const out = applyForge(base, 'supply', 'thrown-shuriken', 1)!;
        assert.equal(countOwned(out, 'thrown-shuriken'), 3); assert.equal(countOwned(out, 'gather-iron-sand'), 1);
        assert.equal(countOwned(out, 'gather-heartwood-bark'), 0); assert.equal(countOwned(out, 'gather-binding-fiber'), 0);
        assert.equal(countOwned(out, 'hunt-beast-meat'), 100);
    });
    it('gates Master Beast Seals and uses crystals and seal materials available before S-rank hunts', () => {
        const need = (id: string) => supplyNeed('beast-seal-master', id);
        const materials = { level: 29, ryo: 1_000_000, itemStacks: [
            { itemId: 'gather-stormglass-shard-fine', count: 12 }, { itemId: 'gather-heartwood-bark', count: need('gather-heartwood-bark') },
            { itemId: 'gather-shadow-thread', count: need('gather-shadow-thread') }, { itemId: 'gather-binding-fiber', count: need('gather-binding-fiber') },
        ] };
        assert.equal(applyForge(materials, 'supply', 'beast-seal-master', 1), null);
        const out = applyForge({ ...materials, level: 30 }, 'supply', 'beast-seal-master', 1)!;
        assert.equal(countOwned(out, 'beast-seal-master'), 1); assert.equal(countOwned(out, 'gather-stormglass-shard-fine'), 12 - need('gather-stormglass-shard-fine'));
    });
    it('no longer forges weapons by fixed recipe: that gear is built from a schematic', () => {
        const base = { level: 100, ryo: 100_000, itemStacks: [
            { itemId: 'gather-iron-sand-fine', count: 4 }, { itemId: 'gather-iron-sand-superior', count: 11 },
            { itemId: 'gather-iron-sand-pristine', count: 7 }, { itemId: 'gather-heartwood-bark', count: 3 },
            { itemId: 'gather-binding-fiber', count: gearNeed('ashen-leaf-saber', 'gather-binding-fiber') }, { itemId: 'hunt-beast-meat', count: 100 }, { itemId: 'hunt-torn-hide', count: 100 },
        ] };
        assert.equal(applyForge(base, 'weapon', 'forged-client-item', 1), null);
        // Owner ruling 2026-12-23. Every tier that had a recipe, and rare armor.
        const snapshot = structuredClone(base);
        for (const id of ['ashen-leaf-saber', 'ashglass-katana', 'black-lotus-dagger']) assert.equal(applyForge(base, 'weapon', id, 1), null, id);
        assert.equal(applyForge(base, 'armor', 'iron-kabuto', 1), null);
        assert.deepEqual(base, snapshot, 'a refused recipe spends nothing');
        assert.ok(GEAR_CRAFT_RYO.rare > 0 && gearNeed('ashen-leaf-saber', 'gather-binding-fiber') > 0);
    });
    it('uses medicinal ingredients for pills and preserves unrelated rank-up stock', () => {
        const need = (id: string) => supplyNeed('item-defense-pill', id);
        const base = { level: 100, ryo: 1_000_000, itemStacks: [{ itemId: 'gather-field-herb', count: need('gather-field-herb') }, { itemId: 'hunt-cracked-horn', count: need('hunt-cracked-horn') },
            { itemId: 'gather-heartwood-bark', count: need('gather-heartwood-bark') }, { itemId: 'hunt-beast-meat', count: 5 }] };
        const out = applyForge(base, 'supply', 'item-defense-pill', 1)!;
        assert.equal(countOwned(out, 'item-defense-pill'), 1); assert.equal(countOwned(out, 'hunt-beast-meat'), 5);
        assert.equal(countOwned(out, 'gather-field-herb'), 0); assert.equal(countOwned(out, 'hunt-cracked-horn'), 0);
    });
    it('converts exactly five fragments into one relic', () => {
        const out = applyForge({ itemStacks: [{ itemId: 'dungeon-legendary-fragment', count: 6 }] }, 'relic', 'dungeon-legendary-relic', 1)!;
        assert.equal(countOwned(out, 'dungeon-legendary-fragment'), 1); assert.equal(countOwned(out, 'dungeon-legendary-relic'), 1);
    });
    it('extracts Aura Dust from graded chakra crystals and refuses food as currency ingredients', () => {
        const unrelated = { level: 100, ryo: 1_000_000, itemStacks: [{ itemId: 'hunt-beast-meat', count: 10000 }] };
        assert.equal(applyForge(unrelated, 'supply', 'currency:aura-dust', 1), null);
        assert.equal(applyForge(unrelated, 'supply', 'currency:bone-charm', 1), null);
        const need = (id: string) => supplyNeed('currency:aura-dust', id);
        const aura = applyForge({ level: 100, ryo: 1_000_000, auraDust: 7, itemStacks: [{ itemId: 'gather-stormglass-shard', count: 4 }, { itemId: 'gather-stormglass-shard-fine', count: 8 },
            { itemId: 'gather-field-herb', count: 2 * need('gather-field-herb') }, { itemId: 'gather-binding-fiber', count: 2 * need('gather-binding-fiber') }] }, 'supply', 'currency:aura-dust', 2)!;
        assert.equal(aura.auraDust, 107); assert.equal(countOwned(aura, 'gather-stormglass-shard'), 0);
        assert.equal(countOwned(aura, 'gather-stormglass-shard-fine'), 6);
    });
});

/*
 * 2026-10 item-use pass: a combat consumable equips into a character slot that
 * the rarity ladder gates, so its supply recipe opens at that same level. A
 * Lv1-29 crafter used to make Lv30 pills, smoke, needles and potions that they
 * could only sell. Pet supplies stay open: no character level gates their use.
 */
describe('supply recipes open at the level their output can be used', () => {
    const characterEquipped = (id: string) => {
        const item = ITEM_CATALOG[id];
        if (!item) return false;
        return item.slot === 'thrown' || item.slot === 'potion'
            || (item.slot === 'item' && (item.weaponEffect != null || item.apCost != null || item.weaponEp != null || item.restoreChakra != null || item.restoreStamina != null));
    };

    it('gates every combat consumable recipe at the ladder level of its output', () => {
        let checked = 0;
        for (const [id, recipe] of Object.entries(SUPPLY_CRAFT_RECIPES)) {
            if (!characterEquipped(id)) continue;
            checked++;
            assert.equal(recipe.levelReq ?? 1, effectiveItemLevelReq(ITEM_CATALOG[id]), `${id} recipe gate`);
        }
        assert.ok(checked >= 7, `${checked} combat consumable recipes`);
    });

    it('refuses an Attack Pill at Lv29 and crafts it at Lv30', () => {
        const need = (id: string) => supplyNeed('item-attack-pill', id);
        const save = (level: number) => ({ level, ryo: 1_000_000, itemStacks: [
            { itemId: 'gather-field-herb', count: need('gather-field-herb') }, { itemId: 'hunt-beast-meat', count: need('hunt-beast-meat') },
            { itemId: 'gather-heartwood-bark', count: need('gather-heartwood-bark') },
        ] });
        assert.equal(applyForge(save(29), 'supply', 'item-attack-pill', 1), null);
        assert.equal(countOwned(applyForge(save(30), 'supply', 'item-attack-pill', 1)!, 'item-attack-pill'), 1);
    });

    it('keeps the Shuriken and the pet supplies open from Lv1', () => {
        for (const id of ['thrown-shuriken', 'pet-treat', 'elemental-pet-treat', 'consum-lifeline-elixir', 'pve-frenzy-claw']) {
            assert.equal(SUPPLY_CRAFT_RECIPES[id]?.levelReq ?? 1, 1, id);
        }
    });
});

it('does not turn zero, fractional or multiple relic requests into a single paid forge', () => {
    const save = { itemStacks: [{ itemId: 'dungeon-legendary-fragment', count: 15 }] };
    for (const quantity of [0, -1, 0.5, 2, 21, null, 'many']) {
        assert.equal(applyForge(save, 'relic', 'dungeon-legendary-relic', quantity), null);
    }
    assert.equal(countOwned(save, 'dungeon-legendary-fragment'), 15);
});

it('a full relic stack protects the five ingredients even when the total is split', () => {
    const itemId = 'dungeon-legendary-relic';
    const input = { itemStacks: [{ itemId, count: 1 }, { itemId: 'dungeon-legendary-fragment', count: 5 }, { itemId, count: 9998 }] };
    const original = structuredClone(input);
    assert.equal(applyForge(input, 'relic', itemId, 1), null);
    assert.deepEqual(input, original);
    input.itemStacks[0]!.count--;
    assert.ok(applyForge(input, 'relic', itemId, 1));
});

it('keeps earned resources when a stack would overflow and spends across both stores', () => {
    const itemId = 'gather-binding-fiber';
    const old = { inventory: ['map'], itemStacks: [{ itemId, count: 9998 }] };
    const awarded = addOwned(old, itemId, 3, true);
    assert.deepEqual(awarded.inventory, ['map', itemId, itemId]);
    assert.deepEqual(awarded.itemStacks, [{ itemId, count: 9999 }]);
    assert.equal(countOwned(awarded, itemId), 10001);
    assert.equal(countOwned(removeOwned(awarded, itemId, 10000), itemId), 1);
    assert.deepEqual(old.inventory, ['map']);
});
