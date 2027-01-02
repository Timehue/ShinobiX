import test from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera } from "three";
import { showdownAtlasFrame, showdownAtlasSign } from "./pet-showdown-atlas";

test("a camera crossing faces the projected opponent and holds through a dead-on view", () => {
    const camera = new PerspectiveCamera(60, 1, .1, 90);
    camera.updateMatrixWorld();
    for (const sign of [-1, 1]) {
        // The approach points outwards in world space, yet this lens
        // sees the target closer to the centre of the screen.
        assert.equal(showdownAtlasSign(camera, 4 * sign, 1, -5, .2 * sign, -1, -.25 * sign), sign);
        assert.equal(showdownAtlasSign(camera, 0, 1, -5, sign, 0, .25 * sign), -sign);
        assert.equal(showdownAtlasSign(camera, 0, 1, -5, .001 * sign, -1, .25 * sign), sign);
    }
});

type Pose = Parameters<typeof showdownAtlasFrame>[0];

function frame(motion: Pose["motion"], pose?: Partial<Pose>, time = 0, reduced = false) {
    return showdownAtlasFrame({ casting: false, motion, ...pose }, 2, time, reduced);
}

test("a missing pair of meshes still takes measured strides to contact and back", () => {
    for (const attackTravel of [2.5, 8]) {
        const steps = attackTravel === 8 ? 8 : 4;
        const path = (motion: Pose["motion"]) => Array.from({ length: steps }, (_, i) =>
            frame(motion, { attackTravel, attackPhaseProgress: (i + .5) / steps }));
        const run = attackTravel === 8 ? [4, 5, 6, 7, 4, 5, 6, 7] : [4, 5, 6, 7];
        assert.deepEqual(path("dash"), run);
        assert.deepEqual(path("recover"), run.reverse());
        assert.equal(frame("recover", { attackTravel, attackPhaseProgress: 1 }), 4);
    }
    for (const motion of ["run", "dodge"] as const) {
        const crossing = { time: .37, steps: 1, distance: 1.5 };
        assert.equal(frame(motion, { crossing }), 5);
        assert.equal(frame(motion, { crossing: { ...crossing, retreat: true } }), 6);
    }
});

test("baked attacks use the correct painted cell and keep a quiet reduced-motion state", () => {
    assert.deepEqual([0, 1, 2, 3, 4].map(i => frame("idle", { timeline: i / 4 })), [0, 1, 2, 3, 0]);
    assert.equal(frame("windup"), 8);
    assert.equal(frame("strike"), 9);
    assert.equal(frame("strike", { casting: true }), 15);
    assert.equal(frame("recover", { casting: true }), 10);
    assert.equal(frame("stagger"), 11);
    assert.deepEqual([0, 200, 400, 1700].map(t => frame("dead", {}, t)), [12, 13, 14, 14]);
    assert.equal(frame("dead", {}, 0, true), 14);
    assert.equal(frame("dash", { attackTravel: 5 }, 200, true), 0);
});
