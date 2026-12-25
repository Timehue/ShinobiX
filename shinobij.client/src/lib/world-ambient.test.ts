import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skyAtHour } from './day-cycle';
import { loadWorldCanvas } from './world-canvas';
import {
    ambientTier, createAmbientGovernor, createWorldAmbient, emitterLevel, flicker, flickerClusters, gust, indexAmbient, loadAmbientData,
    nightLight, pickAmbientLayer, planAmbient, readAmbient, waterPasses, windStrength, type AmbientData, type AmbientLayer,
} from './world-ambient';

const sample: AmbientData = {
    version: 1, tileSize: 8, lightPx: 172, waterPx: 344,
    lights: [[0, 0, 'aaaaaaaa', [[3.5, 2.25, 'fire', 7], [5, 5, 'window', 8]]], [16, 0, 'bbbbbbbb', [[18, 3, 'lamp', 9]]], [80, 80, 'cccccccc', []]],
    water: [[8, 0, 'dddddddd', .3, 0, 'river'], [8, 8, 'eeeeeeee', 0, 0, 'pond'], [200, 200, 'ffffffff', 0, .2, 'sea']],
    trees: [],
};

test('the tier table: desktop full, mid phone trimmed, anything weak or still is tier C', () => {
    const a = ambientTier({});
    assert.equal(a.tier, 'A'); assert.ok(a.lights && a.water && a.wind && a.animate); assert.equal(a.windK, 40);
    const b = ambientTier({ midPhone: true });
    assert.equal(b.tier, 'B'); assert.equal(b.waterFps, 12); assert.equal(b.windFps, 15); assert.equal(b.windK, 12); assert.equal(b.waterDpr, 1);
    for (const weak of [{ reducedMotion: true }, { lowEnd: true }, { liteFx: true }, { lightEffects: true }, { governor: 3 }, { midPhone: true, reducedMotion: true }]) {
        const c = ambientTier(weak);
        assert.equal(c.tier, 'C', JSON.stringify(weak));
        assert.ok(c.lights && !c.water && !c.wind && !c.animate, 'tier C keeps still lights only');
    }
    assert.equal(ambientTier({ dayCycleOff: true }).lights, false, 'no day cycle, no lamps');
    assert.equal(ambientTier({ reducedMotion: true, dayCycleOff: true }).lights, false);
});

test('lamps are dark at noon and full at midnight', () => {
    assert.equal(nightLight(skyAtHour(12)), 0);
    assert.ok(nightLight(skyAtHour(0)) > .99);
    assert.ok(nightLight(skyAtHour(19)) > 0 && nightLight(skyAtHour(19)) < 1, 'dusk is in between');
    assert.equal(nightLight(undefined), 0);
});

test('a fire flickers within [.85, 1]; windows and every tier C emitter hold steady', () => {
    let low = 1, high = 0;
    for (let seed = 0; seed < 1000; seed += 37) for (let t = 0; t < 30; t += .013) {
        const f = flicker(seed, t);
        low = Math.min(low, f); high = Math.max(high, f);
        for (const kind of ['fire', 'lamp'] as const) {
            const level = emitterLevel(kind, seed, t, true);
            assert.ok(level >= .85 && level <= 1, `${kind} ${level}`);
            assert.equal(emitterLevel(kind, seed, t, false), 1, 'tier C is constant');
        }
        assert.equal(emitterLevel('window', seed, t, true), 1);
    }
    assert.ok(low >= .85 && high <= 1, `${low}..${high}`);
    assert.ok(high - low > .1, 'it does flicker');
    assert.notEqual(flicker(1, 2), flicker(2, 2), 'each emitter has its own seed');
});

test('a gust stays within one pixel and the wind follows the weather', () => {
    for (let t = 0; t < 20; t += .07) assert.ok(Math.abs(gust(13.2, 40.7, t)) <= 1);
    assert.equal(windStrength(undefined), 0, 'calm is off');
    assert.ok(windStrength('thunderstorm') > windStrength('rain') && windStrength('rain') > windStrength('clear'));
});

