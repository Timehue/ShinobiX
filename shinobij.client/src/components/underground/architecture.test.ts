import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateSeededHollowGateBoard } from '../../../../shared/hollow-gate-seeded-floor';
import { hollowGateSecretSealed } from '../../../../shared/hollow-gate-secrets';
import { undergroundRooms } from '../../lib/underground-sector-camera';
import { computeHollowGateVisible } from '../../lib/hollow-gate-visibility';
import { riftBreachSites } from '../../lib/rift-breach-layout';
import { elementalDungeonFloor, elementalFloorTiles } from '../../../../shared/elemental-dungeon-floor';
import { catacombsBoard } from '../../../../shared/catacombs';
import { buildStrongholdTiles, STRONGHOLD_DIMS } from '../../../../shared/sector-stronghold';
import { arrangeParty, trailMembers } from './party-formation';
import { ground, mapCamera, followCamera, frameEncounter, placeNames, exploredCenter, project } from './projection';
import { directions, buildArchitecture, doorLight, type ScenePlan } from './architecture';

const board = (floor: number, seed: string) => generateSeededHollowGateBoard(floor, floor === 5,
    { width: 31, height: 21 }, seed, false, true, 'auto');

test('the water plane matches the clickable grid and height projects straight up', () => {
    const [a, b, c, d] = ground;
    for (let y = 0; y < 21; y++) for (let x = 0; x < 31; x++) {
        const feet = project(x + .5, y + .5), top = project(x + .5, y + .5, 1);
        assert.ok(Math.abs(feet.x - (a * (x + .5) + c * (y + .5))) < 1e-10);
        assert.ok(Math.abs(feet.y - (b * (x + .5) + d * (y + .5))) < 1e-10);
        assert.equal(top.x, feet.x);
        assert.ok(top.y < feet.y - .5);
    }
});

test('every room corner and passage keeps the player visible in both views', () => {
    for (const vp of [{ w: 286, h: 300 }, { w: 356, h: 489 }, { w: 740, h: 270 }, { w: 1406, h: 630 }]) {
        for (const wide of [false, true]) for (const width of [1, 5, 7, 15]) {
            const room = width === 1 ? undefined : { x: 10, y: 8, width, height: 5 };
            for (let x = 10; x < 10 + width; x++) for (let y = 8; y < 13; y++) {
                const pan = followCamera(vp, x, y, room, wide);
                const center = project(x + .5, y + .5);
                const screenX = center.x * pan.tile + pan.x, screenY = center.y * pan.tile + pan.y;
                assert.ok(screenX > pan.tile && screenX < vp.w - pan.tile);
                assert.ok(screenY > 2 * pan.tile && screenY < vp.h - pan.tile);
                if (!wide) assert.ok(pan.tile >= 44);
            }
        }
    }
});

test('a relic route stays at one scale between halls, stairs and the ward', () => {
    for (const viewport of [{ w: 390, h: 490 }, { w: 874, h: 595 }, { w: 1406, h: 630 }]) {
        for (const discovery of [true, 'shrine', 'monastery', 'vault', 'temple'] as const) {
            const floor = elementalDungeonFloor('camera-corners', 2, true, 2, discovery);
            const tiles = elementalFloorTiles(floor, true);
            const rooms = undergroundRooms(tiles, floor.width);
            for (const wide of [false, true]) {
                const cameras = tiles.map((tile, i) => tile.kind === 'wall' ? null : followCamera(viewport,
                    i % floor.width, Math.floor(i / floor.width), tile.roomId == null ? undefined : rooms.get(tile.roomId),
                    wide, wide ? { x: 7, y: 10 } : undefined, undefined, true));
                for (const [index, a] of cameras.entries()) {
                    if (!a) continue;
                    for (const j of [index + 1, index + floor.width]) {
                        const b = cameras[j];
                        if (!b || j === index + 1 && j % floor.width === 0) continue;
                        assert.equal(a.tile, b.tile, 'room entry must not resize the board mid-stride');
                        // The board may follow a step, with a little extra room
                        // to centre the new chamber as its doorway comes in.
                        assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < a.tile * 1.7 + 2, 'abrupt pan at ' + index);
                    }
                }
            }
        }
    }
});

