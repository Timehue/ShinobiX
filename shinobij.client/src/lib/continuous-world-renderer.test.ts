import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraLean, createContinuousWorldRenderer, WORLD_FLOOR_LOOKAHEAD_TILES, worldTilePx, worldTilesAcross } from './continuous-world-renderer';
import type { ContinuousWorldSpace } from '../../../shared/continuous-world-space';
import { CONTINUOUS_WORLD_SPACE } from '../../../shared/continuous-world-layout';
import { districtPaintings } from './painted-districts';
import { sectorBiomeOf } from '../../../shared/sector-geo';
import { sectorWalkMask } from '../../../shared/sector-walk-mask';
import { setSectorLifePainting,setSectorGroundMarks,sectorGroundMarks,sectorGroundRevision,sectorTrackerAway,sectorLifePainting } from './sector-life-art';
import { setSectorBannerOwners } from './sector-banner';
import {displayedSectorFloor,displayedWorkPainting} from './sector-displayed-floor';
import { clearSectorRestorations,setSectorRestorations } from './sector-restoration-art';
import { warmWorldFloors, worldFloorSource, worldTerrainSource } from './world-floor-warm';

type Fixture = { renderer: ReturnType<typeof createContinuousWorldRenderer>; canvas: { clientWidth: number }; images: { src: string; onload: (() => void) | null; onerror?: (()=>void)|null; complete:boolean;naturalWidth:number }[];
    counts: { paints: number; tilePaints: number; blits: number; canvases: number; scuffs:number; boots:number; foregrounds:number; removedForegrounds:number };
    /** Image sources drawn onto offscreen (floor and tile) canvases, in order. */
    crossingDots: number[][];
    drawn: string[]; sampled: string[]; rockWalls: string[] };
test('widening a desktop sector shows more terrain at the same player scale', () => {
    for (const zoom of [.6, 1, 1.25]) assert.equal(worldTilePx(1140, 740, zoom), worldTilePx(740, 740, zoom));
});
/**
 * A renderer on fake canvases: `paints` counts screen repaints, `tilePaints` cached-tile rasters,
 * `blits` tiles copied to screen, `canvases` every offscreen canvas created. An image whose
 * src passes `arrived` is decoded at once; any other stays loading.
 */
