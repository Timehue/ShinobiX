import assert from 'node:assert/strict';
import test from 'node:test';
import { COAST_WORLD } from './coast-world.js';
import { COAST_WARLORD_RUNS } from './coast-warlord-trials.js';
import { COAST_RESOURCE_NODES } from './coast-resource-nodes.js';
import { COAST_REMATCH_DEPOT_ART, COAST_REMATCH_DEPOT_TILES } from './coast-rematch-depots.js';
import { pathInMask } from './sector-walk-mask.js';
import art from './coast-art.json';

const events = [
    [110, 'saltstair-hill-110-a', 'Hill marker'], [110, 'saltstair-hill-110-b', 'Hill marker'], [110, 'saltstair-hill-110-c', 'Hill marker'],
    [111, 'brackwater-slip-111', 'Tide Run site'], [117, 'brackwater-camp-117', 'Tide Run site'],
    [141, 'hushcrown-trial-141', 'Warlord trial'], [143, 'hushcrown-trial-143', 'Warlord trial'],
    [145, 'hushcrown-trial-145', 'Warlord trial'], [150, 'hushcrown-throne-150', 'Warlord throne'],
] as const;

function distance(a: number, b: number) {
    return Math.max(Math.abs(a % 12 - b % 12), Math.abs(Math.floor(a / 12) - Math.floor(b / 12)));
}

function footprintTiles([x, y, size]: number[]) {
    return Array.from({ length: size * size }, (_, i) => 12 * (y + Math.floor(i / size)) + x + i % size);
}

test('Wrack Strand keeps the rematch depot on the dry bank and the driftwood solid', () => {
    const mask = COAST_WORLD.layouts[102].mask.join('');
    assert.equal(COAST_REMATCH_DEPOT_TILES[102]?.[0], 25);
    assert.equal(mask[25], '.');
    assert.equal(mask[18], 'T');
});

test('the painted Briarwood tree stands have solid silhouettes', () => {
    const stands = [[121, 27], [122, 18], [123, 15], [124, 18], [125, 17],
        [126, 14], [127, 16], [128, 15], [129, 19], [130, 18]];
    for (const [sector, tile] of stands) {
        assert.equal(COAST_WORLD.layouts[sector].mask.join('')[tile], 'T', `${sector} tile ${tile}`);
    }
});

test('event landmarks leave the roads, quest sites, resources and exits clear', () => {
    for (const [sector, id, role] of events) {
        const layout = COAST_WORLD.layouts[sector], site = layout.sites[id];
        assert.equal(site.role, role, id);
        const tiles = footprintTiles(site.footprint);
        const approach = site.approach;
        assert.equal(site.returnTile, approach);
        assert.ok(tiles.some(t => Math.abs(t % 12 - approach % 12) + Math.abs(Math.floor(t / 12) - Math.floor(approach / 12)) === 1), id);
        const nodes = COAST_RESOURCE_NODES.filter(node => node.sector === sector);
        assert.equal(layout.mask[Math.floor(approach / 12)][approach % 12], '.', id);
        for (const tile of [...tiles, approach]) {
            assert.match(layout.mask[Math.floor(tile / 12)][tile % 12], /^[.BT#]$/, id);
            assert.ok(nodes.every(node => node.target !== tile && node.approach !== tile), id);
            for (const exit of COAST_WORLD.exits[sector]) {
                assert.notEqual(tile, exit.tile);
                assert.ok(pathInMask(layout.mask, exit.tile, approach), id);
            }
        }
        for (const other of Object.values(layout.sites).filter(s => s.id !== id)) {
            assert.ok(!tiles.includes(other.approach) && approach !== other.approach, id);
            assert.ok(tiles.every(t => footprintTiles(other.footprint).every(u => distance(t, u) > 1)), id);
        }
        assert.equal(site.floors.length, sector >= 141 ? 3 : 0);
        for (const floor of site.floors) {
            for (const tile of [...floor.doors, ...floor.stations.map(s => s.approach)]) assert.ok(pathInMask(floor.mask, floor.spawn, tile), id);
        }
    }
});

test('every Warlord route, encounter and camp can be reached from its painted entrance', () => {
    const landmarks = {
        'shattered-standard': 'Marshal’s standard', 'nameless-hunt': 'Bell rope',
        'black-covenant': 'Oath dais', 'throne-of-exiles': 'Champion’s throne',
    };
    for (const run of Object.values(COAST_WARLORD_RUNS)) {
        const floors = COAST_WORLD.layouts[run.sector].sites[run.gateSite].floors;
        const [wayIn, middle, champion] = floors;
        assert.deepEqual(wayIn.stations.slice(0, 3).map(s => s.name),
            [run.routes.intercept.name, run.routes.follow.name, run.routes.third.name]);
        assert.deepEqual(middle.stations.slice(0, 2).map(s => s.name), [run.hazard.name, run.acts[0].title]);
        assert.match(middle.stations[2].name, /shrine/i);
        assert.equal(champion.stations[0].name, run.acts[1].title);
        assert.equal(champion.stations[1].name, landmarks[run.id]);
        assert.equal(new Set(floors.map(f => f.art)).size, 3);
        for (const [index, floor] of floors.entries()) {
            assert.equal(floor.stations.length, [4, 4, 3][index]);
            assert.equal(floor.stations.at(-1)?.name, "Hagino's camp");
            assert.equal(floor.doors.length, index === 0 ? 1 : 0);
            assert.deepEqual(floor.stairs.map(stair => stair.to), [[1], [0, 2], [1]][index]);
            const stops = [...floor.doors, ...floor.stations.map(s => s.approach), ...floor.stairs.map(s => s.tile)];
            assert.equal(new Set(stops).size, stops.length);
            for (const stair of floor.stairs) {
                assert.ok(pathInMask(floor.mask, floor.spawn, stair.tile), stair.label);
                const destination = floors[stair.to];
                assert.ok(pathInMask(destination.mask, stair.arrival, destination.spawn), stair.label);
                assert.ok(!destination.stairs.some(s => s.tile === stair.arrival));
            }
        }
    }
});

test('each contestable sector has three separated depot plots sharing one admitted plate', () => {
    assert.ok(Object.hasOwn(art.files, COAST_REMATCH_DEPOT_ART));
    assert.deepEqual(Object.keys(COAST_REMATCH_DEPOT_TILES).sort(), Object.keys(COAST_WORLD.layouts).filter(n => COAST_WORLD.layouts[n].contestable).sort());
    for (const [key, tiles] of Object.entries(COAST_REMATCH_DEPOT_TILES)) {
        const sector = Number(key), layout = COAST_WORLD.layouts[key];
        assert.ok(tiles);
        assert.equal(tiles.length, 3);
        for (const [index, tile] of tiles.entries()) {
            assert.equal(layout.mask[Math.floor(tile / 12)][tile % 12], '.');
            assert.ok(tiles.slice(index + 1).every(other => distance(tile, other) >= 4));
            for (const site of Object.values(layout.sites)) {
                assert.ok([site.approach, ...footprintTiles(site.footprint)].every(other => distance(tile, other) > 1));
            }
            for (const node of COAST_RESOURCE_NODES.filter(n => n.sector === sector)) assert.ok(distance(tile, node.target) > 1 && distance(tile, node.approach) > 1);
            for (const exit of COAST_WORLD.exits[sector]) assert.ok(distance(tile, exit.tile) > 1 && pathInMask(layout.mask, exit.tile, tile));
        }
    }
});
