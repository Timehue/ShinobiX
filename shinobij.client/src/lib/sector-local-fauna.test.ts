import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {HARBOR_GULL_ROUTE,MOONWELL_MOTH_LAMPS,moonwellLampsLit,harborGullPoint,lampMothPoint} from './sector-local-fauna';
import {SECTOR_FLOOR_LAYOUTS} from '../../../shared/sector-floor-layouts';
import {sectorArtKey} from '../../../shared/sector-geo';
import {displayedSectorFloor,recordDisplayedSectorFloor,forgetDisplayedFloors,subscribeDisplayedSectorFloor} from './sector-displayed-floor';

test('habitat points stay bound to the inspected shoreline and lit-lamp floor paintings',()=>{
    const root=new URL('../../public/sector-life/',import.meta.url);
    const hashes={
        'north-docks-work-stop-v1.webp':'c96c0db6ca29ac54a20bb4d1c45ab31fd7c22447672c24b4f526e6c22f09ac1a',
        'north-docks-shipment-spilled-v1.webp':'b083ee969f214c1aca9cd46b04138a4022ba5b241102e0733ad8bb5601ab74e0',
        'north-docks-shipment-delivered-v1.webp':'450008eccbc7e97ab7aca8757368b47c52393221c2317b5f62084ffa25242bdb',
        'moonwell-supported-shrine-v1.webp':'78d64d896a264c9bd36cbe0f2f39aa2e95288229ac1c1e166c0f4f47f92cccac',
        'moonwell-radiant-shrine-v1.webp':'8d54c48a9b472ad6389db495d004a3ff3a4e4185fcea9645271e6784844adc37',
    };
    for(const [file,sha] of Object.entries(hashes))assert.equal(createHash('sha256').update(readFileSync(new URL(file,root))).digest('hex'),sha,'re-review changed painted habitat: '+file);
    assert(HARBOR_GULL_ROUTE.every(tile=>SECTOR_FLOOR_LAYOUTS[sectorArtKey(2)].hydrology!.waterTiles.includes(tile)));
    assert.deepEqual(MOONWELL_MOTH_LAMPS,[{x:208/1024,y:770/1024},{x:314/1024,y:770/1024}]);
});
test('all gull flight and maximum player avoidance remain over actual water; moths stay at the lamp flames',()=>{
    const water=SECTOR_FLOOR_LAYOUTS[sectorArtKey(2)].hydrology!.waterTiles;
    for(let phase=0;phase<180;phase+=.13)for(const index of [0,1]){
        for(const bias of [{x:0,y:0},{x:1,y:-1},{x:-1,y:1}]){
            const p=harborGullPoint(index,phase,bias),tile=Math.floor(p.y*12)*12+Math.floor(p.x*12);assert(water.includes(tile),`${index}:${phase}:${tile}`);
        }
        const p=lampMothPoint(index,phase),lamp=MOONWELL_MOTH_LAMPS[index];
        assert(Math.abs(p.x-lamp.x)<=23/1024);assert(Math.abs(p.y-lamp.y)<=23/1024*.65);
    }
});
test('moths require the actual displayed supported or radiant Moonwell floor at night',()=>{
    for(const suffix of ['supported','radiant'])assert(moonwellLampsLit(23,true,`https://game.invalid/sector-life/moonwell-${suffix}-shrine-v1.webp`));
    const ground='/sector-map/moongrotto/ground.avif';
    assert(moonwellLampsLit(23,true,ground,'moonwell-supported-shrine-v1'));
    assert(moonwellLampsLit(23,true,ground,'moonwell-radiant-shrine-v1'));
    assert.equal(moonwellLampsLit(23,true,ground),false);
    assert.equal(moonwellLampsLit(23,false,ground,'moonwell-radiant-shrine-v1'),false);
    for(const [sector,night,source] of [[23,false,'/sector-life/moonwell-supported-shrine-v1.webp'],[24,true,'/sector-life/moonwell-supported-shrine-v1.webp'],[23,true,'/sector-life/moonwell-dormant-shrine-v1.webp'],[23,true,'/sector-map/s16.webp'],[23,true,undefined]] as const)assert.equal(moonwellLampsLit(sector,night,source),false);
});
test('displayed-floor notifications are change-only and an old renderer cannot clear its replacement',()=>{
    const first={},replacement={};let calls=0;const stop=subscribeDisplayedSectorFloor(23,()=>calls++);
    recordDisplayedSectorFloor(first,23,'dormant');recordDisplayedSectorFloor(first,23,'dormant');assert.equal(calls,1);
    recordDisplayedSectorFloor(replacement,23,'lit');assert.equal(calls,2);forgetDisplayedFloors(first);
    assert.equal(displayedSectorFloor(23),'lit');assert.equal(calls,2);forgetDisplayedFloors(replacement);
    assert.equal(displayedSectorFloor(23),undefined);assert.equal(calls,3);stop();
});
