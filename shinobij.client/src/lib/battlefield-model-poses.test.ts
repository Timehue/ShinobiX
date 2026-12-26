import assert from "node:assert/strict";
import test from "node:test";
import { castFlight, fitCast, type BattleCue } from "./battlefield-cues";
import { modelPoseCell, modelPoseTrack } from "./battlefield-model-poses";
import { poseAt } from "./battlefield-poses";
import { ARENA_IMPACT_LAG_MS, ARENA_MOVE_STEP_MS } from "./combat-presentation";

function sample(cue: BattleCue, elapsed: number, strike = 0, runElapsed = 0) {
    return modelPoseCell(poseAt(modelPoseTrack(cue, strike, runElapsed), elapsed).cell);
}

test("an equipped fighter releases both palms on the projectile tick, including compressed replays", () => {
    for (const range of [2, 4, 6]) {
        const normal = castFlight(range)!;
        for (const flight of [normal, fitCast(normal, 180)]) {
            const cast = { kind: "cast", flight, at: 0 } as const;
            assert.deepEqual(sample(cast, flight.release - 1), { page: "jutsu", index: 5 });
            assert.deepEqual(sample(cast, flight.release), { page: "jutsu", index: 7 });
            assert.deepEqual(sample(cast, flight.impact), { page: "jutsu", index: 6 });
            assert.deepEqual(sample(cast, flight.impact + 180), { page: "vanguard", index: 0 });
            assert.deepEqual(sample({ ...cast, kind: "lunge", key: "throwable" }, flight.release),
                { page: "vanguard", index: 6 });
        }
    }
});

test("combat runs use the two painted diagonals and retain the leading leg across hexes", () => {
    const step = ARENA_MOVE_STEP_MS / 8;
    for (const y of [-1, 1]) {
        const move = { at: 0, kind: "move", dir: { x: -1, y } } as const;
        const cells = Array.from({ length: 8 }, (_, i) => sample(move, step * i));
        assert.equal(new Set(cells.map(cell => cell.index)).size, 8);
        for (const [i, pose] of cells.entries()) {
            assert.deepEqual(pose, { page: "travel", index: (y < 0 ? 24 : 16) + i });
            assert.deepEqual(sample(move, 0, 0, step * i), pose);
        }
        assert.deepEqual(sample(move, ARENA_MOVE_STEP_MS), { page: "vanguard", index: 0 });
    }
});

test("a generated model alternates punches and palm strikes, covers, heals and holds its defeat", () => {
    const strike = { at: 0, kind: "lunge" } as const;
    assert.deepEqual(sample(strike, ARENA_IMPACT_LAG_MS), { page: "vanguard", index: 2 });
    assert.deepEqual(sample(strike, ARENA_IMPACT_LAG_MS, 1), { page: "vanguard", index: 6 });
    assert.deepEqual(sample({ at: 0, kind: "guard" }, 90), { page: "vanguard", index: 5 });
    assert.deepEqual(sample({ at: 0, kind: "heal" }, 140), { page: "healer", index: 2 });
    assert.deepEqual(sample({ at: 0, kind: "ko" }, 225), { page: "vanguard", index: 4 });
    assert.deepEqual(sample({ at: 0, kind: "ko" }, 9000), { page: "hunter", index: 5 });
    for (const kind of ["hit", "heavy", "guard", "heal", "transform", "cast", "lunge"] as const) {
        assert.deepEqual(sample({ at: 0, kind }, 9000), { page: "vanguard", index: 0 });
    }
});