test('nearby guardians stay in frame with the player even at the end of a long hall', () => {
    const room = { x: 10, y: 8, width: 15, height: 5 };
    for (const vp of [{ w: 286, h: 386 }, { w: 320, h: 260 }, { w: 356, h: 489 }, { w: 740, h: 270 },
        { w: 760, h: 440 }, { w: 1406, h: 630 }]) {
        for (const bx of [10, 24]) for (const by of [8, 12]) {
            const boss = 31 * by + bx;
            for (const [x, y] of [[bx, by], [bx === 10 ? 11 : 23, by], [bx, by === 8 ? 9 : 11]]) {
                const base = followCamera(vp, x, y, room, false);
                assert.equal(frameEncounter(base, x, y, 31, -1), base);
                assert.equal(frameEncounter(base, x, y, 31, 17 + 31 * 10), base);
                const cam = frameEncounter(base, x, y, 31, boss);
                if (vp.w >= 760) assert.equal(cam, base);
                for (const p of [project(x + .5, y + .5), project(bx + .5, by + .5)]) {
                    const px = cam.x + cam.tile * p.x, py = cam.y + cam.tile * p.y;
                    assert.ok(px > .7 * cam.tile && px < vp.w - .7 * cam.tile);
                    assert.ok(py > 1.72 * cam.tile && py < vp.h - cam.tile * .95);
                }
            }
        }
    }
});

test('two adjacent wanderers at the left edge can share the frame without stacking names', () => {
    const tile = 31 * 8 + 9;
    const entries = [{ tile, name: 'Shrine Keeper' }, { tile: tile + 31, name: 'Wandering Medic' }];
    for (const size of [30, 32, 39]) {
        const p = project(9.5, 8.5);
        const camera = { x: 37 - p.x * size, y: 234 - p.y * size, tile: size, w: 356, h: 489 };
        const labels = placeNames(camera, 31, tile - 4 * 31, -1, entries);
        const keeper = labels.get(tile)!, medic = labels.get(tile + 31)!;
        assert.ok(!keeper.below && medic.below);
        assert.ok(keeper.shift + 37 >= 49);
        assert.ok(medic.shift + 37 - size / 2 >= 55);
    }
});

test('companions keep their own calls clear of the Wayfarer when everyone meets at the entrance', () => {
    for (const [w, h] of [[292, 323], [346, 488], [376, 489], [700, 350], [1280, 670]] as const) {
        const camera = followCamera({ w, h }, 2, 3, { x: 1, y: 1, width: 5, height: 5 }, false);
        const residents = [{ tile: 38, name: 'Relic Wayfarer' }];
        const party = arrangeParty([
            { tile: 23, name: 'Reed of the Marsh', subtitle: 'Needs help', partyKey: 'reed' },
            { tile: 23, name: 'Far Shore', subtitle: 'Regroup', partyKey: 'shore' },
        ], 23, 7, -1, residents);
        assert.deepEqual(party.map(m => m.flank), ['left', 'right']);
        const plates = placeNames(camera, 7, 23, -1, [...residents, ...party]);
        assert.equal(plates.size, 3);
        const badges = [38, 'reed', 'shore'].map(id => plates.get(id)!.bounds);
        for (const [i, a] of badges.entries()) {
            assert.ok(a.x >= a.halfWidth && a.x <= w - a.halfWidth && a.y >= a.halfHeight && a.y <= h - a.halfHeight);
            for (const b of badges.slice(i + 1)) {
                assert.ok(Math.abs(a.x - b.x) >= a.halfWidth + b.halfWidth ||
                    Math.abs(a.y - b.y) >= a.halfHeight + b.halfHeight, w + 'px entrance');
            }
        }
    }
});

test('off-floor partners and covered walls do not reposition nearby players', () => {
    const members = [
        { name: 'Rain', self: true, trail: { tile: 23, floor: 1 } },
        { name: 'Snow', self: false, trail: { tile: 23, floor: 1 } },
        { name: 'Cloud', self: false, trail: { tile: 23, floor: 2 } },
    ].map(m => ({ ...m, ready: false, away: false }));
    const party = { members, code: '0123456789ab', activity: 'hollow' as const, round: 0, expires: 100 };
    const tiles = Array.from({ length: 49 }, () => ({ kind: 'empty' }));
    const seats = () => trailMembers(party, tiles, 23, 7, -1, [{ tile: 22 }]);
    assert.deepEqual(seats().map(s => [s.partyKey, s.flank]), [['Snow', 'right']]);
    tiles[23]!.kind = 'wall';
    assert.deepEqual(seats(), []);
});

