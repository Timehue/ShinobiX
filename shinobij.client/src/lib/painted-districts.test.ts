import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { CONTINUOUS_WORLD_SPACE } from '../../../shared/continuous-world-layout';
import { buildWorldNavigation } from '../../../shared/continuous-world-navigation';
import { RESOURCE_NODES, resourceNodePosition } from '../../../shared/resource-nodes';
import { districtPaintings, opaqueGroundInset, paintedDistrict } from './painted-districts';
import { sectorFloorImage, sectorFloorLayout } from './sector-floor-layout';
import retiredSectorArt from '../../scripts/retired-sector-art.json';
import { sectorLifePainting } from './sector-life-art';
import { clearSectorRestorations, setSectorRestorations } from './sector-restoration-art';

const space = CONTINUOUS_WORLD_SPACE;
test('art trimmed from delivery leaves the atlas boards and default and fallback life paintings available', () => {
    const retired = new Set(retiredSectorArt);
    for (const {sector} of space.chunks) {
        for (const url of [sectorFloorImage(sector), sectorLifePainting(sector), sectorLifePainting(sector, true)]) {
            if (url) assert.ok(!retired.has(url.slice(1).split('?')[0]!), `Sector ${sector} uses ${url}`);
        }
    }
});
const { nodes } = buildWorldNavigation(space);
const cell = (x: number,y: number) => [Math.floor(x),Math.floor(y)].join(',');
const paths = new Set(nodes.map(n => cell(n.x,n.y)));
const exits = new Set(space.roads.flatMap(r => [r.points[0]!,r.points.at(-1)!]).map(p => cell(p.x,p.y)));
test('ground that skips its underpainting is fully opaque through the texture sampling margin', async () => {
    for (const painting of districtPaintings) {
        const inset = opaqueGroundInset(painting);
        if (inset === undefined) continue;
        const file = fileURLToPath(new URL('../../public' + painting.ground.split('?')[0], import.meta.url));
        const {data, info} = await sharp(file).ensureAlpha().extractChannel('alpha').raw().toBuffer({resolveWithObject:true});
        const marginX = Math.floor(inset * info.width / painting.rect[2]) - 1;
        const marginY = Math.floor(inset * info.height / painting.rect[3]) - 1;
        assert(marginX >= 0 && marginY >= 0 && marginX * 2 < info.width && marginY * 2 < info.height);
        for (let y = marginY; y < info.height - marginY; y++) {
            const row = data.subarray(y * info.width + marginX, (y + 1) * info.width - marginX);
            assert(row.every(alpha => alpha === 255), `Sector ${painting.sector} has a transparent pixel on row ${y}`);
        }
    }
});
for (const painting of districtPaintings) {
    test('Sector '+painting.sector+' has solid scenery on blocked ground with a foot-sorted foreground', () => {
        const chunk = space.chunks.find(c => c.sector === painting.sector)!;
        const images: string[] = [];
        const district = paintedDistrict(chunk,painting,source => {
            images.push(source);
            return {} as HTMLImageElement;
        });
        for (const piece of painting.scenery) {
            const y = chunk.y + piece.y;
            for (const u of piece.posts ?? [piece.anchorX]) {
                const x = chunk.x + piece.x + (u-piece.anchorX)*piece.width;
                assert(!paths.has(cell(x,y)),piece.source+' blocks a walkable cell at '+cell(x,y));
                assert(!exits.has(cell(x,y)),piece.source+' stands on a road exit');
            }
        }
        const recorder = {drawImage(){}} as CanvasRenderingContext2D;
        district.ground(recorder, -900, -900, -899, -899);
        district.objects(recorder, -900, -900, -899, -899);
        assert.equal(images.length,0,'a remote district requests no art');
        // The player passes behind scenery only once its foot is nearer the camera.
        for (const depth of new Set(painting.scenery.map(piece => piece.y))) {
            images.length=0;
            district.objects(recorder,chunk.x-10,chunk.y-10,chunk.x+22,chunk.y+22,chunk.y+depth+.025);
            const expected=painting.scenery.filter(p=>p.y>depth+.025).sort((a,b)=>a.y-b.y);
            assert.deepEqual(images,expected.map(p=>p.source));
        }
    });
}

