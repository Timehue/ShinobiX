import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraLean, createContinuousWorldRenderer, WORLD_FLOOR_LOOKAHEAD_TILES, worldTilePx, worldTilesAcross } from './continuous-world-renderer';
import type { ContinuousWorldSpace } from '../../../shared/continuous-world-space';
import { sectorBiomeOf } from '../../../shared/sector-geo';
import { sectorWalkMask } from '../../../shared/sector-walk-mask';
import { setSectorLifePainting,setSectorGroundMarks,sectorGroundMarks,sectorGroundRevision,sectorTrackerAway,sectorLifePainting } from './sector-life-art';
import { setSectorBannerOwners } from './sector-banner';
import {displayedSectorFloor} from './sector-displayed-floor';
import { clearSectorRestorations,setSectorRestorations } from './sector-restoration-art';
import { warmWorldFloors, worldFloorSource, worldTerrainSource } from './world-floor-warm';

type Fixture = { renderer: ReturnType<typeof createContinuousWorldRenderer>; canvas: { clientWidth: number }; images: { src: string; onload: (() => void) | null; onerror?: (()=>void)|null; complete:boolean;naturalWidth:number }[];
    counts: { paints: number; tilePaints: number; blits: number; canvases: number; scuffs:number; boots:number };
    /** Image sources drawn onto offscreen (floor and tile) canvases, in order. */
    drawn: string[]; sampled: string[] };
test('widening a desktop sector shows more terrain at the same player scale', () => {
    for (const zoom of [.6, 1, 1.25]) assert.equal(worldTilePx(1140, 740, zoom), worldTilePx(740, 740, zoom));
});
/**
 * A renderer on fake canvases: `paints` counts screen repaints, `tilePaints` cached-tile rasters,
 * `blits` tiles copied to screen, `canvases` every offscreen canvas created. An image whose
 * src passes `arrived` is decoded at once; any other stays loading.
 */
function harness(run: (fixture: Fixture) => void, options: { chunks?: { sector: number; x: number; y: number }[]; arrived?: (src: string) => boolean;
    navigation?: Parameters<typeof createContinuousWorldRenderer>[2] } = {}) {
    const originals = ['Image', 'devicePixelRatio', 'document'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
    const images: Fixture['images'] = [], arrived = options.arrived ?? (() => false);
    class FakeImage {
        complete = false; naturalWidth = 0; onload: (() => void) | null = null; #src = '';
        constructor() { images.push(this); }
        get src() { return this.#src; }
        set src(value: string) { this.#src = value; if (arrived(value)) { this.complete = true; this.naturalWidth = 1536; } }
    }
    const counts = { paints: 0, tilePaints: 0, blits: 0, canvases: 0,scuffs:0,boots:0 }, gradient = { addColorStop() {} }, drawn: string[] = [];
    const sampled: string[] = [];
    const fake = (methods: Record<string, () => unknown>) => new Proxy(methods, { get(target, key) { return target[key as string] ?? (() => {}); } });
    const screen = fake({ clearRect() { counts.paints++; }, drawImage() { counts.blits++; }, createRadialGradient() { return gradient; } });
    const tile = fake({ clearRect() { counts.tilePaints++; }, createRadialGradient() { return gradient; }, createLinearGradient() { return gradient; },quadraticCurveTo(){counts.scuffs++;},ellipse(){counts.boots++;},getImageData(){return {data:new Uint8ClampedArray(4)};},
        createImageData(w: number, h: number) { return { data: new Uint8ClampedArray(w * h * 4) }; },
        drawImage(...args: unknown[]) {
            const source = (args[0] as { src?: string } | undefined)?.src;
            if (source) { drawn.push(source); if (args.length === 9) sampled.push(source); }
        } } as Record<string, () => unknown>);
    Object.defineProperty(globalThis, 'Image', { configurable: true, value: FakeImage });
    Object.defineProperty(globalThis, 'devicePixelRatio', { configurable: true, value: 1 });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => { counts.canvases++; return { width: 0, height: 0, getContext: () => tile }; } } });
    const canvas = { clientWidth: 120, clientHeight: 120, width: 0, height: 0, getContext: () => screen };
    const chunks = (options.chunks ?? [{ sector: 9, x: 0, y: 0 }]).map(chunk => ({ ...chunk, size: 12 }));
    const space: ContinuousWorldSpace = { chunks, roads: [] };
    try {
        const renderer = createContinuousWorldRenderer(canvas as unknown as HTMLCanvasElement, space, options.navigation);
        run({ renderer, canvas, images, counts, drawn, sampled });
        renderer.dispose();
    } finally { for (const [key, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key); } }
}

