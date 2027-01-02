import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ITEM_CATALOG } from '../api/pvp/_item-catalog.js';
import { RARITY_LEVEL_FLOOR } from './item-level-gate.js';
import { NAMED_ARMOR_SPECIALS, NAMED_ARMOR_STATS, NAMED_WEAPON_OFFENSE } from './named-forge-roll.js';
import {
    allSchematicItems, MINTED_GEAR_ID, parseMintedGearId, parseSchematicItemId, rollSchematicArmor, rollSchematicWeapon,
    SCHEMATIC_ARMOR, SCHEMATIC_ARMOR_SLOTS, SCHEMATIC_KINDS, SCHEMATIC_LEVEL, SCHEMATIC_TIERS, SCHEMATIC_WEAPON_STATS,
    SCHEMATIC_WEAPONS, schematicArmorSlots, schematicDropTier, schematicEffects, schematicItemId, schematicOdds,
    schematicRangeSteps, schematicTierForLevel, type SchematicArmorTier, type SchematicRandom,
} from './schematic-roll.js';

const ARMOR_TIERS = ['rare', 'epic', 'legendary'] as const satisfies readonly SchematicArmorTier[];
const lowest: SchematicRandom = () => 0;
const highest: SchematicRandom = n => n - 1;
/** A small seeded generator, so a failing roll can be reproduced. */
const seeded = (seed: number): SchematicRandom => n => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * n);
};

test('schematic levels are the gear ladder floors', () => {
    for (const tier of SCHEMATIC_TIERS) assert.equal(SCHEMATIC_LEVEL[tier], RARITY_LEVEL_FLOOR[tier]);
});

test('every weapon look is a built-in of that tier carrying that effect', () => {
    for (const tier of SCHEMATIC_TIERS) {
        const table = SCHEMATIC_WEAPONS[tier];
        const looks = table.effects.flatMap(entry => entry.looks);
        assert.equal(new Set(looks).size, looks.length, tier + ' reuses a look');
        for (const entry of table.effects) for (const look of entry.looks) {
            const item = ITEM_CATALOG[look] as Record<string, unknown> | undefined;
            assert.ok(item, look + ' is not in the catalog');
            assert.equal(item.rarity, tier, look);
            assert.equal(item.slot, 'hand', look);
            assert.equal(item.weaponEffect, entry.effect, look);
            assert.equal(item.weaponEp, table.ep, look + ' EP');
        }
        // Every built-in weapon of the tier is some effect's look, so none is orphaned.
        const builtIns = Object.values(ITEM_CATALOG).filter(item => {
            const row = item as Record<string, unknown>;
            return row.rarity === tier && row.slot === 'hand' && Number(row.cost) > 0 && typeof row.weaponEffect === 'string' && Number(row.weaponEp) === table.ep && !/-t\d+$/.test(String(row.id));
        }).map(item => item.id).sort();
        assert.deepEqual([...looks].sort(), builtIns, tier);
    }
});

test('weapon rolls bracket the built-in they replace and stay under the 35% weapon cap', () => {
    for (const tier of SCHEMATIC_TIERS) {
        const table = SCHEMATIC_WEAPONS[tier];
        assert.ok(table.percent.max <= 35, tier);
        for (const entry of table.effects) for (const look of entry.looks) {
            const item = ITEM_CATALOG[look] as Record<string, unknown>;
            const range = entry.effect === 'Shield' ? table.shield! : table.percent;
            const builtIn = Number(item.weaponEffectValue);
            assert.ok(range.min <= builtIn && builtIn <= range.max, `${look} ${builtIn} sits outside ${range.min}-${range.max}`);
        }
        assert.equal(table.effects.some(entry => entry.effect === 'Shield'), table.shield !== null, tier);
    }
    // A mythic roll trains one stat and never passes a named blade, which trains
    // all four. Each tier tops out at or below the next one's floor.
    assert.ok(SCHEMATIC_WEAPONS.mythic.offense.max < NAMED_WEAPON_OFFENSE.max);
    for (let i = 1; i < SCHEMATIC_TIERS.length; i++) {
        const below = SCHEMATIC_WEAPONS[SCHEMATIC_TIERS[i - 1]], above = SCHEMATIC_WEAPONS[SCHEMATIC_TIERS[i]];
        assert.ok(below.ep < above.ep);
        assert.ok(below.offense.max <= above.offense.min, SCHEMATIC_TIERS[i]);
    }
});

