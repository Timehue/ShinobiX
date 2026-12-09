import assert from 'node:assert/strict';
import { test } from 'node:test';
import { maxedFighter, maxedSave } from './maxed-fighter-fixture.js';
import { ENDGAME_POUCH } from './endgame-fighter-fixture.js';
import { COAST_EXPEDITIONS } from '../shared/coast-expeditions.js';
import { playMaxedRun } from './coast-maxed-sim.js';

test('the maxed fighter seals at level 100 with every stat capped and 15 jutsu', () => {
    const { character } = maxedFighter();
    const c = character as { level: number; maxHp: number; stats: Record<string, number>; jutsu: unknown[] };
    assert.equal(c.level, 100);
    assert.equal(c.maxHp, 10000);
    assert.equal(Object.keys(c.stats).length, 12);
    assert.ok(Object.values(c.stats).every((value) => value === 2500));
    assert.equal(c.jutsu.length, 15);
});

test('the pouch is the only addition, and it seals as item charges', () => {
    const withPouch = maxedFighter(0, true);
    for (const itemId of Object.values(ENDGAME_POUCH)) assert.ok((withPouch.itemCharges?.[itemId] ?? 0) > 0, itemId);
    const bare = maxedSave(false).character as { itemStacks: Array<{ itemId: string }> };
    assert.ok(!bare.itemStacks.some((stack) => stack.itemId === 'potion-rejuvenation'), 'the saved copy carries no potions of its own');
});

test('the sim plays a whole expedition to an end', () => {
    const def = Object.values(COAST_EXPEDITIONS)[0]!;
    const result = playMaxedRun(def, 1, [], null, 211);
    assert.ok(['won', 'act1', 'act2', 'act3', 'champion'].includes(result), result);
});
