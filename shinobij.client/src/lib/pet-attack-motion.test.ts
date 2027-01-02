import assert from "node:assert/strict";
import test from "node:test";
import {
    AnimationClip, AnimationMixer, Bone, Float32BufferAttribute, Group, LoopOnce, Quaternion, QuaternionKeyframeTrack, Skeleton,
    SkinnedMesh, Vector3, VectorKeyframeTrack,
} from "three";
import { createPetSecondaryMotion } from "./pet-secondary-motion";
import { createPetAttackMotion } from "./pet-attack-motion";
import { createPetTurnSteps } from "./pet-turn-steps";
import { showdownAttackPhase, showdownAttackRhythm, showdownMeleeDrive } from "./pet-showdown-choreography";
import { advancePetAnimationMixer, preparePetAnimationPhase, transitionPetAnimation } from "./pet-animation-lifecycle";
import { petDashLanding, attackClipWindow, petReactionWindow, crossingBodyYaw } from "./pet-combat-performance";

// Celestial Lion's pivots in model space, with neither skin nor textures
// needed. Rounding here leaves the stance independent of delivery precision.
function lion(plume = false) {
    const scene = new Group();
    scene.name = "Companion";
    const bones: Bone[] = [];
    const joint = (name: string, parent: string, x: number, y: number, z: number) => {
        const bone = new Bone();
        bone.name = name;
        const pivot = scene.getObjectByName(parent)!;
        bone.position.set(x, y, z).sub(pivot.getWorldPosition(new Vector3()));
        pivot.add(bone);
        bones.push(bone);
    };
    joint("root", "Companion", 0, 0, 0);
    joint("pelvis", "root", 0, .514, -.352);
    joint("spine", "pelvis", 0, .528, -.103);
    joint("chest", "spine", 0, .542, .184);
    joint("neck", "chest", 0, .651, .243);
    joint("head", "neck", 0, .813, .316);
    joint("tail_1", "pelvis", 0, .472, -.497);
    joint("tail_2", "tail_1", 0, .249, -.682);
    joint("tail_3", "tail_2", 0, .131, -.871);
    for (const side of ["L", "R"]) {
        const s = side === "L" ? 1 : -1;
        joint("front_upper" + side, "chest", .126 * s, .542, .184);
        joint("front_lower" + side, "front_upper" + side, .126 * s, .31, .129);
        joint("front_paw" + side, "front_lower" + side, .126 * s, .078, .207);
        joint("hind_upper" + side, "pelvis", .103 * s, .514, -.352);
        joint("hind_lower" + side, "hind_upper" + side, .103 * s, .355, -.358);
        joint("hock" + side, "hind_lower" + side, .103 * s, .207, -.556);
        joint("hind_paw" + side, "hock" + side, .103 * s, .078, -.534);
        joint("wing_upper" + side, "chest", .089 * s, .631, .162);
        joint("wing_mid" + side, "wing_upper" + side, .198 * s, 1.095, -.003);
        joint("wing_tip" + side, "wing_mid" + side, .341 * s, .804, -.335);
    }
    const mesh = new SkinnedMesh();
    if (plume) {
        const tail = bones.findIndex(bone => bone.name === "tail_3");
        mesh.geometry.setAttribute("position", new Float32BufferAttribute([0, .053, -.948], 3));
        mesh.geometry.setAttribute("skinIndex", new Float32BufferAttribute([0, tail, 0, 0], 4));
        mesh.geometry.setAttribute("skinWeight", new Float32BufferAttribute([0, 1, 0, 0], 4));
    }
    scene.add(mesh);
    scene.updateMatrixWorld(true);
    mesh.bind(new Skeleton(bones));
    // Keep a flexed heel and an off-centre shoulder in the starting stance.
    const pitch = (name: string, angle: number) => new QuaternionKeyframeTrack(
        name + ".quaternion", [0], new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), angle).toArray(),
    );
    const idle = new AnimationClip("idle", 1, [
        new VectorKeyframeTrack("root.position", [0], [0, -.01, 0]),
        pitch("hind_upperL", -.35), pitch("hind_lowerL", .36),
        pitch("hind_upperR", -.35), pitch("hind_lowerR", .36),
        new QuaternionKeyframeTrack("spine.quaternion", [0], [0, .025, 0, Math.sqrt(1 - .025 ** 2)]),
    ]);
    const attack = createPetAttackMotion(scene, idle, "mythic-15", "quadruped")!;
    const mixer = new AnimationMixer(scene);
    const play = (clip: AnimationClip) => {
        mixer.stopAllAction();
        const action = mixer.clipAction(clip).reset().setLoop(LoopOnce, 1).play();
        action.paused = true;
        return (t: number) => {
            action.time = t * clip.duration;
            mixer.update(0);
            scene.updateMatrixWorld(true);
        };
    };
    const point = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3());
    return { attack, play, point, idle, mixer, scene };
}

