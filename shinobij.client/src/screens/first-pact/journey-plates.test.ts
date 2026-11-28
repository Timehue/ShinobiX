import test from 'node:test';
import assert from 'node:assert/strict';
import {clearJourneyPlates,drawJourneyPlate} from './journey-plates';
import {journeyDisplayProfile} from './journey-display-profile';

test('constrained phones share one limit for raster density, tile quality and cache slots',()=>{
    for(const hints of [{deviceMemory:2},{deviceMemory:4},{deviceMemory:8,connection:{saveData:true}},{connection:{saveData:true}}]){
        assert.deepEqual(journeyDisplayProfile(390,3,hints),{lowTierOnly:true,tileLimit:6,dpr:2});
    }
    assert.deepEqual(journeyDisplayProfile(390,3,{}),{lowTierOnly:false,tileLimit:18,dpr:3});
    assert.equal(journeyDisplayProfile(1280,3,{deviceMemory:8}).dpr,2);
});

test('walking closes evicted low-tier bitmaps; leaving closes late decodes as well',async(t)=>{
    clearJourneyPlates();
    const urls:string[]=[],closed=new Set<number>();
    let next=0,delay=false,finish=()=>{};
    t.mock.getter(globalThis,'navigator',()=>({deviceMemory:2}) as Navigator);
    t.mock.method(globalThis,'fetch',async(url:string)=>{urls.push(url);return new Response(new Blob(['tile']));});
    const previous=Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap');
    Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:async()=>{
        const id=next++;
        if(delay)await new Promise<void>(r=>{finish=r;});
        return {close(){assert.ok(!closed.has(id));closed.add(id);}};
    }});
    try{
        const canvas={canvas:{clientWidth:390,clientHeight:738},getTransform:()=>({a:3}),drawImage(){}};
        for(const key of ['echo-haul-ground','chalkstep-cut-yard','chain-shell-bank']){
            for(const x of [0,-850,-1900]){
                drawJourneyPlate(canvas as unknown as CanvasRenderingContext2D,()=>null,key,x,-450,3200,2100);
                await new Promise(r=>setTimeout(r,0));
                assert.ok(next-closed.size<=6);
            }
        }
        assert.ok(next>6&&closed.size>0);
        assert.ok(urls.every(url=>url.includes('/0-')));
        clearJourneyPlates();assert.equal(closed.size,next);
        delay=true;
        // This crop contains just the corner tile.
        drawJourneyPlate(canvas as unknown as CanvasRenderingContext2D,()=>null,'echo-haul-ground',380,730,3200,2100);
        await new Promise(r=>setTimeout(r,0));clearJourneyPlates();finish();
        await new Promise(r=>setTimeout(r,0));assert.equal(closed.size,next);
    }finally{
        clearJourneyPlates();
        if(previous)Object.defineProperty(globalThis,'createImageBitmap',previous);
        else Reflect.deleteProperty(globalThis,'createImageBitmap');
    }
});

test('the camera requests only visible crops at its physical resolution and starts nearest its center',()=>{
    const urls:string[]=[];
    class MockImage {
        complete=false;naturalWidth=0;onload?:()=>void;
        set src(url:string){urls.push(url);this.complete=true;this.naturalWidth=100;this.onload?.();}
    }
    const previous=Object.getOwnPropertyDescriptor(globalThis,'Image');
    Object.defineProperty(globalThis,'Image',{configurable:true,value:MockImage});
    try{
        let dpr=1,previewRequests=0;
        const ctx={canvas:{clientWidth:390,clientHeight:738},getTransform:()=>({a:dpr}),drawImage(){}};
        const draw=(x:number)=>drawJourneyPlate(ctx as unknown as CanvasRenderingContext2D,()=>{previewRequests++;return null;},'echo-haul-ground',x,-340,1344,788.48);
        draw(410);assert.equal(previewRequests,0);assert.deepEqual(urls,[]);
        draw(-350);const low=[...urls];assert.ok(low.length>0&&low.length<6);
        assert.ok(low.every(u=>u.includes('/0-')));draw(-350);assert.deepEqual(urls,low);
        dpr=3;draw(-350);const high=urls.slice(low.length);
        assert.ok(high.length>0&&high.length<12);assert.ok(high.every(u=>u.includes('/1-')));
        assert.match(high[0],/1-1-2\.webp$/);
        draw(-350);assert.equal(new Set(urls).size,urls.length);
    }finally{
        if(previous)Object.defineProperty(globalThis,'Image',previous);
        else Reflect.deleteProperty(globalThis,'Image');
    }
});