test('a weapon roll reaches both ends of every range', () => {
    for (const tier of SCHEMATIC_TIERS) {
        const table = SCHEMATIC_WEAPONS[tier];
        const low = rollSchematicWeapon(tier, lowest), high = rollSchematicWeapon(tier, highest);
        assert.equal(low.offense, table.offense.min);
        assert.equal(high.offense, table.offense.max);
        assert.equal(low.range, 3);
        assert.equal(high.range, 5);
        assert.equal(low.ep, table.ep);
        assert.equal(low.effect, table.effects[0].effect);
        assert.equal(high.effect, table.effects.at(-1)!.effect);
        assert.equal(low.stat, SCHEMATIC_WEAPON_STATS[0]);
        for (const entry of table.effects) {
            const range = entry.effect === 'Shield' ? table.shield! : table.percent;
            assert.equal(rollSchematicWeapon(tier, lowest, { effect: entry.effect }).effectValue, range.min);
            assert.equal(rollSchematicWeapon(tier, highest, { effect: entry.effect }).effectValue, range.max);
        }
    }
});

test('an Inscribed effect and a Stat Seal fix exactly what they name', () => {
    const random = seeded(7);
    for (let i = 0; i < 400; i++) {
        const roll = rollSchematicWeapon('legendary', random, { effect: 'Reflect', stat: 'genjutsuOffense' });
        assert.equal(roll.effect, 'Reflect');
        assert.equal(roll.look, 'tempest-fang-blade');
        assert.equal(roll.stat, 'genjutsuOffense');
    }
    // An effect the tier cannot carry is ignored, never minted.
    assert.notEqual(rollSchematicWeapon('rare', lowest, { effect: 'Absorb' }).effect, 'Absorb');
});

test('weapon draws are uniform over effects, stats and looks', () => {
    const random = seeded(20261224);
    const effects = new Map<string, number>(), stats = new Map<string, number>(), looks = new Map<string, number>();
    const runs = 40_000;
    for (let i = 0; i < runs; i++) {
        const roll = rollSchematicWeapon('legendary', random);
        effects.set(roll.effect, (effects.get(roll.effect) ?? 0) + 1);
        stats.set(roll.stat, (stats.get(roll.stat) ?? 0) + 1);
        if (roll.effect === 'Lifesteal') looks.set(roll.look, (looks.get(roll.look) ?? 0) + 1);
    }
    const near = (count: number, share: number) => Math.abs(count / runs - share) < 0.01;
    assert.equal(effects.size, 4);
    for (const count of effects.values()) assert.ok(near(count, 0.25));
    assert.equal(stats.size, 4);
    for (const count of stats.values()) assert.ok(near(count, 0.25));
    assert.equal(looks.size, 2);
    for (const count of looks.values()) assert.ok(near(count, 0.125));
});

test('every armor look is a built-in piece of that tier in that slot', () => {
    for (const tier of ARMOR_TIERS) {
        const table = SCHEMATIC_ARMOR[tier];
        const sets = table.specials.length ? table.specials.map(special => special.looks) : [table.looks];
        for (const looks of sets) for (const [slot, id] of Object.entries(looks)) {
            const item = ITEM_CATALOG[id] as Record<string, unknown> | undefined;
            assert.ok(item, id + ' is not in the catalog');
            assert.equal(item.slot, slot, id);
            assert.equal(item.rarity, tier, id);
            if (slot !== 'hand') assert.equal(item.armorQuality, table.armorQuality, id);
        }
        for (const special of table.specials) {
            const body = ITEM_CATALOG[special.looks.body!] as { bonuses?: Record<string, number> };
            const builtIn = body.bonuses?.[special.bonusKey];
            assert.ok(builtIn !== undefined, special.kind + ' set does not carry ' + special.bonusKey);
            assert.ok(special.range.min <= builtIn && builtIn <= special.range.max, special.kind);
        }
    }
});

test('armor slots follow the art that exists', () => {
    assert.deepEqual(schematicArmorSlots('rare'), [...SCHEMATIC_ARMOR_SLOTS]);
    assert.deepEqual(schematicArmorSlots('epic'), [...SCHEMATIC_ARMOR_SLOTS]);
    assert.deepEqual(schematicArmorSlots('legendary'), [...SCHEMATIC_ARMOR_SLOTS]);
    assert.deepEqual(schematicArmorSlots('legendary', 'PvE Damage'), ['head', 'body', 'waist', 'legs', 'feet']);
    assert.deepEqual(schematicArmorSlots('mythic'), []);
    assert.equal(rollSchematicArmor('rare', 'hand', lowest)!.look, 'rare-gloves');
    assert.equal(rollSchematicArmor('rare', 'hand', lowest)!.offense, SCHEMATIC_ARMOR.rare.gloveOffense!.min);
    assert.equal(rollSchematicArmor('rare', 'hand', lowest)!.protection, null);
    assert.equal(rollSchematicArmor('epic', 'feet', lowest)!.look, 'epic-war-sabatons');
    assert.equal(rollSchematicArmor('epic', 'hand', lowest)!.look, 'epic-war-gauntlets');
    assert.equal(rollSchematicArmor('mythic', 'body', lowest), null);
    assert.equal(rollSchematicArmor('legendary', 'hand', lowest, { effect: 'PvE Damage' }), null);
});

