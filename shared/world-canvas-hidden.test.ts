import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { WORLD_CANVAS_HIDDEN_CANVAS, worldCanvasHiddenTile, worldCanvasShadedTile } from './world-canvas-hidden.js';
import { WORLD_CANVAS_MASK_SECTORS } from './world-canvas-masks.js';
import { lifeStandingTiles } from './sector-life-standing.js';
import { isWalkableTile, nearestWalkableTile } from './sector-walk-mask.js';
import { SECTOR_ROAD_PAIRS, sectorExits, travelArrivalTile } from './sector-links.js';

/** Walkable, non-edge, resident-free tiles within `steps` walking steps of `tile`. */
function walkableWithin(sector: number, tile: number, steps: number): number[] {
    const residents = lifeStandingTiles(sector), seen = new Map([[tile, 0]]), queue = [tile];
    for (const at of queue) {
        const step = seen.get(at)!;
        if (step === steps) continue;
        const col = at % 12, next = [at - 12, at + 12, col > 0 ? at - 1 : -1, col < 11 ? at + 1 : -1];
        for (const n of next) if (n >= 0 && n < 144 && !seen.has(n) && isWalkableTile(sector, n)) { seen.set(n, step + 1); queue.push(n); }
    }
    const inner = (t: number) => t % 12 > 0 && t % 12 < 11 && t >= 12 && t < 132;
    return [...seen.keys()].filter(t => t !== tile && inner(t) && !residents.includes(t));
}

test('the hidden-tile table was built from the installed world painting', () => {
    const canvas = readFileSync(new URL('../shinobij.client/public/world-canvas/canvas.json', import.meta.url));
    // Line endings depend on the checkout (CRLF on Windows, LF on CI), so hash the LF form.
    assert.equal(createHash('sha256').update(canvas.toString('utf8').replace(/\r\n/g, '\n')).digest('hex').slice(0, 16), WORLD_CANVAS_HIDDEN_CANVAS,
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
            if (!isWalkableTile(to, tile)) { wrong.push(`${origin}->${to}@${tile} blocked`); continue; }
            // Covered ground is allowed only where the road mouth itself sits under painted walls and
            // nothing within two steps is any clearer (the arrival never walks farther than that).
            // Measured from where the road actually lands, as the arrival rule does.
            const raw = sectorExits(origin).find(exit => exit.destinationSector === to)?.destinationTile;
            const near = walkableWithin(to, raw === undefined ? tile : nearestWalkableTile(to, raw), 2);
            if (worldCanvasShadedTile(to, tile) && near.some(t => !worldCanvasShadedTile(to, t))) wrong.push(`${origin}->${to}@${tile} shaded`);
            else if (worldCanvasHiddenTile(to, tile) && near.some(t => !worldCanvasHiddenTile(to, t))) wrong.push(`${origin}->${to}@${tile} hidden`);
        }
    }
    assert.deepEqual(wrong, []);
});
