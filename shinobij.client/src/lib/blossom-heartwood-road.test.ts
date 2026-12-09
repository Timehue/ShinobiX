import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTINUOUS_WORLD_SPACE as space } from '../../../shared/continuous-world-layout';
import { buildWorldNavigation } from '../../../shared/continuous-world-navigation';
import { blossomHeartwoodRoad, blossomMeadowDetail, blossomMouthPlantings, blossomRoadPlantings, blossomRoadSlices } from './blossom-heartwood-road';
import { sectorFloorLayout } from './sector-floor-layout';
import { visitForestRim } from './world-tree-rim';

const blossom=space.chunks.find(c=>c.sector===11)!;
const heartwood=space.chunks.find(c=>c.sector===15)!;
const {terrain,nodes}=buildWorldNavigation(space);
const get=()=>undefined;

test('Blossom’s shared bank is anchored to the real road and stays continuous across sector ownership',()=>{
    const road=blossomHeartwoodRoad(blossom,heartwood,space.roads,terrain,get)!;
    assert.ok(road);
    for(const x of [76.5,76.99,77,77.01,77.5]) {
        assert.equal(road.blendAt(x,62.5),1);
        assert.equal(road.contains(x,62.5),true);
    }
    assert.equal(road.contains(80.5,87.5),false);
    assert.equal(blossomHeartwoodRoad(blossom,heartwood,[],terrain,get),undefined);
    assert.equal(blossomHeartwoodRoad({...blossom,floor:'custom.webp'},heartwood,space.roads,terrain,get),undefined);
});

test('road bank crops sample only their registered cores and meet at the same world coordinate',()=>{
    const requests:string[]=[];
    const art=(source:string)=>{
        requests.push(source);
        const slice=blossomRoadSlices.find(s=>s.source===source)!;
        return {naturalWidth:slice.width*60+8,naturalHeight:slice.height*60+8} as HTMLImageElement;
    };
    const road=blossomHeartwoodRoad(blossom,heartwood,space.roads,terrain,art)!;
    const calls:number[][]=[];
    const ctx={drawImage:(_image:HTMLImageElement,...uv:number[])=>calls.push(uv)} as unknown as CanvasRenderingContext2D;
    road.ground(ctx,79,68.9,80,69.1);
    assert.deepEqual(requests,blossomRoadSlices.map(s=>s.source));
    assert.deepEqual(calls,[[4,4,1320,780,65,56,22,13],[4,4,840,1020,73,69,14,17]]);
    requests.length=0;
    road.ground(ctx,76,87,81,91);
    assert.equal(requests.length,0);
});

test('all shared forest roots stand on solid ground outside the road',()=>{
    const mask=sectorFloorLayout(11)!.mask;
    for(const [art,u,v] of blossomRoadPlantings){
        const x=Math.floor(u),y=Math.floor(v);
        const cell=mask[y]?.[x];
        assert.ok(cell===undefined?terrain.kind(blossom.x+x,blossom.y+y)===0:cell==='#'||cell==='T',art+' at '+u+','+v);
    }
});

test('keeper meadow detail follows the hut and south approach without requesting it at the stag court or the sector handoff',()=>{
    const requests:string[]=[];
    const image={} as HTMLImageElement;
    const road=blossomHeartwoodRoad(blossom,heartwood,space.roads,terrain,source=>{
        requests.push(source);
        return image;
    })!;
    const draws:number[][]=[];
    const context={drawImage:(texture:HTMLImageElement,...rect:number[])=>{
        assert.equal(texture,image);
        draws.push(rect);
    }} as unknown as CanvasRenderingContext2D;

    road.keeperMeadow(context,53,52,56,55);
    road.keeperMeadow(context,76,60,78,65);
    assert.deepEqual(requests,[]);
    road.keeperMeadow(context,57,58,58,59);
    road.keeperMeadow(context,55,65,56,66);
    assert.deepEqual(requests,[blossomMeadowDetail,blossomMeadowDetail]);
    assert.deepEqual(draws,[[50,56,16,16],[50,56,16,16]]);
});

test('the south bend replaces the old spruce shelf with rooted adult Heartwood cedars and leaves its path open',()=>{
    const requested:string[]=[];
    const road=blossomHeartwoodRoad(blossom,heartwood,space.roads,terrain,url=>{requested.push(url);return undefined;})!;
    const offset=(u:number,v:number)=>[blossom.x+u,blossom.y+v] as const;
    const native: number[][]=[];
    visitForestRim(terrain,()=>'forest',blossom.x+2,blossom.y+16,blossom.x+14,blossom.y+19,(x,y)=>{
        if(x>=blossom.x+2 && x<blossom.x+14 && y>=blossom.y+16 && y<blossom.y+19)native.push([x,y]);
    });
    assert.ok(native.length>12,'the unaltered frontier really does produce a bank of small conifers');
    for(const [x,y] of native)assert(road.replacesMouthConifer(x,y),'the original conifer is suppressed at its actual root');
    for(const [u,v] of [[1,17],[7,12.5],[16,20],[29.5,32.5]])assert(!road.replacesMouthConifer(...offset(u,v)));
    const mature=blossomMouthPlantings.filter(([art])=>['cedar','grove-cedar','dome-cedar','lean-cedar'].includes(art));
    assert.equal(mature.length,8);
    assert(new Set(mature.map(([, ,v])=>Math.floor(v))).size>=3,'adult roots follow several depths of the bank');
    for(const [art,u,v,height] of blossomMouthPlantings){
        const [x,y]=offset(u,v), cellX=Math.floor(x),cellY=Math.floor(y);
        assert.equal(terrain.kind(cellX,cellY),0,art+' has a solid frontier footing');
        assert(!nodes.some(n=>Math.floor(n.x)===cellX && Math.floor(n.y)===cellY),art+' occupies a closed cell');
        if(mature.some(p=>p[0]===art))assert(height>=3.2 && height<=4,'mature Heartwood scale in cells');
    }
    const [x,y]=offset(2.42,15.2);
    assert(road.foregroundAt(x,y),'the west canopy remains available over a player approaching its closed edge');
    road.objects(null as unknown as CanvasRenderingContext2D,x-.72,y-1.35,x+.72,y+.07,y+.025);
    assert(requested.some(url=>url.includes('/heartwood/lean-cedar.webp')),'actual west crown passes the foreground depth test');
    for(const u of [5.5,6.5,8.5,10.5,12.5]){
        requested.length=0;
        const [x,y]=offset(u,12.5);
        road.objects(null as unknown as CanvasRenderingContext2D,x-.72,y-1.35,x+.72,y+.07,y+.025);
        assert.deepEqual(requested,[],'the road center stays free of canopy at '+u);
    }
});
