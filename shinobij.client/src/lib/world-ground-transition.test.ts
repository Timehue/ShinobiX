import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groundTransition } from './world-ground-transition';
import { worldTerrainSource } from './world-floor-warm';

test('the five cells on each side of a biome border share ground in world coordinates', () => {
    const chunks = [{sector: 58, x: 0, y: 0, size: 12}, {sector: 59, x: 24, y: 0, size: 12}];
    const pick = groundTransition(chunks, worldTerrainSource);
    const ash = (x: number) => Array.from({length: 100}, (_, i) => pick(x, 6, (i + .5) / 100))
        .filter(c => c.sector === 58).length;
    assert.deepEqual([13, 15, 18, 21, 23].map(ash), [100, 80, 50, 20, 0]);
    const reversed = groundTransition([...chunks].reverse(), worldTerrainSource);
    for (const variation of [.05, .45, .65, .95]) {
        assert.equal(reversed(18, 6, variation).source, pick(18, 6, variation).source);
    }
});

test('distant terrain cannot introduce another biome inside a region', () => {
    const pick = groundTransition([{sector: 27, x: 0, y: 0, size: 12},
        {sector: 28, x: 12, y: 0, size: 12}, {sector: 58, x: 90, y: 0, size: 12}], worldTerrainSource);
    for (const x of [6, 12, 18]) for (const variation of [.001, .999]) {
        assert.equal(pick(x, 6, variation).source, worldTerrainSource(27));
    }
});