test('a canopy that extends into a neighbouring painting also covers a player behind it there', () => {
    const chunk = space.chunks.find(c => c.sector === 12)!;
    const forest = districtPaintings.find(p => p.sector === 12)!;
    const crown = {...forest.scenery[0]!, x: .5, y: 3, width: 4, height: 4, anchorX: .5, anchorY: 1};
    const draws: string[] = [];
    const scene = paintedDistrict(chunk, {...forest, rect: [0,0,12,12], scenery: [crown]}, source => {
        draws.push(source);
        return {} as HTMLImageElement;
    });
    const ctx = {drawImage(){}} as CanvasRenderingContext2D;
    const x = chunk.x - 1, y = chunk.y + 2;
    assert.equal(scene.contains(x,y), false);
    scene.objects(ctx,x-.2,y-.6,x+.2,y+.05);
    scene.objects(ctx,x-.2,y-.6,x+.2,y+.05,y+.025);
    assert.deepEqual(draws,[crown.source,crown.source]);
    draws.length=0;
    scene.objects(ctx,x-.2,y+.6,x+.2,y+1.4,y+1.4);
    assert.deepEqual(draws,[]);
});

test('the mill hides the north-road player at tile 68 and leaves the door approach at 104 clear', async () => {
    const painting = districtPaintings.find(p => p.sector===43)!;
    const chunk = space.chunks.find(c => c.sector===43)!;
    const mill = painting.scenery.find(piece => piece.source.includes('/grain-windmill.'))!;
    const file = fileURLToPath(new URL('../../public'+mill.source.split('?')[0],import.meta.url));
    const {data,info} = await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const drawn:string[] = [];
    const scene = paintedDistrict(chunk,painting,url => { drawn.push(url); return {} as HTMLImageElement; });
    const ctx = {drawImage(){}} as CanvasRenderingContext2D;
    const x = chunk.x+8.5;
    for (const [tile,behind] of [[68,true],[104,false]] as const) {
        const y = chunk.y+Math.floor(tile/12)+.5;
        drawn.length=0;
        scene.objects(ctx,x-.72,y-1.35,x+.72,y+.07,y+.025);
        assert.equal(drawn.includes(mill.source),behind);
    }
    // The actor stands at (8.5, 5.5). The actual shipped alpha must cover the
    // figure here; a correctly sorted but empty gap between sails still looks perched.
    for (const y of [5.47,5.12,4.80]) for (const x of [8.42,8.50,8.58]) {
        const u = Math.floor(((x-mill.x)/mill.width+mill.anchorX)*info.width);
        const v = Math.floor(((y-mill.y)/mill.height+mill.anchorY)*info.height);
        assert.ok(data[(v*info.width+u)*4+3]! >= 224, 'uncovered figure at '+x+','+y);
    }
});

test('Watchruin’s quarry control sits on painted ore clear of the fallen timbers', async () => {
    const district = districtPaintings.find(p => p.sector === 44)!;
    const quarry = RESOURCE_NODES.find(n => n.sector === 44 && n.activity === 'mining')!;
    const tower = district.scenery.find(p => p.source.includes('fallen-tower'))!;
    const ledge = district.scenery.find(p => p.source.includes('rootbound-ledge'))!;
    const position = resourceNodePosition(quarry);
    const markerX = position.left*12/100, markerY = position.top*12/100;
    assert.equal(Math.floor(ledge.x)+12*Math.floor(ledge.y),quarry.target);
    // The whole 54px control clears the tower, including the transparent touch margin.
    assert(tower.x+(1-tower.anchorX)*tower.width < markerX-27/52);
    const path = fileURLToPath(new URL('../../public'+ledge.source.split('?')[0],import.meta.url));
    const {data,info} = await sharp(path).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const u = ledge.anchorX+(markerX-ledge.x)/ledge.width;
    for (const offsetPx of [-4,0,13]) {
        const v = ledge.anchorY+(markerY+offsetPx/52-ledge.y)/ledge.height;
        const offset = 4*(Math.floor(v*info.height)*info.width+Math.floor(u*info.width))+3;
        assert(data[offset]! >= 128,'the pickaxe, tap center and charge badge must land on mineral strata');
    }
});

