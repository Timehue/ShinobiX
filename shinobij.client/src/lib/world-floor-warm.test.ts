import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { paintedFloorSource, roadSurfacesSource, takePendingWarmImage, takeWarmImage, warmLifePainting, warmWorldFloors, worldFloorSource, worldTerrainSource } from './world-floor-warm';
import { districtPaintings } from './painted-districts';

type Settle = { src: string; resolve: () => void; reject: () => void };
/** A browser Image whose decode() settles when the test says so. */
async function withImages(run: (decodes: Settle[], made: () => number) => Promise<void> | void, { decode = true } = {}) {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'Image'), decodes: Settle[] = [];
    let made = 0;
    class FakeImage {
        src = '';
        decode?: () => Promise<void>;
        constructor() {
            made++;
            if (decode) this.decode = () => new Promise<void>((resolve, reject) => decodes.push({ src: this.src, resolve, reject: () => reject(new Error('decode failed')) }));
        }
    }
    Object.defineProperty(globalThis, 'Image', { configurable: true, value: FakeImage });
    try { await run(decodes, () => made); }
    finally { if (original) Object.defineProperty(globalThis, 'Image', original); else Reflect.deleteProperty(globalThis, 'Image'); }
}
// The fallback cases need a destination that still uses its ordinary sector floor.
const ordinaryFloor = 901; // A standalone test map with no authored district.
const tick = () => new Promise(resolve => setImmediate(resolve));

test('a harbour entry warms the exposed verge after its painted border, but an interior entry skips it', () => withImages(async decodes => {
    async function requestedFrom(view: readonly [number,number,number,number]) {
        const first=decodes.length;
        warmWorldFloors(8,view);
        for (let index=first;index<decodes.length;index++) {
            decodes[index]!.resolve();
            await tick();
        }
        const urls=decodes.slice(first).map(d=>d.src);
        urls.forEach(takeWarmImage);
        return urls;
    }
    const verge='/sector-map/world-terrain/verge-v1.webp';
    const arrival=await requestedFrom([2,-2,9,5]);
    const firstBorder=arrival.findIndex(url=>url.includes('/toward-'));
    assert.ok(firstBorder>=0 && arrival.indexOf(verge)>firstBorder);
    assert.ok(arrival.includes(worldTerrainSource(8)));
    assert.ok(!(await requestedFrom([3,4,8,9])).includes(verge));
}));

test('a painted arrival warms its actual ground and shadow, then only scenery inside the entry view, two decodes at a time', () => withImages(async decodes => {
    const ridge = districtPaintings.find(p => p.sector === 44)!;
    // Cut-outs are named by their art version, which survives renumbering of the occ-NN files.
    const piece = (art: string) => ridge.scenery.find(p => p.source.startsWith('/sector-map/watchruin/occ-') && p.source.endsWith(`?v=${art}`))!.source;
    // Inside the west entry view: the beacon crag and its broken tower foot, the ruined fort,
    // the west outcrop, the rock south of the west road, the fallen pine and the two wall stubs
    // beside it. The north ruins, the shrine stair, the east gate, the camp and the shrine counter stay cold.
    const inView = ['4a8dd899', 'f5189600', '769844f1', '05df4a62', '55d85802', '70da4e7a', 'dc874575', '09255307'].map(piece);
    const outside = ['3ac08104', '4903331a', 'b186f1ba', 'd8311843', '79fb5d81'].map(piece).concat(ridge.scenery.find(p => p.workState)!.source);
    warmWorldFloors(44, [-2,2,5,9]);
    assert.deepEqual(decodes.map(d => d.src), [paintedFloorSource(44), ridge.shadows, inView[0], inView[1]]);
    const ground = takePendingWarmImage(ridge.ground)!;
    assert.equal(ground.image.src, ridge.ground);
    decodes[2]!.resolve(); await tick();
    assert.deepEqual(decodes.slice(4).map(d => d.src), [inView[2]]);
    // The west entry looks onto the paved approach shared with East Ring Road.
    const approach = districtPaintings.find(p => p.sector === 51)!.borders!.find(b => b.neighbor === 44)!;
    const expected = [ridge.ground, ridge.shadows, ...inView, approach.slices[0]!.source,
        worldTerrainSource(44), roadSurfacesSource, '/sector-map/world-terrain/verge-v1.webp'];
    for (let i = 0; i < decodes.length; i++) {
        decodes[i]!.resolve();
        await tick();
    }
    assert.deepEqual(decodes.map(d => d.src), expected);
    assert(outside.every(src => !decodes.some(d => d.src === src)), 'scenery outside the entry view stays cold');
    await ground.decoded;
    assert.equal(takeWarmImage(ridge.ground), undefined, 'the mounted renderer already owns the floor');
    for (const {src} of decodes.slice(1)) assert.equal(takeWarmImage(src)?.src, src);
}));

