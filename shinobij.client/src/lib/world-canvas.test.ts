import test from 'node:test';
import assert from 'node:assert/strict';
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
