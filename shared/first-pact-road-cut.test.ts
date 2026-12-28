import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FRONTIER, FRONTIER_AREAS, FRONTIER_ENCOUNTERS, FRONTIER_REQUESTS, RECUT_ROADS, frontierPlan } from './first-pact-frontier.js';
import { JOURNEY_ENCOUNTERS, JOURNEY_ROADS, journeyEncounter, journeyMayFight, newJourney, type JourneyProgress } from './first-pact-journey.js';
import { entersWalkingExit, journeyArea, journeyAreas, journeyDistance, journeyEncounterTiles, journeyLedge, journeyStepAllowed, journeyWalkMask,
    siteAvailable, visibleJourneySite, waitingJourneyEncounter, walkingExitTile, type JourneyArea, type JourneySite, type Tile } from './first-pact-journey-world.js';
import { grassPatch, meadowSlot, tallGrass } from './first-pact-meadows.js';
import { journeyPath, localWalkBarrier } from './first-pact-path.js';

/** Who has to be met on the way to the shrine town, in order, and who can be walked round. */
const TRAINERS: Record<string, { must: string[]; may: string[] }> = {
    'floodbell-road': { must: ['linnet', 'stop-2', 'maud', 'rafe'], may: ['bastin', 'spur-0', 'spur-1'] },
    'lanternwood-road': { must: ['wilm', 'stop-2', 'corby', 'tace'], may: ['junia', 'spur-0', 'spur-1'] },
    'reedglass-road': { must: ['hale', 'stop-2', 'dunstan', 'merle'], may: ['sorra', 'spur-0', 'spur-1'] },
    'embervault-road': { must: ['kip', 'stop-2', 'stig', 'alda', 'bartle'], may: ['rowena', 'spur-0', 'spur-1'] },
    'saltwake-road': { must: ['moll', 'stop-2', 'petra', 'swain', 'idony'], may: ['jarrow', 'spur-0', 'spur-1'] },
    'skyweir-road': { must: ['osric', 'signe', 'stop-2', 'runa', 'ketil'], may: ['tilda', 'spur-0', 'spur-1'] },
};
const PARTY = ['loan:rare-24'];
const roads = RECUT_ROADS.map(id => journeyArea(id)!);
const districtOf = (area: JourneyArea) => JOURNEY_ROADS[area.district].id;
const site = (area: JourneyArea, id: string) => area.sites.find(s => s.id === id)!;
const ends = (area: JourneyArea) => FRONTIER_AREAS.get(area.id)!.road!.ends.map(id => site(area, id).tile);
const cell = (area: JourneyArea, [x, y]: Tile) => y * area.width + x;
const around = ([x, y]: Tile): Tile[] => [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];
const start = (patch: Partial<JourneyProgress> = {}): JourneyProgress => ({ ...newJourney(), scene: null, party: PARTY, ...patch });
const earlierSeals = (area: JourneyArea) => JOURNEY_ROADS.slice(0, area.district).map(road => road.id + '-keeper');
const lane = (area: JourneyArea, id: string) => journeyEncounterTiles(area, start({ cleared: earlierSeals(area), scenes: [districtOf(area) + '-entry'] }), site(area, id));
/** Shortest walk over the road with some tiles closed. */
function cross(area: JourneyArea, from: Tile, to: Tile, closed: (tile: Tile) => boolean = () => false) {
    const mask = journeyWalkMask(area, false).slice();
    mask.forEach((open, i) => { if (open && closed([i % area.width, Math.floor(i / area.width)])) mask[i] = 0; });
    return journeyPath(area, mask, from, to);
}
const inside = (tiles: readonly Tile[]) => (tile: Tile) => tiles.some(t => journeyDistance(t, tile) === 0);

test('all six main roads use a recut map that stays the same after the shrine opens', () => {
    assert.deepEqual([...RECUT_ROADS].sort(), JOURNEY_ROADS.map(road => road.id + '-road').sort());
    for (const area of roads) {
        assert.deepEqual(journeyWalkMask(area, true), journeyWalkMask(area, false), area.id);
        assert.ok(area.width <= 84 && area.height <= 84, area.id);
    }
});