/** Draws until a frame is reused: the ring of tiles off screen fills over the first few frames. */
function settle(renderer: ReturnType<typeof createContinuousWorldRenderer>, point: { x: number; y: number }, sector = 9) {
    let view = renderer.draw(point, sector);
    for (let frame = 0; frame < 60; frame++) { const next = renderer.draw(point, sector); if (next === view) return view; view = next; }
    assert.fail('the terrain never settled');
}

test('a floor decoded during the travel wait paints on the arrival frame, with no second request', async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'Image');
    class Decoding { src = ''; decoding = ''; complete = false; naturalWidth = 0; decode() { this.complete = true; this.naturalWidth = 1536; return Promise.resolve(); } }
    Object.defineProperty(globalThis, 'Image', { configurable: true, value: Decoding });
    try { warmWorldFloors(9); await new Promise(resolve => setImmediate(resolve)); }
    finally { if (original) Object.defineProperty(globalThis, 'Image', original); else Reflect.deleteProperty(globalThis, 'Image'); }
    harness(({ renderer, images, drawn }) => {
        renderer.draw({ x: 6, y: 6 }, 9);
        assert.ok(drawn.includes(worldFloorSource(9)), 'the first frame draws the warmed floor');
        assert.ok(drawn.includes(worldTerrainSource(9)), 'and the warmed biome ground');
        assert.deepEqual(images.filter(image => image.src === worldFloorSource(9) || image.src === worldTerrainSource(9)), [], 'neither is requested again');
    });
});
test('habitat cues use a fully drawn decoded floor, retain old art while loading, and follow actual fallback art',()=>{
    try{
        setSectorLifePainting(23,'moonwell-dormant-shrine-v1');
        harness(({renderer,images})=>{
            const p={x:6,y:9.5};settle(renderer,p,23);assert.match(displayedSectorFloor(23)!,/dormant/);
            setSectorLifePainting(23,'moonwell-supported-shrine-v1');settle(renderer,p,23);
            assert.match(displayedSectorFloor(23)!,/dormant/,'an undelivered lit image is not a lit lamp');
            const lit=images.find(image=>image.src.includes('supported'))!;lit.complete=true;lit.naturalWidth=1536;lit.onload?.();
            settle(renderer,p,23);assert.match(displayedSectorFloor(23)!,/supported/);
            setSectorLifePainting(23,'moonwell-radiant-shrine-v1');settle(renderer,p,23);
            const failed=images.find(image=>image.src.includes('radiant'))!;failed.onerror?.();failed.onload?.();
            settle(renderer,p,23);assert.match(displayedSectorFloor(23)!,/dormant/,'fallback art extinguishes the matching habitat');
        },{chunks:[{sector:23,x:0,y:0}],arrived:source=>source.includes('dormant')});
        assert.equal(displayedSectorFloor(23),undefined,'leaving the renderer releases its habitat state');
    }finally{setSectorLifePainting(23);}
});
test('ownership changes refresh current and neighboring painted floors, then idle frames reuse bounded caches',()=>{
    try{harness(({renderer,counts})=>{
        const point={x:11,y:6};settle(renderer,point,15);
        const before={...counts};
        setSectorBannerOwners([{sector:15,ownerVillage:'Ashen Leaf Village'},{sector:31,ownerVillage:'Frostfang Village'}],true);
        settle(renderer,point,15);assert(counts.tilePaints>before.tilePaints);
        const changed={...counts};
        for(let i=0;i<60;i++)renderer.draw(point,15);
        assert.deepEqual(counts,changed,'no pixel reads, canvases or paints on idle frames');
        setSectorBannerOwners([{sector:31,ownerVillage:'Stormveil Village'}]);
        settle(renderer,point,15);assert(counts.tilePaints>changed.tilePaints,'neighbor ownership refreshes without entering it');
        setSectorBannerOwners([],true);const cleared=counts.tilePaints;settle(renderer,point,15);assert(counts.tilePaints>cleared);
        assert(renderer.imageCount<=4,'ownership updates reuse decoded floor sources');
    },{chunks:[{sector:15,x:0,y:0},{sector:31,x:12,y:0}],arrived:()=>true});}finally{setSectorBannerOwners([],true);}
});
test('a restored ruin is painted into its floor once decoded, idles without work, and is removed when it lapses',()=>{
    try{harness(({renderer,counts,images,drawn})=>{
        const point={x:3,y:3};settle(renderer,point,52);
        assert(!drawn.some(src=>src.includes('restored-')),'a ruin stays as painted until restored');
        setSectorRestorations(52,[{id:'festival-welcome',intactUntil:Date.now()+3*86_400_000}]);settle(renderer,point,52);
        const art=images.find(image=>image.src.includes('restored-festival-welcome'))!;
        assert.ok(art,'the restoration painting is requested');
        assert(!drawn.some(src=>src.includes('restored-')),'an undecoded painting is never drawn');
        art.complete=true;art.naturalWidth=402;art.onload?.();
        const before=drawn.length;settle(renderer,point,52);
        assert(drawn.slice(before).some(src=>src.includes('restored-festival-welcome')),'the decoded painting is drawn into the floor');
        const restored={...counts};for(let i=0;i<60;i++)renderer.draw(point,52);
        assert.deepEqual(counts,restored,'idle frames do no extra work');
        setSectorRestorations(52,[]);const lapsed=drawn.length;settle(renderer,point,52);
        assert(counts.tilePaints>restored.tilePaints,'a lapse repaints the floor');
        assert(!drawn.slice(lapsed).some(src=>src.includes('restored-')),'the lapsed ruin returns to its painted art');
    },{chunks:[{sector:52,x:0,y:0}],arrived:source=>!source.includes('restored-')});}finally{clearSectorRestorations(52);}
});
test('one authoritative sector snapshot updates its painting and absent tracker together, then clears both',()=>{
    setSectorLifePainting(15,'heartwood-left-lamp-v1','first-tracker');assert(sectorTrackerAway(15,'first-tracker'));assert.match(sectorLifePainting(15)!,/left-lamp/);
    setSectorLifePainting(15,'heartwood-supported-shrine-v1','next-tracker');assert(!sectorTrackerAway(15,'first-tracker'));assert(sectorTrackerAway(15,'next-tracker'));assert.match(sectorLifePainting(15)!,/supported/);assert.match(sectorLifePainting(15,true)!,/dormant/);
    setSectorLifePainting(15);assert(!sectorTrackerAway(15,'next-tracker'));assert.match(sectorLifePainting(15)!,/dormant/);
});