test('Cinder stakes keep the walking breach open and redraw independently at actor depth', () => {
    const painting = districtPaintings.find(p => p.sector === 58)!;
    const chunk = space.chunks.find(c => c.sector === painting.sector)!;
    const stakes = painting.scenery.filter(p => p.source.includes('/breached-earthworks.webp')).sort((a,b) => a.y-b.y);
    const source = stakes[0]!.source;
    const district = paintedDistrict(chunk, painting, url => ({src:url} as HTMLImageElement));
    const draws: number[][] = [];
    const ctx = {drawImage(image:HTMLImageElement, ...args:number[]) {
        if (image.src === source) draws.push(args.slice(0,4));
    }} as CanvasRenderingContext2D;
    assert(stakes.length > 2);
    assert(stakes.some(p => p.groundShadow) && stakes.some(p => !p.groundShadow),
        'The bank keeps its continuous ground shadow while the uprights cast individual shadows');
    for (const p of stakes) {
        const top = p.y - p.anchorY*p.height;
        assert(top+p.height <= 5 || top >= 6, 'The burnt bank covers the open road at row five');
    }
    for (const foot of [2.5,5.5,7.5]) {
        draws.length = 0;
        district.objects(ctx,chunk.x-4,chunk.y-4,chunk.x+16,chunk.y+16,chunk.y+foot);
        assert.deepEqual(draws, stakes.filter(p => p.y >= foot).map(p => p.crop));
    }
});

test('Cinder’s six separate burial stones and torn pole all stand on the eastern knoll', () => {
    const painting = districtPaintings.find(p => p.sector === 58)!;
    const graves = painting.scenery.filter(p => p.source.includes('/graves.webp'));
    const stones = graves.filter(p => p.height < 1);
    assert.equal(stones.length,6);
    assert.equal(graves.length-stones.length,1);
    assert.equal(new Set(graves.map(p => p.crop?.join(','))).size,7);
    assert(graves.every(p => p.x >= 11 && p.x < 13 && p.y >= 8 && p.y < 11));
});

test('Cinder’s outer bank follows the broken northwest spur and the closed southern shelf', async () => {
    const painting = districtPaintings.find(p => p.sector === 58)!;
    const chunk = space.chunks.find(c => c.sector === 58)!;
    const turns = painting.scenery.filter(p => p.source.includes('/earthwork-returns.webp'));
    assert(turns.some(p => p.x < 0 && p.y < 1));
    assert(turns.some(p => p.x > 3 && p.y > 11));
    const file = fileURLToPath(new URL('../../public'+turns[0]!.source.split('?')[0],import.meta.url));
    const {data,info} = await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    for (const p of turns) {
        const [left,top,w,h] = p.crop!;
        for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
            if (data[4*((top+y)*info.width+left+x)+3]! < 128) continue;
            const wx=p.x+((x+.5)/w-p.anchorX)*p.width, wy=p.y+((y+.5)/h-p.anchorY)*p.height;
            if (!paths.has(cell(chunk.x+wx,chunk.y+wy))) continue;
            const distance = Math.hypot(wx-Math.floor(wx)-.5,wy-Math.floor(wy)-.5);
            assert(distance >= .30, 'The bank covers a playable lane at '+cell(wx,wy));
        }
    }
});

test('the western Cinder approach extends the ground without moving the battlefield shadows', () => {
    const painting = districtPaintings.find(p => p.sector === 58)!;
    const chunk = space.chunks.find(c => c.sector === painting.sector)!;
    const draws: number[][] = [];
    const ctx = {drawImage(_image:HTMLImageElement, ...rect:number[]) { draws.push(rect); }} as CanvasRenderingContext2D;
    const district = paintedDistrict(chunk,painting,() => ({} as HTMLImageElement));
    district.ground(ctx,chunk.x,chunk.y,chunk.x+12,chunk.y+12);
    assert.deepEqual(draws,[[chunk.x-6.5,chunk.y-4,22.5,20],[chunk.x-4,chunk.y-4,20,20]]);
});

