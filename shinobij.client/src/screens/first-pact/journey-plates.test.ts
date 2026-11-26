import test from 'node:test';
import assert from 'node:assert/strict';
import {drawJourneyPlate} from './journey-plates';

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
