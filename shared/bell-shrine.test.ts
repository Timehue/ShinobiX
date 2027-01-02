import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bellShrine, crossing, rowBoat, shrineRounds, tideMoves, traceStroke, validCrossing, type Shrine } from './bell-shrine.js';
import { elementalDungeonFloor, elementalFloorWalkable } from './elemental-dungeon-floor.js';

// Every water tile shown on the chart must be a possible landing or a
// current the player can actually ride. Keep the best visit to each state.
function checkChart(chart: Shrine) {
    const seen = new Set<string>(), reachable = new Set([chart.start.tile]);
    const queue = [{ boat: chart.start, depth: 0 }];
    for (const { boat, depth } of queue) {
        const state = [boat.tile, boat.high, boat.rung].join('/');
        if (seen.has(state) || depth >= (chart.limit || 128)) continue;
        seen.add(state);
        for (const move of tideMoves) {
            const drift: number[] = [];
            const { next } = traceStroke(chart, boat, move, drift);
            if (next) {
                reachable.add(next.tile);
                for (const tile of drift) reachable.add(tile);
                queue.push({ boat: next, depth: depth + 1 });
            }
        }
    }
    for (const [tile, cell] of [...chart.cells].entries()) {
        assert.equal(reachable.has(tile), cell !== '#', chart.name + ' at ' + tile);
    }
}

test('10,000 Water seeds produce legal crossings, with no way to skip the current', () => {
    const charts = new Set<string>();
    for (let i = 0; i < 10000; i++) {
        const token = i.toString(16).padStart(32, '0');
        for (let phase = 0; phase < shrineRounds; phase++) {
            const chart = bellShrine(token, phase);
            if (charts.has(chart.cells)) continue;
            charts.add(chart.cells);
            checkChart(chart);
            const moves = crossing(chart)!;
            assert.ok(moves.length >= 8);
            assert.equal(validCrossing(token, phase, moves), true);
            assert.equal(validCrossing(token, phase, moves.slice(0, -1)), false);
            assert.equal(validCrossing(token, phase, [...moves, 'north']), false);
            assert.equal(crossing({ ...chart, cells: chart.cells.replace(/[<>v^]/g, '#') }), null);
            if (phase) {
                assert.ok(chart.limit >= moves.length);
                assert.equal(validCrossing(token, phase, ['tide', 'tide', 'tide', 'tide', ...moves]), false);
            }
        }
    }
    assert.equal(charts.size, 64);
    for (const moves of [[], null, 'south', [1], ['jump'], ['N'], Array(129).fill('tide')]) {
        assert.equal(validCrossing('rain', 0, moves), false);
    }
    assert.equal(validCrossing('rain', shrineRounds, ['north']), false);
});

test('tide reverses drift, closes arches and never strands a skiff on a reef', () => {
    const chart = { ...bellShrine('rain', 2), cells: 'S>1HL' + '#'.repeat(20) };
    const start = { tile: 0, high: false, rung: 0 };
    const bell = rowBoat(chart, start, 'east')!;
    assert.deepEqual(bell, { tile: 2, high: true, rung: 1 });
    assert.equal(rowBoat(chart, start, 'west'), null);
    assert.equal(rowBoat(chart, { ...start, high: true }, 'east'), null);
    assert.equal(rowBoat(chart, bell, 'west')?.tile, 0);
    const reef = rowBoat(chart, bell, 'east')!;
    assert.equal(rowBoat(chart, reef, 'tide'), null);
    assert.equal(rowBoat(chart, reef, 'east'), null);
    assert.equal(rowBoat(chart, { ...bell, high: false }, 'east'), null);
});

test('each drowned stair is a continuous walk and leaves the Sanctum and ward intact', () => {
    for (let pattern = 0; pattern < 24; pattern++) {
        const old = elementalDungeonFloor('rain', 2, true, pattern);
        const floor = elementalDungeonFloor('rain', 2, true, pattern, 'shrine');
        const path = floor.secretPath!;
        assert.equal(path[0], floor.spawn);
        assert.equal(path.at(-1), floor.shrine!.anchor);
        assert.equal(elementalFloorWalkable(old, floor.shrine!.anchor, true), false);
        assert.equal(elementalDungeonFloor('rain', 1, true, pattern, 'shrine').shrine, undefined);
        for (const [i, tile] of path.entries()) {
            if (i) assert.ok([1, floor.width].includes(Math.abs(tile - path[i - 1]!)));
            assert.equal(elementalFloorWalkable(floor, tile, false), true);
        }
        const seen = new Set([floor.spawn]);
        for (const i of seen) for (const n of [i-1, i+1, i-floor.width, i+floor.width]) {
            if (elementalFloorWalkable(floor, n, false)) seen.add(n);
        }
        assert.equal(seen.has(floor.rooms.sanctum.anchor), false);
        assert.equal(seen.has(floor.rooms.side.anchor), true);
        assert.equal(seen.has(floor.shrine!.anchor), true);
    }
});
