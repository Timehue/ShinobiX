import assert from 'node:assert/strict';
import { test } from 'node:test';
import { districtPaintings, sceneryLayer } from './painted-districts';
import { publishFigureGroundPosition } from './figure-ground-position';
import { skyWashAt, worldActorForeground } from './world-actor-foreground';
const step = (value: number) => Math.round(value * 48) / 48;
import { SECTOR_BOSS_SCALE } from './sector-marker';

test('the weekly boss keeps its full crown and shoulders covered at the same foot line', () => {
    const element = {style:{}} as HTMLElement;
    const chunk = {sector:43, x:0, y:0, size:12};
    const grid = {dataset:{worldChunk:'43'}, getElementsByClassName:()=>[element], contains:()=>true} as unknown as HTMLElement;
    const boxes: number[][] = [];
    const foreground = worldActorForeground({width:480,height:480} as HTMLCanvasElement,
        (_target, ...bounds) => { boxes.push(bounds); }, {chunk:grid, marker:{style:{}} as HTMLElement});
    const view = {chunk, x:0, y:0, tilePx:40}, self = {x:20,y:20};
    try {
        publishFigureGroundPosition(element, {col:4,row:4});
        foreground.draw(view,self,1,0);
        publishFigureGroundPosition(element, {col:4,row:4,scale:SECTOR_BOSS_SCALE});
        foreground.draw(view,self,1,0);
        const [normal, boss] = boxes;
        assert.deepEqual(boss, [4.5-.72*SECTOR_BOSS_SCALE, 4.5-1.35*SECTOR_BOSS_SCALE,
            4.5+.72*SECTOR_BOSS_SCALE, normal[3], normal[4]]);
        assert.ok(boss[1]<normal[1] && boss[0]<normal[0] && boss[2]>normal[2]);
        foreground.draw(view,self,1,0);
        assert.equal(boxes.length,2,'an idle boss reuses its cover');
        // Only the head is visible below the viewport; culling uses the same scale as the crop.
        publishFigureGroundPosition(element, {col:4,row:13.2,scale:SECTOR_BOSS_SCALE});
        foreground.draw(view,self,1,0);
        assert.equal(boxes.length,3);
    } finally { foreground.dispose(); }
});

test('each figure passes behind the Windmill Fields sails and reappears on the near side', () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const scene = districtPaintings.find(p => p.sector === 43)!;
    // The repainted windmill (named by art version): tower and lower sails, sorted on the tower's blocked row.
    const mill = scene.scenery.find(s => s.source.startsWith('/sector-map/windmill-fields/occ-') && s.source.endsWith('?v=763943c8'))!;
    assert.ok(mill);
    const chunk = {sector:43, x:262, y:210, size:12};
    const view = {chunk, x:0, y:0, tilePx:40};
    let paints = 0;
    function actor() {
        const surfaces = new Set<HTMLCanvasElement>();
        const element = {style:{},appendChild(c:HTMLCanvasElement) { surfaces.add(c); c.remove=()=>{surfaces.delete(c);}; }} as unknown as HTMLElement;
        return {element,surfaces};
    }
    const local=actor(), resident=actor(), peer=actor();
    const visible=[resident.element,peer.element];
    const grid={dataset:{worldChunk:'43'},getElementsByClassName:()=>visible,contains:(el:HTMLElement)=>visible.includes(el)} as unknown as HTMLElement;
    const canvas={width:480,height:480} as HTMLCanvasElement;
    // The veil is a second paint over the same pixels; a cover must repeat it or it reads as a bright box.
    const washes: [string,number][] = [];
    let sky: {tint:string;tintAlpha:number;vignette:number}|undefined;
    Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>{
        const context={globalAlpha:1,fillStyle:'',globalCompositeOperation:'source-over',setTransform(){},clearRect(){},drawImage(){paints++;},
            createRadialGradient(){return {addColorStop(){}};},createLinearGradient(){return {addColorStop(){}};},
            fillRect(){ assert.equal(context.globalCompositeOperation,'source-atop'); washes.push([context.fillStyle,context.globalAlpha]); }};
        return {style:{},setAttribute(){},getContext:()=>context};
    }}});
    const foreground=worldActorForeground(canvas,sceneryLayer(chunk,[mill],()=>({} as HTMLImageElement)),{marker:local.element,chunk:grid},()=>sky);
    const behind={col:7,row:6}, inFront={col:7,row:8};
    const tick=()=>foreground.draw(view,{x:chunk.x+8.5,y:chunk.y+8.5},1,0);
    try {
        publishFigureGroundPosition(resident.element,behind);
        publishFigureGroundPosition(peer.element,inFront);
        tick();
        assert.equal(resident.surfaces.size,1);
        assert.equal(peer.surfaces.size,0);
        assert.equal(local.surfaces.size,0);
        const [cover]=resident.surfaces;
        assert.ok(cover.width<80 && cover.height<80,'the resident owns a figure-sized canvas');
        const first=paints; tick(); assert.equal(paints,first,'resting costs no further paints');
        const dimensions=[cover.width,cover.height];
        for (const fraction of [.0125,.025,.0375,.05]) {
            publishFigureGroundPosition(resident.element,{col:behind.col+fraction,row:behind.row+fraction});
            tick();
            assert.ok(resident.surfaces.has(cover));
            assert.deepEqual([cover.width,cover.height],dimensions,'a step behind the sails keeps the same canvas allocation');
        }
        publishFigureGroundPosition(resident.element,inFront);
        publishFigureGroundPosition(peer.element,behind);
        tick();
        assert.equal(cover.width,0);
        assert.equal(resident.surfaces.size,0);
        assert.equal(peer.surfaces.size,1,'nearby players use the same mill and foot line');
        assert.equal(washes.length,0,'daylight adds no wash');
        const realNow=Date.now;
        try {
            // Night falls: the resting cover repaints once with the veil's colour, then rests again.
            Date.now=()=>realNow()+5000;
            sky={tint:'#0a1233',tintAlpha:.46,vignette:.5};
            const before=paints; tick();
            assert.ok(paints>before,'the cover repaints when the sky changes');
            assert.deepEqual(washes[0],['#0a1233',step(.46)]);
            const settled=[paints,washes.length]; tick();
            assert.deepEqual([paints,washes.length],settled,'a resting cover under a steady sky costs nothing');
        } finally { Date.now=realNow; }
        assert.equal(skyWashAt({tint:'#fffaf0',tintAlpha:0,vignette:.06},.5,.5),undefined,'noon at the screen centre needs no wash');
        assert.ok(skyWashAt({tint:'#0a1233',tintAlpha:.46,vignette:.5},.5,.98)!.dark>skyWashAt({tint:'#0a1233',tintAlpha:.46,vignette:.5},.5,.5)!.dark,
            'the vignette deepens toward the bottom edge, as the veil does');
        visible.pop(); tick(); assert.equal(peer.surfaces.size,0,'an actor leaving releases its cover');
    } finally {
        foreground.dispose();
        if (previous) Object.defineProperty(globalThis,'document',previous);
        else Reflect.deleteProperty(globalThis,'document');
    }
});