function harness(run: (fixture: Fixture) => void | Promise<void>, options: { chunks?: { sector: number; x: number; y: number }[]; roads?:ContinuousWorldSpace['roads']; size?:number; beforeCopy?: () => void; beforeTile?: () => void; arrived?: (src: string) => boolean; beforeRaster?:(images:Fixture['images'])=>void;
    navigation?: Parameters<typeof createContinuousWorldRenderer>[2] } = {}) {
    const originals = ['Image', 'Path2D', 'DOMMatrix', 'devicePixelRatio', 'document'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
    const images: Fixture['images'] = [], arrived = options.arrived ?? (() => false);
    class FakeImage {
        complete = false; naturalWidth = 0; onload: (() => void) | null = null; #src = '';
        constructor() { images.push(this); }
        get naturalHeight() { return this.naturalWidth; }
        get src() { return this.#src; }
        set src(value: string) { this.#src = value; if (arrived(value)) { this.complete = true; this.naturalWidth = 1536; } }
    }
    const counts = { paints: 0, tilePaints: 0, blits: 0, canvases: 0,scuffs:0,boots:0,foregrounds:0,removedForegrounds:0 }, gradient = { addColorStop() {} }, drawn: string[] = [];
    const sampled: string[] = [], rockWalls: string[] = [], crossingDots: number[][] = [];
    const fake = (methods: Record<string, (...args: never[]) => unknown>) => new Proxy(methods, { get(target, key) { return target[key as string] ?? (() => {}); } });
    const screen = fake({ clearRect() { counts.paints++; options.beforeRaster?.(images); }, drawImage() { options.beforeCopy?.(); counts.blits++; }, createRadialGradient() { return gradient; }, createPattern() { return { setTransform() {} }; } });
    const tile = fake({ clearRect() { options.beforeTile?.(); counts.tilePaints++; }, createRadialGradient() { return gradient; }, createLinearGradient() { return gradient; },quadraticCurveTo(){counts.scuffs++;},ellipse(){counts.boots++;},getImageData(){return {data:new Uint8ClampedArray(4)};},
        getTransform() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; },
        arc(x:number, y:number, radius:number) { if (radius === .032) crossingDots.push([x,y]); },
        createImageData(w: number, h: number) { return { data: new Uint8ClampedArray(w * h * 4) }; },
        drawImage(...args: unknown[]) {
            const source = (args[0] as { src?: string } | undefined)?.src;
            if (source) { drawn.push(source); if (args.length === 9) sampled.push(source); }
            if (source?.endsWith('/verge-v1.webp') && args[7]===1.06 && args[8]===.22) rockWalls.push(source);
        } });
    Object.defineProperty(globalThis, 'Image', { configurable: true, value: FakeImage });
    Object.defineProperty(globalThis, 'DOMMatrix', { configurable: true, value: class { rotate() { return this; } scale() { return this; } } });
    Object.defineProperty(globalThis, 'Path2D', { configurable: true, value: class { moveTo() {} lineTo() {} closePath() {} } });
    Object.defineProperty(globalThis, 'devicePixelRatio', { configurable: true, value: 1 });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => { counts.canvases++; return { width: 0, height: 0, style:{}, setAttribute(){}, remove(){}, getContext: () => tile }; } } });
    const canvas = { clientWidth: options.size??120, clientHeight: options.size??120, width: 0, height: 0,
        insertAdjacentElement(_where:string,layer:HTMLCanvasElement){counts.foregrounds++;layer.remove=()=>{counts.removedForegrounds++;};}, getContext: () => screen };
    const chunks = (options.chunks ?? [{ sector: 9, x: 0, y: 0 }]).map(chunk => ({ ...chunk, size: 12 }));
    const space: ContinuousWorldSpace = { chunks, roads: options.roads??[] };
    let renderer:Fixture['renderer']|undefined, deferred=false;
    const cleanup=()=>{renderer?.dispose();for(const [key, descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else Reflect.deleteProperty(globalThis,key);}};
    try {
        renderer = createContinuousWorldRenderer(canvas as unknown as HTMLCanvasElement, space, options.navigation);
        const result=run({ renderer, canvas, images, counts, drawn, sampled, rockWalls, crossingDots });
        if(result){deferred=true;return result.finally(cleanup);}
    } finally {if(!deferred)cleanup();}
}

/** Draws until a frame is reused: the ring of tiles off screen fills over the first few frames. */
function settle(renderer: ReturnType<typeof createContinuousWorldRenderer>, point: { x: number; y: number }, sector = 9) {
    let view = renderer.draw(point, sector);
    for (let frame = 0; frame < 60; frame++) { const next = renderer.draw(point, sector); if (next === view) return view; view = next; }
    assert.fail('the terrain never settled');
}

test('festival work follows the counter the player can see through opening, failed decode and packing', () => {
    const id = 52;
    const scene = districtPaintings.find(p => p.sector === id)!;
    const counter = scene.scenery.find(piece => piece.workState)!;
    const {base, active, activeSource} = counter.workState!;
    const {chunks, roads} = CONTINUOUS_WORLD_SPACE;
    const chunk = chunks.find(c => c.sector === id)!;
    const point = {x: chunk.x + counter.x, y: chunk.y + counter.y};
    setSectorLifePainting(id, base);
    try {
        harness(({renderer,drawn,images}) => {
            settle(renderer, point, id);
            assert.ok(drawn.includes(counter.source));
            assert.equal(displayedWorkPainting(id),base);
            setSectorLifePainting(id,active);
            settle(renderer, point, id);
            assert.equal(displayedWorkPainting(id),base);
            const serving = images.find(i => i.src === activeSource)!;
            serving.complete = true;
            serving.naturalWidth = 110;
            serving.onload!();
            settle(renderer, point, id);
            assert.ok(drawn.includes(activeSource));
            assert.equal(displayedWorkPainting(id),active);
            setSectorLifePainting(id,base);
            settle(renderer, point, id);
            assert.equal(displayedWorkPainting(id),base);
        }, {chunks,roads,arrived: url => url !== activeSource && url.includes('/festival-grounds/') && !/(?:from-|toward-|temple-lane)/.test(url)});
    } finally { setSectorLifePainting(id); }
});