test('recorded ground scuffs paint into the terrain cache and expire without inventing a site for legacy reports',()=>{
    const now=1_800_000_000_000,scar={kind:'duel' as const,victor:'Aki',fallen:'Rin',at:now};
    setSectorGroundMarks(15,[scar,{...scar,tile:123},{...scar,tile:144},{...scar,tile:122,at:now+1}],now);
    assert.equal(sectorGroundMarks(15).length,1);
    try {harness(({renderer,counts})=>{
        const point={x:6,y:10};settle(renderer,point,15);assert(counts.scuffs>0);
        const before={...counts};setSectorGroundMarks(15,[scar,{...scar,tile:123}],now);
        for(let frame=0;frame<60;frame++)renderer.draw(point,15);
        assert.equal(counts.paints,before.paints,'an unchanged scar snapshot must preserve the idle cache');
        assert.equal(counts.scuffs,before.scuffs);
        setSectorGroundMarks(15,[scar,{...scar,tile:123}],now+86_400_000);settle(renderer,point,15);
        assert.equal(sectorGroundMarks(15).length,0);assert(counts.paints>before.paints);
        assert.equal(counts.scuffs,before.scuffs,'expiry repaints the clean ground');
    },{chunks:[{sector:15,x:0,y:0}]});} finally {setSectorGroundMarks(15,[],now);}
});

