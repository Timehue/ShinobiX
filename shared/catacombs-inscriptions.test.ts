import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catacombsBoard, catacombsFloorFromBoard } from './catacombs.js';
import { catacombsBossTiles, CATACOMBS_BOSSES_PER_FLOOR } from './catacombs-boss.js';
import { STAIR_SIGNS, stairBearing, stairCipher, stairLeg, stairRuleFits, type StairSign } from './catacombs-inscriptions.js';

test('every floor needs both rubbings and every tablet order can be deduced exactly once', () => {
    function permutations(signs: readonly StairSign[]): StairSign[][] {
        return signs.length ? signs.flatMap(s => permutations(signs.filter(x => x !== s)).map(rest => [s, ...rest])) : [[]];
    }
    const orders = permutations(STAIR_SIGNS);
    for (let floor = 1; floor <= 5; floor++) {
        const seen = new Set<string>();
        for (let n = 0; n < 1000 && seen.size < orders.length; n++) {
            const { clues, order } = stairCipher('tablets-' + n, floor, [12, 21, 45])!;
            if (seen.has(order.join())) continue;
            seen.add(order.join());
            const rules = clues.flatMap(clue => clue.rules);
            const matching = (set: typeof rules) => orders.filter(row => set.every(rule => stairRuleFits(rule, row)));
            assert.deepEqual(matching(rules), [order]);
            for (const rule of rules) assert.ok(matching(rules.filter(r => r !== rule)).length > 1);
        }
        assert.equal(seen.size, 24);
    }
});

test('all floors give the party distinct stairs and the same four unique signs', () => {
    for (let seed = 0; seed < 100; seed++) for (let floor = 1; floor <= 5; floor++) {
        const args = [String(seed), floor, [11, 15, 23]] as const;
        const puzzle = stairCipher(args[0], floor, [...args[2]])!;
        assert.deepEqual(puzzle, stairCipher(String(seed), floor, [11, 15, 23]));
        assert.notEqual(puzzle.clues[0]!.tile, puzzle.clues[1]!.tile);
        assert.equal(new Set(puzzle.order).size, 4);
    }
    assert.equal(stairCipher('empty', 2, [1]), null);
});
test('a single-column stairwell gives vertical bearings in both directions', () => {
    assert.equal(stairLeg('111', 1, 0, 2)?.direction, 'south');
    assert.equal(stairLeg('111', 1, 2, 0)?.direction, 'north');
    assert.equal(stairLeg('101', 1, 0, 2), null);
});

test('bearings turn along corridors, never cut walls or wrap between rows', () => {
    const mask = '11100' + '00100' + '00111';
    assert.equal(stairBearing(mask, 5, 0, 14), '2 east · 6 steps away');
    assert.equal(stairBearing(mask, 5, 2, 14), '2 south · 4 steps away');
    assert.equal(stairBearing('001100', 3, 2, 3), '');
    assert.equal(stairBearing(mask, 5, 14, 14), 'Here');
    assert.equal(stairBearing(mask, 5, 13, 14), '1 east · 1 step away');
    assert.equal(stairLeg(mask, 5, 0, 5), null);
    assert.equal(stairLeg(mask, 0, 0, 1), null);
});

test('every marked stair leads to both guardians, one unobstructed turn at a time', () => {
    const runs = process.env.PRISON_STRESS ? 200 : 5;
    for (let i = 0; i < runs; i++) for (let floor = 1; floor <= 5; floor++) {
        const seed = 'rubbing-' + i;
        const board = catacombsBoard(seed, floor);
        const { walkable, width, ups, downs } = catacombsFloorFromBoard(board, floor);
        const stairs = floor === 1 ? downs : ups;
        const cipher = stairCipher(seed, floor, stairs);
        const bosses = catacombsBossTiles(board, CATACOMBS_BOSSES_PER_FLOOR);
        assert.ok(cipher && bosses.length === 2, seed + '/' + floor);
        for (const clue of cipher.clues) for (const boss of bosses) {
            assert.equal(stairs[clue.number - 1], clue.tile);
            let at = clue.tile, remaining = Infinity;
            while (at !== boss) {
                const leg = stairLeg(walkable, width, at, boss);
                assert.ok(leg && leg.count > 0 && leg.total < remaining, seed + '/' + floor);
                remaining = leg.total;
                for (let j = 0; j < leg.count; j++) {
                    const next: number = at + leg.delta;
                    assert.equal(walkable[next], '1');
                    assert.equal(Math.abs(next % width - at % width) + Math.abs(Math.floor(next / width) - Math.floor(at / width)), 1);
                    at = next;
                }
            }
        }
    }
});