test('armor rolls reach both ends and stay under named gear and the item budget', () => {
    for (const tier of ARMOR_TIERS) {
        const table = SCHEMATIC_ARMOR[tier];
        const low = rollSchematicArmor(tier, 'body', lowest)!, high = rollSchematicArmor(tier, 'body', highest)!;
        assert.equal(low.protection, table.protection[0]);
        assert.equal(high.protection, table.protection.at(-1));
        assert.equal(low.defense, table.stats.min);
        assert.equal(high.defense, table.stats.max);
        assert.equal(high.offense, high.defense);
        assert.equal(low.special === null, table.specials.length === 0);
        // Eight stats on a piece, against the 280 armor budget.
        assert.ok(table.stats.max * 8 <= 280, tier);
        assert.ok(table.stats.max <= NAMED_ARMOR_STATS.max);
        assert.ok(table.protection.at(-1)! < 8, 'under the best named armor');
    }
    for (const special of SCHEMATIC_ARMOR.legendary.specials) {
        const named = NAMED_ARMOR_SPECIALS.find(entry => entry.bonusKey === special.bonusKey);
        if (named) assert.ok(special.range.max < named.max, special.kind);
        assert.equal(rollSchematicArmor('legendary', 'body', lowest, { effect: special.kind })!.special!.value, special.range.min);
        assert.equal(rollSchematicArmor('legendary', 'body', highest, { effect: special.kind })!.special!.value, special.range.max);
    }
    assert.ok(SCHEMATIC_ARMOR.legendary.specials.find(special => special.bonusKey === 'shield')!.range.max <= 150);
    assert.ok(SCHEMATIC_ARMOR.legendary.specials.find(special => special.bonusKey === 'pveDamagePercent')!.range.max <= 10);
});

test('gloves carry stats and a special but never protection', () => {
    const gloves = rollSchematicArmor('legendary', 'hand', highest)!;
    assert.equal(gloves.protection, null);
    assert.equal(gloves.offense, SCHEMATIC_ARMOR.legendary.gloveOffense!.max);
    assert.equal(gloves.defense, SCHEMATIC_ARMOR.legendary.stats.max);
    assert.ok(gloves.special);
    assert.match(gloves.look, /-gloves$/);
});

test('a random legendary armor roll never gives the Inscribed-only special', () => {
    const random = seeded(99);
    const seen = new Set<string>();
    for (let i = 0; i < 5_000; i++) {
        const roll = rollSchematicArmor('legendary', 'body', random)!;
        seen.add(roll.special!.kind);
        assert.equal(Number(roll.special!.value.toFixed(2)), roll.special!.value);
    }
    assert.deepEqual([...seen].sort(), ['Absorb', 'Increase Damage', 'Life Steal', 'Reflect', 'Shield']);
    assert.equal(rollSchematicArmor('legendary', 'body', random, { effect: 'PvE Damage' })!.look, 'sennin-chest');
});

test('schematic item ids round-trip and refuse anything the tier cannot carry', () => {
    const items = allSchematicItems();
    const ids = items.map(item => schematicItemId(item.tier, item.kind, item.effect));
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(items.filter(item => !item.effect).length, 7);
    for (const [i, item] of items.entries()) assert.deepEqual(parseSchematicItemId(ids[i]), item);
    assert.equal(schematicItemId('legendary', 'armor', 'Reflect'), 'schematic-legendary-armor-reflect');
    assert.equal(schematicItemId('legendary', 'weapon', 'Lifesteal'), 'schematic-legendary-weapon-lifesteal');
    for (const bad of ['schematic-mythic-armor', 'schematic-rare-weapon-absorb', 'schematic-rare-armor-reflect', 'schematic-common-weapon', 'schematic-stat-seal', 'named-weapon-x', '', null]) {
        assert.equal(parseSchematicItemId(bad), null, String(bad));
    }
    for (const tier of SCHEMATIC_TIERS) for (const kind of SCHEMATIC_KINDS[tier]) assert.ok(schematicEffects(tier, kind).length > 0 || kind === 'armor');
});

test('minted gear ids carry the tier and are not named ids', () => {
    const id = 'forged-legendary-armor-' + 'a'.repeat(32);
    assert.deepEqual(parseMintedGearId(id), { tier: 'legendary', kind: 'armor' });
    for (const bad of ['forged-legendary-armor-' + 'a'.repeat(31), 'forged-common-weapon-' + 'a'.repeat(32), 'named-weapon-' + 'a'.repeat(32), id + 'x', id.toUpperCase()]) {
        assert.equal(MINTED_GEAR_ID.test(bad), false, bad);
    }
});