test("a knocked-out winged lion yields through its joints and stays on the original paw prints", () => {
    const { attack, idle, point, play } = lion(true);
    play(idle)(0);
    const feet = ["front_pawL", "front_pawR", "hind_pawL", "hind_pawR"];
    const landmarks = [...feet, "pelvis", "head", "tail_3", "wing_tipL"];
    const ready = new Map(landmarks.map(key => [key, point(key)]));
    // The archived take has root motion. The live actor must not play
    // that displacement a second time over its arena position.
    const archived = new AnimationClip("death", 1.36, [
        new VectorKeyframeTrack("root.position", [0, .5, 1.36], [0, 0, 0, 0, .4, -.2, 0, -.6, 0]),
    ]);
    const before = JSON.stringify(archived);
    const clip = attack(archived, false);
    assert.equal(clip, attack(archived, false, { distance: 1, time: .2 }));
    assert.equal(clip.duration, archived.duration);
    assert.notEqual(clip, archived);
    const pose = play(clip);
    pose(0);
    for (const key of landmarks) assert.ok(ready.get(key)!.distanceTo(point(key)) < .0001, key);
    let last = point("head");
    for (let i = 1; i <= 200; i++) {
        pose(i / 200);
        for (const key of feet) assert.ok(ready.get(key)!.distanceTo(point(key)) < .001, key + " at " + i);
        const head = point("head");
        assert.ok(head.distanceTo(last) < .027, "abrupt head change at " + i);
        last = head;
    }
    assert.ok(point("head").y < ready.get("head")!.y - .16);
    assert.ok(point("pelvis").y < ready.get("pelvis")!.y - .09);
    for (const key of ["head", "wing_tipL", "tail_3"]) {
        const rest = point(key);
        assert.ok(ready.get(key)!.distanceTo(rest) > .04);
        pose(.9);
        assert.ok(point(key).distanceTo(rest) < .0001);
        pose(1);
    }
    assert.equal(JSON.stringify(archived), before);
});

test("a tentacled body settles onto its arms without an invented paw track or a rigid roll", () => {
    const scene = new Group();
    scene.name = "Companion";
    const bones = ["root", "pelvis", "head", "curl_0_0L", "curl_0_0R", "curl_3_1R"].map(name => {
        const bone = new Bone();
        bone.name = name;
        return bone;
    });
    scene.add(bones[0]);
    bones[0].add(bones[1]);
    bones[1].add(...bones.slice(2));
    const mesh = new SkinnedMesh();
    scene.add(mesh);
    scene.updateMatrixWorld(true);
    mesh.bind(new Skeleton(bones));
    const idle = new AnimationClip("idle", 1, [new VectorKeyframeTrack("root.position", [0], [0, .15, 0])]);
    const fit = createPetAttackMotion(scene, idle, "legendary-20", "swimmer")!;
    assert.deepEqual(fit.groundedFeet, []);
    const clip = fit(new AnimationClip("death", 1, []), false);
    assert.ok(!clip.tracks.some(track => /paw|foot/.test(track.name)));
    const mixer = new AnimationMixer(scene);
    const action = mixer.clipAction(clip).setLoop(LoopOnce, 1).play();
    action.paused = true;
    action.time = .92;
    mixer.update(0);
    assert.ok(bones[0].position.y < .09);
    assert.ok(bones[3].quaternion.angleTo(bones[4].quaternion) > .23);
    assert.ok(bones[5].quaternion.angleTo(new Quaternion()) > .13);
    assert.ok(bones[1].quaternion.angleTo(new Quaternion()) < .3);
});

test("a low tail plume clears the floor while the supporting paws and release pose stay fixed", () => {
    const full = lion(true), control = lion();
    const point = new Vector3();
    const under = (hero: ReturnType<typeof lion>) => {
        // A long tuft weighted to the last bone. The visible surface is
        // lower than the skeleton, even when the heel solve is exact.
        const tip = hero.scene.getObjectByName("tail_3")!;
        return point.set(0, -.078, -.077).applyMatrix4(tip.matrixWorld).y;
    };
    let lowest = Infinity, change = 0;
    for (const name of ["guard", "slam", "attack", "gallop"]) {
        const clip = new AnimationClip(name, 1, []);
        const travel = (time: number) => name === "guard" ? false :
            name === "gallop" ? { distance: 3, time, steps: 2 } : { distance: 2.1, time };
        const pose = (hero: ReturnType<typeof lion>) => {
            const seek = hero.play(hero.attack(clip, false, travel(0)));
            return (t: number) => {
                hero.attack(clip, false, travel(t));
                seek(t);
            };
        };
        const a = pose(full), b = pose(control);
        for (let i = 0; i <= 120; i++) {
            a(i / 120);
            b(i / 120);
            const floor = under(full);
            lowest = Math.min(lowest, floor);
            change = Math.max(change, floor - under(control));
            assert.ok(floor > 0, name + " tail through stage at " + i + ": " + floor);
            for (const joint of ["pelvis", "head", "hind_pawL", "hind_pawR", "front_pawL", "front_pawR"]) {
                assert.ok(full.point(joint).distanceTo(control.point(joint)) < .000001, name + " moved " + joint);
            }
            // Guard ends held low. The other three takes return to idle.
            if (i === 120 && name === "guard") assert.ok(floor > under(control), "support the held tail");
            else if (i === 0 || i === 120) assert.ok(Math.abs(floor - under(control)) < .000001, name + " at " + i);
        }
    }
    assert.ok(lowest < .04 && change > .01);
});

test("tail follow-through clears the floor after motion blending and restores the underlying take", () => {
    const { scene, attack, play } = lion(true);
    const ink = new Group();
    const outline = new Bone();
    outline.name = "tail_1";
    ink.add(outline);
    const spring = createPetSecondaryMotion(scene, ink, "Wind", "mythic-15");
    const root = scene.getObjectByName("tail_1")!, end = scene.getObjectByName("tail_3")!;
    const strike = new AnimationClip("slam", 1, []);
    const seek = play(attack(strike, false, { distance: 2.3, time: 0 }));
    const point = new Vector3();
    let swing = 0;
    for (let i = 0; i <= 75; i++) {
        const time = i / 75;
        attack(strike, false, { distance: 2.3, time });
        seek(time);
        const neutral = root.quaternion.clone();
        const frame = { time, delta: 1 / 60, drive: time > .31 && time < .82 ? 1.4 : 0,
            charge: 0, recoil: 0, resting: false, fallen: false, travelClip: false };
        spring.apply(frame);
        const posed = root.quaternion.clone();
        swing = Math.max(swing, posed.angleTo(neutral));
        assert.ok(end.localToWorld(point.set(0, -.078, -.077)).y > 0, "lingering swing at " + time);
        assert.ok(outline.quaternion.equals(posed));
        spring.restore();
        assert.ok(root.quaternion.equals(neutral) && outline.quaternion.equals(neutral));
        spring.apply({ ...frame, delta: 0 });
        assert.ok(root.quaternion.equals(posed), "paused tail drift");
        spring.restore();
    }
    assert.ok(swing > .03);
});