test('courier prints use the ground cache, stay bounded and clear with the next event snapshot',()=>{
    const now=1_800_000_000_000;
    setSectorGroundMarks(15,[],now,Array.from({length:20},()=>[123,0] as const));assert.equal(sectorGroundMarks(15).length,12);
    try {harness(({renderer,counts})=>{
        const point={x:6,y:10};settle(renderer,point,15);assert(counts.boots>0);assert.equal(counts.scuffs,0,'boot prints must not draw as duel gouges');
        const before={...counts};for(let frame=0;frame<60;frame++)renderer.draw(point,15);assert.equal(counts.boots,before.boots,'an idle frame reuses the painted prints');
        setSectorGroundMarks(15,[],now);settle(renderer,point,15);assert(counts.paints>before.paints);assert.equal(counts.boots,before.boots,'the clean snapshot removes the trail');
    },{chunks:[{sector:15,x:0,y:0}]});}finally{setSectorGroundMarks(15,[],now);}
});

test('worked verges use the cached floor and neighboring records expire without a new sector poll',()=>{
    const now=1_800_000_000_000;
    setSectorGroundMarks(15,[],now,[[122,undefined,now+1000]]);
    setSectorGroundMarks(42,[{kind:'duel',victor:'Rin',fallen:'Ben',tile:123,at:now-86_399_000}],now);
    try{harness(({renderer,counts})=>{
        const point={x:12,y:10};settle(renderer,point,15);const before={...counts};
        assert.equal(sectorGroundMarks(15)[0].worked,true);
        for(let i=0;i<60;i++)renderer.draw(point,15);assert.equal(counts.tilePaints,before.tilePaints,'idle ground remains cached');
        sectorGroundRevision(now+1000);settle(renderer,point,15);
        assert.deepEqual(sectorGroundMarks(15),[]);assert.deepEqual(sectorGroundMarks(42),[]);
        assert(counts.tilePaints>before.tilePaints,'expiry invalidates neighboring ground without polling it');
    },{chunks:[{sector:15,x:0,y:0},{sector:42,x:12,y:0}]});}finally{setSectorGroundMarks(15,[],now);setSectorGroundMarks(42,[],now);}
});

test('mainland scenery samples only the terrain atlases, even when sector paintings arrive first', () => {
    for (const atlasReady of [false, true]) harness(({ renderer, sampled }) => {
        settle(renderer, { x: 6, y: 6 }, 62);
        settle(renderer, { x: -4, y: 15 }, 62);
        assert.ok(sampled.every(src => src.includes('/world-terrain/')), 'a floor detail escaped into the countryside');
        assert.ok(!sampled.some(src => src.endsWith('/banks-v1.webp')), 'a repeated bank stamp escaped into the countryside');
        assert.equal(sampled.some(src => src.endsWith('/verge-v1.webp')), atlasReady);
    }, {
        chunks: [{ sector: 62, x: 0, y: 0 }], arrived: src => atlasReady || !src.includes('/world-terrain/'),
        navigation: { walls: [], terrain: { kind: (x, y) => x >= 0 && x < 12 && y >= 0 && y < 12 ? 2 : 0 } },
    });
});

test('two maps of one biome settle while the shared ground material is still loading', () => {
    // Before, each map rebuilt the biome's ground field from its own art on every frame,
    // and each rebuild repainted the world: an idle screen never stopped drawing, and a
    // material that never loads (a dropped request) kept it drawing for good.
    const painted = Array.from({ length: 66 }, (_, i) => i + 1).filter(sector => sectorWalkMask(sector));
    const [a, b] = painted.flatMap(first => painted.filter(second => second > first && sectorBiomeOf(second) === sectorBiomeOf(first)).map(second => [first, second]))[0]!;
    harness(({ renderer, counts }) => {
        const point = { x: 12, y: 6 };
        const first = settle(renderer, point, a!), canvases = counts.canvases, paints = counts.paints;
        for (let frame = 0; frame < 120; frame++) assert.equal(renderer.draw(point, a!), first);
        assert.equal(counts.paints, paints, 'an idle frame repainted');
        assert.equal(counts.canvases, canvases, 'an idle frame built a canvas');
    }, { chunks: [{ sector: a!, x: 0, y: 0 }, { sector: b!, x: 12, y: 0 }], arrived: src => !src.includes('world-terrain') });
});