test('the short way crosses tall grass, and a longer way round stays out of it', () => {
    for (const area of roads) {
        const [near, far] = ends(area), out = cross(area, near, far);
        const dry = cross(area, near, far, ([x, y]) => tallGrass(area.id, x, y));
        assert.ok(out.some(([x, y]) => tallGrass(area.id, x, y)), area.id);
        assert.ok(dry.length > out.length, area.id + ' ' + dry.length + ' against ' + out.length);
        assert.ok(cross(area, far, near).length < out.length, area.id + ' is shorter on the way home');
    }
});

test('the required trainers cannot be skipped, and the others can all be avoided on one walk', () => {
    for (const area of roads) {
        const [near, far] = ends(area), { must, may } = TRAINERS[area.id];
        const watchers = area.sites.filter(s => s.watch && s.encounter && s.id !== 'fen-road').map(s => s.id);
        assert.deepEqual(watchers.filter(id => !must.includes(id) && !may.includes(id)), [], area.id);
        for (const id of must) assert.equal(cross(area, near, far, inside(lane(area, id))).length, 0, area.id + ' lets a traveler past ' + id);
        for (const id of may) assert.ok(cross(area, near, far, inside(lane(area, id))).length, area.id + ' ' + id);
        assert.ok(cross(area, near, far, inside(may.flatMap(id => lane(area, id)))).length, area.id);
        // Fen steps onto two roads for his bout, and never across the only way.
        if (!site(area, 'fen-road')) continue;
        const due = start({ cleared: [...earlierSeals(area), districtOf(area) + '-handler'] }), fen = journeyEncounterTiles(area, due, site(area, 'fen-road'));
        assert.ok(fen.length, area.id);
        assert.ok(cross(area, near, far, inside(fen)).length, area.id + ' Fen');
    }
});

test('each road has at least two one-way drops, and none is a trap or lies on the way out', () => {
    for (const area of roads) {
        const [near, far] = ends(area), out = cross(area, near, far), seen = new Set<number>();
        let drops = 0;
        for (const first of area.oneWay!.keys()) {
            if (seen.has(first)) continue;
            const group = new Set<number>(), queue = [first];
            for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
                if (group.has(next) || !area.oneWay!.has(next)) continue;
                group.add(next); seen.add(next);
                queue.push(next + 1, next - 1, next + area.width, next - area.width);
            }
            drops++;
            const x = first % area.width, y = Math.floor(first / area.width), [dx, dy] = journeyLedge(area, [x, y])!;
            const top: Tile = [x - dx, y - dy], foot: Tile = [x + dx, y + dy], name = area.id + ' drop at ' + [x, y];
            assert.ok(journeyStepAllowed(area, top, [x, y]) && !journeyStepAllowed(area, foot, [x, y]), name);
            assert.ok(cross(area, foot, top).length, name + ' has no way back up');
            assert.ok(cross(area, top, foot, tile => group.has(cell(area, tile))).length > 2, name + ' saves no steps');
            assert.ok(!out.some(tile => group.has(cell(area, tile))), name + ' is on the way out');
        }
        assert.ok(drops >= 2, area.id);
    }
});

test('every door on a road opens on foot and is where its other side lets the traveler out', () => {
    for (const area of roads) {
        const mask = journeyWalkMask(area, false);
        for (const door of area.sites.filter(s => s.kind === 'door')) {
            const [x, y] = door.tile;
            assert.equal(mask[cell(area, door.tile)], 1, area.id + ' ' + door.id);
            // The way a field art opens is asked for, and lands on this same road.
            if (door.obstacle) {
                assert.equal(door.target!.area, area.id);
                assert.equal(mask[cell(area, [door.target!.x, door.target!.y])], 1);
                continue;
            }
            const back = journeyArea(door.target!.area)!.sites.find(s => s.target?.area === area.id)!;
            assert.deepEqual([back.target!.x, back.target!.y], [x, y], area.id + ' ' + door.id);
            if (!walkingExitTile(area, door)) continue;
            assert.ok(around(door.tile).some(from => from[0] >= 0 && from[1] >= 0 && from[0] < area.width && from[1] < area.height
                && mask[cell(area, from)] && entersWalkingExit(area, door, from, door.tile)), area.id + ' ' + door.id);
        }
    }
});