test("Tidal Selkie makes one pull, trails the wrist and reverses to return", () => {
    const scene = new Group();
    scene.name = "Companion";
    const bones = [
        ["root", 0], ["pelvis", .2], ["spine", .3], ["chest", .35], ["neck", .4], ["head", .5],
        ["front_upperL", .3], ["front_lowerL", .18], ["front_pawL", .04], ["hind_pawL", .38],
    ] as const;
    const joints = bones.map(([name, y]) => {
        const joint = new Bone();
        joint.position.y = y;
        joint.name = name;
        return joint;
    });
    const mesh = new SkinnedMesh();
    scene.add(mesh, ...joints);
    scene.updateMatrixWorld(true);
    mesh.bind(new Skeleton(joints));
    const idle = new AnimationClip("idle", 1, [new VectorKeyframeTrack("root.position", [0], [0, 0, 0])]);
    const take = new AnimationClip("swipe", 1, []);
    const motion = createPetAttackMotion(scene, idle, "starter-water-r", "quadruped")!;
    assert.deepEqual(motion.groundedFeet, []);
    const sample = (time: number) => {
        const clip = motion(take, false, { time, distance: 5 });
        const pose = (joint: string) => new Quaternion().fromArray(
            clip.tracks.find(track => track.name === joint + ".quaternion")!.values,
        ).normalize();
        return { shoulder: pose("front_upperL"), wrist: pose("front_lowerL") };
    };
    for (const [from, to, direction] of [[.28, .63, 1], [.68, 1, -1]]) {
        let peak = 0, wristPeak = 0, leading = 0, trailing = 0;
        let last = sample(from);
        for (let t = from + .005; t <= to; t += .005) {
            const current = sample(t);
            assert.ok(current.shoulder.angleTo(last.shoulder) < .065, "smooth shoulder at " + t);
            if (current.shoulder.y * direction > peak) {
                peak = current.shoulder.y * direction;
                leading = t;
            }
            if (Math.abs(current.wrist.x) > wristPeak) {
                wristPeak = Math.abs(current.wrist.x);
                trailing = t;
            }
            last = current;
        }
        assert.ok(peak > .12, "a distinct sweep in the direction of travel");
        assert.ok(wristPeak > .065 && trailing > leading && trailing < leading + .085, "trailing wrist");
    }
    assert.ok(sample(1).wrist.angleTo(sample(0).wrist) < 1e-6, "restore the idle at the end of the stroke");
    const release = sample(.44);
    sample(.92);
    assert.deepEqual(sample(.44), release);
    assert.equal(take.tracks.length, 0);
});

test("the eel and minnow drive a single travelling bend through the small tail joints", () => {
    for (const [id, length] of [["standard-34", 9], ["standard-32", 6]] as const) {
        const scene = new Group();
        scene.name = "Companion";
        const bones: Bone[] = [];
        const bone = (name: string, parent: Group | Bone, z: number) => {
            const joint = new Bone();
            joint.name = name;
            joint.position.z = z;
            bones.push(joint);
            parent.add(joint);
            return joint;
        };
        const root = bone("root", scene, 0);
        const hips = bone("pelvis", root, 0);
        hips.position.y = .26;
        const spine = bone("spine", hips, .16);
        const chest = bone("chest", spine, .18);
        const neck = bone("neck", chest, .09);
        bone("head", neck, .11);
        const links: Bone[] = [];
        for (let i = 0; i < length; i++) {
            const name = i === length - 1 ? "fluke" : i % 2 || i > 4 ? "tail_flex_" + i : "tail_" + (i / 2 + 1);
            links.push(bone(name, links.at(-1) ?? hips, -.12));
        }
        const mesh = new SkinnedMesh();
        scene.add(mesh);
        scene.updateMatrixWorld(true);
        // A skin is free to store its indices in a different order from
        // the hierarchy. A stroke must still propagate toward the fin.
        mesh.bind(new Skeleton(bones.sort((a, b) => a.name.localeCompare(b.name))));
        const idle = new AnimationClip("idle", 1, [
            new VectorKeyframeTrack("root.position", [0], [0, .02, 0]),
            ...links.map((link, i) => new QuaternionKeyframeTrack(link.name + ".quaternion", [0],
                new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), .11 * Math.sin(i)).toArray())),
        ]);
        const fit = createPetAttackMotion(scene, idle, id, "swimmer")!;
        assert.equal(fit.groundedFeet.length, 0);
        const mixer = new AnimationMixer(scene);
        for (const cast of [false, true]) {
            const source = new AnimationClip(cast ? "cast" : "attack", 1, []);
            const action = mixer.clipAction(fit(source, cast, !cast)).setLoop(LoopOnce, 1).play();
            action.paused = true;
            let highest = 0, lowest = 0, last = 0;
            const peaks = links.map(() => ({ yaw: 0, frame: 0 }));
            for (let frame = 0; frame <= 100; frame++) {
                action.time = frame / 100;
                mixer.update(0);
                scene.updateMatrixWorld(true);
                for (const [i, joint] of links.entries()) {
                    const heading = new Vector3(0, 0, -1).applyQuaternion(joint.getWorldQuaternion(new Quaternion()));
                    const yaw = Math.atan2(heading.x, -heading.z);
                    assert(Math.abs(yaw) < .98, id + " folded back");
                    assert(joint.quaternion.angleTo(new Quaternion()) < .52, id + " pinched bend");
                    if (yaw > peaks[i].yaw) peaks[i] = { yaw, frame };
                    if (i === length - 1) {
                        highest = Math.max(highest, yaw);
                        lowest = Math.min(lowest, yaw);
                        assert(Math.abs(yaw - last) < .17, id + " tail snapped");
                        last = yaw;
                    }
                }
            }
            assert(highest > .32 && lowest < -.32, id + " needs a stroke to both sides");
            assert(new Set(peaks.map(peak => peak.frame)).size >= 4, id + " locked tail");
            mixer.stopAllAction();
        }
    }
});