test('water glints crossfade two passes whose weights sum to one; a pond barely moves', () => {
    for (let t = 0; t < 10; t += .11) {
        const river = waterPasses(.6, 0, 'river', t), pond = waterPasses(0, 0, 'pond', t);
        assert.ok(Math.abs(river[0].weight + river[1].weight - 1) < 1e-9);
        assert.ok(river.every(p => Math.abs(p.dx) <= .6 * 2.4 / 2 + 1e-9 && p.dy === 0));
        assert.ok(pond.every(p => Math.hypot(p.dx, p.dy) <= .0501));
    }
});

test('the stagger never runs two layers in one frame', () => {
    const layers: AmbientLayer[] = ['lights', 'water', 'wind'];
    const ran = new Map<AmbientLayer, number>();
    for (let frame = 0; frame < 4000; frame++) {
        const due = Object.fromEntries(layers.map(l => [l, (frame * 7 + l.length) % 3 !== 0]));
        const urgent = frame % 50 === 0 ? { water: true, wind: true } : {};
        const picked = pickAmbientLayer(frame, due, urgent);
        assert.ok(picked === null || layers.includes(picked));
        if (picked) ran.set(picked, (ran.get(picked) ?? 0) + 1);
    }
    for (const l of layers) assert.ok((ran.get(l) ?? 0) > 0, `${l} gets its turn`);
    // With everything due, each layer runs in its own slot; the rest slot goes to the most overdue.
    assert.deepEqual([0, 1, 2, 3].map(f => pickAmbientLayer(f, { lights: true, water: true, wind: true }, {}, { lights: 1, water: 3, wind: 2 })),
        ['lights', 'water', 'wind', 'water']);
    assert.equal(pickAmbientLayer(1, { water: true }, { lights: true, water: true }), 'lights', 'one urgent layer at a time');
    assert.equal(pickAmbientLayer(3, {}), null, 'nothing due, nothing runs');
    // A layer due on its own takes every free slot, so a 30 fps tier is not capped at 15 by the stagger.
    assert.deepEqual([0, 1, 2, 3].map(f => pickAmbientLayer(f, { water: true })), ['water', 'water', 'water', 'water']);
});

test('fires closer than their radius dim as one region, so no rectangle edge crosses a neighbour', () => {
    // The live pair: two fires 0.71 tile apart.
    const pair = flickerClusters([[127.77, 142.52, 'fire', 40], [127.72, 143.23, 'fire', 12]], 120, 136, 8);
    assert.equal(pair.length, 1);
    assert.equal(pair[0].seed, 12, 'the lowest seed leads');
    assert.ok(pair[0].t <= 142.52 - .9 + 1e-9 && pair[0].b >= Math.min(144, 143.23 + .9) - 1e-9, 'one rectangle spans both glows');
    const apart = flickerClusters([[1, 1, 'lamp', 3], [6, 6, 'fire', 4]], 0, 0, 8);
    assert.equal(apart.length, 2, 'emitters far apart flicker on their own');
    assert.deepEqual(flickerClusters([[2, 2, 'window', 1]], 0, 0, 8), [], 'windows alone hold still');
    const chained = flickerClusters([[1.1, 4, 'fire', 9], [2.5, 4, 'window', 1], [3.9, 4, 'fire', 5]], 0, 0, 8);
    assert.equal(chained.length, 1, 'a window between two fires joins their region');
    assert.equal(chained[0].kind, 'fire');
    assert.equal(chained[0].seed, 5, 'a window never leads a region');
    const edge = flickerClusters([[.2, .2, 'fire', 1]], 0, 0, 8)[0];
    assert.ok(edge.l === 0 && edge.t === 0, 'clipped to the sheet');
});

test('the governor sheds in order: halve the rates, then wind, then water; lights stay', () => {
    const governor = createAmbientGovernor();
    const levels: number[] = [];
    for (let run = 0; run < 150; run++) { governor.sample(3); if (governor.fresh) levels.push(governor.level); }
    assert.deepEqual(levels, [1, 2, 3, 3, 3]);
    const [full, halved, noWind, noWater] = [0, 1, 2, 3].map(governor => ambientTier({ governor }));
    assert.equal(halved.waterFps, full.waterFps / 2); assert.equal(halved.lightFps, full.lightFps / 2); assert.ok(halved.wind);
    assert.ok(!noWind.wind && noWind.water);
    assert.ok(!noWater.water && !noWater.wind && noWater.lights);
    const calm = createAmbientGovernor();
    for (let run = 0; run < 300; run++) calm.sample(.4);
    assert.equal(calm.level, 0, 'a fast frame sheds nothing');
});