test('a late initial map builds its painting while a newer shrine floor is still waiting',()=>{
    setSectorLifePainting(15);
    try { harness(({renderer,images,counts})=>{
        const point={x:6,y:6};settle(renderer,point,15);
        const initial=images.find(image=>image.src.includes('heartwood-dormant'))!;assert(initial);
        setSectorLifePainting(15,'heartwood-supported-shrine-v1');settle(renderer,point,15);
        assert(images.some(image=>image.src.includes('heartwood-supported')));
        const before=counts.canvases,paints=counts.paints;
        initial.complete=true;initial.naturalWidth=1024;initial.onload?.();
        assert(counts.canvases>before,'the late base decode builds its actual floor painting');
        settle(renderer,point,15);assert(counts.paints>paints,'the decoded base must invalidate the visible raster');
    },{chunks:[{sector:15,x:0,y:0}]}); } finally {setSectorLifePainting(15);}
});

test('superseded shrine images cannot install late, and failed states retry once per fresh snapshot',()=>{
    setSectorLifePainting(15);
    try { harness(({renderer,images,counts})=>{
        const point={x:6,y:6},arrive=(image:Fixture['images'][number])=>{image.complete=true;image.naturalWidth=1024;image.onload?.();};
        settle(renderer,point,15);arrive(images.find(image=>image.src.includes('heartwood-dormant'))!);settle(renderer,point,15);
        setSectorLifePainting(15,'heartwood-supported-shrine-v1');settle(renderer,point,15);
        const superseded=images.find(image=>image.src.includes('heartwood-supported'))!;
        setSectorLifePainting(15,'heartwood-left-lamp-v1');settle(renderer,point,15);
        const left=images.find(image=>image.src.includes('heartwood-left-lamp'))!,before=counts.canvases;
        arrive(superseded);assert.equal(counts.canvases,before,'a superseded image must not replace the current painting');
        arrive(left);assert(counts.canvases>before);settle(renderer,point,15);
        setSectorLifePainting(15,'heartwood-supported-shrine-v1');settle(renderer,point,15);
        const failed=images.filter(image=>image.src.includes('heartwood-supported')).at(-1)!;
        failed.onerror?.();assert(failed.src.includes('heartwood-dormant'),'failed state falls back to the matching base');
        const pendingCount=images.length;
        for(let frame=0;frame<10;frame++)renderer.draw({x:6+frame*.01,y:6},15);
        assert.equal(images.length,pendingCount,'a failed fallback still waits for a fresh snapshot rather than retrying while walking');
        setSectorLifePainting(15,'heartwood-supported-shrine-v1');settle(renderer,point,15);
        assert.equal(images.length,pendingCount+1,'a fresh snapshot can replace a failed or stalled fallback');
        const retry=images.filter(image=>image.src.includes('heartwood-supported')).at(-1)!;
        retry.onerror?.();arrive(retry);settle(renderer,point,15);
        const count=images.length;for(let i=0;i<10;i++)renderer.draw(point,15);
        assert.equal(images.length,count,'an image failure must not start a per-frame retry loop');
        setSectorLifePainting(15,'heartwood-supported-shrine-v1');settle(renderer,point,15);
        assert.equal(images.length,count+1,'a fresh authoritative snapshot allows one retry');
    },{chunks:[{sector:15,x:0,y:0}]}); } finally {setSectorLifePainting(15);}
});

test('walking a long way keeps a bounded set of tile canvases', () => harness(({ renderer, counts }) => {
    settle(renderer, { x: 6, y: 6 });
    // Ten minutes of walking east and back: tiles are recycled, never piled up.
    for (let frame = 0; frame < 72_000; frame++) {
        const lap = (frame * 6.5 / 120) % 400;
        renderer.draw({ x: 6 + (lap < 200 ? lap : 400 - lap), y: 6 + Math.sin(frame / 500) * 30 }, 9);
    }
    // One interim texture and at most (ceil(120 / 256) + 3)² cached tiles.
    assert(counts.canvases <= 17, `${counts.canvases} canvases created`);
}));