test("the lion steps into a new facing in diagonal pairs and holds every turn on pause", () => {
    for (const target of [-1.12, -.33, .17, 1.49, 2.9]) {
        const { scene, attack, play, point, idle } = lion();
        const base = new Group();
        base.add(scene);
        scene.position.z = .037;
        base.position.set(.42, .08, -.93);
        base.scale.setScalar(2);
        play(idle)(0);
        // The delivered models have scale and axis helpers between anatomical
        // joints. Test against that hierarchy, including zero-length parents.
        const helpers: Group[] = [];
        for (const name of ["hind_pawR", "hind_pawL", "hind_lowerR", "front_lowerL", "front_pawR"]) {
            const limb = scene.getObjectByName(name)!;
            const pivot = new Group(), rest = new Group();
            pivot.name = "bank_" + name;
            pivot.position.copy(limb.position);
            limb.position.setScalar(0);
            pivot.scale.setScalar(.73);
            rest.scale.setScalar(1 / .73);
            pivot.rotation.x = .42;
            rest.rotation.x = -.42;
            limb.parent!.add(pivot);
            pivot.add(rest);
            rest.add(limb);
            helpers.push(pivot);
        }
        const feet = attack.groundedFeet;
        assert.equal(feet.length, 4);
        const pivot = createPetTurnSteps(scene, null, feet)!;
        const before = feet.map(point);
        const raised = new Set<string>();
        const y = new Vector3(0, 1, 0);
        const after = before.map(p => p.clone().sub(base.position).applyAxisAngle(y, target).add(base.position));
        const limit = Math.PI / 10;
        // A run one tick away must not interrupt the first planted pair.
        assert.equal(pivot.advance(0, target, 1 / 30, limit, 1 / 30), 0);
        pivot.apply(base);
        assert.deepEqual(feet.map(point), before);
        let simultaneous = false;
        for (let i = 0; i < 45; i++) {
            pivot.restore();
            const yaw = base.rotation.y;
            const next = pivot.advance(yaw, target, 1 / 90, limit);
            assert.ok(Math.abs(next - yaw) <= limit + 1e-6);
            base.rotation.y = next;
            pivot.apply(base);
            for (const helper of helpers) assert.equal(helper.rotation.x, .42);
            const pose = feet.map(point);
            let count = 0;
            feet.forEach((foot, index) => {
                const p = pose[index];
                if (p.y > before[index].y + .00001) {
                    count++;
                    raised.add(foot);
                } else {
                    const drift = Math.min(p.distanceTo(before[index]), p.distanceTo(after[index]));
                    assert.ok(drift < .0001, foot + " skidded by " + drift + " at " + target + " frame " + i);
                }
            });
            if (count === 2) simultaneous = true;
            pivot.restore();
            assert.equal(pivot.advance(next, target, 0, limit), next);
            pivot.apply(base);
            feet.forEach((foot, index) => assert.ok(point(foot).distanceTo(pose[index]) < .000001));
        }
        assert.equal(raised.size, 4);
        assert.ok(simultaneous);
        assert.ok(Math.abs(base.rotation.y - target) < .00001);
        pivot.reset();
        feet.forEach((foot, index) => assert.ok(point(foot).distanceTo(after[index]) < .00001));
    }
    assert.equal(createPetTurnSteps(new Group(), null, []), null);
});

test("Celestial Lion takes the hit through the neck and haunches with paws planted and wing tips trailing", () => {
    const { attack, idle, play, point } = lion();
    play(idle)(0);
    const feet = ["front_pawL", "front_pawR", "hind_pawL", "hind_pawR"];
    const points = [...feet, "head", "wing_tipL", "tail_3", "pelvis"];
    const ready = new Map(points.map(key => [key, point(key)]));
    const displacement = (key: string) => ready.get(key)!.distanceTo(point(key));
    const bank = new AnimationClip("idle_hitreact1", .563, []);
    const clip = attack(bank, false);
    assert.equal(clip.name, bank.name);
    assert.equal(clip.duration, bank.duration);
    assert.equal(attack(bank, false), clip);
    const sample = play(clip);
    let head = 0, wings = 0, tail = 0, early = 0;
    for (let i = 0; i <= 200; i++) {
        sample(i / 200);
        for (const paw of feet) assert.ok(displacement(paw) < .0005, paw + " slipped at " + i);
        if (i === 0 || i === 200) {
            for (const key of points) assert.ok(displacement(key) < .00001, key + " changed at the handoff");
        }
        if (i === 28) {
            assert.ok(point("head").z < ready.get("head")!.z - .035);
            early = displacement("wing_tipL");
        }
        if (i === 46) assert.ok(point("pelvis").y < ready.get("pelvis")!.y - .04);
        head = Math.max(head, displacement("head"));
        wings = Math.max(wings, displacement("wing_tipL"));
        tail = Math.max(tail, displacement("tail_3"));
    }
    assert.ok(head > .06 && head < .23, "head displacement " + head);
    assert.ok(wings > early + .05, "wing must follow the neck");
    assert.ok(tail > .042, "the tail should carry the impulse");
    assert.equal(bank.tracks.length, 0);
});