test('default overpasses and rock dividers respect active district and border paintings', () => {
    const {chunks, roads} = CONTINUOUS_WORLD_SPACE;
    const stone = '/sector-map/world-terrain/fieldstone-overpass-v1.webp';
    const cases = [
        {sector:43, x:261.5, y:215.5, bridge:false}, // Farm cart road, just inside the painted apron.
        {sector:8, x:54.5, y:270.5, bridge:false},   // Two separate harbour road paintings.
        {sector:49, x:221.5, y:211.5, bridge:false}, // West stair at the capital terrace.
        {sector:40, x:118.5, y:198.5, bridge:true},  // The requested span above the painted gully.
        {sector:57, x:266.5, y:250.5, bridge:false}, // The temple approach already has its timber deck.
        {sector:64, x:266.5, y:299.5, bridge:false}, // West arch on the painted two-span causeway.
        {sector:64, x:269.5, y:299.5, bridge:false}, // East arch carries the same upper road.
        {sector:52, x:234.5, y:350.5, bridge:true},  // Its two east exits run on separate levels.
        {sector:64, x:266.5, y:306.5, bridge:false}, // The lower stone lane has a timber deck in the painting.
    ];
    for (const {sector,x,y,bridge} of cases) {
        const point = {x,y};
        for (const custom of [false,true]) {
            const layout = custom ? chunks.map(c=>({...c,floor:'/custom-floor.webp'})) : chunks;
            harness(({renderer,drawn,rockWalls})=>{
                settle(renderer,point,sector);
                const location = `sector ${sector} at ${x},${y} custom=${custom}`;
                assert.equal(drawn.includes(stone), custom || bridge, 'overpass in '+location);
                assert.equal(rockWalls.length>0, custom, 'rock wall in '+location);
            },{chunks:layout,roads,size:120,arrived:url=>url===stone || url.endsWith('/verge-v1.webp'),
                navigation:{terrain:{kind:()=>0},walls:[{...point,horizontal:false}]}});
        }
    }
});

test('the two levels at Canal Heart and Glacier Terraces show their painted road edge', () => {
    const {chunks, roads} = CONTINUOUS_WORLD_SPACE;
    const canalCurb = '/canal-heart/toward-3.avif';
    const glacierBank = '/highpass-peaks/from-30.avif';
    for (const [sector, x, y] of [[8,55,272.5],[8,55,273.5],[30,323,56.5],[30,323,57.5]] as const) {
        const edge = sector === 8 ? canalCurb : glacierBank;
        harness(({renderer, drawn, rockWalls}) => {
            settle(renderer,{x,y},sector);
            assert(drawn.some(url => url.includes(edge)), `missing painted edge at ${x},${y}`);
            assert(!drawn.some(url => url.includes('/approach-curb.webp')), 'an upright curb covers the road');
            assert.equal(rockWalls.length, 0, 'generic wall overlaps the painted stones');
        }, {chunks,roads,size:120,arrived:url=>url.includes(edge) || url.includes('/approach-curb.webp') || url.endsWith('/verge-v1.webp'),
            navigation:{terrain:{kind:()=>0},walls:[{x,y,horizontal:false}]}});
    }
});

test('a floor decoded during the travel wait paints on the arrival frame, with no second request', async () => {
    const ordinarySector = 901; // Standalone floor, independent of which districts ship.
    const original = Object.getOwnPropertyDescriptor(globalThis, 'Image');
    class Decoding { src = ''; decoding = ''; complete = false; naturalWidth = 0; decode() { this.complete = true; this.naturalWidth = 1536; return Promise.resolve(); } }
    Object.defineProperty(globalThis, 'Image', { configurable: true, value: Decoding });
    try { warmWorldFloors(ordinarySector); await new Promise(resolve => setImmediate(resolve)); }
    finally { if (original) Object.defineProperty(globalThis, 'Image', original); else Reflect.deleteProperty(globalThis, 'Image'); }
    harness(({ renderer, images, drawn }) => {
        renderer.draw({ x: 6, y: 6 }, ordinarySector);
        assert.ok(drawn.includes(worldFloorSource(ordinarySector)), 'the first frame draws the warmed floor');
        assert.ok(drawn.includes(worldTerrainSource(ordinarySector)), 'and the warmed biome ground');
        assert.deepEqual(images.filter(image => image.src === worldFloorSource(ordinarySector) || image.src === worldTerrainSource(ordinarySector)), [], 'neither is requested again');
    }, {chunks: [{sector: ordinarySector, x: 0, y: 0}]});
});

