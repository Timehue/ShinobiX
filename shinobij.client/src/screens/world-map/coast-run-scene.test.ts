import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { CoastWorldData } from '../../../../shared/coast-world-rules';
import type { CoastWorld } from '../../lib/quest-lines-api';
import { COAST_EXPEDITIONS, coastExpeditionFoes } from '../../../../shared/coast-expeditions';
import { COAST_WARLORD_RUNS, isCoastWarlordRun } from '../../../../shared/coast-warlord-trials';
import { EXPEDITION_AT, coastRunFloor, coastRunFloors, coastRunSpot, isCamp, isShrine } from '../../lib/coast-run-floor';
import { coastActor, coastCrews } from '../../components/underground/coast-cast';
import { restClips, strideClips } from '../../components/underground/actor-motion';
import { project } from '../../components/underground/projection';
import { GRID, open, neighbours, col, row, pathTo } from './coast-grid';
import { groundArt, sceneryArt, stationArt } from './coast-run-art';
import { coastCallout, coastCamera, coastLineup, coastPick, coastScene, foot } from './coast-run-scene';

const raw: CoastWorldData = JSON.parse(readFileSync(new URL('../../../../shared/coast-world.json', import.meta.url), 'utf8'));
const sectors = Object.fromEntries(Object.entries(raw.layouts).map(([n, layout]) =>
    [n, { ...layout, sites: Object.values(layout.sites) }])) as unknown as CoastWorld['sectors'];
const routes = [...Object.values(COAST_EXPEDITIONS), ...Object.values(COAST_WARLORD_RUNS)];
const floors = routes.flatMap(def => coastRunFloors(sectors, def.id, def.sector)!.map((floor, level) => ({
    def, level, floor, scene: coastScene(floor, def.id, level), title: def.name + ' · ' + floor.title,
})));

test('every gate resolves its own three unique sets, including a run resumed from a different region', () => {
    assert.equal(routes.length, 9);
    assert.equal(floors.length, 27);
    assert.deepEqual(Object.entries(EXPEDITION_AT).sort(), routes.map(r => [r.gateSite, r.id]).sort());
    assert.equal(new Set(floors.map(f => JSON.stringify(f.scene.art))).size, 27);
    for (const { def, level, floor, scene, title } of floors) {
        assert.ok(restClips.has('coast-boss-' + def.id), title);
        assert.equal(coastRunFloors(sectors, def.id, def.sector + 1), undefined);
        assert.equal(scene.art.stations.length, floor.stations.length, title);
        assert.equal(scene.posts.length, new Set(floor.stations.map(s => s.approach)).size, title);
        assert.deepEqual(scene.posts.map(p => p.art), scene.art.stations);
        assert.ok(scene.scenery.length >= 4, title);
        const features = [...scene.posts, ...scene.scenery];
        assert.equal(new Set(features.map(p => [p.x, p.y].join(','))).size, features.length, title);
        for (const prop of features) {
            assert.ok(!scene.road(Math.floor(prop.x), Math.floor(prop.y)), title + ' · ' + prop.art);
            assert.deepEqual(prop.at, project(prop.x, prop.y));
        }
        assert.deepEqual(coastScene(floor, def.id, level).scenery, scene.scenery);
    }
});

test('every sentry, courier, keeper, champion and supporting fighter has a regional role', () => {
    const deployed = new Set(['coast-hagino']);
    for (const def of routes) {
        const encounters = [...Object.values(def.routes).flatMap(r => r.foes), def.hazard, ...def.acts.flatMap(a => a.foes),
            def.freightEscort, def.champion];
        for (const foe of encounters) {
            const kind = coastActor(def.id, foe.key);
            assert.ok(kind && restClips.has(kind), def.id + ' · ' + foe.name);
            const ally = coastActor(def.id, foe.key, true);
            assert.ok(ally && strideClips.has(ally), def.id + ' · support');
            if (foe === def.champion) {
                assert.notEqual(kind, ally);
                assert.equal(kind, foe.visual);
            } else deployed.add(kind);
        }
    }
    assert.deepEqual(deployed, coastCrews);
    assert.equal(coastCrews.size, 24);
    for (const unit of coastCrews) assert.ok(strideClips.has(unit));
});

test('free exploration keeps stairs reciprocal and places arrivals one step inside the destination', () => {
    for (const { def, floor, level, title } of floors) {
        const route = coastRunFloors(sectors, def.id, def.sector)!;
        assert.deepEqual(floor.stairs.map(s => s.to).sort(), level === 1 ? [0, 2] : [1], title);
        for (const step of floor.stairs) {
            const destination = route[step.to]!;
            const back = destination.stairs.find(s => s.to === level)!;
            assert.ok(open(destination.mask, step.arrival), title);
            assert.ok(neighbours(back.tile).includes(step.arrival), title);
            assert.ok(!floor.doors.includes(step.tile) && !floor.stations.some(s => s.approach === step.tile), title);
        }
    }
});

test('every stop can be walked from every other stop, using only adjacent open squares', () => {
    for (const { floor, scene, title } of floors) {
        const stops = [floor.spawn, ...floor.doors, ...floor.stairs.map(s => s.tile), ...scene.posts.map(p => p.tile)];
        for (const a of stops) for (const b of stops) {
            assert.ok(open(floor.mask, a), title + ' at ' + a);
            const walk = pathTo(floor.mask, a, b);
            assert.ok(walk, title + ' · ' + a + ' to ' + b);
            let at = a;
            for (const step of walk) {
                assert.ok(scene.path.includes(step) && neighbours(at).includes(step), title);
                assert.ok(step === b || !floor.doors.includes(step), title);
                at = step;
            }
            assert.equal(at, b, title);
        }
    }
});