test('planAmbient picks only the sheets in view', () => {
    const index = indexAmbient(sample);
    const plan = planAmbient(index, { left: 2, top: 1, right: 9.5, bottom: 7 });
    assert.deepEqual(plan.lights.map(r => r[2]), ['aaaaaaaa']);
    assert.deepEqual(plan.water.map(r => r[2]), ['dddddddd']);
    const wider = planAmbient(index, { left: 2, top: 1, right: 9.5, bottom: 7 }, 2);
    assert.deepEqual(wider.water.map(r => r[2]).sort(), ['dddddddd', 'eeeeeeee']);
    assert.ok(!wider.lights.some(r => r[2] === 'cccccccc') && !wider.water.some(r => r[2] === 'ffffffff'), 'far sheets stay out');
    assert.deepEqual(planAmbient(index, { left: -40, top: -40, right: -30, bottom: -30 }), { lights: [], water: [] });
});

test('ambient.json rows are checked; a missing, broken or empty file yields nothing', async () => {
    assert.equal(readAmbient({ ...sample, version: 2 }), undefined);
    assert.equal(readAmbient({ version: 1, tileSize: 8, lights: [], water: [], trees: [] }), undefined);
    const mixed = readAmbient({ ...sample, lights: [[0, 0, 'h', [[1, 1, 'fire', 3], [1, 1, 'torch', 3]]], [3, 0, 'misaligned', []]] })!;
    assert.equal(mixed.lights.length, 1); assert.equal(mixed.lights[0][3].length, 1);
    const reply = (body: string, status = 200) => (async () => new Response(body, { status })) as typeof fetch;
    assert.equal(await loadAmbientData(reply('', 404)), undefined);
    assert.equal(await loadAmbientData(reply('<!doctype html>')), undefined, 'an SPA fallback page is not JSON');
    assert.equal(await loadAmbientData((async () => { throw new TypeError('offline'); }) as typeof fetch), undefined);
    assert.equal(await loadAmbientData(undefined), undefined);
    assert.deepEqual(await loadAmbientData(reply(JSON.stringify(sample))), sample);
});

// ---------------------------------------------------------------- the runtime on fake canvases

type Op = { canvas: string; op: string; src?: string };
function fakeCanvas(name: string, ops: Op[], contexts = { asked: 0 }) {
    const ctx = new Proxy({} as Record<string, unknown>, {
        get(target, key: string) {
            if (key in target) return target[key];
            if (key === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
            return (...args: unknown[]) => { ops.push({ canvas: name, op: key, src: (args[0] as { url?: string } | undefined)?.url }); };
        },
        set(target, key: string, value) { target[key] = value; return true; },
    });
    return { name, width: 0, height: 0, hidden: true, style: { transform: '', visibility: '' } as Record<string, string>, dataset: {} as Record<string, string>,
        getContext() { contexts.asked++; return ctx; } };
}

async function withFakeDom(run: (ops: Op[]) => Promise<void>) {
    const keys = ['Image', 'document'] as const;
    const saved = keys.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
    const ops: Op[] = [];
    class FakeImage {
        naturalWidth = 0; naturalHeight = 0; decoding = ''; url = ''; onload: (() => void) | null = null; onerror: (() => void) | null = null;
        set src(url: string) { this.url = url; queueMicrotask(() => { this.naturalWidth = this.naturalHeight = 172; this.onload?.(); }); }
    }
    Object.defineProperty(globalThis, 'Image', { configurable: true, value: FakeImage });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: {
        createElement: () => fakeCanvas('scratch', ops), documentElement: { classList: { contains: () => false } } } });
    try { await run(ops); } finally {
        for (const [k, d] of saved) if (d) Object.defineProperty(globalThis, k, d); else Reflect.deleteProperty(globalThis, k);
    }
}
const view = { tilePx: 40, originX: 0, originY: 0, scale: 40, dpr: 1 };
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const until = async (done: () => boolean) => { for (let i = 0; i < 50 && !done(); i++) await settle(); };