test('a renderer adopts an in-flight floor decode, retries a rejected handoff and releases disposed listeners', async () => {
    for(const disposeFirst of [false,true]) {
        const sector=disposeFirst ? 902 : 901;
        const floor=worldFloorSource(sector), ground=worldTerrainSource(sector);
        await harness(async ({renderer,images,drawn})=>{
            const controls=new Map<string,{resolve:()=>void;reject:()=>void}>();
            class InFlight {
                src='';complete=false;naturalWidth=0;
                decode() {
                    return new Promise<void>((resolve,reject)=>controls.set(this.src,{
                        resolve:()=>{this.complete=true;this.naturalWidth=1024;resolve();}, reject,
                    }));
                }
            }
            const ordinary=Object.getOwnPropertyDescriptor(globalThis,'Image')!;
            Object.defineProperty(globalThis,'Image',{...ordinary,value:InFlight});
            try {warmWorldFloors(sector);} finally {Object.defineProperty(globalThis,'Image',ordinary);}
            const point={x:6,y:6};
            settle(renderer,point,sector);
            assert(images.every(im=>im.src!==floor && im.src!==ground),'a pending request already owns each byte stream');
            if(disposeFirst)renderer.dispose();
            controls.get(floor)!.resolve(); controls.get(ground)!.reject();
            await new Promise(resolve=>setImmediate(resolve));
            const retry=images.filter(im=>im.src===ground);
            if(disposeFirst) {
                assert.equal(retry.length,0,'a rejected image cannot restart a request after leaving');
                assert(!drawn.includes(floor),'a late floor cannot build a painting after leaving');
            } else {
                assert(drawn.includes(floor),'the adopted decode is painted as soon as it completes');
                assert.equal(retry.length,1,'ordinary loading retries the rejected terrain once');
                retry[0].complete=true;retry[0].naturalWidth=1024;retry[0].onload?.();
                settle(renderer,point,sector);
                assert(drawn.includes(ground));
            }
        },{chunks:[{sector,x:0,y:0}]});
    }
});

