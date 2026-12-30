import test from 'node:test';
import assert from 'node:assert/strict';
import { SECTOR_EXITS, SECTOR_POINTS, SECTOR_ROAD_PAIRS, NON_WALKABLE_SECTORS, WALK_IN_DEPTH, arrivalStandTile, arrivalTileFromOrigin, sectorExitById, sectorExits, travelArrivalTile } from '../shared/sector-links.js';
import { WILD_SECTOR_IDS } from '../shared/sector-geo.js';
import { isWalkableTile, nearestWalkableTile, walkPath } from '../shared/sector-walk-mask.js';
import { lifeStandingTiles } from '../shared/sector-life-standing.js';

test('sector roads cover the whole standard world with reciprocal bounded exits', () => {
    // 82 pre-reorg roads remapped + the approved Upper Terraces ↔ Canal Heart
    // link + the 12 expansion roads, minus the two roads into Sunscar, plus
    // Cinderhold's 12 (2026-11-08).
    assert.equal(SECTOR_ROAD_PAIRS.length, 105);
    assert.equal(SECTOR_EXITS.length, SECTOR_ROAD_PAIRS.length * 2);

    for (const sector of WILD_SECTOR_IDS) {
        const exits = sectorExits(sector);
        if (NON_WALKABLE_SECTORS.includes(sector)) {
            assert.equal(exits.length, 0, `non-walkable sector ${sector} has no roads`);
            continue;
        }
        assert.ok(exits.length >= 2 && exits.length <= 5, `sector ${sector} has ${exits.length} exits`);
        assert.equal(new Set(exits.map((exit) => exit.tile)).size, exits.length, `sector ${sector} exit tiles are unique`);
        for (const exit of exits) {
            assert.ok(exit.tile >= 0 && exit.tile < 144);
            assert.ok(exit.destinationTile >= 0 && exit.destinationTile < 144);
            const reverse = sectorExitById(exit.destinationSector, exit.destinationExitId);
            assert.ok(reverse, `missing reverse for ${exit.id}`);
            assert.equal(reverse!.destinationSector, sector);
            assert.equal(reverse!.destinationExitId, exit.id);
        }
    }

    assert.equal(sectorExits(99).length, 0);

    // Crossing a seam must not slide the player sideways. A lane is the
    // cross-axis coordinate of a boundary tile — the COLUMN on a north/south
    // exit, the ROW on an east/west one — and both ends of a road are assigned
    // the same lane, so the lane you leave on is the lane you arrive on. This
    // regressed once: lanes were handed out per (sector, edge), so a south
    // crossing left column 5 and arrived at column 4.
    for (const exit of SECTOR_EXITS) {
        const vertical = exit.direction === 'north' || exit.direction === 'south';
        const leaveLane = vertical ? exit.tile % 12 : Math.floor(exit.tile / 12);
        const arriveLane = vertical ? exit.destinationTile % 12 : Math.floor(exit.destinationTile / 12);
        assert.equal(arriveLane, leaveLane, `${exit.id} drifts lane ${leaveLane} -> ${arriveLane}`);
    }

    // ⚖ THE RULE: leave by one edge, arrive on the OPPOSITE edge of the next
    // sector. Exit right and you appear on the LEFT of the sector you enter;
    // exit north and you appear on its SOUTH side. That opposition is the whole
    // reason a crossing reads as travelling a direction, so it is pinned here
    // rather than left to the geometry happening to work out.
    const OPPOSITE_EDGE = {
        north: (t: number) => ({ axis: 'row', got: Math.floor(t / 12), want: 11 - WALK_IN_DEPTH }),
        south: (t: number) => ({ axis: 'row', got: Math.floor(t / 12), want: WALK_IN_DEPTH }),
        east: (t: number) => ({ axis: 'col', got: t % 12, want: WALK_IN_DEPTH }),
        west: (t: number) => ({ axis: 'col', got: t % 12, want: 11 - WALK_IN_DEPTH }),
    } as const;
    for (const exit of SECTOR_EXITS) {
        const { axis, got, want } = OPPOSITE_EDGE[exit.direction](exit.destinationTile);
        assert.equal(got, want, `${exit.id} leaves ${exit.direction} but lands at ${axis} ${got}, not ${want}`);
    }

    // Corner lanes would alias two directions onto one tile (north lane 0 and
    // west lane 0 are both tile 0), which is why LANE_PREFERENCE omits 0 and 11.
    for (const exit of SECTOR_EXITS) {
        const lane = exit.direction === 'north' || exit.direction === 'south'
            ? exit.tile % 12
            : Math.floor(exit.tile / 12);
        assert.ok(lane >= 1 && lane <= 10, `${exit.id} sits on corner lane ${lane}`);
    }

    const reached = new Set<number>([1]);
    const queue = [1];
    while (queue.length) {
        const sector = queue.shift()!;
        for (const exit of sectorExits(sector)) {
            if (reached.has(exit.destinationSector)) continue;
            reached.add(exit.destinationSector);
            queue.push(exit.destinationSector);
        }
    }
    assert.equal(reached.size, WILD_SECTOR_IDS.length - 1, 'every walkable sector is connected by roads');
    assert.equal(reached.has(54), false, 'Sunscar is a festival entrance, not a walkable sector');
});


