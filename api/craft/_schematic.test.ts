import assert from 'node:assert/strict';
import { test } from 'node:test';
import { budgetItemBonuses } from '../_item-budget.js';
import { unitSaleValue } from '../inventory/_sale.js';
import { catalogWeaponFlatTags } from '../pvp/_weapon-tags.js';
import { sanitizePvpItems } from '../pvp/session.js';
import { prepareCreatorItems } from '../save/_sanitize-creator-items.js';
import { deriveCombatMultipliers } from '../pvp/_multipliers.js';
import { ITEM_CATALOG } from '../pvp/_item-catalog.js';
import { FORGED_ITEM_ID, isForgedNamedWeaponId } from '../save/_forged-items.js';
import { isNamedGearId, namedGearFitsEquipSlot } from '../../shared/named-gear-rules.js';
import { SCHEMATIC_BUILD_FEE, SCHEMATIC_GEAR_SELL_RYO, schematicIngredients } from '../../shared/schematic-recipes.js';
import {
    MINTED_GEAR_ID, SCHEMATIC_ARMOR, SCHEMATIC_LEVEL, SCHEMATIC_TIERS, SCHEMATIC_WEAPONS, schematicItemId, STAT_SEAL_ID,
    type SchematicRandom,
} from '../../shared/schematic-roll.js';
import { exchangeInventory, grantAsset, removeAsset, sealAsset } from '../festival/_exchange-assets.js';
import { countOwned } from './_forge.js';
import { buildSchematicItem, debitSchematicBuild, readSchematicRequest, rollSchematicBuild, schematicCostError, withSchematicGearUnlock, type SchematicRequest } from './_schematic.js';

const highest: SchematicRandom = n => n - 1;
const request = (body: Record<string, unknown>): SchematicRequest => {
    const read = readSchematicRequest(body);
    assert.ok(!('error' in read), 'error' in read ? read.error : '');
    return read as SchematicRequest;
};

/** A character holding exactly what one build spends, at the tier's level. */
function stocked(req: SchematicRequest, extra: Record<string, number> = {}) {
    const { tier, kind } = req.schematic;
    const stacks: Record<string, number> = { [req.schematicId]: 1, ...extra };
    for (const row of schematicIngredients(tier, kind, req.slot)) stacks[row.ids[0]] = (stacks[row.ids[0]] ?? 0) + row.count;
    return {
        level: SCHEMATIC_LEVEL[tier], ryo: SCHEMATIC_BUILD_FEE[tier], inventory: [] as string[],
        itemStacks: Object.entries(stacks).map(([itemId, count]) => ({ itemId, count })),
    };
}

test('a request is read from the schematic id, never from a claimed outcome', () => {
    const weapon = request({ schematicId: 'schematic-legendary-weapon-reflect', effect: 'Absorb', tier: 'mythic' });
    assert.deepEqual(weapon.schematic, { tier: 'legendary', kind: 'weapon', effect: 'Reflect' });
    assert.equal(weapon.slot, null);
    assert.equal(request({ schematicId: 'schematic-rare-armor', slot: 'feet' }).slot, 'feet');
    assert.equal(request({ schematicId: 'schematic-epic-weapon', stat: 'genjutsu' }).stat, 'genjutsuOffense');
    for (const bad of [
        { schematicId: 'named-weapon-abc' }, { schematicId: 'schematic-mythic-armor', slot: 'body' },
        { schematicId: 'schematic-rare-armor' }, { schematicId: 'schematic-rare-armor', slot: 'relic' },
        { schematicId: 'schematic-epic-armor', slot: 'weapon' }, { schematicId: 'schematic-legendary-armor-pve-damage', slot: 'hand' },
        { schematicId: 'schematic-rare-weapon', stat: 'luck' }, { schematicId: 'schematic-rare-armor', slot: 'body', stat: 'ninjutsu' },
    ]) assert.ok('error' in readSchematicRequest(bad), JSON.stringify(bad));
});

test('builds cost the gathered counts the owner approved on 2026-12-25', () => {
    const cost = (tier: (typeof SCHEMATIC_TIERS)[number], kind: 'weapon' | 'armor', slot: 'body' | 'legs' | 'head' | null = null) => {
        const rows = schematicIngredients(tier, kind, slot);
        return ['gather-iron-sand', 'gather-timber', 'gather-binding-fiber'].map(id => rows.find(row => row.ids[0].startsWith(id))?.count);
    };
    // Iron Sand, Timber, Binding Fiber, as the player sees them.
    assert.deepEqual(cost('rare', 'weapon'), [36, 36, 24]);
    assert.deepEqual(cost('epic', 'weapon'), [63, 45, 36]);
    assert.deepEqual(cost('legendary', 'weapon'), [36, 45, 48]);
    assert.deepEqual(cost('mythic', 'weapon'), [45, 63, 60]);
    const armor = { rare: [[36, 30, 24], 18, 18], epic: [[54, 42, 36], 24, 24], legendary: [[27, 21, 18], 24, 36] } as const;
    for (const tier of ['rare', 'epic', 'legendary'] as const) for (const [i, slot] of (['body', 'legs', 'head'] as const).entries()) {
        const [iron, timber, fiber] = armor[tier];
        assert.deepEqual(cost(tier, 'armor', slot), [iron[i], timber, fiber], `${tier} ${slot}`);
    }
});