test('each branch, bypass and fight has its own correct staging point and legal guard positions', () => {
    for (const def of routes) for (const route of ['intercept', 'follow', 'third'] as const) {
        const choice = { route, trial: isCoastWarlordRun(def.id), bypass: !!def.routes[route].pouch };
        for (const stage of ['route', 'act1', 'check1', 'detour', 'shrine', 'act2', 'check2', 'act3', 'check3', 'champion'] as const) {
            const { scene, floor: { stations }, title } = floors.find(f => f.def === def && f.level === coastRunFloor(stage))!;
            const fights = coastExpeditionFoes(def, stage, route);
            for (let i = 0; i < Math.max(1, fights.length); i++) {
                const name = coastRunSpot(stations, stage, i, choice);
                const spot = stations.find(s => s.name === name);
                assert.ok(spot, title + ' · ' + stage);
                if (stage === 'act1' && choice.trial) {
                    assert.equal(name, stations[['intercept', 'follow', 'third'].indexOf(route)]!.name, title);
                }
                if (stage === 'act2') assert.equal(name, stations[(choice.bypass ? 1 : 0) + i]!.name);
                if (stage === 'shrine') assert.ok(isShrine(spot));
                if (!fights.length && !isCamp(spot)) continue;
                for (const here of scene.path) {
                    const count = fights[i]?.count ?? 1;
                    const guards = coastLineup(scene, spot.approach, here, count, stage === 'champion');
                    assert.ok(guards.length && guards.length <= count, title);
                    assert.equal(new Set(guards).size, guards.length, title);
                    for (const guard of guards) {
                        assert.ok(scene.path.includes(guard), title);
                        assert.notEqual(guard, here, title);
                    }
                }
            }
        }
    }
});

test('projected feet round-trip to hit targets, including the edges and moving between zoom levels', () => {
    for (const tile of [21.35, 39, 81, 98]) {
        assert.equal(coastPick(-1, -1, tile), -1);
        for (let n = 0; n < GRID * GRID; n++) {
            for (const x of [.02, .5, .98]) for (const y of [.02, .5, .98]) {
                const p = project(col(n) + x, row(n) + y);
                assert.equal(coastPick(p.x * tile, p.y * tile, tile), n);
            }
        }
    }
});

test('every viewpoint keeps the player inside the frame and the whole floor accessible at a tap', () => {
    for (const { title, scene, floor } of floors) {
        for (const [w, h] of [[308, 289], [335, 198], [376, 478], [752, 673], [1034, 755]]) {
            const camera = coastCamera({ w, h }, floor.spawn, scene, true);
            for (const raw of [...scene.path.map(foot), ...scene.posts.map(p => p.at)]) {
                const x = raw.x * camera.tile + camera.x, y = raw.y * camera.tile + camera.y;
                assert.ok(x >= 0 && x <= w && y >= 0 && y <= h, title);
            }
            for (const player of scene.path) for (const post of scene.posts) {
                const cam = coastCamera({ w, h }, player, scene, false, post);
                const p = foot(player), x = p.x * cam.tile + cam.x, y = p.y * cam.tile + cam.y;
                assert.ok(x >= cam.tile * .75 && x <= w - cam.tile * .75 && y > cam.tile * 1.12 && y < h - 10, title);
                if (player !== floor.spawn && player !== post.tile) continue;
                const seats = isShrine(floor.stations.find(s => s.approach === post.tile)!) ? [] : coastLineup(scene, post.tile, player, 2);
                const label = coastCallout(cam, player, post, seats, scene.level === 2);
                assert.ok(label.left >= 70 && label.left <= w - 70 && label.top >= 0 && label.top <= h - 44, title);
                assert.ok(Math.abs(label.left - x) > 70 + cam.tile * .39 || label.top >= y
                    || label.top + 40 < y - cam.tile, title + ' · traveler covered at ' + w);
            }
        }
    }
});

test('all 48 Coast paint cells ship at the registered size with distinct content', async () => {
    const base = new URL('../../../', import.meta.url);
    const receipt = JSON.parse(readFileSync(new URL('art-source/coast-runs.json', base), 'utf8'));
    const unique = new Set<string>();
    let total = 0;
    for (const [i, kind] of ['ground', 'scenery', 'stations'].entries()) {
        const file = 'public/coast/runs/' + kind + '-v1.webp';
        const item = receipt.files.find((f: { file: string }) => f.file === 'shinobij.client/' + file);
        const bytes = readFileSync(new URL(file, base));
        total += bytes.length;
        assert.equal(createHash('sha256').update(bytes).digest('hex'), item.sha256);
        assert.equal(bytes.length, item.bytes);
        const { width, height, hasAlpha } = await sharp(bytes).metadata();
        const names = [groundArt, sceneryArt, stationArt][i]!;
        assert.equal(names.length, 16);
        assert.equal(width, 4 * item.cell);
        assert.equal(height, width);
        if (i) assert.ok(hasAlpha);
        for (const [index, name] of names.entries()) {
            const cell = await sharp(bytes).extract({ left: (index % 4) * item.cell, top: Math.floor(index / 4) * item.cell,
                width: item.cell, height: item.cell }).ensureAlpha().raw().toBuffer();
            assert.ok(cell.some((value, j) => j % 4 === 3 && value > 150), name);
            unique.add(createHash('sha256').update(cell).digest('hex'));
        }
    }
    assert.equal(unique.size, 48);
    assert.equal(total, receipt.totalBytes);
});