test('idle terrain reuses its raster but camera, image arrivals and resize repaint', () => harness(({ renderer, canvas, images, counts }) => {
    const point = { x: 6, y: 6 };
    const first = settle(renderer, point), settled = counts.paints;
    for (let frame = 0; frame < 120; frame++) assert.equal(renderer.draw(point, 9), first);
    assert.equal(counts.paints, settled);
    renderer.draw({ x: 6.1, y: 6 }, 9); assert.equal(counts.paints, settled + 1);
    renderer.draw(point, 9); assert.equal(counts.paints, settled + 2);
    images[0]!.onload?.(); renderer.draw(point, 9); assert.equal(counts.paints, settled + 3);
    // A 240 px map is closer in than a whole sector: 7 tiles across.
    canvas.clientWidth = 240; assert.equal(renderer.draw(point, 9).tilePx, 240 / 7); assert.equal(counts.paints, settled + 4);
}));

test('the map shows a whole sector from 528 px and zooms a phone map in to 52 px tiles, at least 7 across', () => {
    assert.equal(worldTilesAcross(1080), 12);
    assert.equal(worldTilesAcross(528), 12);
    assert.equal(worldTilesAcross(468), 9);
    assert.equal(worldTilesAcross(300), 7);
    // A 390 px phone's 364 px map: tiles grow from 30 px to 52 px, so a figure is ~73% taller.
    assert.equal(364 / worldTilesAcross(364), 52);
});

test('a zoomed camera frames the speaker, then the landmark at hand, and keeps the player in view', () => {
    assert.deepEqual(cameraLean([], 7, 7), [0, 0]);
    // Elder Vanta speaks 3 tiles up and a village fills 5 tiles to the right: both fit in 7 × 7.
    const vanta = [-.4, -5, .4, -3], village = [.7, -1.5, 5.5, 1.5];
    assert.deepEqual(cameraLean([vanta, village], 7, 7), [2.5, -1.75]);
    // A view too short for both keeps the speaker and drops the village.
    assert.deepEqual(cameraLean([vanta, village], 7, 6), [0, -2.45]);
    // Nothing that cannot fit beside the player moves the camera.
    assert.deepEqual(cameraLean([[-.5, -9, .5, -8]], 7, 7), [0, 0]);
});

test('walking copies cached terrain tiles instead of repainting the world', () => harness(({ renderer, images, counts }) => {
    settle(renderer, { x: 6, y: 6 });
    const warm = counts.tilePaints;
    assert(warm > 0 && warm <= 16, `${warm} tiles for the first frame and the ring around it`);
    // Three seconds of walking east, one frame at a time.
    counts.blits = 0;
    for (let frame = 1; frame <= 360; frame++) renderer.draw({ x: 6 + frame * 6.5 / 120, y: 6 }, 9);
    assert(counts.blits <= 360 * 4, `${counts.blits} tile copies: a 120px screen spans at most 2x2 tiles`);
    // About 20 cells walked = under one 25.6-cell tile: at most one new column of the ring.
    assert(counts.tilePaints - warm <= 4, `${counts.tilePaints - warm} tiles painted while walking`);
    // A map that arrives repaints the cached tiles, which then hold again.
    const before = counts.tilePaints;
    images[0]!.onload?.(); settle(renderer, { x: 30, y: 6 });
    assert(counts.tilePaints > before);
    const settled = counts.tilePaints;
    for (let frame = 0; frame < 10; frame++) renderer.draw({ x: 30, y: 6 }, 9);
    assert.equal(counts.tilePaints, settled);
}));

