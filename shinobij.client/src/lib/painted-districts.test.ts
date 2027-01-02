import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { CONTINUOUS_WORLD_SPACE } from '../../../shared/continuous-world-layout';
import { buildWorldNavigation } from '../../../shared/continuous-world-navigation';
import { RESOURCE_NODES, resourceNodePosition } from '../../../shared/resource-nodes';
import { authoredDistrictPaintings, districtPaintings, opaqueGroundInset, paintedDistrict } from './painted-districts';
import { sectorFloorImage, sectorFloorLayout } from './sector-floor-layout';
import retiredSectorArt from '../../scripts/retired-sector-art.json';
import { sectorLifePainting } from './sector-life-art';
import { clearSectorRestorations, setSectorRestorations } from './sector-restoration-art';
import { oldArtCheckSkipped } from '../../../shared/world-canvas-masks';

const space = CONTINUOUS_WORLD_SPACE;
/** A repainted cut-out, named by its art version: the occ-NN file numbers change whenever a sector is re-cut. */
const cutOut = (painting: {scenery: readonly {source: string}[]}, art: string) =>
    painting.scenery.find(p => p.source.includes('/occ-') && p.source.endsWith('?v='+art))! as (typeof districtPaintings)[number]['scenery'][number];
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
    test('Sector '+painting.sector+' has solid scenery on blocked ground with a foot-sorted foreground', { skip: oldArtCheckSkipped(painting.sector) }, () => {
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

test('the mill hides the player behind it at tile 79 and leaves the door approach at 104 clear', async () => {
    const painting = districtPaintings.find(p => p.sector===43)!;
    const chunk = space.chunks.find(c => c.sector===43)!;
    // The repainted windmill: its tower and lower sails, sorted on the tower's blocked row.
    const mill = cutOut(painting, '763943c8');
    const file = fileURLToPath(new URL('../../public'+mill.source.split('?')[0],import.meta.url));
    const {data,info} = await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const drawn:string[] = [];
    const scene = paintedDistrict(chunk,painting,url => { drawn.push(url); return {} as HTMLImageElement; });
    const ctx = {drawImage(){}} as CanvasRenderingContext2D;
    for (const [tile,behind] of [[79,true],[104,false]] as const) {
        const x = chunk.x+tile%12+.5, y = chunk.y+Math.floor(tile/12)+.5;
        drawn.length=0;
        scene.objects(ctx,x-.72,y-1.35,x+.72,y+.07,y+.025);
        assert.equal(drawn.includes(mill.source),behind);
    }
    // The actor stands at (7.5, 6.5). The actual shipped alpha must cover the figure's
    // body here; a correctly sorted but empty gap between sails still looks perched.
    for (const y of [6.47,6.38,6.30]) for (const x of [7.42,7.50,7.58]) {
        const u = Math.floor(((x-mill.x)/mill.width+mill.anchorX)*info.width);
        const v = Math.floor(((y-mill.y)/mill.height+mill.anchorY)*info.height);
        assert.ok(data[(v*info.width+u)*4+3]! >= 224, 'uncovered figure at '+x+','+y);
    }
});

test('Watchruin’s quarry control sits clear of the ruined fort and of every cut-out', () => {
    const district = districtPaintings.find(p => p.sector === 44)!;
    const quarry = RESOURCE_NODES.find(n => n.sector === 44 && n.activity === 'mining')!;
    // The 2026-12 repaint drops the separate ore ledge and fallen tower; the ruined
    // hill fort west of the quarry is the nearest upright piece.
    const fort = cutOut(district, '769844f1');
    const position = resourceNodePosition(quarry);
    const markerX = position.left*12/100, markerY = position.top*12/100;
    assert.equal(Math.floor(markerX)+12*Math.floor(markerY),quarry.target);
    // The whole 54px control clears the fort, including the transparent touch margin.
    assert(fort.x+(1-fort.anchorX)*fort.width < markerX-27/52);
    // No cut-out is drawn over any part of the control, so the pickaxe, tap centre and
    // charge badge always sit on the painted ground.
    for (const p of district.scenery) {
        const left = p.x-p.anchorX*p.width, top = p.y-p.anchorY*p.height;
        const clear = left+p.width <= markerX-27/52 || left >= markerX+27/52
            || top+p.height <= markerY-27/52 || top >= markerY+27/52;
        assert(clear, p.source+' covers the quarry control');
    }
});

test('Cinder’s west cliffs keep the walking breach open and redraw independently at actor depth', () => {
    const painting = districtPaintings.find(p => p.sector === 58)!;
    const chunk = space.chunks.find(c => c.sector === painting.sector)!;
    // The repaint replaces the stake atlas with the painted cliffs cut out either side of
    // the western road: everything west of the junction column.
    const bank = painting.scenery.filter(p => p.source.includes('/cinder-foothills/occ-') && p.x < 5).sort((a,b) => a.y-b.y);
    const district = paintedDistrict(chunk, painting, url => ({src:url} as HTMLImageElement));
    const bankSources = new Set(bank.map(p => p.source));
    const draws: string[] = [];
    const ctx = {drawImage(image:HTMLImageElement) {
        if (bankSources.has(image.src)) draws.push(image.src);
    }} as CanvasRenderingContext2D;
    assert(bank.length > 2);
    assert(bank.some(p => p.y < 5) && bank.some(p => p.y > 6), 'the breach has a cliff on both sides');
    assert.equal(bankSources.size, bank.length, 'each cliff is its own independently drawn cut-out');
    // The breach itself is walkable, west of the junction, along row five.
    for (const x of [.5,1.5,2.5,3.5,4.5]) assert(paths.has(cell(chunk.x+x,chunk.y+5.5)), 'row five is open at '+x);
    for (const p of bank) {
        const top = p.y - p.anchorY*p.height;
        assert(top+p.height <= 5 || top >= 5.5, p.source+' covers the open road at row five');
    }
    for (const foot of [2.5,5.5,7.5]) {
        draws.length = 0;
        district.objects(ctx,chunk.x-4,chunk.y-4,chunk.x+16,chunk.y+16,chunk.y+foot);
        assert.deepEqual(draws, bank.filter(p => p.y >= foot).map(p => p.source));
    }
});

test('Cinder’s eastern knoll is painted into the ground without duplicate grave sprites', async () => {
    const painting = districtPaintings.find(p => p.sector === 58)!;
    assert.match(painting.ground, /\/cinder-foothills\/battle-ground\.avif/);
    assert.equal(painting.scenery.filter(p => p.source.includes('/graves.webp')).length, 0);
    const file = fileURLToPath(new URL('../../public' + painting.ground.split('?')[0], import.meta.url));
    const {data, info} = await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const [left, top, width, height] = painting.rect;
    // Check the former grave footprints in world coordinates, independent of resolution.
    for (let y = 8; y < 11; y++) for (let x = 11; x < 13; x++) {
        const colors = new Set<number>();
        for (let row = 0; row < 8; row++) for (let column = 0; column < 8; column++) {
            const px = Math.floor((x + (column + .5) / 8 - left) * info.width / width);
            const py = Math.floor((y + (row + .5) / 8 - top) * info.height / height);
            const offset = (py * info.width + px) * info.channels;
            assert.equal(data[offset + 3], 255, `Transparent knoll at ${x},${y}`);
            colors.add(data.readUIntBE(offset, 3));
        }
        assert(colors.size > 1, `Blank knoll at ${x},${y}`);
    }
});

test('Cinder’s outer cliffs follow the broken northwest spur and the southwest shelf', { skip: oldArtCheckSkipped(58) }, async () => {
    const painting = districtPaintings.find(p => p.sector === 58)!;
    const chunk = space.chunks.find(c => c.sector === 58)!;
    // The repaint cuts the outer bank from the painted cliffs: every sector-58 cut-out.
    const turns = painting.scenery.filter(p => p.source.includes('/cinder-foothills/occ-'));
    assert(turns.some(p => p.x < 2.5 && p.y < 4), 'the northwest spur');
    assert(turns.some(p => p.x < 3 && p.y > 8), 'the southwest shelf');
    // Unlike the old low earthwork, these are tall painted rocks a player walks behind, and
    // the coarse walk mask runs under some of them. Pin exactly which lane centres they
    // reach, so a new cut-out that spreads over another playable lane still fails here.
    // 3-5,1-2 and 7,8 are under the two grassy knoll cut-outs; 6-10,9 under the east fence and
    // the burning rubble; 10-11,0 under the northeast crag. The road itself (4-5,5 and 5,6) is NOT
    // on this list: nothing may be cut out over the junction.
    const known = new Set(['0,1','0,2','0,3','1,0','1,1','1,2','1,4','1,5','10,0','10,9','11,0','3,1','3,5','4,1','4,2','4,6',
        '5,1','5,2','6,9','7,8','8,9','9,0']);
    const covered = new Set<string>();
    for (const p of turns) {
        const file = fileURLToPath(new URL('../../public'+p.source.split('?')[0],import.meta.url));
        const {data,info} = await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true});
        const [left,top,w,h] = p.crop ?? [0,0,info.width,info.height];
        for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
            if (data[4*((top+y)*info.width+left+x)+3]! < 128) continue;
            const wx=p.x+((x+.5)/w-p.anchorX)*p.width, wy=p.y+((y+.5)/h-p.anchorY)*p.height;
            if (!paths.has(cell(chunk.x+wx,chunk.y+wy))) continue;
            const distance = Math.hypot(wx-Math.floor(wx)-.5,wy-Math.floor(wy)-.5);
            if (distance >= .30) continue;
            assert(known.has(cell(wx,wy)), 'The bank covers a playable lane at '+cell(wx,wy));
            covered.add(cell(wx,wy));
        }
    }
    assert.deepEqual([...covered].sort(), [...known].sort(), 'a lane no longer covered comes off the pinned list');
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

test('the Moonstone torii spans the walkable stair between the two Eclipse Kitsune', { skip: oldArtCheckSkipped(21) }, () => {
    const site = districtPaintings.find(p => p.sector === 21)!;
    const chunk = space.chunks.find(c => c.sector === site.sector)!;
    // The repainted torii and the two Eclipse Kitsune on their plinths.
    const gate = cutOut(site, '78a98ed9');
    const foxes = ['cb6c9e7d','7a3d06d9'].map(art => cutOut(site, art)).sort((a,b) => a.x-b.x);
    // The gate walk starts at tile 40 and finishes at tile 28.
    for (const y of [3.5,2.5]) assert(paths.has(cell(chunk.x+4.5,chunk.y+y)));
    assert(paths.has(cell(chunk.x+gate.x,chunk.y+gate.y)),'the walker fits between the jambs');
    assert(gate.y>2.525 && gate.y<3,'the lintel enters the foreground when the actor reaches tile 28');
    const feet = gate.posts!.map(u => gate.x+(u-gate.anchorX)*gate.width);
    assert(feet[0]! < 4 && feet.at(-1)! > 5,'both uprights must clear the whole stair cell');
    for (const x of feet) assert(!paths.has(cell(chunk.x+x,chunk.y+gate.y)), 'each upright stands off the stair');
    // In the repaint the foxes guard the foot of the stair, one either side, in front of the gate.
    assert(foxes[0]!.x < 4 && foxes[1]!.x > 5 && foxes.every(fox => fox.y > gate.y));
    // Only the torii is drawn over the treads: nothing else hides a climber on the way up.
    for (const p of site.scenery.filter(p => p !== gate)) {
        const l = p.x-p.anchorX*p.width, t = p.y-p.anchorY*p.height;
        assert(l+p.width <= 4 || l >= 5 || t+p.height <= 2 || t >= 4, p.source+' covers the stair');
    }
    assert(paths.has(cell(chunk.x+6.5,chunk.y+3.5)),'the existing stronghold counter remains reachable');
});

test('Moonstone’s Stronghold has a watch post on its footprint facing the approach', () => {
    const painting = districtPaintings.find(p => p.sector === 21)!;
    const site = sectorFloorLayout(21)!.sites.stronghold!;
    // In the repaint the Stronghold is the tiled hall and the summit shrine
    // is the crystal dais at the head of the stair.
    const post = cutOut(painting, 'f2bf55d2');
    const shrine = cutOut(painting, '1e93d869');
    const [left,top,span] = site.footprint;
    assert(post.x >= left && post.x < left+span && post.y >= top && post.y < top+span);
    assert(Math.abs(post.x - (site.approach % 12 + .5)) < .45);
    assert(Math.floor(site.approach / 12)+.5-post.y < .7, 'the door meets the approach from the south');
    assert(shrine.x < left && shrine.y < post.y, 'the summit shrine has a separate landing');
});

test('Moonstone’s longer west approach keeps the native pines on its outer bend', () => {
    const painting = districtPaintings.find(p => p.sector === 21)!;
    const chunk = space.chunks.find(c => c.sector === 21)!;
    const site = paintedDistrict(chunk,painting,() => undefined);
    // These four jittered roots occur on the actual outside ridge of the western bend.
    const pines = [[-6.15,2.18],[-6.35,3.33],[-6.31,4.53],[-6.22,6.34]] as const;
    assert(pines.every(([x,y]) => site.contains(chunk.x+x,chunk.y+y)));
    // The repaint plants no young cedar on the bend (no cut-out claims rim clearance
    // there), so the pine that used to give way to it now stays with the others.
    assert(!painting.scenery.some(p => p.rimClearance && p.x < 0), 'no repainted tree takes the bend');
    assert.deepEqual(pines.map(([x,y]) => site.replacesNativeRim!(chunk.x+x,chunk.y+y)),
        [false,false,false,false], 'every native pine on the bend is kept');
    // The clearance itself still works: the authored young cedar replaces only the pine it grows into.
    const authored = paintedDistrict(chunk,authoredDistrictPaintings.find(p => p.sector === 21)!,() => undefined);
    assert.deepEqual(pines.map(([x,y]) => authored.replacesNativeRim!(chunk.x+x,chunk.y+y)),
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
