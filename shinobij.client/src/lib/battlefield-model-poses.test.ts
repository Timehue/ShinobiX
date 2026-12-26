import assert from "node:assert/strict";
import test from "node:test";
import { MODEL_WEAPONS } from "../../../shared/model-medallions";
import { castFlight, fitCast, type BattleCue } from "./battlefield-cues";
import { modelPoseCell, modelPoseTrack } from "./battlefield-model-poses";
import { weaponInk } from "./battlefield-strikes";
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

test("weapon accents reflect the painted inlay and ignore alpha fringes and neutral highlights", () => {
    const tint = (...rgb: number[]) => weaponInk(Uint8ClampedArray.from([
        255, 10, 10, 12, 255, 255, 240, 255, 12, 57, 9, 255, ...rgb, 255,
    ]));
    assert.equal(tint(151, 170, 175), "steel");
    assert.equal(tint(72, 189, 241), "frost");
    assert.equal(tint(195, 73, 245), "shade");
    assert.equal(tint(233, 41, 28), "wound");
    assert.equal(tint(233, 82, 28), "flame");
    assert.equal(tint(204, 123, 32), "gold");
    assert.equal(tint(27, 142, 143), "gale");
    assert.equal(tint(92, 143, 68), "life");
});

test("each bound weapon connects on the impact tick, parries and clears the hands for a ranged cast", () => {
    const recoveries = { spear: 266, sword: 292, axe: 341, staff: 318, daggers: 253, fan: 303 };
    for (const weapon of MODEL_WEAPONS) {
        const pose = (cue: BattleCue, ms: number) =>
            modelPoseCell(poseAt(modelPoseTrack(cue, 1, 0, weapon), ms).cell);
        const strike = {kind: "lunge", at: 0} as const;
        for (const [at, index] of [[0, 1], [ARENA_IMPACT_LAG_MS, 2], [190, 3], [recoveries[weapon], 0]] as const) {
            assert.deepEqual(pose(strike, at), {page: "vanguard", index}, weapon);
        }
        assert.deepEqual(pose({kind: "guard", at: 0}, 90), {page: "vanguard", index: 5});
        const flight = castFlight(4)!;
        const cast = {kind: "cast", flight, key: "water", at: 0} as const;
        assert.deepEqual(pose(cast, flight.release), {page: "jutsu", index: 7});
        assert.deepEqual(pose(cast, flight.impact), {page: "jutsu", index: 6});
        assert.deepEqual(pose({...strike, key: "throwable", flight}, flight.release), {page: "jutsu", index: 3});
        assert.deepEqual(pose(cast, flight.impact + 168), {page: "vanguard", index: 0});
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
