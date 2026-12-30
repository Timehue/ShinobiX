import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContinuousWorldRenderer } from './continuous-world-renderer';
import { loadWorldCanvas } from './world-canvas';

// Its own file: the world canvas is loaded once per page, so it would leak into the other renderer tests.
test('a long walk over the world canvas lets far cut-outs go and fetches them again on the way back', async () => {
    // Four hundred trees along a 1,200-tile strip, and the ground sheets under them.
    const cutouts = Array.from({ length: 400 }, (_, i) => [2 + i * 3, 4, 1, 2, 2.5 + i * 3, 6, 'v']);
    const sheets = Array.from({ length: 160 }, (_, i) => [i * 8, 0]);
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({
        tileSize: 8, imagePrefix: 'world-canvas/s-', sheets, cutoutFolder: '/world-canvas/occ/', cutouts,
    }))) as typeof fetch;
    const originals = ['Image', 'Path2D', 'DOMMatrix', 'devicePixelRatio', 'document'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
    const requested = new Map<string, number>();
    class FakeImage {
        complete = false; naturalWidth = 0; onload: (() => void) | null = null; #src = '';
        get naturalHeight() { return this.naturalWidth; }
        get src() { return this.#src; }
        set src(value: string) {
            this.#src = value; this.complete = true; this.naturalWidth = 64;
            if (value.includes('/occ/')) requested.set(value, (requested.get(value) ?? 0) + 1);
        }
        decode() { return Promise.resolve(); }
    }
    const fake = (methods: Record<string, (...args: never[]) => unknown>) => new Proxy(methods, { get(target, key) { return target[key as string] ?? (() => {}); } });
    const gradient = { addColorStop() {} };
    const ctx = fake({ createRadialGradient() { return gradient; }, createLinearGradient() { return gradient; }, createPattern() { return { setTransform() {} }; },
        getImageData() { return { data: new Uint8ClampedArray(4) }; }, getTransform() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; },
        createImageData(w: number, h: number) { return { data: new Uint8ClampedArray(w * h * 4) }; } });
    Object.defineProperty(globalThis, 'Image', { configurable: true, value: FakeImage });
    Object.defineProperty(globalThis, 'DOMMatrix', { configurable: true, value: class { rotate() { return this; } scale() { return this; } } });
    Object.defineProperty(globalThis, 'Path2D', { configurable: true, value: class { moveTo() {} lineTo() {} closePath() {} } });
    Object.defineProperty(globalThis, 'devicePixelRatio', { configurable: true, value: 1 });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({ width: 0, height: 0, style: {}, setAttribute() {}, remove() {}, getContext: () => ctx }) } });
    const canvas = { clientWidth: 120, clientHeight: 120, width: 0, height: 0, dataset: {} as Record<string, string>, insertAdjacentElement(_: string, layer: { remove: () => void }) { layer.remove = () => {}; }, getContext: () => ctx };
    let renderer: ReturnType<typeof createContinuousWorldRenderer> | undefined;
    try {
        await loadWorldCanvas();
        renderer = createContinuousWorldRenderer(canvas as unknown as HTMLCanvasElement, { chunks: [{ sector: 9, x: 0, y: 0, size: 12 }], roads: [] });
        let most = 0;
        const walk = (from: number, to: number) => {
            for (let x = from; from < to ? x <= to : x >= to; x += from < to ? .25 : -.25) {
                renderer!.draw({ x, y: 6 }, 9);
                most = Math.max(most, renderer!.canvasCutoutCount);
            }
        };
        walk(6, 1100); walk(1100, 6);
        assert.ok(requested.size > 300, `the walk reached the strip's cut-outs (${requested.size} asked for)`);
        assert.ok(most < 40, `at most ${most} cut-outs held at once, not the whole strip`);
        const first = '/world-canvas/occ/occ-0001.webp?v=v';
        assert.ok((requested.get(first) ?? 0) >= 2, 'a cut-out left far behind was let go and fetched again on the way back');
    } finally {
        renderer?.dispose();
        globalThis.fetch = realFetch;
        for (const [key, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key); }
    }
});
