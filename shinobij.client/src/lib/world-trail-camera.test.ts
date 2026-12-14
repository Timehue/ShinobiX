import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTINUOUS_WORLD_SPACE } from '../../../shared/continuous-world-layout';
import { COAST_WORLD, coastExitById } from '../../../shared/coast-world';
import { trailCameraBounds } from './world-trail-camera';

test('a phone pan leaves the next road cell visible at either end of every home crossing', () => {
    const {roads} = CONTINUOUS_WORLD_SPACE;
    for (const road of roads) for (const exit of [road.a, road.b]) {
        const points = exit === road.a ? road.points : [...road.points].reverse();
        const start = points[0]!, next = points[1]!;
        const x = Math.sign(next.x - start.x), y = Math.sign(next.y - start.y);
        const player = { x: start.x - x, y: start.y - y };
        const half = 184 / 52;
        const bounds = trailCameraBounds(roads, exit.sector, player, half * 2, half * 2, false);
        for (const lean of [bounds.slice(0, 2), bounds.slice(2)]) {
            assert(Math.abs(2 * x - lean[0]!) <= half - .5, exit.id);
            assert(Math.abs(2 * y - lean[1]!) <= half - .5, exit.id);
        }
    }
});

test('the road stays under a repeat tap as the phone camera passes the station in sector 60', () => {
    const {roads} = CONTINUOUS_WORLD_SPACE;
    const start = roads.find(r => r.b.id === '60:west:58')!.points.at(-1)!;
    const bounds = [1, 0, -1].map(dx => trailCameraBounds(roads, 60, {x: start.x + dx, y: start.y}, 7, 7, false));
    const swing = Math.max(...bounds.map(b => b[3]!)) - Math.min(...bounds.map(b => b[1]!));
    assert(swing < .5);
});

test('a coast roof cannot push the west trail out of reach at the Leash Ward', () => {
    const roads = COAST_WORLD.space.roads.map(r => ({ ...r, a: coastExitById(r.a)!, b: coastExitById(r.b)! }));
    const exit = roads.find(r => r.a.id === '126:west:127')!.points[0]!;
    const bounds = trailCameraBounds(roads, 126, {x:exit.x+1, y:exit.y}, 7, 7, true);
    assert.equal(bounds[2], 2);
});