test('Moonstone gates span the walkable stair under the two Eclipse Kitsune', () => {
    const site = districtPaintings.find(p => p.sector === 21)!;
    const chunk = space.chunks.find(c => c.sector === site.sector)!;
    const gates = site.scenery.filter(p => p.source.includes('small-torii'));
    const foxes = site.scenery.filter(p => p.source.includes('/kitsune-')).sort((a,b) => a.x-b.x);
    assert.equal(gates.length,3);
    assert.equal(new Set(gates.map(p => p.crop?.join(','))).size,gates.length);
    assert.equal(foxes.length,2);
    // The gate walk starts at tile 40 and finishes at tile 28.
    for (const y of [3.5,2.5]) assert(paths.has(cell(chunk.x+4.5,chunk.y+y)));
    for (const gate of gates) {
        assert(paths.has(cell(chunk.x+gate.x,chunk.y+gate.y)),'the walker fits between each pair of jambs');
        assert(gate.y>2.525 && gate.y<3,'each lintel enters the foreground when the actor reaches tile 28');
        const feet = gate.posts!.map(u => gate.x+(u-gate.anchorX)*gate.width);
        assert(feet[0]! < 4 && feet[1]! > 5,'both uprights must clear the whole stair cell');
        assert(foxes[0]!.x<gate.x && gate.x<foxes[1]!.x && foxes.every(fox => fox.y<gate.y));
    }
    assert(paths.has(cell(chunk.x+6.5,chunk.y+3.5)),'the existing stronghold counter remains reachable');
});

test('Moonstone’s Stronghold has a watch post on its footprint facing the approach', () => {
    const painting = districtPaintings.find(p => p.sector === 21)!;
    const site = sectorFloorLayout(21)!.sites.stronghold!;
    const post = painting.scenery.find(p => p.source.includes('/watch-post.webp'))!;
    const shrine = painting.scenery.find(p => p.source.includes('/hokora.webp'))!;
    const [left,top,span] = site.footprint;
    assert(post.x >= left && post.x < left+span && post.y >= top && post.y < top+span);
    assert(Math.abs(post.x - (site.approach % 12 + .5)) < .45);
    assert(Math.floor(site.approach / 12)+.5-post.y < .7, 'the door meets the approach from the south');
    assert(shrine.x < left && shrine.y < post.y, 'the summit shrine has a separate landing');
});

test('Moonstone’s longer west approach keeps the native pines beside its young cedars', () => {
    const painting = districtPaintings.find(p => p.sector === 21)!;
    const chunk = space.chunks.find(c => c.sector === 21)!;
    const site = paintedDistrict(chunk,painting,() => undefined);
    // These four jittered roots occur on the actual outside ridge of the western bend.
    const pines = [[-6.15,2.18],[-6.35,3.33],[-6.31,4.53],[-6.22,6.34]] as const;
    assert(pines.every(([x,y]) => site.contains(chunk.x+x,chunk.y+y)));
    assert.deepEqual(pines.map(([x,y]) => site.replacesNativeRim!(chunk.x+x,chunk.y+y)),
        [false,false,true,false], 'only the pine growing into the west cedar pair is replaced');
    assert(site.replacesNativeRim!(chunk.x+4.5,chunk.y+2.5),'the shrine keeps its authored scenery');
    for(const other of districtPaintings.filter(p => p.sector !== 21)) {
        const otherChunk = space.chunks.find(c => c.sector === other.sector)!;
        const otherDistrict = paintedDistrict(otherChunk,other,() => undefined);
        assert.equal(typeof otherDistrict.replacesNativeRim, other.nativeRimRect || other.distantCanopyRect ? 'function' : 'undefined');
    }
});

test('Gorgewatch uses the current repair state at the same footprint and keeps a decoded tower visible', () => {
    const painting=districtPaintings.find(p=>p.sector===38)!;
    const tower=painting.scenery.find(p=>p.restoration?.id==='gorgewatch')!;
    const chunk=space.chunks.find(c=>c.sector===38)!;
    const drawn:string[]=[];
    const decoded=new Set([tower.source,tower.restoration!.restored]);
    const district=paintedDistrict(chunk,painting,src=>decoded.has(src)?{src} as HTMLImageElement:undefined);
    const ctx={drawImage(image:HTMLImageElement){drawn.push(image.src);}} as CanvasRenderingContext2D;
    const draw=()=>district.objects(ctx,chunk.x+8,chunk.y+2,chunk.x+9,chunk.y+4);
    try {
        setSectorRestorations(38,[]); draw();
        setSectorRestorations(38,[{id:'gorgewatch',intactUntil:Date.now()+3*86400000}]); draw();
        setSectorRestorations(38,[{id:'gorgewatch',intactUntil:Date.now()+3600000}]); draw();
        decoded.add(tower.restoration!.weathered); draw();
        setSectorRestorations(38,[]); draw();
        assert.deepEqual(drawn,[tower.source,tower.restoration!.restored,tower.restoration!.restored,tower.restoration!.weathered,tower.source]);
    } finally {clearSectorRestorations(38);}
});