test('a Watchruin gate arrival repaints its intersecting terrain tiles and updates an occluded player', () => {
    const chunk=CONTINUOUS_WORLD_SPACE.chunks.find(c=>c.sector===44)!;
    const road=CONTINUOUS_WORLD_SPACE.roads.find(r=>r.a.sector===44||r.b.sector===44)!;
    const chunks=CONTINUOUS_WORLD_SPACE.chunks.filter(c=>c.sector===road.a.sector||c.sector===road.b.sector);
    // The repainted east gate: the stone arch cut out above the painted jambs, named by its art version.
    const gateSource=districtPaintings.find(p=>p.sector===44)!.scenery.find(p=>p.source.startsWith('/sector-map/watchruin/occ-')&&p.source.endsWith('?v=d8311843'))!.source;
    return harness(({renderer,images,counts,drawn})=>{
        const point={x:chunk.x+10.12,y:chunk.y+7.7},view=settle(renderer,point,44);
        // Out along the west road and back, west of the junction. In the repaint the rock (74)
        // and the well (76) south of it are blocked, and at the junction (66, 78) a figure's
        // shoulder reaches behind the cut-out hill and shrine stair east of the south road.
        const walk=[61,63,65,64,62,60].map(tile=>({x:chunk.x+tile%12+.5,y:chunk.y+Math.floor(tile/12)+.5}));
        const beforeWalk=counts.tilePaints;
        for(const at of walk)renderer.foreground(view,at);
        assert.equal(counts.foregrounds,0,'the native west-road walk never allocates a foreground canvas');
        assert.equal(counts.tilePaints,beforeWalk,'clear ground does not clear or repaint an offscreen buffer');
        const coldPaints=counts.tilePaints;
        renderer.foreground(view,point);
        assert.equal(counts.foregrounds,0,'the gate still decoding also needs no blank foreground');
        const gate=images.find(im=>im.src===gateSource)!;
        assert.ok(gate);
        assert(!drawn.includes(gate.src));
        gate.complete=true;gate.naturalWidth=394;gate.onload?.();
        const before=counts.tilePaints, previousCopies=counts.blits;
        const ready=settle(renderer,point,44),updated=counts.tilePaints-before;
        assert(updated>0 && updated<coldPaints/2,'only the few tiles touched by the gate need rasterizing');
        const copies = counts.blits - previousCopies;
        assert(copies > 0 && copies <= updated, 'a stationary camera copies only freshly painted tiles');
        assert(drawn.includes(gate.src));
        drawn.length=0;renderer.foreground(ready,point);
        assert(drawn.includes(gate.src),'a stationary character gets the newly decoded gate in front');
        assert.equal(counts.foregrounds,1);
        const beforeLeaving=counts.tilePaints;
        for(const at of walk)renderer.foreground(view,at);
        assert.equal(counts.removedForegrounds,1,'leaving the cover releases the previous buffer once');
        assert.equal(counts.tilePaints,beforeLeaving,'empty successive footsteps do no foreground raster work');
        drawn.length=0;renderer.foreground(view,point);
        assert.equal(counts.foregrounds,2);
        assert(drawn.includes(gate.src),'the same gate occludes again when the player returns');
    },{chunks,roads:[road],size:368,arrived:s=>s!==gateSource});
});
test('one decoded road strip refreshes all its visible tiles together even on a slow frame', t => {
    const { chunks, roads } = CONTINUOUS_WORLD_SPACE;
    const owner = chunks.find(c => c.sector === 53)!;
    const painting = districtPaintings.find(d => d.sector === owner.sector)!;
    const strip = painting.borders!.find(b => b.neighbor === 5)!.slices.at(-1)!;
    const [x, y, w, h] = strip.rect;
    const point = { x: owner.x + x + w / 2, y: owner.y + y + h / 2 };
    harness(({ renderer, images, counts, drawn }) => {
        settle(renderer, point, owner.sector);
        const image = images.find(im => im.src === strip.source)!;
        image.complete = true;
        image.naturalWidth = 1024;
        image.onload!();
        let time = 0;
        const slow = t.mock.method(performance, 'now', () => time += 6);
        renderer.draw(point, owner.sector);
        slow.mock.restore();
        assert.ok(drawn.filter(src => src === strip.source).length > 1);
        const blits = counts.blits;
        settle(renderer, point, owner.sector);
        assert.equal(counts.blits, blits, 'no partial strip left for the following frame');
    }, { chunks, roads, size: 624, arrived: src => src !== strip.source });
});

test('walking down the Reedmarsh boardwalk starts the next painting before it enters the viewport', () => {
    const {chunks, roads} = CONTINUOUS_WORLD_SPACE;
    const owner = chunks.find(chunk => chunk.sector === 53)!;
    const plan = districtPaintings.find(painting => painting.sector === 53)!.borders!.find(border => border.neighbor === 5)!;
    const next = plan.slices.at(-1)!;
    const size = 624;
    const x = owner.x + 5.5;
    const edge = owner.y + next.rect[1];
    const halfView = size / (2 * worldTilePx(size, size, 1));
    const y = edge - halfView - 2.4;
    harness(({renderer, images}) => {
        settle(renderer, {x, y}, 53);
        for (const image of [...images]) { image.complete = true; image.naturalWidth = 1024; image.onload?.(); }
        const requests = () => images.filter(image => image.src === next.source).length;
        assert.equal(requests(), 0, 'the stationary view does not preload the road ahead');
        renderer.draw({x, y: y + 1}, 53);
        assert.equal(requests(), 1, 'the next strip starts decoding with 1.4 cells of road still to walk');
        renderer.draw({x, y: y + 3}, 53);
        assert.equal(requests(), 1, 'revealing the strip reuses the request');
    }, {chunks, roads, size});
});

