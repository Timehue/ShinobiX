import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ITEM_CATALOG } from './pvp/_item-catalog.js';
import { rollAncientChestLoot, applyAncientChestLoot } from './world/_chest.js';
import {
    inscribedSchematicId, keyedSchematicRoll, rollSchematicDrops, SCHEMATIC_DROP_BP, schematicDropPossible, withSchematicDrops,
    type SchematicDropRoll, type SchematicDropSource,
} from './_schematic-drops.js';
import { parseSchematicItemId, SCHEMATIC_LEVEL, STAT_SEAL_ID } from '../shared/schematic-roll.js';

/** A roll with each named part fixed; unnamed parts read 0.999999 (a miss). */
const fixed = (parts: Record<string, number>): SchematicDropRoll => part => parts[part] ?? 0.999999;
const SOURCES = Object.keys(SCHEMATIC_DROP_BP) as SchematicDropSource[];

test('nothing drops below level 30, and a miss drops nothing at any level', () => {
    for (const source of SOURCES) {
        assert.deepEqual(rollSchematicDrops(29, source, fixed({ hit: 0, seal: 0 })), [], source);
        assert.deepEqual(rollSchematicDrops(100, source, fixed({})), [], source);
    }
});

test('the drop tier follows the character level, and armor stops at legendary', () => {
    const basic = (level: number, kind: number) => rollSchematicDrops(level, 'questLine', fixed({ hit: 0.1, kind }))[0];
    assert.equal(basic(30, 0), 'schematic-rare-weapon');
    assert.equal(basic(49, 0.9), 'schematic-rare-armor');
    assert.equal(basic(50, 0), 'schematic-epic-weapon');
    assert.equal(basic(64, 0.9), 'schematic-epic-armor');
    assert.equal(basic(65, 0), 'schematic-legendary-weapon');
    assert.equal(basic(79, 0.9), 'schematic-legendary-armor');
    assert.equal(basic(80, 0), 'schematic-mythic-weapon');
    assert.equal(basic(100, 0.9), 'schematic-legendary-armor');
});

test('content with its own level holds the tier down, and starter content gives nothing', () => {
    const drop = (contentLevel: number) => rollSchematicDrops(100, 'boss', fixed({ hit: 0.9 * 0.11, kind: 0 }), { contentLevel });
    assert.deepEqual(drop(10), []);
    assert.deepEqual(drop(35), ['schematic-rare-weapon']);
    assert.deepEqual(drop(55), ['schematic-epic-weapon']);
    assert.deepEqual(drop(90), ['schematic-mythic-weapon']);
});

test('the inscribed band guarantees an effect of the tier, and the basic band does not', () => {
    const boss = SCHEMATIC_DROP_BP.boss;
    const inscribed = rollSchematicDrops(70, 'boss', fixed({ hit: (boss.inscribed - 1) / 10_000, kind: 0, effect: 0 }));
    assert.deepEqual(inscribed, ['schematic-legendary-weapon-absorb']);
    const basic = rollSchematicDrops(70, 'boss', fixed({ hit: boss.inscribed / 10_000, kind: 0, effect: 0 }));
    assert.deepEqual(basic, ['schematic-legendary-weapon']);
    const none = rollSchematicDrops(70, 'boss', fixed({ hit: (boss.inscribed + boss.basic) / 10_000, kind: 0 }));
    assert.deepEqual(none, []);
    // Rare and epic armor roll no special, so the inscribed band gives the basic schematic.
    assert.deepEqual(rollSchematicDrops(55, 'boss', fixed({ hit: 0, kind: 0.9, effect: 0 })), ['schematic-epic-armor']);
    // Legendary armor can be inscribed with the drop-only PvE Damage.
    assert.deepEqual(rollSchematicDrops(70, 'boss', fixed({ hit: 0, kind: 0.9, effect: 0.999 })), ['schematic-legendary-armor-pve-damage']);
    // Normal fights and quest lines never give an inscribed schematic.
    for (const source of ['normalFight', 'questLine'] as const) {
        assert.equal(parseSchematicItemId(rollSchematicDrops(70, source, fixed({ hit: 0, kind: 0, effect: 0 }))[0])?.effect, null, source);
    }
});

test('the Stat Seal is its own roll at half the inscribed chance', () => {
    const boss = SCHEMATIC_DROP_BP.boss;
    assert.deepEqual(rollSchematicDrops(40, 'boss', fixed({ seal: (boss.inscribed / 2 - 1) / 10_000 })), [STAT_SEAL_ID]);
    assert.deepEqual(rollSchematicDrops(40, 'boss', fixed({ seal: boss.inscribed / 2 / 10_000 })), []);
    assert.deepEqual(rollSchematicDrops(40, 'normalFight', fixed({ seal: 0 })), []);
    assert.deepEqual(rollSchematicDrops(40, 'weeklyBoss', fixed({ hit: 0, kind: 0, effect: 0, seal: 0 })), ['schematic-rare-weapon-increase-damage-given', STAT_SEAL_ID]);
});

