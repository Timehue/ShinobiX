import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { WORLD_CANVAS_HIDDEN_CANVAS, worldCanvasHiddenTile, worldCanvasShadedTile } from './world-canvas-hidden.js';
import { WORLD_CANVAS_MASK_SECTORS } from './world-canvas-masks.js';
import { lifeStandingTiles } from './sector-life-standing.js';
import { isWalkableTile } from './sector-walk-mask.js';
import { SECTOR_ROAD_PAIRS, sectorExits, travelArrivalTile } from './sector-links.js';

test('the hidden-tile table was built from the installed world painting', () => {
    const canvas = readFileSync(new URL('../shinobij.client/public/world-canvas/canvas.json', import.meta.url));
    assert.equal(createHash('sha256').update(canvas).digest('hex').slice(0, 16), WORLD_CANVAS_HIDDEN_CANVAS,
        'The world painting changed: run python -I .ci-evidence/world-3d/hidden_tiles.py <repo> to rebuild shared/world-canvas-hidden.ts');
});

test('no resident stands inside a painted object or hidden behind one', () => {
    const wrong: string[] = [];
    // Couriers and road crews step in and out at the road mouths, under the next sector's art.
    for (const sector of WORLD_CANVAS_MASK_SECTORS) for (const tile of lifeStandingTiles(sector)) {
        if (sectorExits(sector).some(exit => exit.tile === tile)) continue;
        if (!isWalkableTile(sector, tile)) wrong.push(`${sector}:${tile} solid`);
        else if (worldCanvasHiddenTile(sector, tile)) wrong.push(`${sector}:${tile} hidden`);
    }
    assert.deepEqual(wrong, []);
});

test('a player never arrives inside a painted object or behind one', () => {
    const wrong: string[] = [];
    for (const to of WORLD_CANVAS_MASK_SECTORS) {
        const from = [0, ...SECTOR_ROAD_PAIRS.filter(pair => pair.includes(to)).map(pair => pair[0] === to ? pair[1] : pair[0])];
        for (const origin of from) {
            const tile = travelArrivalTile(origin, to);
            if (tile === null) continue;
            if (!isWalkableTile(to, tile) || worldCanvasShadedTile(to, tile)) wrong.push(`${origin}->${to}@${tile}`);
        }
    }
    assert.deepEqual(wrong, []);
});