test("the lion retains its turned shoulder and heel positions at both ends of an attack or run", () => {
    const { attack, idle, point, play } = lion();
    const keys = ["head", "neck", "front_pawR", "hind_pawL", "wing_tipL", "tail_3"];
    play(idle)(0);
    const ready = new Map(keys.map(key => [key, point(key)]));
    for (const kind of ["cast", "bite", "swipe", "gallop"]) {
        const clip = new AnimationClip(kind, 1.25, []);
        for (const time of [0, 1]) {
            const pose = attack(clip, kind === "cast", {
                distance: 1.72, time, steps: kind === "gallop" ? 2 : undefined,
            });
            play(pose)(time);
            for (const key of keys) assert.ok(point(key).distanceTo(ready.get(key)!) < .00001,
                kind + " shifted " + key + " at " + time);
        }
    }
});

test("a brace, a full breath and a victory call all begin with the lion's feet in idle", () => {
    const { attack, idle, point, play } = lion();
    play(idle)(0);
    const feet = ["front_pawL", "front_pawR", "hind_pawL", "hind_pawR"];
    const landmarks = [...feet, "head", "pelvis", "wing_tipR", "tail_3"];
    const ready = new Map(landmarks.map(key => [key, point(key)]));
    const change = (name: string) => ready.get(name)!.distanceTo(point(name));
    for (const kind of ["guard", "rest", "victory"]) {
        const bank = new AnimationClip(kind, .97, []);
        const clip = attack(bank, false);
        assert.equal(clip.duration, bank.duration);
        assert.equal(clip, attack(bank, false, { time: .5, distance: 10 }));
        assert.equal(bank.tracks.length, 0);
        const pose = play(clip);
        let wings = 0, head = 0, tail = 0;
        for (let i = 0; i <= 200; i++) {
            pose(i / 200);
            for (const key of feet) assert.ok(change(key) < .0005, kind + " displaced " + key);
            if (i === 0 || (kind === "rest" && i === 200)) {
                for (const key of landmarks) assert.ok(change(key) < .00001, kind + " changed " + key + " at handoff");
            }
            if (i === 50 && kind === "guard") assert.ok(point("pelvis").y < ready.get("pelvis")!.y - .04);
            if (i === 96 && kind === "victory") assert.ok(point("head").y > ready.get("head")!.y + .03);
            if (kind === "rest") head = Math.max(head, change("head"));
            wings = Math.max(wings, change("wing_tipR"));
            tail = Math.max(tail, change("tail_3"));
        }
        if (kind === "rest") assert.ok(head > .015, "a breath should lift the chin");
        assert.ok(wings > .02, kind + " missing wing movement");
        assert.ok(tail > .02, kind + " missing tail movement");
    }
});

test("a frozen defender keeps its live pose until the recoil clock advances", () => {
    const { attack, play, point, idle, mixer } = lion();
    const before = attack(new AnimationClip("roar", 1, []), true);
    play(before)(.37);
    const tip = point("wing_tipR");
    const after = attack(new AnimationClip("idle_hitreact1", .5, []), false);
    const hit = mixer.clipAction(after).reset();
    transitionPetAnimation(hit, mixer.clipAction(before), .06, false);
    for (const progress of [0, 0, 0, .06, .12, .5, 1]) {
        const window = petReactionWindow(progress)!;
        preparePetAnimationPhase(hit, window.start, window.end, progress);
        advancePetAnimationMixer(mixer, 0, window.blend);
        if (!progress) assert.ok(point("wing_tipR").distanceTo(tip) < .00001);
        if (progress === .06) assert.equal(hit.getEffectiveWeight(), .5);
        if (progress >= .12) assert.equal(hit.getEffectiveWeight(), 1);
    }
    const final = point("wing_tipR");
    play(idle)(0);
    assert.ok(final.distanceTo(point("wing_tipR")) < .00001);
    assert.equal(petReactionWindow(undefined), null);
});

test("a short slither unwinds a resting coil in stages and returns to it without changing the field cycle", () => {
    const scene = new Group();
    scene.name = "Companion";
    const bones: Bone[] = [];
    for (const name of ["root", "pelvis", "head", "tail_flex_9"]) {
        const bone = new Bone();
        bone.name = name;
        (name === "root" ? scene : name === "pelvis" ? bones[0] : bones[1]).add(bone);
        bones.push(bone);
    }
    const mesh = new SkinnedMesh();
    scene.add(mesh);
    scene.updateMatrixWorld(true);
    mesh.bind(new Skeleton(bones));
    const tail = bones[3], axis = new Vector3(0, 1, 0);
    const rest = new Quaternion().setFromAxisAngle(axis, .72);
    const bend = new Quaternion().setFromAxisAngle(axis, -.66);
    const idle = new AnimationClip("idle", 1, [
        new QuaternionKeyframeTrack(tail.name + ".quaternion", [0], rest.toArray()),
    ]);
    const gallop = new AnimationClip("gallop", .61, [
        new VectorKeyframeTrack("root.position", [0, .305, .61], [0, 0, 0, 0, .15, 0, 0, 0, 0]),
        new QuaternionKeyframeTrack(tail.name + ".quaternion", [0], bend.toArray()),
    ]);
    const before = gallop.tracks.map(track => Array.from(track.values));
    const motion = createPetAttackMotion(scene, idle, "rare-6", "serpentine")!;
    const pose = (time: number, steps = 1) => motion(gallop, false, { time, steps, distance: 2.5 });
    const clip = pose(0);
    assert.notEqual(clip, gallop);
    const mixer = new AnimationMixer(scene);
    const action = mixer.clipAction(clip).play();
    action.paused = true;
    for (const steps of [1, 3]) {
        let last = rest.clone();
        for (let i = 0; i <= 120; i++) {
            assert.equal(pose(i / 120, steps), clip);
            mixer.update(0);
            assert.ok(last.angleTo(tail.quaternion) < .07);
            last = tail.quaternion.clone();
            if (i === 0 || i === 120) assert.ok(rest.angleTo(last) < .001);
            if (i === 60) {
                assert.ok(rest.angleTo(last) > .4 && bend.angleTo(last) > .4);
                assert.ok(Math.abs(bones[0].position.y - .15) < .001);
            }
        }
    }
    assert.deepEqual(gallop.tracks.map(track => Array.from(track.values)), before);
});