test('a patrol and two sluices leave the player clear of the Floodgate labels', () => {
    const sites = [24, 37].map(tile => ({ tile, name: 'Floodgate', site: true }));
    const entries = [{ tile: 25, name: 'Cavern Bandit' }, { tile: 17 }, ...sites];
    for (const [w, h] of [[320, 353], [354, 356], [410, 480], [680, 620], [1440, 720]] as const) {
        const room = { x: 1, y: 1, width: 5, height: 5 };
        const camera = followCamera({ w, h }, 2, 3, room, false);
        const labels = placeNames(camera, 7, 23, -1, entries, false,
            [{ x: w - 96, y: h - 30, halfWidth: 96, halfHeight: 29 }]);
        const size = camera.tile;
        for (const { tile } of sites) {
            const label = labels.get(tile)!;
            const offset = project(tile % 7 - 2, Math.floor(tile / 7) - 3);
            const x = offset.x * size + label.shift;
            const y = offset.y * size + (label.below ? .1 * size + 10 : -.782 * size - 10);
            assert.ok(y >= 10 || y <= -size - 10 || Math.abs(x) > size * .25 + 29, w + 'px, sluice ' + tile);
        }
    }
});

test('the overview centres only explored floor and follows the player at the edges', () => {
    const tiles = Array.from({ length: 31 * 21 }, () => ({ kind: 'empty', terrain: 'room_floor' }));
    tiles[30].terrain = 'wall';
    const from = 17 * 31 + 7, to = from + 12;
    const center = exploredCenter(tiles, 31, new Set([from, to, 30]));
    assert.ok(center);
    const mid = project(13.5, 17.5);
    assert.ok(Math.hypot(center.x - mid.x, center.y - mid.y) < 1e-10);
    assert.equal(exploredCenter(tiles, 31, new Set([30])), undefined);
    const vp = { w: 1406, h: 630 };
    const a = followCamera(vp, 7, 17, undefined, true, center);
    const b = followCamera(vp, 19, 17, undefined, true, center);
    assert.deepEqual(a, b);
    assert.ok(Math.abs(mid.x * a.tile + a.x - vp.w / 2) <= 1);
    for (const [x, y] of [[0, 0], [30, 20]]) {
        const pan = followCamera({ w: 320, h: 380 }, x, y, undefined, true, center);
        const p = project(x + .5, y + .5);
        const u = p.x * pan.tile + pan.x, v = p.y * pan.tile + pan.y;
        assert.ok(u > pan.tile && u < 320 - pan.tile);
        assert.ok(v > 2 * pan.tile && v < 380 - pan.tile);
    }
});

test('a known bridge clears its north and west sight lines without exposing the next landing', () => {
    const tiles = Array.from({ length: 49 }, () => ({ kind: 'wall', terrain: 'wall' }));
    // Look northwest from the threshold (3,3) onto the plank (2,2).
    tiles[24] = { kind: 'empty', terrain: 'room_floor' };
    tiles[16] = { kind: 'empty', terrain: 'corridor_floor' };
    tiles[9] = { kind: 'empty', terrain: 'door' };
    const layout = (...explored: number[]) => buildArchitecture({ tiles, width: 7, rooms: new Map(),
        visible: new Set([24]), known: new Set([24, ...explored]), floor: 1 });
    assert.ok(layout().edges.every(e => e.role === 'stone'));
    const partial = layout(16);
    assert.deepEqual(partial.edges.filter(e => e.role === 'parapet').map(e => e.side), [0, 3]);
    assert.deepEqual(partial.edges.filter(e => e.role === 'stone').map(e => e.side), [1, 2]);
    assert.deepEqual(partial.fog, [{ x: 2.5, y: 2, side: 0, lit: false }]);
    assert.equal(partial.floors.length, 2);
    assert.equal(layout(16, 9).fog.length, 0);
    tiles[16].terrain = 'room_floor';
    assert.ok(layout(16).edges.every(e => e.role !== 'parapet'));
});

