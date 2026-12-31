import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { indexBorderSheets } from '../../../shared/coast-border-index';
import { loadWorldCanvas, worldCanvasScenery, WORLD_CANVAS_ROW_TILES } from './world-canvas';

// Cut-outs as [left, top, width, height, footX, footY, version], listed out of foot order and spread
// over several rows, so the test sees both the per-row split and the north-to-south order.
const cutouts = [
    [10, 20, 2, 3, 11, 23, 'a'],
    [10, 2, 2, 3, 11, 5, 'b'],
    [11, 4, 2, 3, 12, 7, 'c'],
    [10, 8, 2, 4, 11, 12, 'd'],
    [10, 200, 2, 3, 11, 203, 'far'],
];

test('every ground sheet and cut-out named in canvas.json is on disk, repainted sheets under their new name', async () => {
    const root = new URL('../../public/', import.meta.url);
    const canvas = JSON.parse(readFileSync(new URL('world-canvas/canvas.json', root), 'utf8'));
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify(canvas))) as typeof fetch;
    try {
        // A fresh copy of the module: the loader keeps the first canvas it reads.
        const fresh: typeof import('./world-canvas') = await import('./world-canvas' + '?installed');
        await fresh.loadWorldCanvas();
        const index = indexBorderSheets(fresh.worldCanvasBands());
        const images = canvas.sheets.map(([x, y]: number[]) => index.at(x! + .5, y! + .5)?.image);
        assert.deepEqual(images.filter((image?: string) => !image || !existsSync(new URL(image, root))), []);
        assert.equal(index.at(340.5, 309.5)?.image, 'world-canvas/s-v2-336-304.webp', "Moonshadow's rejoined gate");
        assert.deepEqual(fresh.worldCanvasPieces().map(piece => piece.source.split('?')[0]!.slice(1)).filter(file => !existsSync(new URL(file, root))), []);
    } finally {
        globalThis.fetch = realFetch;
    }
});

test('world canvas cut-outs draw in foot order across rows and skip rows outside the view', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({
        tileSize: 8, imagePrefix: 'world-canvas/s-', sheets: [[0, 0]], cutoutFolder: '/world-canvas/occ/', cutouts,
    }))) as typeof fetch;
    try {
        await loadWorldCanvas();
        const asked: string[] = [];
        const layers = worldCanvasScenery(source => { asked.push(source); return { src: source } as HTMLImageElement; });
        const rows = new Set(cutouts.map(c => Math.floor((c[5] as number) / WORLD_CANVAS_ROW_TILES)));
        assert.equal(layers.length, rows.size);
        const drawn: string[] = [];
        const ctx = { drawImage(image: HTMLImageElement) { drawn.push(image.src); } } as unknown as CanvasRenderingContext2D;
        for (const layer of layers) layer.objects(ctx, 0, 0, 40, 40);
        const order = drawn.map(src => Number(/occ-(\d+)/.exec(src)![1]));
        assert.deepEqual(order, [1, 2, 3, 0], 'north to south by foot, whatever the list order');
        assert.ok(!asked.some(src => src.includes('occ-0004')), 'a cut-out far outside the view is never asked for');
    } finally {
        globalThis.fetch = realFetch;
    }
});
