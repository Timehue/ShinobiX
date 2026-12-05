import { test } from "node:test";
import assert from "node:assert/strict";
import { lifeActorsAt } from "../../../shared/sector-life";
import { LIFE_ROAD_CREWS } from "../../../shared/sector-life-routines";
import { lifeActorPosition } from "../../../shared/sector-life-motion";
import { WORLD_DAY_MS, WORLD_HOUR_MS } from "../../../shared/world-clock";
import { isWalkableTile } from "../../../shared/sector-walk-mask";
import { advanceAuthoredGroundMotion } from "./authored-ground-motion";
import { createSectorNavigator } from "./sector-path-waypoint";

const STEP_MS = 200;
const WALK_SPEED = 0.6;

test("a 720ms-late callback catches authored training motion up before the shared hold", () => {
    const base = Math.floor(Date.now() / WORLD_DAY_MS) * WORLD_DAY_MS + 8 * WORLD_HOUR_MS;
    const actors = lifeActorsAt(9, base, "clear")
        .filter(actor => actor.id.startsWith("crew:9:"));
    assert.equal(actors.length, 2, "the authored training pair must be present");

    const practice = actors.map(actor => actor.cyclePhases?.find(phase => phase.activity === "Practising footwork"));
    assert.ok(practice.every((phase): phase is NonNullable<typeof phase> => !!phase), "both actors need the authored practice phase");
    const cycle = actors[0]!.motion!.start
        + Math.ceil((base - actors[0]!.motion!.start) / actors[0]!.motion!.repeat!) * actors[0]!.motion!.repeat!;
    const start = cycle + practice[0]!.at + 1_000;
    const sampleAt = start + 3_300;
    const targets = actors.map(actor => (at: number) => {
        const pose = lifeActorPosition(9, actor, at);
        return { col: pose.col, row: pose.row };
    });
    const expected = targets.map(targetAt => targetAt(sampleAt));
    const practiceTiles = LIFE_ROAD_CREWS[9]!.training!;
    assert.deepEqual(expected, practiceTiles.map(tile => ({ col: tile % 12, row: Math.floor(tile / 12) })),
        "both scouts must be holding on their authored practice tiles at the sample time");

    const states = actors.map(actor => ({ col: actor.restTile % 12, row: Math.floor(actor.restTile / 12) }));
    const navigators = actors.map(() => createSectorNavigator());
    const lastCallbackAt = [start, start];
    const advance = (index: number, now: number) => {
        const elapsedMs = now - lastCallbackAt[index]!;
        const result = advanceAuthoredGroundMotion({
            position: states[index]!, elapsedMs, now, maxStepMs: STEP_MS, speed: WALK_SPEED,
            targetAt: targets[index]!,
            navigate: (position, target) => {
                const positionTile = Math.round(position.row) * 12 + Math.round(position.col);
                assert.ok(isWalkableTile(9, positionTile), `actor ${index} stepped from unwalkable ${JSON.stringify(position)}`);
                const next = navigators[index]!(9, position, target);
                const nextTile = Math.round(next.row) * 12 + Math.round(next.col);
                assert.ok(isWalkableTile(9, nextTile), `actor ${index} was routed onto unwalkable ${JSON.stringify(next)}`);
                return next;
            },
        });
        assert.equal(result.unconsumedMs, 0, "the callback must consume its full elapsed interval");
        states[index] = result.position;
        lastCallbackAt[index] = now;
    };

    // Actor 0 receives its normal 200ms callbacks. Actor 1 misses the callback
    // due at +200ms and first runs at +920ms: 720ms late. Both are evaluated at
    // that same absolute clock, so the delayed callback must replay the missed
    // authored targets in bounded substeps rather than discard elapsed time.
    for (let at = start + STEP_MS; at <= start + 800; at += STEP_MS) advance(0, at);
    advance(0, start + 920);
    advance(1, start + 920);
    assert.ok(Math.abs(states[1]!.row - states[0]!.row) < 0.05,
        "timely and delayed callbacks must share the authored row at the same timestamp");

    // Resume both loops and sample during the authored hold. The timer cadences
    // remain offset after the delayed callback, as setTimeout does in the app.
    for (let at = start + 1_000; at <= start + 3_200; at += STEP_MS) advance(0, at);
    for (let at = start + 1_120; at <= start + 3_120; at += STEP_MS) advance(1, at);
    for (let index = 0; index < actors.length; index++) {
        assert.ok(Math.hypot(states[index]!.col - expected[index]!.col, states[index]!.row - expected[index]!.row) < 0.05,
            `actor ${index} missed its authored hold target: ${JSON.stringify(states[index])} vs ${JSON.stringify(expected[index])}`);
    }
    assert.ok(Math.abs(states[0]!.row - states[1]!.row) < 0.05,
        `the pair lost alignment during the hold: ${states[0]!.row} vs ${states[1]!.row}`);
});


test("a clock jump keeps the physical navigator bounded instead of replaying a whole route in one frame", () => {
    for (const elapsedMs of [2_000, 21_000, WORLD_HOUR_MS]) {
        const position = { col: 5, row: 5 }, now = 8 * WORLD_HOUR_MS + elapsedMs;
        const navigate = createSectorNavigator();
        const result = advanceAuthoredGroundMotion({
            position, elapsedMs, now, maxStepMs: STEP_MS, speed: WALK_SPEED,
            targetAt: () => ({ col: 5, row: 3 }),
            navigate: (from, to) => navigate(9, from, to),
        });
        const distance = Math.hypot(result.position.col - position.col, result.position.row - position.row);
        assert.ok(distance > 0, "a discontinuity must still allow the next physical step");
        assert.ok(distance <= WALK_SPEED * STEP_MS / 1000 + 1e-9,
            `clock jump ${elapsedMs} traversed ${distance} tiles in one frame`);
        assert.equal(result.unconsumedMs, 0, "discard the clock discontinuity rather than replaying it next frame");
    }
});
test('a road departure paints its first step at normal speed after the requested facing is ready', () => {
    const start = {col: 3, row: 4};
    const goal = {col: 3, row: 2};
    let ready = false;
    const advance = (elapsedMs: number) => advanceAuthoredGroundMotion({
        position: start, targetAt: () => goal, navigate: (_, target) => target,
        elapsedMs, now: 1000, maxStepMs: 16, speed: 120 / 90,
        canDepart: (dx, dy, speed) => {
            assert.equal(dx, 0);
            assert.ok(dy < 0);
            assert.equal(speed, 120 / 90);
            return ready;
        },
    });
    const cold = advance(160);
    assert.deepEqual(cold.position, start);
    assert.equal(cold.unconsumedMs, 0);
    ready = true;
    assert.equal(advance(16).position.row, start.row - (120 / 90) * .016);
});