test('a gate light can touch a known corridor only one pace away and never changes sight', () => {
    const tiles = Array.from({ length: 12 }, () => ({ kind: 'empty', terrain: 'corridor_floor' }));
    tiles[4].terrain = 'door';
    tiles[8].terrain = 'room_floor';
    const visible = new Set([4]);
    const known = new Set([3, 4, 5, 6, 8]);
    assert.deepEqual(doorLight(tiles, 4, known, visible), new Set([4, 5]));
    assert.deepEqual(visible, new Set([4]));
    assert.deepEqual(doorLight(tiles, 4, visible, visible), visible);
});

test('the three-quarter view only builds known rooms, and door peeks do not reveal the room beyond', () => {
    const run = board(1, 'paid-eye-combat');
    const { tiles, width, floor } = run;
    const rooms = undergroundRooms(tiles, width);
    for (const [i, tile] of tiles.entries()) {
        if (tile.terrain === 'wall') continue;
        const visible = computeHollowGateVisible({ ...run, playerX: i % width, playerY: Math.floor(i / width) });
        const layout = buildArchitecture({ tiles, rooms, width, floor, known: visible, visible });
        assert.deepEqual([...layout.chambers], tile.roomId == null ? [] : [tile.roomId]);
        assert.ok(layout.floors.every(t => visible.has(t.y * width + t.x)));
        if (tile.roomId == null) assert.equal(layout.seals.length, 0);
    }
});

test('the kit fits sealed floors without inventing exits, including after secrets open', () => {
    const trials = process.env.PRISON_STRESS === '1' ? 10_000 : 100;
    let hidden = 0;
    for (let i = 0; i < trials; i++) {
        const floor = i % 5 + 1, seed = 'prison-' + i;
        const { width, tiles } = board(floor, seed);
        const masked = tiles.map(t => hollowGateSecretSealed(t) ? { ...t, terrain: 'wall' as const } : t);
        const maps = [tiles];
        if (tiles.some(hollowGateSecretSealed)) { maps.push(masked); hidden++; }
        for (const cells of maps) {
            checkSurface(cells, width, floor, seed);
        }
    }
    assert.ok(hidden > 0);
});

function checkSurface(tiles: ScenePlan['tiles'], width: number, floor: number, context: string, breaches?: ScenePlan['breaches']) {
    const rooms = undergroundRooms(tiles, width);
    const known = new Set(tiles.keys());
    const layout = buildArchitecture({ tiles, rooms, width, floor, known, visible: known, breaches });
    assert.equal(layout.chambers.size, rooms.size, context);
    assert.equal(layout.floors.length, tiles.filter(t => t.terrain !== 'wall' && t.kind !== 'wall').length, context);
    assert.equal(layout.fog.length, 0, context);
    const gates: number[] = [];
    for (const edge of layout.edges) {
        const [dx, dy] = directions[edge.side]!;
        const from = (edge.y - dy / 2 - .5) * width + edge.x - dx / 2 - .5;
        const x = from % width + dx;
        const outside = x < 0 || x >= width ? -1 : from + dx + width * dy;
        if (edge.role === 'gate') gates.push(from);
        else {
            assert.ok(!tiles[outside] || tiles[outside].terrain === 'wall' || tiles[outside].kind === 'wall', context);
            if (edge.role === 'breach') assert.ok(breaches?.some(b => b.cells.includes(outside)), context);
        }
    }
    assert.deepEqual(gates, tiles.flatMap((t, j) => t.terrain === 'door' ? [j] : []), context);
    return layout;
}

test('every elemental pattern fits before and after opening the Sanctum and hidden chambers', () => {
    for (let pattern = 0; pattern < 24; pattern++) {
        for (const discovery of [false, true, 'shrine', 'monastery', 'vault', 'temple'] as const) {
            const floor = elementalDungeonFloor('arch-test', 2, !!discovery, pattern, discovery);
            for (const unlocked of [false, true]) {
                const tiles = elementalFloorTiles(floor, unlocked);
                const surface = checkSurface(tiles, floor.width, 1, [pattern, discovery, unlocked].join('/'));
                assert.equal(surface.chambers.size, discovery ? 6 : 5);
                assert.equal(surface.seals.length, surface.chambers.size + 2);
            }
        }
    }
});