test('a roadless arrival still comes in from the side you travelled from', () => {
    // The rule the owner set: you enter a sector on the edge CLOSEST to where
    // you came from. Road crossings already did this; a map jump used to drop
    // you on the centre tile, which read as a teleport into the middle of
    // nowhere. Every arrival now agrees.
    const GRID = 12;
    const colOf = (tile: number) => tile % GRID;
    const rowOf = (tile: number) => Math.floor(tile / GRID);
    const pointOf = (id: number) => SECTOR_POINTS.find((p) => p.id === id)!;

    let checked = 0;
    for (const from of SECTOR_POINTS) {
        for (const to of SECTOR_POINTS) {
            if (from.id === to.id) continue;
            const tile = arrivalTileFromOrigin(from.id, to.id);
            assert.ok(tile !== null, `${from.id} → ${to.id} must resolve an arrival`);
            assert.ok(Number.isInteger(tile) && tile! >= 0 && tile! < GRID * GRID,
                `${from.id} → ${to.id} arrival ${tile} is on the board`);

            const col = colOf(tile!);
            const row = rowOf(tile!);
            // WALK_IN_DEPTH in from the seam, never ON it and never at a corner.
            assert.ok(col >= WALK_IN_DEPTH && col <= GRID - 1 - WALK_IN_DEPTH
                && row >= WALK_IN_DEPTH && row <= GRID - 1 - WALK_IN_DEPTH,
                `${from.id} → ${to.id} arrival must sit inside the seam, got r${row} c${col}`);

            // The arrival must lie on the half of the board that FACES the
            // origin: travelling east lands you in the western columns, and so
            // on. This is the property the ruling is actually about.
            const dx = pointOf(from.id).x - pointOf(to.id).x;
            const dy = pointOf(from.id).y - pointOf(to.id).y;
            const centre = (GRID - 1) / 2;
            if (Math.abs(dx) >= Math.abs(dy)) {
                if (dx > 0) assert.ok(col > centre, `origin lies east of ${to.id}, arrive on its east edge`);
                if (dx < 0) assert.ok(col < centre, `origin lies west of ${to.id}, arrive on its west edge`);
            } else {
                if (dy > 0) assert.ok(row > centre, `origin lies south of ${to.id}, arrive on its south edge`);
                if (dy < 0) assert.ok(row < centre, `origin lies north of ${to.id}, arrive on its north edge`);
            }
            checked++;
        }
    }
    assert.ok(checked > 4_000, `expected every ordered sector pair, checked ${checked}`);
    assert.equal(arrivalTileFromOrigin(5, 5), null, 'no direction to honour from yourself');
    assert.equal(arrivalTileFromOrigin(-1, 5), null, 'an unknown origin falls back to the caller');
});