test('one build spends the schematic, every material and the fee, and nothing else', () => {
    for (const tier of SCHEMATIC_TIERS) {
        const req = request({ schematicId: schematicItemId(tier, 'weapon') });
        const before = stocked(req, { 'gather-field-herb': 3 });
        assert.equal(schematicCostError(before, req), null, tier);
        const after = debitSchematicBuild(before, req)!;
        assert.equal(after.ryo, 0);
        assert.deepEqual(after.itemStacks, [{ itemId: 'gather-field-herb', count: 3 }], tier);
    }
    for (const slot of ['body', 'legs', 'hand'] as const) {
        const req = request({ schematicId: 'schematic-legendary-armor', slot });
        const after = debitSchematicBuild(stocked(req), req)!;
        assert.deepEqual(after.itemStacks, []);
    }
});

test('a build is refused, and spends nothing, when anything is missing', () => {
    const req = request({ schematicId: 'schematic-epic-weapon' });
    const full = stocked(req);
    assert.match(schematicCostError({ ...full, level: SCHEMATIC_LEVEL.epic - 1 }, req)!, /level 50/);
    assert.match(schematicCostError({ ...full, ryo: SCHEMATIC_BUILD_FEE.epic - 1 }, req)!, /56,000 ryo/);
    assert.match(schematicCostError({ ...full, itemStacks: full.itemStacks.filter(stack => stack.itemId !== req.schematicId) }, req)!, /do not have that schematic/);
    for (const row of schematicIngredients('epic', 'weapon')) {
        const short = { ...full, itemStacks: full.itemStacks.map(stack => stack.itemId === row.ids[0] ? { ...stack, count: stack.count - 1 } : stack) };
        assert.match(schematicCostError(short, req)!, /This build needs/, row.label);
        assert.equal(debitSchematicBuild(short, req), null, row.label);
    }
    // A lower grade never stands in for the tier's grade.
    const lowGrade = { ...full, itemStacks: full.itemStacks.map(stack => stack.itemId === 'gather-timber-superior' ? { ...stack, itemId: 'gather-timber-fine' } : stack) };
    assert.match(schematicCostError(lowGrade, req)!, /Ironwood Timber/);
});

test('a Stat Seal is spent only when the player adds one', () => {
    const plain = request({ schematicId: 'schematic-rare-weapon' });
    const kept = debitSchematicBuild(stocked(plain, { [STAT_SEAL_ID]: 1 }), plain)!;
    assert.equal(countOwned(kept, STAT_SEAL_ID), 1);
    const sealed = request({ schematicId: 'schematic-rare-weapon', stat: 'taijutsu' });
    assert.match(schematicCostError(stocked(sealed), sealed)!, /Stat Seal/);
    const spent = debitSchematicBuild(stocked(sealed, { [STAT_SEAL_ID]: 1 }), sealed)!;
    assert.equal(countOwned(spent, STAT_SEAL_ID), 0);
    for (let i = 0; i < 50; i++) assert.equal((rollSchematicBuild(sealed) as { stat: string }).stat, 'taijutsuOffense');
});

test('a built weapon is a server-minted piece of its tier with the look of its effect', () => {
    for (const tier of SCHEMATIC_TIERS) for (const entry of SCHEMATIC_WEAPONS[tier].effects) {
        const req = request({ schematicId: schematicItemId(tier, 'weapon', entry.effect) });
        const roll = rollSchematicBuild(req, highest)!;
        const item = buildSchematicItem(roll) as Record<string, any>;
        assert.match(item.id, MINTED_GEAR_ID);
        assert.match(item.id, FORGED_ITEM_ID, 'kept by the save sanitizer and the registry');
        assert.equal(isForgedNamedWeaponId(item.id), false, 'never treated as a named blade');
        assert.equal(item.rarity, tier);
        assert.equal(item.cost, 0);
        assert.equal(item.levelReq, SCHEMATIC_LEVEL[tier]);
        assert.equal(item.weaponEffect, entry.effect);
        assert.ok(entry.looks.includes(item.lookId));
        assert.equal(item.name, ITEM_CATALOG[item.lookId].name);
        assert.equal(item.weaponEp, SCHEMATIC_WEAPONS[tier].ep);
        assert.deepEqual(Object.values(item.bonuses), [SCHEMATIC_WEAPONS[tier].offense.max]);
        // The best roll of every tier passes the server budget untouched.
        assert.deepEqual(budgetItemBonuses(item).bonuses, item.bonuses, `${tier} ${entry.effect}`);
        assert.equal(unitSaleValue({ ...item, slot: 'hand' } as never), SCHEMATIC_GEAR_SELL_RYO[tier]);
        assert.ok(SCHEMATIC_GEAR_SELL_RYO[tier] < SCHEMATIC_BUILD_FEE[tier]);
        assert.ok(isNamedGearId(item.id) && namedGearFitsEquipSlot('hand', item.id) && !namedGearFitsEquipSlot('relic', item.id));
    }
});

