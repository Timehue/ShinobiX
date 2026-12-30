import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildWorldNavigation } from '../../../shared/continuous-world-navigation';
import { CONTINUOUS_WORLD_SPACE } from '../../../shared/continuous-world-layout';
import { ashenLeafGates } from './ashen-leaf-gates';
import { visibleBorderArt } from './painted-borders';
import { districtPaintings, paintedDistrict } from './painted-districts';
import { sectorFloorLayout } from './sector-floor-layout';
import { oldArtCheckSkipped } from '../../../shared/world-canvas-masks';

test('the village greeting and its founder face the existing public approach', { skip: oldArtCheckSkipped(9) }, () => {
    assert(ashenLeafGates);
    const layout = sectorFloorLayout(9)!;
    const entrance = layout.village!.approach;
    const nav = buildWorldNavigation(CONTINUOUS_WORLD_SPACE);
    const approach = nav.nodes.find(p => p.id === '9:' + entrance)!;
    const chunk = CONTINUOUS_WORLD_SPACE.chunks.find(c => c.sector === 9)!;
    const founders = ashenLeafGates.scenery.filter(s => s.source.includes('founder'));
    assert.equal(founders.length, 1, 'one founder stands at the village entrance');
    const founder = founders[0]!;
    const fx = founder.x + chunk.x, fy = founder.y + chunk.y;
    assert(Math.hypot(fx - approach.x, fy - approach.y) < 3, 'the founder belongs to the approach');
    assert(!nav.nodes.some(p => Math.floor(p.x) === Math.floor(fx) && Math.floor(p.y) === Math.floor(fy)));
    assert.equal(entrance, 102);
    assert(nav.nodes.some(p => p.id === '9:' + layout.sites.rift!.approach));
});

test('the fortified gate opens toward the village interaction and its lamps frame the road', { skip: oldArtCheckSkipped(9) }, () => {
    const district = ashenLeafGates!;
    const layout = sectorFloorLayout(9)!;
    const tile = layout.village!.approach;
    const approachX = tile % 12 + .5, approachY = Math.floor(tile / 12) + .5;
    const gate = district.scenery.find(p => p.source.includes('gate-guard'))!;
    const founder = district.scenery.find(p => p.source.includes('founder'))!;
    assert(gate && gate.posts?.length === 2);
    const [west, east] = gate.posts.map(u => gate.x + (u - gate.anchorX) * gate.width);
    assert(west! < approachX - .5 && east! > approachX + .5);
    assert(approachY > gate.y && approachY - gate.y < 1);
    assert(founder.y > gate.y && founder.x < west!);

    const lanterns = district.scenery.filter(p => p.source.includes('/lantern.'));
    assert.equal(lanterns.length, 4);
    const atGate = lanterns.filter(p => Math.abs(p.y - gate.y) < .5);
    assert.equal(atGate.length, 2);
    assert(atGate.some(p => p.x < approachX) && atGate.some(p => p.x > approachX));
    const atTurn = lanterns.filter(p => !atGate.includes(p));
    assert.equal(atTurn[0]!.x, atTurn[1]!.x);
    const row = Math.floor((atTurn[0]!.y + atTurn[1]!.y) / 2);
    const wallColumn = Math.floor(atTurn[0]!.x);
    assert.equal(layout.mask[row]![wallColumn], 'P', 'the lamps stand at the village wall');
    assert.equal(layout.mask[row]![wallColumn + 1], '=', 'the lit road runs immediately outside the east wall');
});

test('the painted shore and southern rock lip clear the generic conifer rows', () => {
    const chunk = CONTINUOUS_WORLD_SPACE.chunks.find(c => c.sector === 9)!;
    const district = paintedDistrict(chunk, ashenLeafGates!, () => undefined);
    const ownsBank = (x: number, y: number) => district.replacesNativeRim!(chunk.x + x, chunk.y + y);
    assert(ownsBank(-6.5, 8.5), 'the tide shelf west of the public approach');
    assert(ownsBank(5.5, 15.5), 'the rock lip beyond the founder’s clearing');
    assert(!ownsBank(-14.5, 18.5), 'woodland beyond the painted southern slope');
    assert(!ownsBank(39.5, -26.5), 'the gate painting ends before the Heartwood precinct');
});

