import assert from "node:assert/strict";
import test from "node:test";
import { Quaternion, Vector3 } from "three";
import { attackSupports, plantAttackFeet } from "./pet-attack-stance";
import { attackStride, bendAttackStride, strideWindow, type Footwork } from "./pet-attack-stride";

test("the lifted foreleg of a short animal eases into extension without pulling the trunk down", () => {
    // Ember Mole, rounded to the nearest millimetre in model space.
    const rest = new Map([
        ["pelvis", new Vector3(0, .323, -.268)],
        ["spine", new Vector3(0, .302, .010)],
        ["chest", new Vector3(0, .280, .288)],
        ["front_upperL", new Vector3(.169, .280, .288)],
        ["front_lowerL", new Vector3(.169, .180, .250)],
        ["front_pawL", new Vector3(.169, .083, .331)],
    ]);
    const legs = attackSupports(rest, new Map(), true);
    assert.equal(legs.length, 1);
    const hip = { point: rest.get("pelvis")!, angle: new Quaternion() };
    const shoulder = { point: rest.get("chest")!, angle: new Quaternion() };
    let prior: Quaternion | undefined;
    for (let i = 0; i <= 100; i++) {
        const pose = new Map<string, Quaternion>();
        const drop = plantAttackFeet(pose, legs, hip, shoulder, 0, undefined, (_, paw) => {
            paw.y += .107;
            paw.z += .11 + .001 * i;
            return 0;
        });
        assert.ok(drop < .00001, "a free paw pulled down the body");
        const next = pose.get("front_lowerL")!;
        if (prior) assert.ok(next.angleTo(prior) < .025, "the elbow snapped straight");
        prior = next;
    }
});

function swing(stride: ReturnType<typeof attackStride>, name: string) {
    const shift = { x: 0, y: 0, z: 0 };
    stride.swing(name, shift);
    return shift;
}

test("the beetles and crab alternate prints in the order the legs attach to the shell", () => {
    for (const style of ["tripod", "scuttle"] as const) {
        const leading = ["leg_rear_footL", "leg_mid_footR", "leg_front_footL"];
        if (style === "scuttle") leading.splice(2, 1, "leg_outer_footL", "leg_front_footR");
        for (const returning of [true, false]) {
            const step = attackStride({ returning, distance: .023, phase: .1 }, 2, 1, style);
            assert.equal(step.lift, 0);
            for (const leg of leading) {
                const opposite = leg.slice(0, -1) + (leg.endsWith("L") ? "R" : "L");
                assert.ok(swing(step, returning ? opposite : leg).y > 0);
                assert.equal(swing(step, returning ? leg : opposite).y, 0);
            }
        }
    }
});

test("a heavy attacker spreads its paws and folds its hind legs on a low bound", () => {
    const step = { returning: false, distance: .5, phase: .5 };
    const heavy = attackStride(step, 3, 1, "heavy");
    const light = attackStride(step, 3, 1, "bound");
    const front = swing(heavy, "front_pawL"), back = swing(heavy, "hind_pawL");
    assert.ok(front.z > .13 && back.z < -.1);
    assert.ok(front.y > back.y && back.y > .18);
    assert.ok(heavy.lift > .2 && heavy.lift < light.lift);
    const landing = attackStride({ ...step, distance: .982 }, 3, 1, "heavy");
    assert.ok(swing(landing, "hind_pawL").y > 0);
    assert.ok(swing(landing, "hind_pawR").y < 1e-8);
});

test("a low reptile coils at the hip without kneeling on the floor", () => {
    const step = { distance: .046, phase: .1, returning: false };
    const lizard = attackStride(step, 6, 1, "sprawl");
    const wolf = attackStride(step, 6, 1, "bound");
    assert.ok(lizard.sink > .03 && lizard.sink < .4 * wolf.sink);
    assert.deepEqual(swing(lizard, "hind_pawL"), swing(wolf, "hind_pawL"));
    assert.ok(swing(lizard, "hind_pawL").y > 0);
});

test("low steps keep claws and pads above the ground as the toe rolls", () => {
    const styles: Footwork[] = ["tripod", "scuttle", "heavy", "run", "bound", "sprawl"];
    for (const style of styles) for (const returning of [false, true]) {
        for (const span of [.08, .28, .6, 1.1, 1.9, 2.2]) {
            for (let i = 0; i <= 120; i++) {
                const distance = i / 120;
                const stride = attackStride({ distance, phase: distance, returning }, span, 1, style);
                const delta = new Vector3();
                const foot = style === "tripod" || style === "scuttle" ? "leg_front_footL"
                    : style === "run" ? "hind_pawL" : "front_pawL";
                const curl = stride.swing(foot, delta);
                assert.ok(stride.lift + delta.y >= .45 * Math.sin(curl) - 1e-8, style + " " + span);
            }
        }
    }
});