test('a road walk asks for the next floor well before it scrolls in, and none at arrival', () => harness(({ renderer, images }) => {
    const next = worldFloorSource(31);
    const asked = () => images.filter(image => image.src === next).length;
    settle(renderer, { x: 6, y: 6 });
    assert.equal(asked(), 0, 'a neighbour 34 tiles down the road is not fetched on arrival');
    // Walk east along the road, one 120 Hz frame at a time, at a run.
    let x = 6, firstAsk = NaN;
    for (; x < 46; x += 5 / 120) { renderer.draw({ x, y: 6 }, 9); if (asked() && Number.isNaN(firstAsk)) firstAsk = x; }
    // A 120 px map shows 7 tiles: the floor used to be asked for 2 tiles past the edge (x 40.5).
    assert.ok(firstAsk <= 46 - 3.5 - WORLD_FLOOR_LOOKAHEAD_TILES + .1, `asked at x ${firstAsk}`);
    assert.ok(46 - 3.5 - firstAsk >= 10, 'at least two seconds ahead at a run');
    assert.equal(asked(), 1, 'one request: the floor is kept, not dropped and asked again while walking in');
}, { chunks: [{ sector: 9, x: 0, y: 0 }, { sector: 31, x: 46, y: 0 }] }));

test('a floor map decodes off the frame: a draw never decodes it or builds its painting', async () => {
    // Drawing a loaded-but-undecoded 1024px webp decodes it inside that frame, and
    // its feathered painting (a full-size canvas, two full-canvas fills) used to be
    // built by the same frame: one visible hitch per new map while walking.
    const originals = ['Image', 'devicePixelRatio', 'document'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
    const images: DecodingImage[] = [];
    let built = 0, finishDecode!: () => void;
    const decoding = new Promise<void>(resolve => { finishDecode = resolve; });
    class DecodingImage {
        complete = false; naturalWidth = 0; onload: (() => void) | null = null; src = '';
        constructor() { images.push(this); }
        decode() { return decoding; }
        arrive() { this.complete = true; this.naturalWidth = 1536; this.onload?.(); }
    }
    const gradient = { addColorStop() {} };
    const fake = (methods: Record<string, (...args: unknown[]) => unknown>) => new Proxy(methods, { get(target, key) { return target[key as string] ?? (() => {}); } });
    const drawn: unknown[] = [];
    const screen = fake({ createRadialGradient() { return gradient; } });
    const surface = fake({
        drawImage(source: unknown) { drawn.push(source); },
        createImageData(width, height) { return { data: new Uint8ClampedArray(Number(width) * Number(height) * 4) }; },
        createRadialGradient() { return gradient; },
        createLinearGradient() { return gradient; },
    });
    Object.defineProperty(globalThis, 'Image', { configurable: true, value: DecodingImage });
    Object.defineProperty(globalThis, 'devicePixelRatio', { configurable: true, value: 1 });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => { built++; return { width: 0, height: 0, getContext: () => surface }; } } });
    const canvas = { clientWidth: 120, clientHeight: 120, width: 0, height: 0, getContext: () => screen };
    const space = { chunks: [{ sector: 9, x: 0, y: 0 }], roads: [] } as unknown as ContinuousWorldSpace;
    try {
        const renderer = createContinuousWorldRenderer(canvas as unknown as HTMLCanvasElement, space);
        const point = { x: 6, y: 6 };
        settle(renderer, point);
        const map = images.find(image => !image.src.includes('world-terrain'))!;
        map.arrive();
        const canvasesBeforeDecode = built;
        drawn.length = 0;
        for (let frame = 0; frame < 5; frame++) renderer.draw({ x: 6 + frame * .05, y: 6 }, 9);
        assert.equal(drawn.includes(map), false, 'no frame draws (and so decodes) the map before its decode settles');
        assert.equal(built, canvasesBeforeDecode, 'no frame builds a painting before the decode settles');
        finishDecode();
        await decoding; await Promise.resolve();
        assert.ok(built > canvasesBeforeDecode, 'the decode task builds the village painting and its feathered banks');
        assert.ok(drawn.includes(map), 'the decoded floor was painted before the next frame');
        // Subsequent frames reuse the decoded painting and the cached terrain.
        settle(renderer, point);
        const settled = built;
        for (let frame = 0; frame < 60; frame++) renderer.draw(point, 9);
        assert.equal(built, settled, 'settled frames reuse the painting and the ground');
        assert.equal(drawn.includes(map), true, 'the decoded map is drawn');
        renderer.dispose();
    } finally { for (const [key, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key); } }
});
