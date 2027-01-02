import assert from "node:assert/strict";
import test from "node:test";
import { Quaternion, Vector3 } from "three";
import { attackStride } from "./pet-attack-stride";
import { attackSupports, plantAttackFeet } from "./pet-attack-stance";

// Left knee, hock and toes relative to the hip, measured in standing
// hip heights. A frog folds most of its long leg beside its body.
const frog = [[.466, -.221, .596], [.587, -.801, -.545], [.393, -.998, -.333]];
const rabbit = [[0, -.352, .03], [0, -.615, -.355], [0, -.964, -.189]];

function hop(leg: number[][], distance: number, returning = false) {
    const names = ["hind_upperL", "hind_lowerL", "hockL", "hind_pawL"];
    const joints = new Map([["pelvis", new Vector3()], [names[0], new Vector3()]]);
    leg.forEach((point, i) => joints.set(names[i + 1], new Vector3().fromArray(point)));
    const supports = attackSupports(joints, new Map(), true);
    const bones = names.slice(1).map((name, i) => joints.get(name)!.clone().sub(joints.get(names[i])!));
    const length = bones.reduce((sum, v) => sum + v.length(), 0);
    const stride = attackStride({ distance, returning, phase: distance }, 5, 1, "hop");
    const base = { point: new Vector3(0, -stride.sink, 0), angle: new Quaternion() };
    const pose = new Map<string, Quaternion>();
    const drop = plantAttackFeet(pose, supports, base, base, 0, undefined, stride.swing);
    const angle = new Quaternion(), foot = new Vector3();
    for (const [i, bone] of bones.entries()) {
        angle.multiply(pose.get(names[i])!);
        foot.add(bone.applyQuaternion(angle));
    }
    angle.multiply(pose.get("hind_pawL")!);
    const reach = foot.length() / length;
    const toes = new Vector3(0, 0, 1).applyQuaternion(angle);
    foot.y += stride.lift - stride.sink - drop;
    foot.z += (returning ? -5 : 5) * distance;
    return { reach, foot, toes };
}

test("even a long attack has one push, and a crossing can have several", () => {
    const step = { distance: .5, phase: .5, returning: false };
    for (const returning of [false, true]) {
        const stride = attackStride({ ...step, returning }, 11, .67, "hop");
        assert.equal(stride.beats, 1);
        assert.ok(stride.lift > .46);
    }
    assert.equal(attackStride(step, 11, .67, "hop", 3).beats, 3);
});

test("the hip opens into a kick before the frog folds for landing", () => {
    const launch = hop(frog, 0), kick = hop(frog, .4), gather = hop(frog, .75);
    assert.ok(kick.reach > .77 && kick.reach < .97);
    assert.ok(kick.reach - launch.reach > .3 && gather.reach < .47);
    assert.ok(kick.foot.z < 2 - 1.6);
    assert.ok(kick.toes.z < -.25 && gather.toes.z > .95);
    assert.ok(hop(rabbit, .4).toes.z > .85);
    assert.ok(hop(rabbit, .4).foot.z > 2 - 1.2);
    assert.ok(hop(frog, .6, true).reach > hop(frog, .28, true).reach + .23);
});

test("a short hop leaves room for the webbing through toe-off and landing", () => {
    for (const span of [.35, .8, 1.4, 1.6, 1.8, 2.1, 5, 12]) {
        for (const returning of [true, false]) for (let i = 0; i <= 160; i++) {
            const distance = i / 160;
            const stride = attackStride({ distance, phase: distance, returning }, span, 1, "hop");
            for (const name of ["front_pawL", "hind_pawL"]) {
                const delta = new Vector3();
                const angle = stride.swing(name, delta, 2.42);
                const tip = stride.lift + delta.y - .8 * Math.sin(angle);
                assert.ok(tip >= -1e-8, `${name} below ground at ${distance} over ${span}`);
            }
        }
    }
});

test("a hop launches from both heels and rolls the toes only in the air", () => {
    for (const leg of [frog, rabbit]) {
        for (const back of [false, true]) {
            for (const contact of [0, 1]) {
                const stride = hop(leg, contact, back);
                for (const t of [.002, .006, .01]) {
                    const edge = hop(leg, contact ? 1 - t : t, back);
                    assert.ok(stride.foot.distanceTo(edge.foot) < .00001, "foot slid at handoff");
                    assert.ok(edge.toes.distanceTo(new Vector3(0, 0, 1)) < .00001);
                }
            }
        }
    }
    for (let i = 0; i <= 200; i++) {
        const distance = i / 200;
        const left = new Vector3(), right = new Vector3();
        const stride = attackStride({ distance, returning: false, phase: distance }, 5, 1, "hop");
        assert.equal(stride.swing("hind_pawL", left, 2.42), stride.swing("hind_pawR", right, 2.42));
        assert.deepEqual(left, right);
        assert.ok(left.y >= 0 && left.y < .55 && left.z >= -1.7 && left.z < .65);
    }
});
