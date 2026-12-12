import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GROUND_BLEND_REACH, groundBlend, groundTransition } from './world-ground-transition';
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

test('a biome border is one continuous blend of both terrains, plain on either side of it', () => {
    const chunks = [{sector: 58, x: 0, y: 0, size: 12}, {sector: 59, x: 60, y: 0, size: 12}];
    const blend = groundBlend(chunks, worldTerrainSource);
    const first = [worldTerrainSource(58), worldTerrainSource(59)].sort()[0];
    // How much of the pair's second terrain shows at a point, whichever side computes it.
    const share = (x: number, y: number) => {
        const b = blend(x, y);
        return b.over ? b.mix : b.base.source === first ? 0 : 1;
    };
    // Deep inside either sector there is one terrain and nothing laid over it.
    for (const y of [-20, 6, 40]) {
        assert.deepEqual([blend(6, y).base.sector, blend(6, y).over], [58, undefined]);
        assert.deepEqual([blend(66, y).base.sector, blend(66, y).over], [59, undefined]);
    }
    assert.notEqual(share(6, 6), share(66, 6));
    // Walking across, the share never jumps: no step at the bisector (x = 36) or at the ramp ends.
    for (const y of [-30, 6, 50]) {
        let blended = 0;
        for (let x = 6; x < 66; x += .25) {
            assert.ok(Math.abs(share(x + .25, y) - share(x, y)) < .08, `step at ${x},${y}`);
            if (blend(x, y).over) blended += .25;
        }
        assert.ok(blended >= GROUND_BLEND_REACH, `the blend at y=${y} is ${blended} cells wide`);
    }
    // The midline wanders, so the border is not the straight bisector.
    const midline = (y: number) => { for (let x = 6; x < 66; x += .25) if ((share(x, y) - .5) * (share(6, y) - .5) < 0) return x; return 66; };
    const crossings = [-40, -20, 0, 20, 40, 60].map(midline);
    assert.ok(Math.max(...crossings) - Math.min(...crossings) > 2, `midline ${crossings}`);
    // Listing the sectors in the other order paints the same land.
    const reversed = groundBlend([...chunks].reverse(), worldTerrainSource);
    for (const x of [20, 33, 36, 39, 50]) assert.deepEqual(reversed(x, 6), blend(x, 6));
});

test('distant terrain cannot introduce another biome inside a region', () => {
    const blend = groundBlend([{sector: 27, x: 0, y: 0, size: 12},
        {sector: 28, x: 12, y: 0, size: 12}, {sector: 58, x: 90, y: 0, size: 12}], worldTerrainSource);
    for (const x of [6, 12, 18]) assert.deepEqual([blend(x, 6).base.source, blend(x, 6).over], [worldTerrainSource(27), undefined]);
    const pick = groundTransition([{sector: 27, x: 0, y: 0, size: 12},
        {sector: 28, x: 12, y: 0, size: 12}, {sector: 58, x: 90, y: 0, size: 12}], worldTerrainSource);
    for (const x of [6, 12, 18]) for (const variation of [.001, .999]) {
        assert.equal(pick(x, 6, variation).source, worldTerrainSource(27));
    }
});
