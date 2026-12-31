import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hollowRifts } from '../data/hollow-rifts';
import { generateHollowGateShrineRun } from './hollow-gate-dungeon';
import { variantFromEventConfig } from './hollow-gate-variant';
import { riftEventConfig } from './rift-run';
import { planUndergroundFloorFeatures } from '../../../shared/underground-floor-features';
import { riftSwiftSteps } from '../../../shared/rift-conditions';
import type { HollowRift } from '../data/hollow-rifts';

const SEEDS = 60;

/** The fewest steps from the way in to the boss, or to the stairs, on one real floor. */
function shortestWalk(rift: HollowRift, floor: number, seed: number): number {
    const run = generateHollowGateShrineRun(floor, variantFromEventConfig(riftEventConfig(rift)), `swift-${rift.id}-${seed}`);
    const w = run.width, start = run.playerY * w + run.playerX;
    const wall = (i: number) => run.tiles[i]!.kind === 'wall' || run.tiles[i]!.terrain === 'wall';
    const tiles = run.tiles.map((tile, i) => ({ kind: tile.kind, terrain: wall(i) ? 'wall' : tile.terrain === 'door' ? 'door' : 'room_floor', roomId: tile.roomId }));
    const solid = new Set(planUndergroundFloorFeatures(tiles as never, w, true, false, start).flatMap((feature) => feature.cells));
    const goal = run.tiles.findIndex((tile) => tile.kind === (floor === rift.floors ? 'boss' : 'descend'));
    const steps = new Map([[start, 0]]), queue = [start];
    while (queue.length) {
        const i = queue.shift()!;
        if (i === goal) return steps.get(i)!;
        const x = i % w;
        for (const next of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
            if (next < 0 || next >= run.tiles.length || steps.has(next) || solid.has(next) || wall(next) || run.tiles[next]!.kind === 'locked' || run.tiles[next]!.secret) continue;
            steps.set(next, steps.get(i)! + 1); queue.push(next);
        }
    }
    return Infinity;
}

test('the swift condition can be kept on real rift floors, with steps to spare on most of them', () => {
    // It once allowed 16 steps where the shortest walk to a boss is 20, so nobody could ever have kept it.
    for (const rift of hollowRifts) {
        const allowed = riftSwiftSteps(rift.floors);
        const walks = Array.from({ length: SEEDS }, (_, seed) => Array.from({ length: rift.floors }, (_, floor) => shortestWalk(rift, floor + 1, seed)).reduce((sum, steps) => sum + steps, 0)).sort((a, b) => a - b);
        const possible = walks.filter((steps) => steps <= allowed).length / SEEDS;
        assert.ok(possible >= 0.9, `${rift.id}: ${allowed} steps reach the boss on only ${Math.round(100 * possible)}% of floors`);
        const median = walks[SEEDS / 2]!;
        assert.ok(allowed >= 1.4 * median, `${rift.id}: ${allowed} steps leave no room to look for the way (the median walk is ${median})`);
        assert.ok(allowed <= 2.5 * median, `${rift.id}: ${allowed} steps ask nothing of the player (the median walk is ${median})`);
    }
});