test('every stronghold has twelve chambers and its real passages in peace and at war', () => {
    for (const sector of [12, 99]) for (let i = 0; i < 32; i++) {
        const tiles = buildStrongholdTiles(sector, i ? 'garrison-' + i : undefined);
        const surface = checkSurface(tiles, STRONGHOLD_DIMS.width, 1, String(sector) + '/' + i);
        assert.equal(surface.chambers.size, 12);
        assert.equal(surface.edges.filter(e => e.role === 'gate').length, i && sector === 12 ? 26 : 30);
    }
});

test('the stronghold overview includes the far corners and the full height of the rear wall', () => {
    const { width, height } = STRONGHOLD_DIMS;
    for (const vp of [{ w: 286, h: 320 }, { w: 630, h: 260 }, { w: 1400, h: 660 }]) {
        const pan = mapCamera(vp, width, height);
        for (const x of [0, width]) for (const y of [0, height]) for (const z of [0, 1.48]) {
            const p = project(x, y, z);
            assert.ok(p.x * pan.tile + pan.x >= 0 && p.x * pan.tile + pan.x <= vp.w);
            assert.ok(p.y * pan.tile + pan.y >= 0 && p.y * pan.tile + pan.y <= vp.h);
        }
    }
});

test('every Catacombs floor and every deeper Hollow Gate floor follows its generated doors', () => {
    for (let floor = 1; floor <= 20; floor++) for (let i = 0; i < 12; i++) {
        const seed = 'undercroft-' + i;
        const run = floor <= 5 ? catacombsBoard(seed, floor)
            : generateSeededHollowGateBoard(floor, floor % 5 === 0, { width: 31, height: 21 }, seed, false, true, 'auto');
        checkSurface(run.tiles, run.width, floor, floor + '/' + i);
    }
});

test('a Rift cuts discovered solid stone, never the door or a partial wall seen in fog', () => {
    let cuts = 0;
    for (let i = 0; i < 60; i++) {
        const run = board(i % 3 + 1, 'breach-' + i);
        const { tiles, width, playerX, playerY } = run;
        const sites = riftBreachSites(tiles, width, tiles[playerY * width + playerX]!.roomId);
        const layout = checkSurface(tiles, width, 1, String(i), sites);
        for (const site of sites) {
            const known = new Set(tiles.keys());
            known.delete(site.cells[0]!);
            const partial = buildArchitecture({ tiles, rooms: undergroundRooms(tiles, width), known, visible: known,
                width, floor: 1, breaches: [site] });
            assert.equal(partial.edges.some(edge => edge.role === 'breach'), false);
        }
        if (sites.length) assert.ok(layout.edges.some(e => e.role === 'breach'));
        cuts += sites.length;
    }
    assert.ok(cuts >= 60);
});

test('the stronghold overview fits the known rooms while the rest of the floor remains hidden', () => {
    const { width, height } = STRONGHOLD_DIMS;
    const tiles = buildStrongholdTiles(12);
    const vp = { w: 360, h: 490 };
    const entry = exploredCenter(tiles, width, new Set(tiles.flatMap((t, i) => t.roomId === 0 ? [i] : [])))!;
    const map = mapCamera(vp, width, height, entry);
    assert.ok(map.tile > 30);
    assert.ok(Math.abs(map.x + entry.x * map.tile - vp.w / 2) < 1);
    const all = exploredCenter(tiles, width, new Set(tiles.keys()))!;
    const full = mapCamera(vp, width, height, all);
    assert.ok(full.tile < map.tile);
    for (const [i, tile] of tiles.entries()) {
        if (tile.kind === 'wall') continue;
        const p = project(i % width + .5, Math.floor(i / width) + .5, 1.6);
        assert.ok(p.x * full.tile + full.x >= 8 && p.x * full.tile + full.x <= vp.w - 8);
        assert.ok(p.y * full.tile + full.y >= 54 && p.y * full.tile + full.y <= vp.h - 54);
    }
});