test('every id a drop can give is a catalog item that costs nothing or is a basic schematic of a buildable tier', () => {
    const seen = new Set<string>();
    for (const source of SOURCES) for (const level of [30, 50, 65, 80, 100]) for (let i = 0; i < 400; i++) {
        const roll = keyedSchematicRoll(`test:${source}:${level}:${i}`);
        for (const id of rollSchematicDrops(level, source, (part) => part === 'hit' || part === 'seal' ? roll(part) / 20 : roll(part))) {
            seen.add(id);
            assert.ok(ITEM_CATALOG[id], id);
            const parsed = parseSchematicItemId(id);
            if (parsed) assert.ok(SCHEMATIC_LEVEL[parsed.tier] <= level, `${id} at level ${level}`);
        }
    }
    assert.ok(seen.has(STAT_SEAL_ID));
    assert.ok(seen.size >= 20, `only ${seen.size} distinct drops seen`);
});

test('a keyed roll answers the same on every retry, and the long-run rate matches the table', () => {
    const key = keyedSchematicRoll('weekly:2026-W52:boss:rill');
    assert.deepEqual(rollSchematicDrops(70, 'weeklyBoss', key), rollSchematicDrops(70, 'weeklyBoss', keyedSchematicRoll('weekly:2026-W52:boss:rill')));
    let basic = 0, inscribed = 0, possible = 0;
    const runs = 40_000;
    for (let i = 0; i < runs; i++) {
        const roll = keyedSchematicRoll(`rate:${i}`);
        if (schematicDropPossible('boss', roll)) possible++;
        const got = rollSchematicDrops(70, 'boss', roll).map(parseSchematicItemId).find(Boolean);
        if (got) { if (got.effect) inscribed++; else basic++; }
        else assert.ok(true);
    }
    assert.ok(Math.abs(basic / runs - 0.08) < 0.006, `basic ${basic / runs}`);
    assert.ok(Math.abs(inscribed / runs - 0.03) < 0.004, `inscribed ${inscribed / runs}`);
    assert.ok(possible >= basic + inscribed);
});

test('a granted drop joins a counted stack and never takes an inventory slot', () => {
    const before = { level: 70, inventory: ['shinobi-vest'], itemStacks: [{ itemId: 'schematic-legendary-weapon', count: 2 }] };
    const out = withSchematicDrops(before, 'boss', fixed({ hit: 0.1, kind: 0 }));
    assert.deepEqual(out.schematics, ['schematic-legendary-weapon']);
    assert.deepEqual(out.character.inventory, ['shinobi-vest']);
    assert.deepEqual(out.character.itemStacks, [{ itemId: 'schematic-legendary-weapon', count: 3 }]);
    assert.equal(withSchematicDrops(before, 'boss', fixed({})).character, before, 'a miss returns the same character');
});

test('a clan cache schematic is of the cache kind and held to the buyer level', () => {
    assert.equal(inscribedSchematicId(70, 'weapon', fixed({ effect: 0.3 })), 'schematic-legendary-weapon-reflect');
    assert.equal(inscribedSchematicId(70, 'armor', fixed({ effect: 0 })), 'schematic-legendary-armor-increase-damage');
    assert.equal(inscribedSchematicId(20, 'weapon', fixed({ effect: 0 })), null);
});

test('an Ancient Chest gives a rare schematic where it used to give a finished rare weapon or armor piece', () => {
    const sequence = (...values: number[]) => { let i = 0; return () => values[Math.min(i++, values.length - 1)]; };
    const ids = new Set<string>();
    // Coin roll misses, slot roll lands in the rare gear band, then each index in turn.
    for (let i = 0; i < 14; i++) ids.add(rollAncientChestLoot(40, sequence(0.9, 0.6, (i + 0.5) / 14, 0.9))?.itemId ?? '');
    assert.ok(ids.has('schematic-rare-weapon') && ids.has('schematic-rare-armor'));
    assert.ok(ids.has('chakra-ring') && ids.has('potion-rejuvenation'), 'the ring and the consumables stay');
    for (const id of ids) {
        const item = ITEM_CATALOG[id];
        assert.ok(item, id);
        assert.ok(!(item.rarity === 'rare' && item.weaponEp != null && item.slot === 'hand'), `${id} is a finished rare weapon`);
        assert.ok(!(item.rarity === 'rare' && item.armorQuality), `${id} is a finished rare armor piece`);
    }
    const next = applyAncientChestLoot({ level: 1, inventory: [], itemStacks: [], tileCards: [] }, { xp: 0, itemId: 'schematic-rare-weapon' });
    assert.deepEqual(next.inventory, []);
    assert.deepEqual(next.itemStacks, [{ itemId: 'schematic-rare-weapon', count: 1 }]);
});