test('the village warms both painted halves of each real forest road at its handoff', () => {
    assert(ashenLeafGates);
    // the bands as the world draws them (a repainted band keeps its slices, with new art versions)
    const borders = districtPaintings.find(p => p.sector === 9)!.borders!;
    assert.deepEqual(borders.map(b => b.neighbor).sort((a,b) => a - b), [10, 15]);
    for (const [other, x, y] of [[10, 27.5, 112], [15, 52.5, 94]] as const) {
        const joined = borders.find(b => b.neighbor === other)!;
        for (const id of [9, other]) {
            const c = CONTINUOUS_WORLD_SPACE.chunks.find(chunk => chunk.sector === id)!;
            const left = x - c.x, top = y - c.y;
            const sources = visibleBorderArt(id, [left-.25, top-.25, left+.25, top+.25], districtPaintings, 15);
            assert(joined.slices.filter(s => sources.includes(s.source)).length >= 2);
        }
    }
});

test('the village wall, guard post and distinct autumn trees keep their feet off public lanes', { skip: oldArtCheckSkipped(9) }, () => {
    const chunk = CONTINUOUS_WORLD_SPACE.chunks.find(c => c.sector === 9)!;
    const nav = buildWorldNavigation(CONTINUOUS_WORLD_SPACE);
    const openCells = new Set(nav.nodes.map(n => Math.floor(n.x) + ',' + Math.floor(n.y)));
    const open = (x: number, y: number) => openCells.has(Math.floor(chunk.x + x) + ',' + Math.floor(chunk.y + y));
    const pieces = ashenLeafGates.scenery;
    const gallery = pieces.find(p => p.source.includes('guard-gallery'));
    assert(gallery && !open(gallery.x, gallery.y), 'the staffed gallery stands on solid footing');
    const curtains = pieces.filter(p => p.source.includes('stone-palisade'));
    assert(curtains.length >= 2);
    for (const p of curtains) {
        const left = p.x - p.width * p.anchorX;
        const right = left + p.width;
        for (let x = Math.floor(left); x < Math.ceil(right); x++) {
            assert(!open(x + .5, p.y), 'the full length of each stone footing clears playable cells');
        }
    }
    const crowns = pieces.filter(p => p.source.includes('village-maples-and-firs'));
    assert(crowns.length > 0);
    assert.equal(new Set(crowns.map(p => p.crop?.join(','))).size, crowns.length);
    for (const p of crowns) {
        for (const post of p.posts ?? [p.anchorX]) {
            assert(!open(p.x + (post - p.anchorX) * p.width, p.y));
        }
    }
});

test('the village wall turns inside the east road and ends before the west lane', () => {
    const pieces = ashenLeafGates.scenery;
    const walls = pieces.filter(p => p.source.includes('stone-palisade')).sort((a, b) => a.x - b.x);
    assert.equal(walls.length, 2);
    const [west, east] = walls;
    const side = pieces.find(p => p.source.includes('east-return'))!;
    assert(side);
    const innerBankEdge = Math.max(east.x + east.width * (1 - east.anchorX),
        side.x + side.width * (1 - side.anchorX));
    const nav = buildWorldNavigation(CONTINUOUS_WORLD_SPACE);
    const chunk = CONTINUOUS_WORLD_SPACE.chunks.find(c => c.sector === 9)!;
    for (const [north, south] of [[93, 105], [94, 106]]) {
        const tile = nav.byId.get('9:' + north)!;
        assert(tile.neighbors.includes('9:' + south));
        assert(innerBankEdge <= tile.x - chunk.x - .5, 'the whole road stays outside the corner');
    }
    assert.equal(west.height, east.height);
    assert.equal(west.y, east.y);
    assert(west.x - west.width * west.anchorX >= 2, 'the west lane at tile 85 stays outside');
});
