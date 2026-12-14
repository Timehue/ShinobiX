import { test } from 'node:test';
import assert from 'node:assert/strict';
import { charged, conduct, openLine, stormChart, stormRoute, stormTemple, stormTrials, validStorm, type Circuits } from './storm-temple.js';
import { dungeonPattern, elementalDungeonFloor, elementalFloorWalkable } from './elemental-dungeon-floor.js';

const samples = Math.max(10000, Number.parseInt(process.env.UNDERGROUND_SAMPLES ?? '', 10) || 0);

test(`${samples} Lightning seeds cover 96 solvable charts and six shared approaches without a guardian bypass`, () => {
    const charts = new Set<string>(), patterns = new Set<number>(), routes = new Set<string>();
    const families = new Map<number, number>();
    for (let n = 0; n < samples; n++) {
        const token = n.toString(16).padStart(32, '0');
        for (let phase = 0; phase < stormTrials.length; phase++) {
            const b = stormTemple(token, phase);
            if (charts.has(b.cells)) continue;
            charts.add(b.cells);
            const solution = stormRoute(b);
            assert.ok(solution, b.cells);
            assert.ok(validStorm(token, phase, solution));
            assert.ok(!validStorm(token, phase, solution.slice(1)));
            assert.ok(!validStorm(token, phase, [...solution, 0]));
            let lines: Circuits = [];
            for (const tile of solution) {
                lines = conduct(b, lines, tile)!;
                assert.ok(stormRoute(b, lines));
            }
            assert.ok(charged(b, lines));
            assert.ok(!openLine(b, lines));
            assert.ok(validStorm(token, phase, [...solution].reverse()));
            assert.equal(new Set(lines.flat()).size, b.cells.length);
            if (phase === 3) assert.equal(lines.filter(line => line.includes(12)).length, 2);
        }
        const pattern = dungeonPattern(token);
        const family = Math.floor(pattern / 4);
        families.set(family, (families.get(family) ?? 0) + 1);
        const floor = elementalDungeonFloor(token, 2, true, undefined, 'temple');
        const path = floor.secretPath!, room = floor.temple!;
        assert.equal(path[0], floor.spawn);
        assert.equal(path.at(-1), room.anchor);
        if (patterns.has(pattern)) continue;
        patterns.add(pattern);
        assert.deepEqual(elementalDungeonFloor('guest', 2, true, pattern, 'temple').secretPath, path);
        assert.equal(elementalDungeonFloor(token, 1, true, pattern, 'temple').temple, undefined);
        assert.equal(elementalDungeonFloor(token, 2, true).tiles[room.anchor]!.kind, 'wall');
        routes.add(path.filter((tile, i) => Math.abs(tile - path[i - 1]!) === floor.width)
            .map(tile => tile % floor.width - room.x).join(','));
        for (const [i, tile] of path.entries()) {
            assert.ok(elementalFloorWalkable(floor, tile, false));
            if (i) assert.ok([1, floor.width].includes(Math.abs(tile - path[i - 1]!)));
        }
        const seen = new Set([floor.spawn]);
        for (const i of seen) for (const j of [i - 1, i + 1, i - floor.width, i + floor.width]) {
            if (elementalFloorWalkable(floor, j, false)) seen.add(j);
        }
        assert.ok(seen.has(room.anchor));
        assert.ok(!seen.has(floor.rooms.sanctum.anchor));
    }
    assert.equal(charts.size, 96);
    assert.equal(patterns.size, 24);
    assert.equal(routes.size, 6);
    if (samples >= 66000) assert.ok(Math.min(...families.values()) >= 10000);
});

test('a current cannot jump, wrap, turn on copper, reuse a socket or finish on a different drum', () => {
    const b = stormChart(0, 0, 0);
    assert.equal(conduct(b, [], 2), null);
    assert.equal(conduct(b, [[0]], 1), null);
    assert.equal(conduct(b, [[0]], 5), null);
    assert.equal(conduct(b, [[0, 4]], 0), null);
    assert.equal(conduct(b, [[12, 13, 14, 15]], 16), null);
    assert.equal(conduct(b, [[6, 7]], 8), null);
    assert.equal(conduct(b, [[0, 4]], 8), null);
    const eye = stormChart(3, 0, 0);
    assert.equal(conduct(eye, [[6, 7, 12]], 13), null);
    assert.equal(conduct(eye, [[6]], 11), null);
    for (const invalid of [null, [], Array(16).fill(0), Array(16).fill('1'), Array(16).fill(-1)]) {
        assert.equal(validStorm('spark', 0, invalid), false);
    }
    assert.equal(validStorm('spark', 4, [1]), false);
});