test('a road has lanes and clearings, never an open field, and each feeding ground has room to roam', () => {
    for (const area of roads) {
        const mask = journeyWalkMask(area, false);
        for (let y = 0; y + 8 <= area.height; y++) for (let x = 0; x + 11 <= area.width; x++) {
            const open = Array.from({ length: 8 }, (_, row) => mask.subarray(cell(area, [x, y + row]), cell(area, [x + 11, y + row]))).every(row => row.every(Boolean));
            assert.ok(!open, area.id + ' is wide open at ' + [x, y]);
        }
        for (const slot of [0, 2, 4]) {
            const ground = meadowSlot(area.id, slot)!;
            assert.equal(mask[cell(area, ground.home)], 1, area.id + ' ' + slot);
            if (ground.terrain === 'water') assert.equal(frontierPlan(area.id)!.rows[ground.center[1]][ground.center[0]], '~', area.id + ' ' + slot);
            else assert.ok(grassPatch(area.id, ground.home).size >= 12, area.id + ' ' + slot);
        }
    }
});

test('no lane covers a door, a bed or a place where a traveler arrives', () => {
    const arrivals = [...journeyAreas()].flatMap(area => area.sites).flatMap(s => s.target ? [s.target] : []);
    for (const area of roads) {
        const quiet: Tile[] = [...area.sites.filter(s => s.kind === 'door' || s.kind === 'refuge').map(s => s.tile),
            ...arrivals.filter(p => p.area === area.id).map(({ x, y }): Tile => [x, y])];
        for (const watcher of area.sites.filter(s => s.watch || s.forced)) {
            const due = watcher.id === 'fen-road' ? start({ cleared: [...earlierSeals(area), districtOf(area) + '-handler'] }) : undefined;
            const tiles = due ? journeyEncounterTiles(area, due, watcher) : lane(area, watcher.id);
            assert.ok(tiles.length, area.id + ' ' + watcher.id);
            for (const tile of quiet) assert.ok(!inside(tiles)(tile), area.id + ' ' + watcher.id + ' watches ' + tile);
        }
    }
});

test('a lane only ever holds a traveler who is allowed to fight', () => {
    for (const area of roads) {
        const watchers = area.sites.filter(s => (s.watch || s.forced) && s.encounter);
        const ids = [...new Set(watchers.map(s => s.encounter!))], road = districtOf(area);
        // Every mix of bouts already won, before and after the first visit to the shrine.
        for (let won = 0; won < 1 << ids.length; won++) for (const scenes of [[], [road + '-entry']])
            for (const party of [[], PARTY]) {
                const j = start({ party, scenes, cleared: [...earlierSeals(area), ...ids.filter((_, bit) => won & 1 << bit)] });
                for (const watcher of watchers) for (const tile of journeyEncounterTiles(area, j, watcher)) {
                    const held = waitingJourneyEncounter(area, j, tile)!;
                    // The handler stops an empty party on his own tile. The bowls are where a party is chosen.
                    if (!party.length) { assert.equal(held.id, 'stop-2', area.id + ' ' + held.name); continue; }
                    assert.ok(journeyMayFight(j, journeyEncounter(held.encounter!)!), area.id + ' ' + held.name + ' ' + j.cleared);
                }
            }
    }
});

test('no byway leads onto a road whose earlier shrine is still closed', () => {
    const sites = [...journeyAreas()].flatMap(area => area.sites), scenes = [...journeyAreas()].flatMap(area => area.arrivalScene ?? []);
    for (const [district] of JOURNEY_ROADS.entries()) {
        // Everything a player could have, except this shrine's seal.
        const j = start({ scenes, frontier: { done: [...FRONTIER_REQUESTS.keys()], opened: sites.flatMap(s => s.obstacle && s.key ? [s.key] : []) },
            cleared: [...FRONTIER_ENCOUNTERS.map(e => e.id), ...JOURNEY_ENCOUNTERS.filter(e => e.district < district || e.district === district && e.kind !== 'keeper').map(e => e.id)] });
        const seen = new Set(['home-bank']);
        for (const id of seen) for (const door of journeyArea(id)!.sites) if (door.target && siteAvailable(door, j)) seen.add(door.target.area);
        assert.ok(seen.has(JOURNEY_ROADS[district].id + '-road'));
        for (const later of JOURNEY_ROADS.slice(district + 1)) assert.ok(!seen.has(later.id + '-road'), later.id + ' without the seal of ' + JOURNEY_ROADS[district].id);
    }
});