test('a built Shield weapon shields what it rolled, held to its tier', () => {
    const roll = rollSchematicBuild(request({ schematicId: 'schematic-legendary-weapon-shield' }), highest)!;
    const item = buildSchematicItem(roll) as Record<string, any>;
    assert.equal(item.weaponEffectValue, 350);
    assert.match(item.description, /Shield 350/);
    assert.deepEqual(catalogWeaponFlatTags(item.id, item), { Shield: 350 });
    assert.deepEqual(catalogWeaponFlatTags(item.id, { ...item, weaponEffectValue: 9_999 }), { Shield: 350 });
    assert.deepEqual(catalogWeaponFlatTags(item.id, { ...item, weaponEffectValue: 1 }), { Shield: 250 });
    assert.equal(catalogWeaponFlatTags(item.id, { ...item, weaponEffect: 'Absorb' }), undefined);
    assert.equal(catalogWeaponFlatTags(item.id), undefined);
    // Every fight reads the SEALED item, and every save passes the sanitizer: neither may cut the roll.
    for (const tier of ['legendary', 'mythic'] as const) for (const [random, amount] of [[highest, SCHEMATIC_WEAPONS[tier].shield!.max], [(() => 0) as SchematicRandom, SCHEMATIC_WEAPONS[tier].shield!.min]] as const) {
        const built = buildSchematicItem(rollSchematicBuild(request({ schematicId: schematicItemId(tier, 'weapon', 'Shield') }), random)!) as Record<string, any>;
        const [sealed] = sanitizePvpItems([built]) as Record<string, any>[];
        assert.deepEqual(catalogWeaponFlatTags(sealed.id, sealed), { Shield: amount }, `${tier} sealed`);
        const [stored] = prepareCreatorItems({ creatorItems: [built] }, 100_000).sanitizedCreatorItems as Record<string, any>[];
        assert.equal(stored.weaponEffectValue, amount, `${tier} stored`);
        assert.equal((sanitizePvpItems([{ ...built, weaponEffectValue: 9_999 }]) as Record<string, any>[])[0].weaponEffectValue, SCHEMATIC_WEAPONS[tier].shield!.max);
        // Any other effect, and any other item, stays a percent.
        assert.equal((sanitizePvpItems([{ ...built, weaponEffect: 'Absorb' }]) as Record<string, any>[])[0].weaponEffectValue, 100);
        assert.equal((sanitizePvpItems([{ ...built, id: 'custom-blade' }]) as Record<string, any>[])[0].weaponEffectValue, 100);
    }
    // Built-ins are unchanged.
    assert.deepEqual(catalogWeaponFlatTags('frostfang-oathblade'), { Shield: 300 });
});

test('a rewritten definition cannot push a built piece past its tier', () => {
    const item = buildSchematicItem(rollSchematicBuild(request({ schematicId: 'schematic-rare-weapon' }), highest)!) as Record<string, any>;
    const forged = budgetItemBonuses({ ...item, bonuses: { ninjutsuOffense: 400 } });
    assert.equal(forged.bonuses.ninjutsuOffense, SCHEMATIC_WEAPONS.rare.offense.max);
});

test('schematics and Stat Seals can be listed on the Exchange and reach the buyer', () => {
    const catalogs = { items: new Map(Object.entries(ITEM_CATALOG)), cards: new Map() } as unknown as Parameters<typeof sealAsset>[1];
    for (const id of [schematicItemId('rare', 'armor'), schematicItemId('mythic', 'weapon'), schematicItemId('legendary', 'armor', 'Reflect'), STAT_SEAL_ID]) {
        const seller = { level: 90, inventory: [], itemStacks: [{ itemId: id, count: 3 }] };
        const listed = exchangeInventory({ character: seller }, catalogs).find(row => row.id === id);
        assert.equal(listed?.quantity, 3, id);
        assert.equal(listed?.unavailable, undefined, id);
        const sealed = sealAsset({ character: seller }, catalogs, 'item', id);
        assert.equal(countOwned(removeAsset(seller, sealed, 2), id), 1);
        assert.equal(countOwned(grantAsset({ level: 90, inventory: [], itemStacks: [] }, sealed, 2), id), 2);
    }
});