test("a coiled attack never switches to a straight sprint between gathering and contact", () => {
    for (const phase of [0, .02, .13, .23, .67, .94, 1]) {
        assert.deepEqual(petDashLanding(phase, true), {
            start: attackClipWindow("windup")!.end, end: attackClipWindow("strike", true)!.start, blend: 1,
        });
    }
    assert.equal(petDashLanding(.23), null);
});

test("the last stride fans the lion's wings before impact even when the mixer clock freezes", () => {
    for (const speed of [1, 1.7]) {
        const { attack, mixer, play, point, idle } = lion();
        const clip = attack(new AnimationClip("attack", 1, []), false, true);
        const impact = attackClipWindow("strike", true)!;
        play(clip)(impact.start);
        const expected = point("wing_tipL");
        play(idle)(0);
        const folded = point("wing_tipL");
        const spread = folded.distanceTo(expected);
        assert.ok(spread > .2);
        const run = mixer.clipAction(idle);
        const strike = mixer.clipAction(clip).reset();
        transitionPetAnimation(strike, run, .1, false);
        let previous = folded;
        let halfway = 0;
        for (let i = 0; i <= 12; i++) {
            const p = i / 12;
            const approach = petDashLanding(p);
            if (!approach) continue;
            assert.equal(approach.start, attackClipWindow("windup")!.end);
            assert.equal(approach.end, impact.start);
            preparePetAnimationPhase(strike, approach.start, approach.end, p);
            advancePetAnimationMixer(mixer, p > .7 ? 0 : .035 / speed, approach.blend);
            const wing = point("wing_tipL");
            if (i === 7) halfway = wing.distanceTo(folded) / spread;
            assert.ok(wing.distanceTo(previous) < .36 * spread, "wing snapped at " + p);
            previous = wing;
        }
        assert.ok(halfway > .18 && halfway < .92);
        assert.ok(previous.distanceTo(expected) < .00001);
        assert.equal(run.getEffectiveWeight(), 0);
        assert.equal(strike.getEffectiveWeight(), 1);
    }
});

test("the lion's wing bends stay behind the face throughout short and long pounces", () => {
    const { attack, play, point } = lion();
    const source = new AnimationClip("bite", 1, []);
    for (const distance of [1.25, 2.76, 4.5]) {
        const sample = play(attack(source, false, { time: 0, distance }));
        for (let i = 20; i <= 68; i++) {
            const time = i / 100;
            attack(source, false, { time, distance });
            sample(time);
            const head = point("head");
            for (const side of ["L", "R"]) {
                const wrist = point("wing_mid" + side);
                assert.ok(head.z - wrist.z > .105, side + " wing crowded face at " + time);
                assert.ok(point("wing_tip" + side).z < wrist.z);
            }
        }
    }
});

test("the lion's claw cast lifts the lead paw, strikes through and rests it on its original print", () => {
    const { attack, play, point, idle } = lion();
    play(idle)(0);
    const feet = ["front_pawR", "hind_pawL", "hind_pawR"].map(key => ({ key, start: point(key) }));
    const lead = point("front_pawL");
    const cast = play(attack(new AnimationClip("swipe", 1.3, []), true));
    for (let i = 0; i <= 300; i++) {
        cast(i / 300);
        for (const { key, start } of feet) assert.ok(point(key).distanceTo(start) < .002, key + " slid at " + i);
        if (i === 102) {
            const swipe = point("front_pawL").sub(lead);
            assert.ok(swipe.y > .27 && swipe.z > .26, "release must lift and reach beyond the ready pose");
        }
    }
    assert.ok(point("front_pawL").distanceTo(lead) < .002);
});

test("Celestial Lion plants all four feet through Tempest Roar and releases through the neck and wings", () => {
    const { attack, play, point, idle } = lion();
    play(idle)(0);
    const feet = ["front_pawL", "front_pawR", "hind_pawL", "hind_pawR"].map(key => ({ key, start: point(key) }));
    const source = new AnimationClip("blast", 1.3, [new VectorKeyframeTrack("root.position", [0, .28, 1.3], [0, 0, 0, 0, .26, 0, 0, 0, 0])]);
    const bank = JSON.stringify(source);
    const clip = attack(source, true);
    assert.equal(attack(source, true), clip);
    assert.equal(clip.duration, source.duration);
    assert.equal(JSON.stringify(source), bank);
    const sample = play(clip);
    let previous: Vector3 | undefined;
    for (let i = 0; i <= 300; i++) {
        sample(i / 300);
        for (const { key, start } of feet) {
            assert.ok(point(key).distanceTo(start) < .002, key + " slid at sample " + i);
        }
        const line = point("chest").sub(point("pelvis"));
        assert.ok(Math.abs(line.y) < .06, "chest tipped at sample " + i);
        const head = point("head");
        if (previous) assert.ok(head.distanceTo(previous) < .018, "jump at sample " + i);
        previous = head;
    }
    sample(0);
    const height = point("pelvis").y, foldedWing = point("wing_midL").x, tail = point("tail_3");
    sample(.21);
    const pulledBack = point("head").z;
    assert.ok(point("pelvis").y < height - .035);
    sample(.34);
    assert.ok(point("head").z > pulledBack + .16);
    assert.ok(point("wing_midL").x > foldedWing + .13);
    sample(.47);
    assert.ok(point("tail_3").distanceTo(tail) > .045);
    sample(1);
    assert.ok(Math.abs(point("pelvis").y - height) < .0001);
});

