import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { compactAnchors, compactFeatures, compactFloor, compactPatrolLane, COMPACT_LAYOUT } from './compact-case.js';
import { COMPACT_CLANS, COMPACT_HIDEOUTS } from './compact-hideouts.js';

// Saved hideout runs store raw grid positions (run.pos, freight cells,
// patrol steps). The maps are not stored anywhere: they are re-derived from
// the shared Hollow Gate floor generator and furniture planner on every
// request. So a change to elementalDungeonFloor or
// planUndergroundFloorFeatures that looks harmless for Hollow Gate would
// silently move walls, anchors and furniture under every saved Compact run.
//
// This fixture is the frozen layout v1 of all three hideouts. If this test
// fails after a Hollow Gate change, do NOT regenerate the fixture: keep the
// Compact on its old geometry (freeze the old floor as data, or pin the old
// generator path), or bump COMPACT_LAYOUT with a migration for saved runs.
// Regenerate only for a deliberate layout version change:
//   COMPACT_LAYOUT_PIN_UPDATE=1 node --import tsx --test shared/compact-hideout-layout.test.ts
const FIXTURE = fileURLToPath(new URL('./compact-hideout-layout.v1.json', import.meta.url));

function snapshot() {
    return Object.fromEntries(COMPACT_CLANS.map(clan => {
        const floor = compactFloor(clan);
        // One character per tile keeps the fixture readable and small:
        // '#' wall, '.' floor, 'D' sanctum door, room ids listed per row.
        const rows = Array.from({ length: floor.height }, (_, y) => floor.tiles.slice(y * floor.width, (y + 1) * floor.width)
            .map((tile, x) => floor.sanctumDoors.includes(y * floor.width + x) ? 'D' : tile.kind === 'wall' ? '#' : '.').join(''));
        const rooms = Array.from({ length: floor.height }, (_, y) => floor.tiles.slice(y * floor.width, (y + 1) * floor.width)
            .map(tile => tile.roomId == null ? '-' : String(tile.roomId)).join(','));
        const terrain = [...new Set(floor.tiles.map(tile => tile.terrain))].sort();
        return [clan, {
            width: floor.width, height: floor.height, spawn: floor.spawn, sanctumDoors: floor.sanctumDoors,
            rooms: floor.rooms, anchors: compactAnchors(clan), patrol: compactPatrolLane(COMPACT_HIDEOUTS[clan].seed, clan),
            features: compactFeatures(clan).map(f => ({ roomId: f.roomId, role: f.role, cells: f.cells })),
            terrain, terrainMap: floor.tiles.map(tile => terrain.indexOf(tile.terrain).toString(36)).join(''),
            map: rows, roomMap: rooms,
        }];
    }));
}

test(`Compact hideout layout v${COMPACT_LAYOUT} is frozen against shared generator changes`, () => {
    const live = JSON.parse(JSON.stringify({ layout: COMPACT_LAYOUT, hideouts: snapshot() }));
    if (process.env.COMPACT_LAYOUT_PIN_UPDATE === '1') writeFileSync(FIXTURE, JSON.stringify(live, null, 1) + '\n');
    const pinned = JSON.parse(readFileSync(FIXTURE, 'utf8'));
    assert.equal(live.layout, pinned.layout, 'COMPACT_LAYOUT changed: saved runs need a migration before the fixture moves.');
    for (const clan of COMPACT_CLANS) {
        assert.deepEqual(live.hideouts[clan], pinned.hideouts[clan],
            `The ${clan} hideout moved. Saved Compact runs store grid positions, so this would shift players `
            + 'into walls or furniture. See the comment at the top of this file before changing the fixture.');
    }
});