test('a listed built piece names the look its art comes from', () => {
    const catalogs = { items: new Map(Object.entries(ITEM_CATALOG)), cards: new Map() } as unknown as Parameters<typeof sealAsset>[1];
    const item = buildSchematicItem(rollSchematicBuild(request({ schematicId: 'schematic-legendary-weapon-absorb' }), highest)!) as Record<string, any>;
    const sealed = sealAsset({ character: { level: 90, inventory: [item.id], itemStacks: [] }, creatorItems: [item] }, catalogs, 'item', item.id);
    assert.equal(sealed.asset.lookId, 'elderbranch-katana');
});

test('a fight uses the rolled protection, held to its tier range', () => {
    const lowest: SchematicRandom = () => 0;
    const raw = (item: Record<string, any>) => deriveCombatMultipliers({ equipment: { body: item.id } }, { creatorItems: [item] }).armorRawDR;
    for (const tier of ['rare', 'epic', 'legendary'] as const) {
        const { protection } = SCHEMATIC_ARMOR[tier];
        const build = (random: SchematicRandom) => buildSchematicItem(rollSchematicBuild(request({ schematicId: `schematic-${tier}-armor`, slot: 'body' }), random)!) as Record<string, any>;
        const low = build(lowest), high = build(highest);
        assert.equal(raw(low), protection[0] / 100);
        assert.equal(raw(high), protection[protection.length - 1] / 100);
        // A rewritten save gets no more than the tier's best roll.
        assert.equal(raw({ ...high, armorReduction: 0.9 }), protection[protection.length - 1] / 100);
        assert.equal(raw({ ...high, armorReduction: 'x' }), protection[0] / 100);
    }
});

test('built armor carries rolled protection, and gloves never do', () => {
    const body = buildSchematicItem(rollSchematicBuild(request({ schematicId: 'schematic-legendary-armor-absorb', slot: 'body' }), highest)!) as Record<string, any>;
    assert.equal(body.slot, 'body');
    assert.equal(body.armorQuality, 'Legendary');
    assert.equal(body.armorReduction, 0.075);
    assert.equal(body.lookId, 'bulwark-chest');
    assert.equal(body.bonuses.absorbPercent, 1.2);
    assert.equal(body.bonuses.ninjutsuDefense, SCHEMATIC_ARMOR.legendary.stats.max);
    assert.deepEqual(budgetItemBonuses(body).bonuses, body.bonuses);
    assert.match(body.description, /7\.5% armor protection.*Absorb 1\.2%/);

    const gloves = buildSchematicItem(rollSchematicBuild(request({ schematicId: 'schematic-legendary-armor', slot: 'hand' }), highest)!) as Record<string, any>;
    assert.equal(gloves.slot, 'hand');
    assert.equal(gloves.armorQuality, undefined);
    assert.equal(gloves.armorReduction, undefined);
    assert.equal(gloves.bonuses.taijutsuOffense, SCHEMATIC_ARMOR.legendary.gloveOffense!.max);
    assert.deepEqual(budgetItemBonuses(gloves).bonuses, gloves.bonuses);
    assert.match(gloves.description, /^Built from a schematic\. \S.* \d.*\.$/);
    // Rare and epic gloves roll no special, so the text ends after the first sentence.
    for (const tier of ['rare', 'epic'] as const) {
        const plain = buildSchematicItem(rollSchematicBuild(request({ schematicId: `schematic-${tier}-armor`, slot: 'hand' }), highest)!) as Record<string, any>;
        assert.equal(plain.description, 'Built from a schematic.');
    }

    const rare = buildSchematicItem(rollSchematicBuild(request({ schematicId: 'schematic-rare-armor', slot: 'head' }), highest)!) as Record<string, any>;
    assert.equal(rare.armorReduction, 0.055);
    assert.equal(rare.lookId, 'iron-kabuto');
    assert.equal(Object.keys(rare.bonuses).length, 8);
});

test('building raises gear step unlocks the way buying the look did', () => {
    const roll = rollSchematicBuild(request({ schematicId: 'schematic-epic-weapon' }), highest)!;
    const before = { gearTierUnlocks: undefined };
    const after = withSchematicGearUnlock(before, roll) as { gearTierUnlocks?: Record<string, number> };
    assert.ok(after.gearTierUnlocks && after.gearTierUnlocks.weapon > 0);
});