test("travelling attacks tuck in the air and land before damage or the next idle", () => {
    const { attack, play, point } = lion();
    const source = new AnimationClip("attack", 1, []);
    const still = attack(source, false);
    const moving = attack(source, false, true);
    assert.notEqual(moving, still);
    assert.equal(attack(source, true, true), attack(source, true));
    const key = (time: number) => {
        const positions = (clip: AnimationClip) => {
            play(clip)(time);
            return ["pelvis", "front_pawL", "front_pawR", "hind_pawL", "hind_pawR"].map(point);
        };
        const planted = positions(still);
        return positions(moving).map((p, i) => p.sub(planted[i]));
    };
    for (const time of [0, .21, .34, .54, .6, .74, .99, 1]) {
        assert.ok(key(time).every(offset => offset.length() < .00001), "landing drift at " + time);
    }
    const [pelvis, fore, other, hind] = key(.47);
    assert.ok(pelvis.y > .045 && fore.y > pelvis.y && hind.y > pelvis.y);
    assert.ok(fore.z > .04 && fore.distanceTo(other) > .005);
    const [, backFore, , backHind] = key(.91);
    assert.ok(backFore.y > 0 && backHind.y > 0 && backHind.z < -.04);
});

test("a pushed-off paw stays on one arena point until lift and plants again on return", () => {
    const { attack, play, point, idle, mixer } = lion();
    const source = new AnimationClip("attack", 1, []);
    const paws = ["front_pawL", "front_pawR", "hind_pawL", "hind_pawR"];
    play(idle)(0);
    const marks = paws.map(point);
    const stride = attack(source, false, { distance: 1, time: 0 });
    const seek = play(stride);
    // Change opponents while the same action is cached. Include a short
    // point-blank attack and long diagonals with multiple support periods.
    for (const distance of [.13, .9, 1.92, 3.38, .9]) {
        const rhythm = showdownAttackRhythm({ weight: "light", delivery: "melee", superMove: false });
        for (const back of [false, true]) {
            const start = back ? rhythm.contactEnd : rhythm.dashStart;
            const end = back ? rhythm.recoverEnd : rhythm.contact;
            const window = back ? attackClipWindow("recover", true)! : petDashLanding(0, true)!;
            const last = new Map<string, Vector3>();
            const lifted = new Set<string>();
            let leading = false, trailing = false, plants = 0;
            for (let i = 0; i <= 240; i++) {
                const clock = start + (end - start) * i / 240;
                const t = i === 240 ? 1 : showdownAttackPhase(clock, rhythm, true);
                const time = window.start + (window.end - window.start) * t;
                const route = showdownMeleeDrive(clock, rhythm) * distance;
                assert.equal(attack(source, false, { distance, time }), stride);
                seek(time);
                const heights = paws.map((paw, index) => {
                    const v = point(paw).sub(marks[index]);
                    v.z += route;
                    assert.ok(v.y > -.0001, paw + " underground");
                    if (v.y > .001) lifted.add(paw);
                    if (v.y > .000002) {
                        last.delete(paw);
                    } else {
                        const print = last.get(paw);
                        if (print) {
                            assert.ok(print.distanceTo(v) < .0001, paw + " slid in stance");
                            plants++;
                        } else last.set(paw, v);
                    }
                    if (i === 0 || i === 240) assert.ok(Math.abs(route - v.z) < .0001);
                    return v.y;
                });
                leading ||= heights[0] > heights[2] + .003;
                trailing ||= heights[2] > heights[0] + .003;
            }
            assert.equal(lifted.size, 4);
            assert.ok(plants > 24);
            assert.ok(leading || trailing);
        }
    }
    assert.equal(source.tracks.length, 0);
    assert.equal(mixer.existingAction(stride)?.getClip(), stride);
});

test("a live leap opens the hind leg, reaches with the front paws and holds on hit-stop", () => {
    const { attack, play, point, idle, mixer } = lion();
    const source = new AnimationClip("bite", .8, []);
    play(idle)(0);
    const spread = () => point("front_pawL").z - point("hind_pawL").z;
    const stance = spread();
    const frame = { distance: 1.73, time: .44 };
    const take = attack(source, false, frame);
    const seek = play(take);
    seek(frame.time);
    assert.ok(spread() > stance + .1);
    const high = point("pelvis");
    assert.ok(high.y > .59);
    frame.time = .54;
    attack(source, false, frame);
    seek(frame.time);
    const nose = point("head"), paw = point("front_pawL");
    for (let i = 0; i < 4; i++) {
        attack(source, false, frame);
        advancePetAnimationMixer(mixer, 0);
        assert.ok(nose.distanceTo(point("head")) < 1e-6);
        assert.ok(paw.distanceTo(point("front_pawL")) < 1e-6);
    }
    frame.time = .44;
    attack(source, false, frame);
    seek(frame.time);
    assert.ok(high.distanceTo(point("pelvis")) < 1e-6);
    assert.notEqual(attack(source, false, frame), attack(source, false));
    assert.equal(attack(source, true, frame), attack(source, true));
});