test('a missing ambient.json leaves both canvases hidden and untouched', async () => withFakeDom(async () => {
    const contexts = { asked: 0 }, ops: Op[] = [];
    const motion = fakeCanvas('motion', ops, contexts), lights = fakeCanvas('lights', ops, contexts);
    const ambient = createWorldAmbient({ motion: motion as unknown as HTMLCanvasElement, lights: lights as unknown as HTMLCanvasElement,
        terrain: { width: 400, height: 300 } as HTMLCanvasElement, idle: run => run(), sky: () => ({ night: 1 }),
        fetcher: (async () => new Response('', { status: 404 })) as typeof fetch });
    await until(() => false);
    for (let f = 0; f < 60; f++) ambient.frame(f * 16, { ...view, originX: f * 3 });
    assert.equal(ambient.loaded, false);
    assert.ok(motion.hidden && lights.hidden);
    assert.equal(contexts.asked, 0, 'no canvas is ever drawn');
    assert.deepEqual(ops, []);
    assert.equal(lights.dataset.ambientTier, undefined);
    ambient.dispose();
}));

test('with data, one layer draws per frame, the river moves and lights show at night only', async () => withFakeDom(async () => {
    const ops: Op[] = [];
    const motion = fakeCanvas('motion', ops), lights = fakeCanvas('lights', ops);
    let night = 1;
    const ambient = createWorldAmbient({ motion: motion as unknown as HTMLCanvasElement, lights: lights as unknown as HTMLCanvasElement,
        terrain: { width: 400, height: 300 } as HTMLCanvasElement, idle: run => run(), sky: () => ({ night }), weather: () => 'clear',
        fetcher: (async () => new Response(JSON.stringify(sample))) as typeof fetch });
    await until(() => ambient.loaded);
    assert.equal(ambient.loaded, true);
    ambient.frame(0, view);
    await settle(); await settle();   // the sheets near the view decode
    let now = 16;
    for (let f = 0; f < 240; f++, now += 16) {
        const before = ops.length;
        ambient.frame(now, view);
        const drawn = new Set(ops.slice(before).filter(o => o.op === 'drawImage').map(o => o.canvas).filter(c => c !== 'scratch'));
        assert.ok(drawn.size <= 1, `frame ${f} drew on ${[...drawn].join(' and ')}`);
    }
    assert.ok(!lights.hidden, 'lamps show at night');
    assert.equal(lights.dataset.ambientTier, 'A');
    assert.ok(ops.some(o => o.canvas === 'lights' && o.op === 'drawImage'));
    assert.ok(ops.some(o => o.canvas === 'motion' && o.op === 'drawImage'), 'the river moves');
    night = 0; now += 2000;
    for (let f = 0; f < 5; f++, now += 16) ambient.frame(now, view);
    assert.ok(lights.hidden, 'no lamps by day');
    ambient.dispose();
}));

