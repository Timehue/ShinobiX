import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { buildWorldNavigation } from '../../../shared/continuous-world-navigation';
import { worldRoadCrossings } from '../../../shared/world-road-crossings';
import { goatstoneTerraces } from './goatstone-terraces';
import { canalHeart } from './canal-heart';
import { crosswayHills } from './crossway-hills';
import { westfurrowFields } from './westfurrow-fields';
import { CONTINUOUS_WORLD_SPACE as space } from '../../../shared/continuous-world-layout';
import { paintedBorder, visibleBorderArt, type PaintedBorder } from './painted-borders';
import type { DistrictPainting } from './painted-districts';
import { oldArtCheckSkipped } from '../../../shared/world-canvas-masks';

const owner=space.chunks.find(c=>c.sector===14)!, neighbor=space.chunks.find(c=>c.sector===15)!;
const road=space.roads.find(r=>r.a.sector===14 && r.b.sector===15)!;
const plan:PaintedBorder={neighbor:15,neighborOffset:[-40,-12],slices:[
    {source:'west',rect:[-32,-13,24,13],gutter:4},
    {source:'east',rect:[-8,-13,4,13],gutter:4},
]};
const district:DistrictPainting={sector:14,ground:'ground',shadows:'shade',rect:[0,0,12,12],scenery:[],borders:[plan]};

test('the harbour underpass and divider use the road painting on both approaches',()=>{
    const harbour=space.chunks.find(c=>c.sector===8)!, upper=space.chunks.find(c=>c.sector===3)!;
    const route=space.roads.find(r=>r.a.sector===3 && r.b.sector===8)!;
    const crossing=worldRoadCrossings(space.roads).find(c=>c.over==='3-8' && c.under==='2-8')!;
    const approach=canalHeart.borders!.find(b=>b.neighbor===3)!;
    const border=paintedBorder(harbour,upper,route,approach,()=>undefined)!;
    for (const [x,y] of [[crossing.x,crossing.y], [crossing.x+.5,crossing.y+3]]) {
        assert.ok(border.groundBounds.some(([l,t,r,b]) => x>=l && x<r && y>=t && y<b));
    }
    assert.equal(paintedBorder({...harbour,floor:'custom'},upper,route,approach,()=>undefined),undefined);
});

test('adjoining cuts divide the same pixel at fractional zoom and preserve source samples on either side',()=>{
    const clips:number[][]=[],draws:number[][]=[];
    const transform={a:52.25,d:52.25,e:-256,f:0};
    const context={getTransform:()=>transform,save(){},beginPath(){},clip(){},restore(){},
        rect:(...r:number[])=>clips.push(r), drawImage:(_im:HTMLImageElement,...r:number[])=>draws.push(r)} as unknown as CanvasRenderingContext2D;
    const requested:string[]=[];
    const scene=paintedBorder(owner,neighbor,road,plan,source=>{
        requested.push(source);
        return {naturalWidth:(source==='west'?24:4)*60+8,naturalHeight:13*60+8} as HTMLImageElement;
    })!;
    scene.ground(context,101,84,109,90);
    assert.deepEqual(requested,['west','east']);
    const seam=(Math.round(106*transform.a+transform.e)-transform.e)/transform.a;
    assert.equal(clips[0]![0]!+clips[0]![2]!,seam);
    assert.equal(clips[1]![0],seam);
    assert(draws[0]![0]!+draws[0]![2]!>seam && draws[1]![0]!<seam);
    requested.length=0;
    scene.ground(context,-10,-10,0,0);
    assert.deepEqual(requested,[]);
    assert.equal(paintedBorder(owner,{...neighbor,x:neighbor.x+1},road,plan,()=>undefined),undefined);
    assert.equal(paintedBorder(owner,{...neighbor,floor:'custom'},road,plan,()=>undefined),undefined);
});

test('border preloading uses the destination’s coordinates and skips a retired district',()=>{
    assert.deepEqual(visibleBorderArt(14,[-10,-8,-7,-5],[district],15),['west','east']);
    assert.deepEqual(visibleBorderArt(15,[30,4,33,7],[district],15),['west','east']);
    assert.deepEqual(visibleBorderArt(14,[2,2,6,6],[district],15),[]);
    assert.deepEqual(visibleBorderArt(14,[-10,-8,-7,-5],[district],99),[]);
});

test('the approach paintings leave the Crossway hill and Westfurrow fields transparent', async () => {
    for (const district of [crosswayHills, westfurrowFields]) {
        let samples = 0;
        for (const border of district.borders ?? []) {
            for (const slice of border.slices) {
                const [x, y, width, height] = slice.rect;
                const left = Math.max(0, x), right = Math.min(12, x + width);
                const top = Math.max(0, y), bottom = Math.min(12, y + height);
                if (left >= right || top >= bottom) continue;
                const pathname = slice.source.split('?')[0];
                const file = fileURLToPath(new URL('../../public' + pathname, import.meta.url));
                const {data, info} = await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject: true});
                const gutter = slice.gutter ?? 0;
                const sx = (info.width - 2 * gutter) / width, sy = (info.height - 2 * gutter) / height;
                for (let row = top + .25; row < bottom; row += .5) {
                    for (let col = left + .25; col < right; col += .5) {
                        const ix = gutter + Math.floor((col - x) * sx), iy = gutter + Math.floor((row - y) * sy);
                        assert.ok(data[(iy * info.width + ix) * 4 + 3] <= 2, pathname + ' covers ' + col + ',' + row);
                        samples++;
                    }
                }
            }
        }
        assert.ok(samples > 0, 'Expected an approach crossing sector ' + district.sector);
    }
});

test('Goatstone gully paint stays on blocked banks beside the two crossing roads', { skip: oldArtCheckSkipped(40) }, async () => {
    const chunk = space.chunks.find(chunk => chunk.sector === goatstoneTerraces.sector)!;
    const crossing = worldRoadCrossings(space.roads).find(site => site.under === '39-40' && site.over === '40-41')!;
    const approach = goatstoneTerraces.borders!.find(border => border.neighbor === 39)!;
    const banks = approach.slices.find(slice => slice.source.includes('spring-gully'))!;
    const [x, y, width, height] = banks.rect;
    const file = fileURLToPath(new URL('../../public' + banks.source.split('?')[0], import.meta.url));
    const {data, info} = await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject: true});
    const walkable = new Set(buildWorldNavigation(space).nodes.map(n => Math.floor(n.x) + ',' + Math.floor(n.y)));
    let northBank = false, southBank = false;

    for (let row = 0; row < info.height; row++) {
        const wy = chunk.y + y + (row + .5) * height / info.height;
        for (let col = 0; col < info.width; col++) {
            const alpha = data[(row * info.width + col) * 4 + 3];
            if (!alpha) continue;
            const wx = chunk.x + x + (col + .5) * width / info.width;
            const cell = Math.floor(wx) + ',' + Math.floor(wy);
            assert(!walkable.has(cell), 'Paint on walkable cell ' + cell);
            if (alpha > 128 && Math.abs(wx - crossing.x) < 1.7) {
                if (wy > crossing.y - 1.5 && wy < crossing.y - .5) northBank = true;
                if (wy < crossing.y + 1.5 && wy > crossing.y + .5) southBank = true;
            }
        }
    }
    assert(northBank && southBank, 'Both banks reach the bridge');
});