test("swiping lifts only the leading paw and leaves a second cast clean", () => {
    const { attack, play, point, idle } = lion();
    play(idle)(0);
    const left = point("front_pawL"), right = point("front_pawR");
    const blast = attack(new AnimationClip("blast", 1, []), true);
    play(blast)(.34);
    const first = point("head");
    const swipe = attack(new AnimationClip("swipe", 1, []), false);
    play(swipe)(.54);
    assert.ok(point("front_pawL").y > left.y + .08);
    assert.ok(point("front_pawR").distanceTo(right) < .002);
    play(blast)(.34);
    assert.ok(first.distanceTo(point("head")) < 1e-6);
    assert.equal(createPetAttackMotion(new Group(), idle, "mythic-15", "quadruped"), null);
});

test("the same Warfront bound follows a short step and a long flank without sliding on launch or arrival", () => {
    const { attack, play, point, idle } = lion();
    const source = new AnimationClip("gallop", .5, []);
    const paws = ["front_pawL", "front_pawR", "hind_pawL", "hind_pawR"];
    play(idle)(0);
    const rest = paws.map(point);
    const tail = point("tail_3");
    const wing = point("wing_tipL");
    const effort = attack(source, false, { distance: 1, time: 0, steps: 1 });
    const seek = play(effort);
    for (const [distance, steps] of [[1.27, 1], [3.05, 2], [2.11, 1]]) {
        let plants = 0;
        const previous = new Map<string, Vector3>();
        for (let i = 0; i <= 200; i++) {
            const time = i / 200;
            assert.equal(attack(source, false, { distance, steps, time }), effort);
            seek(time);
            paws.forEach((paw, n) => {
                const p = point(paw).sub(rest[n]);
                if (i === 0 || i === 200) assert.ok(p.length() < .00001);
                p.z += time * distance;
                if (p.y > .000002) previous.delete(paw);
                else {
                    const print = previous.get(paw);
                    if (print) {
                        assert.ok(p.distanceTo(print) < .0001, paw + " slid at " + time);
                        plants++;
                    }
                    previous.set(paw, p);
                }
                if (i === 100 / steps) assert.ok(p.y > .09, "the bound did not clear the ground");
            });
            if (i === 100 / steps) {
                assert.ok(point("tail_3").distanceTo(tail) > .04);
                assert.ok(point("wing_tipL").distanceTo(wing) > .04);
            }
        }
        assert.ok(plants > 16);
    }
    assert.equal(source.tracks.length, 0);
});

test("a dropped Warfront frame cannot whip a fighter around or rotate its planted feet", () => {
    const limit = Math.PI / 10;
    const step = (phase: number, dt = .1) => crossingBodyYaw(0, Math.PI, phase, dt, 12, limit);
    for (const first of [0, 1, 2]) {
        for (const t of [0, .09, .94, 1]) assert.equal(step(first + t), 0);
        assert.equal(step(first + .47), limit);
        assert.equal(step(first + .62, 0), 0);
    }
    const yaw = crossingBodyYaw(3.1, -3.1, .35, .04, 12, limit);
    assert.ok(yaw > 3.1 && yaw < 3.2, "a wrapped heading must take the short turn");
});

test("turning broadside in mid-bound never swaps the leading paws", () => {
    const { attack, play, point } = lion();
    const source = new AnimationClip("gallop", .5, []);
    const paws = ["front_pawL", "front_pawR", "hind_pawL", "hind_pawR"];
    const seek = play(attack(source, false, { distance: 2, time: 0, steps: 1 }));
    for (const retreat of [false, true]) {
        const sample = (angle: number) => {
            attack(source, false, { distance: 2, steps: 1, time: .39, angle, retreat });
            seek(.39);
            return paws.map(point);
        };
        const last = sample(Math.PI / 2 - .00001);
        sample(Math.PI / 2 + .00001).forEach((paw, i) => {
            assert.ok(paw.distanceTo(last[i]) < .0001, paws[i] + " jumped as the body turned");
        });
    }
});

test("an oblique or retreating push holds the same world print until each paw lifts", () => {
    const { attack, play, point, idle } = lion();
    const source = new AnimationClip("gallop", .5, []);
    const paws = ["front_pawL", "front_pawR", "hind_pawL", "hind_pawR"];
    play(idle)(0);
    const rest = paws.map(point);
    const distance = 2.15;
    const seek = play(attack(source, false, { distance, steps: 1, time: 0 }));
    for (const angle of [Math.PI, .77, -1.1, Math.PI / 2, -2.23]) {
        const previous = new Map<string, Vector3>();
        const supports = new Set<string>();
        for (let i = 0; i <= 200; i++) {
            const time = i / 200;
            attack(source, false, { distance, steps: 1, time, angle });
            seek(time);
            paws.forEach((paw, n) => {
                const p = point(paw).sub(rest[n]);
                if (i === 0 || i === 200) assert.ok(p.length() < .00001, paw + " did not settle");
                if (p.y > .000002) { previous.delete(paw); return; }
                p.x += time * distance * Math.sin(angle);
                p.z += time * distance * Math.cos(angle);
                const print = previous.get(paw);
                if (print) {
                    assert.ok(p.distanceTo(print) < .0001, paw + " slid at " + time + " angle " + angle);
                    supports.add(paw + (time < .5 ? " start" : " end"));
                }
                previous.set(paw, p);
            });
        }
        assert.equal(supports.size, 8);
    }
});