test('walking toward the ridge predecodes at most two new visible sources before rasterizing the next tiles',()=>{
    const chunk=CONTINUOUS_WORLD_SPACE.chunks.find(c=>c.sector===44)!;
    const road=CONTINUOUS_WORLD_SPACE.roads.find(r=>r.a.sector===44||r.b.sector===44)!;
    const chunks=CONTINUOUS_WORLD_SPACE.chunks.filter(c=>c.sector===road.a.sector||c.sector===road.b.sector);
    const ridge=districtPaintings.find(p=>p.sector===44)!;
    const pieces=new Set(ridge.scenery.map(p=>p.source));
    let beforeRaster:string[]=[];
    return harness(({renderer,images})=>{
        const walk=(x:number)=>renderer.draw({x:chunk.x+x,y:chunk.y+5.5},44);
        settle(renderer,{x:chunk.x-10.6,y:chunk.y+5.5},44);
        for (const im of [...images]) {im.complete=true;im.naturalWidth=1024;im.onload?.();}
        const counted=new Set(images.map(im=>im.src));
        walk(-5.8);
        const leading=beforeRaster.filter(src=>(pieces.has(src)||src===ridge.shadows)&&!counted.has(src));
        assert.equal(leading.length,2,'the newly visible shadow and the next cutout share the two decode slots');
        assert(leading.includes(ridge.shadows));
        // The repainted beacon crag on the west shoulder (art 4a8dd899) is the first cut-out in view.
        assert(leading.some(src=>src.startsWith('/sector-map/watchruin/occ-')&&src.endsWith('?v=4a8dd899')));
        const afterFirst=new Set(images.map(im=>im.src));
        walk(-4.9);
        assert(beforeRaster.every(src=>!pieces.has(src)||afterFirst.has(src)),'both decode slots are occupied');
    },{chunks,roads:[road],size:368,beforeRaster:images=>{beforeRaster=images.map(im=>im.src);}});
});
test('Moonwell habitat follows the decoded shrine lamps through support, a failed radiant image and recovery', () => {
    const sector = 23;
    const scene = districtPaintings.find(p => p.sector === sector)!;
    const shrine = scene.scenery.find(p => p.workState)!;
    const state = shrine.workState!;
    const radiant = 'moonwell-radiant-shrine-v1';
    const radiantArt = state.variants![radiant]!;
    const {chunks, roads} = CONTINUOUS_WORLD_SPACE;
    const chunk = chunks.find(c => c.sector === sector)!;
    const point = {x: chunk.x + shrine.x, y: chunk.y + shrine.y};
    try {
        setSectorLifePainting(sector, state.base);
        harness(({renderer, images, drawn}) => {
            settle(renderer, point, sector);
            assert.equal(displayedSectorFloor(sector), scene.ground);
            assert.equal(displayedWorkPainting(sector), state.base);
            setSectorLifePainting(sector, state.active);
            settle(renderer, point, sector);
            assert.equal(displayedWorkPainting(sector), state.base);
            const supported = images.find(im => im.src === state.activeSource)!;
            supported.complete = true; supported.naturalWidth = 183; supported.onload?.();
            settle(renderer, point, sector);
            assert.ok(drawn.includes(state.activeSource));
            assert.equal(displayedWorkPainting(sector), state.active);
            setSectorLifePainting(sector, radiant);
            settle(renderer, point, sector);
            images.find(im => im.src === radiantArt)!.onerror?.();
            settle(renderer, point, sector);
            assert.equal(displayedWorkPainting(sector), state.base);
            assert.ok(drawn.includes(shrine.source));
            setSectorLifePainting(sector, state.active);
            settle(renderer, point, sector);
            assert.equal(displayedWorkPainting(sector), state.active);
        }, {chunks, roads, arrived: url => url.includes('/moongrotto/') && !/(?:from-|toward-)/.test(url) && url !== state.activeSource && url !== radiantArt});
        assert.equal(displayedSectorFloor(sector), undefined);
        assert.equal(displayedWorkPainting(sector), undefined);
    } finally { setSectorLifePainting(sector); }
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

test('the view reports the snapped ground origin, so overlays line up with the terrain', () => harness(({ renderer }) => {
    const point = { x: 6.37, y: 5.81 };
    const view = settle(renderer, point);
    assert.equal(view.dpr, 1);
    assert.equal(view.scale, view.tilePx * view.dpr);
    // The canvas is 120 device px: its top-left sits half a canvas before the camera, on whole pixels.
    assert.equal(view.originX, Math.round(point.x * view.scale - 60));
    assert.equal(view.originY, Math.round(point.y * view.scale - 60));
    assert.ok(Number.isInteger(view.originX) && Number.isInteger(view.originY));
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

test('North Reach admits only visible forest art on arrival and reveals cached scenery on foot', () => {
    const chunk=CONTINUOUS_WORLD_SPACE.chunks.find(c=>c.sector===36)!;
    const neighbors=CONTINUOUS_WORLD_SPACE.roads.filter(r=>r.a.sector===36||r.b.sector===36);
    const ids=new Set(neighbors.flatMap(r=>[r.a.sector,r.b.sector]));
    // The repainted North Reach cut-outs, named by art version (stable across occ-NN renumbering):
    // 3b9bf9ff the rock outcrop north of the west road, 7a598b6c the pine on the west edge,
    // 51a5ff00 the old oak by the west fork, a687d785 the lone boulder east of the crossroads.
    const trees='/sector-map/north-reach/occ-';
    const piece=(art:string)=>districtPaintings.find(p=>p.sector===36)!.scenery.find(p=>p.source.startsWith(trees)&&p.source.endsWith('?v='+art))!.source;
    return harness(({renderer,images,drawn})=>{
        settle(renderer,{x:chunk.x+1.5,y:chunk.y+5.5},36);
        assert.deepEqual(images.filter(im=>im.src.startsWith(trees)).map(im=>im.src),[piece('3b9bf9ff'),piece('7a598b6c'),piece('51a5ff00')]);
        assert(!images.some(im=>im.src===worldFloorSource(37)), 'an unseen neighboring floor does not compete with the destination');
        const ore=piece('a687d785');
        for(let x=2;x<=8.5;x+=.5)settle(renderer,{x:chunk.x+x,y:chunk.y+5.5},36);
        assert.equal(images.filter(im=>im.src===ore).length,1);
        assert(drawn.includes(ore),'the rock appears when its shoulder enters the camera');
    },{size:368,chunks:CONTINUOUS_WORLD_SPACE.chunks.filter(c=>ids.has(c.sector)),roads:neighbors,
        arrived:src=>src.startsWith(trees)});
});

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

test('crossing dots follow the navigation edge in each direction and reuse the cached ground', () => {
    const boundaries = [{x:5, y:5.5, horizontal:false}, {x:5.5, y:6, horizontal:true}];
    harness(({renderer, crossingDots}) => {
        const point = {x:5, y:6};
        settle(renderer, point, 9);
        const unique = new Set(crossingDots.map(dot => dot.join(',')));
        const positions = [-.375, -.125, .125, .375];
        assert.deepEqual(unique, new Set(positions.flatMap(d => [`5,${5.5+d}`, `${5.5+d},6`])));
        const count = crossingDots.length;
        renderer.draw(point, 9);
        assert.equal(crossingDots.length, count);
    }, {navigation:{boundaries, terrain:{kind:()=>1}, walls:[]}});
});

test('an invalid first tile or screen copy is rebuilt before the map is cached', () => {
    for (const failure of ['beforeCopy', 'beforeTile'] as const) {
        let lost = false;
        harness(({ renderer, counts }) => {
            const here = { x: 6.5, y: 6.5 };
            const view = settle(renderer, here);
            assert.equal(lost, true);
            assert.ok(counts.blits > 0 && counts.tilePaints > 0);
            const copies = counts.blits;
            assert.equal(renderer.draw(here, 9), view);
            assert.equal(counts.blits, copies);
            settle(renderer, { x: 7.5, y: 6.5 });
            assert.ok(counts.blits > copies);
        }, { [failure]: () => {
            if (!lost) { lost = true; throw new DOMException('Canvas is not drawable', 'InvalidStateError'); }
        } });
    }
});

test('persistent invalid frames are bounded and other draw errors surface immediately', () => {
    for (const [name, tries] of [['InvalidStateError', 2], ['IndexSizeError', 1]] as const) {
        let attempts = 0;
        harness(({ renderer }) => {
            assert.throws(() => renderer.draw({ x: 6.5, y: 6.5 }, 9), { name });
            assert.equal(attempts, tries);
        }, { beforeCopy: () => {
            attempts++;
            throw new DOMException('Cannot copy', name);
        } });
    }
});