test('travelArrivalTile is the ONE definition both trees arrive by', () => {
    // The client draws the traveller here and the server seals the same value
    // into the travel lease, which is what every OTHER player in the destination
    // sector sees. They call this function rather than hand-copying a
    // precedence, so the two cannot drift into placing one player on two tiles.
    let roadArrivals = 0;
    for (const point of SECTOR_POINTS) {
        for (const exit of sectorExits(point.id)) {
            // A road between the two: arrive at that road's mouth, exactly as if
            // the player had walked through the gate.
            assert.equal(travelArrivalTile(point.id, exit.destinationSector), arrivalStandTile(exit.destinationSector, exit.destinationTile),
                `${point.id} → ${exit.destinationSector} must arrive at the road mouth`);
            roadArrivals++;
        }
    }
    assert.ok(roadArrivals > 100, `expected the whole road network, saw ${roadArrivals}`);

    // No road: fall through to the geometric edge, never to null while both
    // sectors are real places.
    let geometric = 0;
    for (const from of SECTOR_POINTS) {
        const linked = new Set(sectorExits(from.id).map((exit) => exit.destinationSector));
        for (const to of SECTOR_POINTS) {
            if (from.id === to.id || linked.has(to.id)) continue;
            const geometricTile = arrivalTileFromOrigin(from.id, to.id);
            assert.equal(travelArrivalTile(from.id, to.id, false), arrivalStandTile(to.id, geometricTile!, false), 'rollback preserves the geographic arrival');
            assert.equal(travelArrivalTile(from.id, to.id), arrivalStandTile(to.id, geometricTile!));
            assert.ok(travelArrivalTile(from.id, to.id) !== null);
            geometric++;
        }
    }
    assert.ok(geometric > 3_000, `expected the roadless majority, saw ${geometric}`);

    // Leaving a village (sector 0 is not a map point) names no tile, and the
    // caller keeps its centre-tile fallback.
    assert.equal(travelArrivalTile(0, 12, false), null);
    assert.equal(travelArrivalTile(0, 12), arrivalStandTile(12, 78));
    // Each gate has its own forecourt and resident posts. Leaving town must
    // land one walkable step from the occupied counter in every village.
    for (const sector of [1, 9, 17, 26, 67]) {
        const arrival = travelArrivalTile(0, sector);
        assert.ok(arrival !== null && !lifeStandingTiles(sector).includes(arrival));
        // Moonshadow's counter tile 102 and its neighbours 101/103 sit under the painted
        // gatehouse, so the first clear ground is one step further, at 113.
        assert.equal(walkPath(sector, 102, arrival)?.length, sector === 17 ? 3 : 2, `leave village ${sector} beside its gate`);
    }
});

test('a trip from inside your own village arrives from that village\'s side', () => {
    // Stepping out into your own outskirts still lands at the gate.
    for (const home of [1, 9, 17, 26]) assert.equal(travelArrivalTile(0, home, true, home), travelArrivalTile(0, home));
    // Anywhere else, including a rival's outskirts, is the same arrival as a
    // trip that began in your outskirts: an edge, never the gate or the centre.
    const edgeDepth = (tile: number) => Math.min(tile % 12, 11 - tile % 12, Math.floor(tile / 12), 11 - Math.floor(tile / 12));
    for (const home of [1, 9, 17, 26]) {
        for (const to of SECTOR_POINTS) {
            if (to.id === home || NON_WALKABLE_SECTORS.includes(to.id)) continue;
            const tile = travelArrivalTile(0, to.id, true, home);
            assert.equal(tile, travelArrivalTile(home, to.id), `${home} → ${to.id}`);
            assert.ok(tile !== null && edgeDepth(tile) <= 2, `${home} → ${to.id} lands near an edge, got ${tile}`);
        }
    }
});

test('no arrival puts the player inside a resident NPC', () => {
    // Leaving a village used to land on the centre tile, the default camp of most
    // sectors' resident (about half the day), and road crews post at road mouths.
    const edge = (tile: number) => [tile % 12, Math.floor(tile / 12)].some((n) => n === 0 || n === 11);
    const check = (sector: number, raw: number, tile: number | null, label: string) => {
        assert.ok(tile !== null, label);
        assert.ok(!lifeStandingTiles(sector).includes(tile), `${label}: lands on resident tile ${tile}`);
        assert.ok(isWalkableTile(sector, tile), `${label}: lands on blocked ground`);
        const from = nearestWalkableTile(sector, raw);
        if (tile !== from) {
            assert.ok(!edge(tile), `${label}: moved onto the board edge (${tile})`);
            // One step off a resident, or up to two to reach ground the world painting does not cover.
            assert.ok([2, 3].includes(walkPath(sector, from, tile)?.length ?? 0), `${label}: moved more than two steps`);
        }
    };
    for (const sector of WILD_SECTOR_IDS) {
        if (NON_WALKABLE_SECTORS.includes(sector)) continue;
        for (const exit of sectorExits(sector)) check(exit.destinationSector, exit.destinationTile, travelArrivalTile(sector, exit.destinationSector), `${sector} → ${exit.destinationSector}`);
        check(sector, 78, arrivalStandTile(sector, 78), `centre of ${sector}`);
    }
    // Pinned: the Midlands gate road and the village fallback both used to stack.
    assert.equal(travelArrivalTile(47, 46), 50, 'Gate Watch Jiro holds 46\'s west mouth, and 49/61/62 are under the painting');
    assert.equal(travelArrivalTile(0, 37), 77, 'Field Hand Aki camps on 37\'s centre');
});