test('leaves stir only on the trees in view, behind what stands in front, and rest while the camera walks', async () => withFakeDom(async ops => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ tileSize: 8, imagePrefix: 'world-canvas/s-', sheets: [[0, 0]], cutoutFolder: '/world-canvas/occ/',
        cutouts: [[2, 1, 2, 3, 3, 4, 'a'], [5, 2, 2, 3, 6, 5, 'b'], [5.5, 3, 2, 2, 6.5, 5.5, 'house'], [200, 200, 2, 3, 201, 203, 'far']] }))) as typeof fetch;
    try { await loadWorldCanvas(); } finally { globalThis.fetch = realFetch; }
    const motion = fakeCanvas('motion', ops), lights = fakeCanvas('lights', ops);
    const ambient = createWorldAmbient({ motion: motion as unknown as HTMLCanvasElement, lights: lights as unknown as HTMLCanvasElement,
        terrain: { width: 400, height: 300 } as HTMLCanvasElement, idle: run => run(), sky: () => ({ night: 0 }), weather: () => 'thunderstorm',
        fetcher: (async () => new Response(JSON.stringify({ ...sample, trees: [0, 1, 3] }))) as typeof fetch });
    await until(() => ambient.loaded);
    let now = 0;
    for (let f = 0; f < 4; f++, now += 16) { ambient.frame(now, view); await settle(); }
    for (let f = 0; f < 120; f++, now += 16) ambient.frame(now, view);
    const stirred = (from: number) => new Set(ops.slice(from).filter(o => o.canvas === 'scratch' && o.op === 'drawImage' && o.src?.includes('/occ-')).map(o => /occ-(\d+)/.exec(o.src!)![1]));
    assert.deepEqual([...stirred(0)].sort(), ['0000', '0001', '0002'], 'both near trees stir, the house in front is cut out of the one behind it');
    assert.ok(!motion.hidden);
    // Walking: the trees are erased back to the painting and drawn no more until the camera rests.
    const walking = ops.length;
    for (let f = 0; f < 12; f++, now += 16) ambient.frame(now, { ...view, originX: f * 2 });
    assert.equal(stirred(walking).size, 0);
    assert.ok(ops.slice(walking).some(o => o.canvas === 'motion' && o.op === 'drawImage' && o.src?.includes('/occ-')), 'the stirred pixels are erased');
    ambient.dispose();

    // Calm weather with no water in view: no tree is planned and the motion canvas never turns on.
    const calmOps = ops.length;
    const calmMotion = fakeCanvas('motion', ops), calmLights = fakeCanvas('lights', ops);
    const calm = createWorldAmbient({ motion: calmMotion as unknown as HTMLCanvasElement, lights: calmLights as unknown as HTMLCanvasElement,
        terrain: { width: 400, height: 300 } as HTMLCanvasElement, idle: run => run(), sky: () => ({ night: 0 }), weather: () => undefined,
        fetcher: (async () => new Response(JSON.stringify({ ...sample, water: [], trees: [0, 1, 3] }))) as typeof fetch });
    await until(() => calm.loaded);
    for (let f = 0; f < 4; f++, now += 16) { calm.frame(now, view); await settle(); }
    for (let f = 0; f < 60; f++, now += 16) calm.frame(now, view);
    assert.ok(calmMotion.hidden, 'no wind, no water: the motion canvas stays off');
    assert.equal(calmMotion.width, 0, 'and is never allocated');
    assert.ok(!ops.slice(calmOps).some(o => o.src?.includes('/occ-')), 'no tree is drawn');
    calm.dispose();
}));

test('under Reduced Motion the lights are drawn once and then hold still', async () => withFakeDom(async () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {
        localStorage: { getItem: () => null }, matchMedia: (q: string) => ({ matches: q.includes('reduce') }) } });
    try {
        const ops: Op[] = [];
        const motion = fakeCanvas('motion', ops), lights = fakeCanvas('lights', ops);
        const ambient = createWorldAmbient({ motion: motion as unknown as HTMLCanvasElement, lights: lights as unknown as HTMLCanvasElement,
            terrain: { width: 400, height: 300 } as HTMLCanvasElement, idle: run => run(), sky: () => ({ night: 1 }), weather: () => 'thunderstorm',
            fetcher: (async () => new Response(JSON.stringify(sample))) as typeof fetch });
        await until(() => ambient.loaded);
        ambient.frame(0, view);
        await settle(); await settle();
        let now = 16;
        for (let f = 0; f < 20; f++, now += 16) ambient.frame(now, view);
        assert.equal(lights.dataset.ambientTier, 'C');
        assert.ok(motion.hidden, 'no water or leaves move');
        const settled = ops.length;
        for (let f = 0; f < 200; f++, now += 16) ambient.frame(now, view);
        assert.equal(ops.length, settled, 'a still camera redraws nothing');
        // 60 css px is past the 48 px an overlay may slide before it is redrawn.
        ambient.frame(now, { ...view, originX: 60 });
        ambient.frame(now + 16, { ...view, originX: 60 });
        assert.ok(ops.length > settled, 'a camera move redraws the lights');
        ambient.dispose();
    } finally {
        if (saved) Object.defineProperty(globalThis, 'window', saved); else Reflect.deleteProperty(globalThis, 'window');
    }
}));