test('the Cove shore cliff warms for the first shore tiles on a phone, and stays cold at the far edge', () => withImages(async decodes => {
    async function requests(view: readonly [number, number, number, number]) {
        const first = decodes.length;
        warmWorldFloors(22, view);
        for (let i = first; i < decodes.length; i++) {
            decodes[i]!.resolve();
            await tick();
        }
        const urls = decodes.slice(first).map(entry => entry.src);
        urls.forEach(takeWarmImage);
        return urls;
    }
    // The 2026-12 repaint paints the rope rail into the ground; the rock wall over the
    // cove pool (art 25a3c083) is the cut-out on those first shore tiles.
    const rail = districtPaintings.find(plan => plan.sector === 22)!.scenery.find(piece => piece.source.startsWith('/sector-map/moonlit-cove-cliffs/occ-') && piece.source.endsWith('?v=25a3c083'))!.source;
    assert.ok((await requests([2, -2, 9, 5])).includes(rail));
    assert.ok(!(await requests([8, 8, 12, 12])).includes(rail));
}));

test('changing destination stops the old scenery queue before it requests the next cut-out', () => withImages(async decodes => {
    const ridge = districtPaintings.find(p => p.sector === 44)!;
    warmWorldFloors(44, [-4,-4,16,16]);
    warmWorldFloors(ordinaryFloor);
    decodes.forEach(d => d.resolve()); await tick();
    assert.equal(decodes.length, 6);
    assert.ok(!decodes.some(d => d.src === ridge.scenery[2]!.source));
    for (const d of decodes) takeWarmImage(d.src);
}));

test('a warmed floor and its biome ground are handed over once, and only after they decode', () => withImages(async decodes => {
    warmWorldFloors(ordinaryFloor);
    warmWorldFloors(ordinaryFloor);
    assert.equal(decodes.length, 2, 'the floor and the ground start decoding during the wait');
    assert.equal(takeWarmImage(worldFloorSource(ordinaryFloor)), undefined, 'an undecoded floor is not handed over');
    decodes.forEach(decode => decode.resolve()); await tick();
    assert.equal(takeWarmImage(worldFloorSource(ordinaryFloor))?.src, worldFloorSource(ordinaryFloor));
    assert.equal(takeWarmImage(worldFloorSource(ordinaryFloor)), undefined, 'handed over once: the renderer owns it now');
    assert.ok(takeWarmImage(worldTerrainSource(ordinaryFloor)));
}));

test('a failed decode is forgotten, so the renderer loads that floor as before', () => withImages(async decodes => {
    warmWorldFloors(ordinaryFloor);
    decodes[0]!.reject(); decodes[1]!.resolve(); await tick();
    assert.equal(takeWarmImage(worldFloorSource(ordinaryFloor)), undefined);
    assert.ok(takeWarmImage(worldTerrainSource(ordinaryFloor)));
}));

test('decoded art nobody takes is released after 30 s, and older engines only request it', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
        await withImages(async decodes => {
            warmLifePainting('quiet-v1');
            decodes[0]!.resolve(); await tick();
            mock.timers.tick(30_000);
            assert.equal(takeWarmImage('/sector-life/quiet-v1.webp'), undefined, 'decoded art does not stay held');
        });
    } finally { mock.timers.reset(); }
    await withImages((_decodes, made) => {
        warmWorldFloors(ordinaryFloor);
        assert.equal(made(), 2, 'the requests still go out');
        assert.equal(takeWarmImage(worldFloorSource(ordinaryFloor)), undefined, 'but nothing is held without decode()');
    }, { decode: false });
});