/** Walk as the game does. A lane stops the traveler, the bout is won, and the walk goes on. */
function travel(area: JourneyArea, j: JourneyProgress, goal: JourneySite) {
    const met: string[] = [];
    for (let bout = 0; bout < 20; bout++) {
        const from: Tile = [j.position.x, j.position.y];
        const steps = journeyPath(area, journeyWalkMask(area, false), from, goal.tile, localWalkBarrier(area, j, goal));
        assert.ok(steps.length || journeyDistance(from, goal.tile) === 0, area.id + ' has no way from ' + from + ' to ' + goal.id);
        const stop = steps.map(tile => [tile, waitingJourneyEncounter(area, j, tile)] as const).find(([, watcher]) => watcher);
        const [x, y] = stop?.[0] ?? goal.tile;
        j = { ...j, position: { area: area.id, x, y } };
        if (!stop) return { j, met };
        met.push(stop[1]!.id);
        j = { ...j, cleared: [...j.cleared, stop[1]!.encounter!] };
    }
    throw new Error(area.id + ' never lets the traveler through to ' + goal.id);
}
const standAt = (area: JourneyArea, [x, y]: Tile, cleared: string[]) => start({ cleared, position: { area: area.id, x, y } });

test('a new journey meets the required trainers in order and reaches every stop on each road', () => {
    for (const area of roads) {
        const [near] = ends(area), { must } = TRAINERS[area.id], exit = area.sites.find(s => s.id === FRONTIER_AREAS.get(area.id)!.road!.ends[1])!;
        const crossing = travel(area, standAt(area, near, earlierSeals(area)), exit);
        assert.deepEqual(crossing.met.filter(id => must.includes(id)), must, area.id);
        // Then every sign, person, find, animal, lookout and way, one after another on a single walk.
        let j = standAt(area, near, earlierSeals(area));
        for (const stop of area.sites) {
            if (!visibleJourneySite(stop, j)) continue;
            // The sandbar beyond a way is reached through it.
            const beyond = area.sites.find(s => s.obstacle && journeyDistance([s.target!.x, s.target!.y], stop.tile) === 0);
            if (beyond || !journeyPath(area, journeyWalkMask(area, false), near, stop.tile).length && journeyDistance(near, stop.tile)) continue;
            j = travel(area, j, stop).j;
        }
    }
});

test('what lies beyond a field-art way is reached from its far side, and only from there', () => {
    let hidden = 0;
    for (const area of roads) {
        const [near, far] = ends(area), mask = journeyWalkMask(area, false);
        const way = area.sites.find(s => s.obstacle && journeyPath(area, mask, near, s.tile).length)!;
        const beyond: Tile = [way.target!.x, way.target!.y];
        assert.equal(journeyPath(area, mask, near, beyond).length, 0, area.id);
        for (const stop of area.sites) {
            if (journeyDistance(near, stop.tile) === 0 || journeyPath(area, mask, near, stop.tile).length) {
                assert.ok(journeyDistance(far, stop.tile) === 0 || journeyPath(area, mask, far, stop.tile).length, area.id + ' ' + stop.id + ' from the shrine town');
                continue;
            }
            assert.ok(journeyDistance(beyond, stop.tile) === 0 || journeyPath(area, mask, beyond, stop.tile).length, area.id + ' ' + stop.id + ' is out of reach');
            hidden++;
        }
        assert.ok(area.sites.some(s => s.obstacle && journeyDistance(s.tile, beyond) === 0), area.id + ' has a way back');
    }
    assert.ok(hidden >= roads.length * 2, 'each way hides its return and something worth crossing for');
});

test('an old save at either end of a road, with any handler result, can still reach every stop', () => {
    for (const area of roads) {
        const road = districtOf(area), mask = journeyWalkMask(area, false);
        for (const [end, won] of [[0, []], [0, [road + '-handler']], [1, [road + '-handler']], [1, [road + '-handler', road + '-keeper']]] as const)
            for (const stop of area.sites) {
                const from = ends(area)[end], j = standAt(area, from, [...earlierSeals(area), ...won]);
                if (!visibleJourneySite(stop, j) || !journeyPath(area, mask, from, stop.tile).length) continue;
                const { met } = travel(area, j, stop);
                assert.equal(new Set(met).size, met.length, area.id + ' ' + stop.id);
            }
    }
});

test('trainers on the roads have names of their own', () => {
    const names = FRONTIER.flatMap(file => file.areas).flatMap(area => (area.trainers ?? []).map(trainer => trainer.name));
    for (const id of RECUT_ROADS) for (const trainer of FRONTIER_AREAS.get(id)!.trainers ?? [])
        assert.equal(names.filter(name => name === trainer.name).length, 1, id + ' ' + trainer.name);
});