test('the odds shown add up and match the tables', () => {
    for (const tier of SCHEMATIC_TIERS) for (const kind of SCHEMATIC_KINDS[tier]) {
        const lines = schematicOdds(tier, kind);
        const effects = schematicEffects(tier, kind).filter(effect => effect !== 'PvE Damage');
        const effectLines = lines.slice(0, effects.length);
        if (effects.length) assert.ok(Math.abs(effectLines.reduce((sum, line) => sum + line.percent, 0) - 100) < 1e-9, `${tier} ${kind}`);
        assert.ok(lines.every(line => line.percent > 0 && line.percent <= 100));
        assert.ok(!lines.some(line => line.label === 'PvE Damage'));
    }
    assert.equal(schematicOdds('legendary', 'weapon')[0].percent, 25);
    assert.equal(schematicOdds('rare', 'weapon')[0].percent, 20);
    assert.equal(schematicOdds('legendary', 'armor').find(line => line.label === 'Protection')!.percent, 100 / 3);
    assert.equal(schematicRangeSteps({ min: 0.08, max: 1.2 }, 0.01), 113);
    // Gloves roll their offense on their own range, so the paid odds must show it.
    for (const tier of ARMOR_TIERS) {
        const range = SCHEMATIC_ARMOR[tier].gloveOffense!;
        const line = schematicOdds(tier, 'armor').find(entry => entry.label === 'Glove offense')!;
        assert.ok(line.detail.startsWith(`${range.min} to ${range.max}`), tier);
        assert.equal(line.percent, 100 / (range.max - range.min + 1));
    }
});

test('the preview honors every Inscribed guarantee and every Stat Seal without changing the other rolls', () => {
    for (const { tier, kind, effect } of allSchematicItems()) {
        if (!effect) continue;
        const lines = schematicOdds(tier, kind, { effect });
        const effects = lines.filter(row => row.group === 'effect');
        assert.equal(effects.length, 1);
        assert.equal(effects[0].label, effect === 'Lifesteal' ? 'Life Steal' : effect);
        assert.equal(effects[0].percent, 100);
        if (kind === 'weapon') for (const stat of SCHEMATIC_WEAPON_STATS) {
            const fixed = schematicOdds(tier, kind, { effect, stat });
            const chosen = fixed.find(row => row.label === 'Stat')!;
            assert.equal(chosen.percent, 100);
            assert.equal(chosen.detail.toLowerCase() + 'Offense', stat);
            assert.deepEqual(fixed.filter(row => row.label !== 'Stat'), lines.filter(row => row.label !== 'Stat'));
        }
    }
});

test('armor previews show protection and glove rolls only on the pieces that receive them', () => {
    for (const tier of ARMOR_TIERS) {
        for (const slot of schematicArmorSlots(tier)) {
            const lines = schematicOdds(tier, 'armor', { slot });
            const roll = rollSchematicArmor(tier, slot, lowest)!;
            assert.equal(lines.some(row => row.label === 'Protection'), roll.protection != null);
            assert.equal(lines.some(row => row.label === 'Glove offense'), roll.offense !== roll.defense);
            assert.equal(lines.some(row => row.label === 'All defense'), slot === 'hand');
        }
    }
    const pve = { effect: 'PvE Damage' };
    assert.equal(schematicOdds('legendary', 'armor', pve).some(row => /glove/i.test(row.label + row.detail)), false);
    assert.deepEqual(schematicOdds('legendary', 'armor', { ...pve, slot: 'hand' }), []);
});

test('drop tiers follow character level, capped by the content', () => {
    assert.equal(schematicTierForLevel(29), null);
    assert.equal(schematicTierForLevel(30), 'rare');
    assert.equal(schematicTierForLevel(49), 'rare');
    assert.equal(schematicTierForLevel(50), 'epic');
    assert.equal(schematicTierForLevel(65), 'legendary');
    assert.equal(schematicTierForLevel(79), 'legendary');
    assert.equal(schematicTierForLevel(100), 'mythic');
    assert.equal(schematicTierForLevel('junk'), null);
    assert.equal(schematicDropTier(100, 'weapon'), 'mythic');
    assert.equal(schematicDropTier(100, 'armor'), 'legendary');
    assert.equal(schematicDropTier(100, 'weapon', 35), 'rare');
    assert.equal(schematicDropTier(100, 'weapon', 10), null);
    assert.equal(schematicDropTier(40, 'weapon', 90), 'rare');
    assert.equal(schematicDropTier(20, 'armor'), null);
});