test("each planted toe stays over its print through release, landing and a diagonal retreat", () => {
    const forms: [Footwork, string[]][] = [
        ["tripod", ["leg_front_footL", "leg_mid_footL"]],
        ["scuttle", ["leg_outer_footR", "leg_front_footR"]],
        ["heavy", ["front_pawL", "front_pawR", "hind_pawL", "hind_pawR"]],
        ["run", ["hind_pawL", "hind_pawR"]],
        ["hop", ["hind_pawL", "front_pawR"]],
        ["bound", ["hind_pawR", "front_pawL"]],
        ["sprawl", ["hind_pawR", "front_pawL"]],
    ];
    for (const [style, paws] of forms) for (const returning of [true, false]) for (const angle of [.17, 1.2, 2.8]) {
        for (const span of [.61, 2.8, 5.4, 8.1]) {
            const planted = new Map<string, number[]>();
            let checks = 0;
            for (let i = 0; i <= 720; i++) {
                const distance = i / 720;
                const stride = attackStride({ distance, returning, phase: distance }, span, 1, style, undefined, angle);
                for (const name of paws) {
                    const delta = swing(stride, name);
                    if (stride.lift + delta.y > 1e-10) {
                        planted.delete(name);
                        continue;
                    }
                    const path = (returning ? -1 : 1) * span * distance;
                    const x = delta.x + path * Math.sin(angle), z = delta.z + path * Math.cos(angle);
                    const print = planted.get(name);
                    if (!print) planted.set(name, [x, z]);
                    else {
                        assert.ok(Math.hypot(x - print[0], z - print[1]) < 1e-8, style + " " + name + " " + distance);
                        checks++;
                    }
                }
            }
            assert.ok(checks > 5);
        }
    }
    assert.equal(strideWindow(.34), null);
    assert.equal(strideWindow(.54), null);
    assert.equal(strideWindow(.74), null);
    assert.equal(strideWindow(.995), null);
});

test("a curved approach and return hold each print while the body turns across the angle seam", () => {
    // The route is in arena units while the solve is in the pet's own units.
    const curve = {
        length: 6,
        sample(t: number) {
            const a = Math.PI + .6 * (t - .5);
            const dx = Math.sin(a), dz = Math.cos(a);
            return { x: -10 * dz, z: 10 * dx, dx, dz };
        },
    };
    const styles: Footwork[] = ["run", "bound", "heavy", "hop", "tripod", "scuttle", "sprawl"];
    for (const style of styles) for (const returning of [false, true]) for (const span of [1.65, 5, 11]) {
        const points = new Map<string, Vector3>();
        const feet = style === "tripod" || style === "scuttle" ? ["leg_mid_footL", "leg_mid_footR"]
            : style === "run" ? ["hind_pawL", "hind_pawR"] : ["front_pawR", "hind_pawL"];
        let checks = 0;
        for (let i = 0; i <= 540; i++) {
            const distance = i / 540, step = { distance, phase: distance, returning };
            const here = curve.sample(returning ? 1 - distance : distance);
            const bend = bendAttackStride(curve, step, span, 1, style);
            const stride = attackStride(step, span, 1, style, undefined, 0, false, bend);
            for (const name of feet) {
                const delta = new Vector3();
                stride.swing(name, delta);
                if (delta.y + stride.lift > 1e-10) {
                    points.delete(name);
                    continue;
                }
                // Deliberately offset from the pivot. A steady ankle under
                // a turning torso is insufficient if the claws still sweep.
                delta.x += name.endsWith("L") ? .4 : -.4;
                delta.z += name.startsWith("front") ? .9 : -.75;
                delta.applyAxisAngle(new Vector3(0, 1, 0), bend.yaw).multiplyScalar(curve.length / span);
                delta.x += here.x;
                delta.z += here.z;
                const point = points.get(name);
                if (point) {
                    assert.ok(point.distanceTo(delta) < 1e-8, style + " " + name + " " + distance);
                    checks++;
                } else points.set(name, delta);
            }
        }
        assert.ok(checks > 5);
    }
});
