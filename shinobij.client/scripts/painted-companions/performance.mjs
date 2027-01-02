import { Euler, Quaternion, Vector3 } from "three";
import { footTrajectory } from "../lib/pet-character-motion.mjs";
import { costumes, readyStance } from "./companion-builds.mjs";

const tau = Math.PI * 2;
const turn = (x = 0, y = 0, z = 0) => new Quaternion().setFromEuler(new Euler(x, y, z));
const aim = (from, to) => new Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
const neutral = new Quaternion();
const wave = t => Math.sin(tau * t);

// All values are local joint transformations. No scale, vertex offset,
// texture swapping or post-render movement is used to make a foot plant.
export function poseJoints(joints) {
    const frame = new Map();
    const transforms = new Map();
    function set(key, rotation, translation) {
        if (!joints.has(key)) return;
        frame.set(key, { rotation, translation });
        transforms.clear();
    }
    function world(key) {
        if (!key) return { p: new Vector3(), q: neutral };
        if (transforms.has(key)) return transforms.get(key);
        const joint = joints.get(key);
        const parent = world(joint.parent);
        const local = frame.get(key);
        const p = joint.point.clone();
        if (joint.parent) p.sub(joints.get(joint.parent).point);
        if (local?.translation) p.add(local.translation);
        p.applyQuaternion(parent.q).add(parent.p);
        const q = parent.q.clone().multiply(local?.rotation ?? neutral);
        transforms.set(key, { p, q });
        return transforms.get(key);
    }
    function orient(key, target) {
        const parent = world(joints.get(key).parent);
        set(key, parent.q.clone().invert().multiply(target));
    }
    return { frame, world, set, orient };
}

export function leg(joints, upper, lower, foot, side, front) {
    const [u, l, p] = [upper, lower, foot].map(k => joints.get(k).point);
    const a = l.clone().sub(u), b = p.clone().sub(l);
    const origin = p.clone(), length = a.length() + b.length();
    // In side view a foreleg folds back under the chest while a hind knee
    // folds forward. The pole stays in this plane even when the hip yaws.
    const pole = new Vector3(0, 0, front ? -1 : 1);
    return { upper, lower, foot, a, b, l1: a.length(), l2: b.length(), length, origin, side, front, pole, hip: u };
}

export function plant(pose, chain, target, orientation) {
    const { upper, lower, foot, a, b, l1, l2, pole } = chain;
    const start = pose.world(upper).p;
    const delta = target.clone().sub(start);
    const distance = Math.min(l1 + l2 - 1e-7, Math.max(Math.abs(l1 - l2) + 1e-7, delta.length()));
    const axis = delta.normalize();
    const tangent = pole.clone().addScaledVector(axis, -pole.dot(axis)).normalize();
    const reach = (distance * distance + l1 * l1 - l2 * l2) / (2 * distance);
    const knee = axis.clone().multiplyScalar(reach)
        .addScaledVector(tangent, Math.sqrt(Math.max(0, l1 * l1 - reach * reach)));
    pose.orient(upper, aim(a, knee));
    pose.orient(lower, aim(b, axis.multiplyScalar(distance).sub(knee)));
    pose.orient(foot, orientation);
}

export function limbs(joints) {
    const result = [];
    for (const end of ["front", "hind"]) for (const side of ["L", "R"]) {
        const name = part => end + "_" + part + "." + side;
        if (!joints.has(name("upper"))) continue;
        const hock = "hock." + side;
        const ankle = end === "hind" && joints.has(hock);
        const chain = leg(joints, name("upper"), name("lower"), ankle ? hock : name("paw"), side, end === "front");
        if (ankle) {
            chain.paw = name("paw");
            chain.cannon = joints.get(chain.paw).point.clone().sub(chain.origin);
            chain.origin = joints.get(chain.paw).point.clone();
        }
        result.push(chain);
    }
    return result;
}

export function take(name, duration, intervals, pose) {
    return { name, duration, frames: Array.from({ length: intervals + 1 }, (_, i) => pose(i / intervals)) };
}

export function fourPaws(pet, { joints, sections }) {
    const chains = limbs(joints);
    const stride = Math.min(...chains.map(c => c.length + (c.cannon?.length() ?? 0)));
    const infant = pet.pace === "pup", stout = pet.pace === "guardian", spring = pet.pace === "hop";
    const feline = pet.design?.cat;
    const hart = pet.design?.hoof && !pet.design.stocky;
    const river = pet.design?.river;
    const drake = pet.design?.dragon && !pet.design.massive;
    const lowRunner = pet.contour && river && !pet.design.seal;
    const lead = readyStance[pet.id];
    const outfit = costumes[pet.id];
    const wrapped = !outfit?.hoof && (outfit?.wrap || outfit?.armor);
    const softPaw = sections.some(s => s.joinedPad && s.name === "front_paw.L");
    const energy = feline ? .78 : infant ? 1.17 : stout ? .81 : 1;
    const period = river ? .83 : infant ? .91 : stout ? 1.13 : 1;
    function frame(time, gait) {
        const pose = poseJoints(joints);
        const walking = gait === "walk", running = gait === "gallop";
        const active = walking || running, greet = gait === "greeting";
        const t = time === 1 ? 0 : time;
        const hello = greet ? wave(t / 2) ** 2 : 0;
        const breathe = wave(t - .12);
        const bob = running ? wave(2 * t - .17) : walking ? wave(2 * t - .06) : breathe;
        const sway = active ? wave(t) : wave(t + .18);
        const impulse = running ? (feline ? .162 : hart ? .071 : drake ? .061 : .10) : walking ? (feline ? .023 : .032) : .009;
        const nod = running ? wave(t + .1) : walking ? wave(2 * t + .13) : breathe;
        const pitch = active ? impulse * nod : -.016 * breathe;
        const arch = river ? (running ? .14 * wave(t-.14) : .014 * nod) : 0;
        const slink = river ? .064*sway : 0;
        pose.set("pelvis", turn(-pitch * .55 - arch, (running ? .018 : .045) * sway+slink, .008 * sway));
        pose.set("spine", turn(pitch * .93 + 2*arch, -.032 * sway-2*slink, -.018 * sway));
        pose.set("chest", turn(pitch * .57 + hello * .044, -.017 * sway, .015 * sway));
        pose.set("neck", turn(-pitch * .6 - .21 * hello-arch, .015 * sway+slink));
        pose.set("head", turn(.48 * pitch + .012 * nod + .065 * hello * wave(t * 2), active ? .019 * sway : .074 * sway,
            active ? -.023 * sway : .022 * nod - .23 * hello * wave(t * 1.35)));
        for (const [name, sign] of [["ear.L", 1], ["ear.R", -1]]) {
            const ear = running ? .2 + .11 * wave(t * 2 - .27) : walking ? .067 * nod
                : .02 * breathe + .13 * Math.exp(-(((t - .44 - sign * .06) / .055) ** 2));
            pose.set(name, turn(-ear, 0, sign * (.04 + .093 * hello)));
        }
        // The outer plume has two soft joints beyond the rigid tail. Set
        // its resting angle at the root to clear the low pass of the tip
        // without flattening the wave or sliding the hind feet.
        const brush = pet.trim && pet.id === "standard-0" ? .064
            : pet.contour && river ? .066 : 0;
        for (let i = 1; i <= 3; i++) {
            const delay = (i - 1) * (feline ? .152 : .092);
            const wag = wave(t * (greet ? 4 : active ? 1 : 2) - delay) * energy;
            const flick = wave(t * (running ? 2 : 1) - delay - .22);
            const reach = pet.trim && pet.id==="mythic-15" ? .137 : lead ? 0 : pet.design?.tailLift ?? 0;
            const sweep = pet.trim && pet.id==="legendary-15" ? .575 : pet.id==="mythic-0" ? .36 : .22;
            pose.set("tail_" + i, turn((running ? .075 : .04) * flick + (i === 1 ? reach + brush + (running ? .12 : 0) : 0),
                (i === 1 ? sweep : .01) + (.055 + .18 * hello) * wag,
                (i === 1 ? .15 : 0) + (.088 + hello * .085) * wag));
        }
        // A folded neckerchief is held to the chest. Its tied ends have
        // their own chain and take the larger motion of the gallop.
        const pull=(running ? -.39 : walking ? -.18 : -.024) + impulse * bob;
        pose.set("scarf", costumes[pet.id]?.scarf ? turn(.28*pull,.038*sway,.015*sway)
            : turn(pull,.085*sway,.05*sway));
        pose.set("mane", turn(.095*bob + (running ? .2 : .013), -.13*sway, -.04*nod));
        pose.set("proboscis", turn(-.079 * nod - .24*hello,.083*sway));
        pose.set("lip", turn(-.13 * wave(t-.14) - .39*hello,.077*nod));
        pet.design?.fan?.forEach((_, i) => pose.set("fan_" + i, turn(.09 * wave(t * 2 - i * .142), .08 * wave(t + i * .23))));
        if (pet.design?.wings) for (const [side, sign] of [["L", 1], ["R", -1]]) {
            const lift = (running ? .25 : walking ? .072 : .032) * (.7 + .45 * wave(t * (running ? 2 : 1))) + .42 * hello;
            pose.set("wing_upper." + side, turn(.25 * lift, -sign * lift, -sign * lift * .53));
            pose.set("wing_mid." + side, turn(lift * .21, -sign * lift * .6, -.45 * lift * sign));
            pose.set("wing_tip." + side, turn(lift * -.38, sign * lift * .33, sign * .3 * lift));
        }
        const duty = running ? spring || feline || river ? .33 : .39 : feline ? .58 : .63;
        // A low-slung boar needs room between the belly and the hoof
        // on recovery. Stagger the two sides and use a shallower arc.
        const boar = pet.trim && pet.design?.muzzle === "boar";
        const span = stride * (running ? drake ? .697 : boar ? .741 : lowRunner ? .752 : .787 : .51);
        const targets = chains.map(chain => {
            const left = chain.side === "L";
            const offset = running ? (chain.front ? 0 : .53) + (left ? 0 : spring || river ? .026 : boar ? .126 : .094)
                : (chain.front ? 0 : .24) + (left ? 0 : .5);
            // Clearance is independent of stride length. Only moving feet
            // should enter a swing phase. The greeting lifts one paw below.
            const clearance = drake ? (running ? chain.front ? .203 : .181 : .128)
                : lowRunner ? (running ? chain.front ? .229 : .197 : .137)
                : boar ? (running ? chain.front ? .18 : .211 : .131)
                : wrapped && running ? (chain.front ? .253 : .208)
                : running ? .29 : hart ? .192 : .149;
            const step = active ? footTrajectory(t + offset, span, stride * clearance, duty)
                : { y: 0, z: 0 };
            const goal = chain.origin.clone();
            // Center a fast paw arc under its own shoulder or haunch. This
            // makes a wide rear stance compatible with a full gallop.
            if (active) goal.z += (chain.hip.z - goal.z) * (drake && chain.cannon ? .364 : lowRunner && chain.cannon ? .525 : running ? .84 : .58);
            else if (lead) {
                goal.z += stride * lead[(chain.front ? 0 : 2) + (left ? 0 : 1)];
                goal.x += (left ? 1 : -1) * stride * lead[4] * (chain.front ? 1 : .61);
            }
            else if (feline && !chain.front) goal.z += (chain.hip.z - goal.z) * .39;
            else if (hart && !chain.front) goal.z += (chain.hip.z - goal.z) * .32;
            goal.z += step.z;
            if (boar && active) goal.z += stride * (chain.front ? .052 : -.059);
            if (lowRunner && active && !chain.front) goal.z -= stride * .062;
            goal.y += step.y;
            if (greet && chain.front && left) {
                goal.z += stride * hello * .38;
                goal.y += stride * hello * ((drake ? .325 : .44) + .09 * wave(3 * t));
            }
            // A digging hand has a long lever from wrist to claw. Lift
            // the flat of the hand before letting the fingertips roll.
            const reach = chain.front && costumes[pet.id]?.digging ? .59 : 1;
            const toe = (goal.y - chain.origin.y) / stride * (.86 + .31 * wave(t + offset)) * reach;
            if (chain.cannon) {
                const hock = turn(-step.z / stride * .94 - step.y / stride * (drake ? 1.257 : .4));
                goal.sub(chain.cannon.clone().applyQuaternion(hock));
                return { chain, goal, orientation: hock, paw: turn(toe) };
            }
            return { chain, goal, orientation: turn(toe) };
        });
        const recovery = drake ? (running ? .053 : .031) : 0;
        let floor = stride * (active ? recovery + (running ? -.059 : -.051) + bob * (running ? .066 : .031) : -.016 + .009 * breathe);
        for (const { chain, goal } of targets) {
            const hip = pose.world(chain.upper).p;
            const across = (goal.x - hip.x) ** 2 + (goal.z - hip.z) ** 2;
            const height = Math.sqrt(Math.max(0, (chain.length * .996) ** 2 - across));
            floor = Math.min(floor, goal.y + height - hip.y);
        }
        pose.set("root", neutral, new Vector3(0, floor, 0));
        for (const { chain, goal, orientation, paw } of targets) {
            // Leave space between the sleeve and upper arm as the wrist
            // tucks back. Ease into the bend without moving planted feet.
            if (wrapped && chain.front && goal.y > chain.origin.y) {
                const hip = pose.world(chain.upper).p;
                const across = (goal.x - hip.x) ** 2 + (goal.z - hip.z) ** 2;
                const roof = hip.y - Math.sqrt(Math.max(0, (chain.length * .699) ** 2 - across));
                const band = .047 * stride;
                const blend = Math.max(0, band - Math.abs(roof - goal.y));
                goal.y = Math.max(chain.origin.y, Math.min(roof, goal.y) - blend * blend / (4 * band));
            }
            plant(pose, chain, goal, orientation);
            if (paw) pose.orient(chain.paw, paw);
            // On a reaching paw the pads turn forward with the wrist.
            // Keep the plant level, then ease the excess bend out as
            // soon as the foot has enough clearance to roll freely.
            if ((softPaw || drake || wrapped) && chain.front && goal.y > chain.origin.y) {
                const q = pose.frame.get(chain.foot).rotation;
                const bend = neutral.angleTo(q);
                const lift = Math.min(1, (goal.y - chain.origin.y) / ((wrapped ? .064 : .093) * stride));
                const limit = wrapped ? .426 : .673;
                if (bend > limit) pose.set(chain.foot, q.clone().slerp(neutral,
                    (1 - limit / bend) * lift * lift * (3 - 2 * lift)));
                if (wrapped) {
                    // Rolling out of the cuff also pitches the toes towards
                    // the ground. Bound that arc by the height gained by
                    // the ankle. Digging claws extend beyond the toe pad.
                    const lever = chain.origin.y * (2 + (outfit.digging ?? 0));
                    const tilt = (goal.y - chain.origin.y) / lever;
                    const sole = pose.world(chain.foot).q;
                    const roll = neutral.angleTo(sole);
                    if (roll > tilt) pose.orient(chain.foot, neutral.clone().slerp(sole, tilt / roll));
                }
            }
            if (pose.world(chain.foot).p.distanceTo(goal) > .001 * stride) throw Error(pet.id + ": unreachable " + chain.foot);
        }
        return pose.frame;
    }
    return [take("trail_idle", 2.2, 28, t => frame(t, "idle")),
        take("trail_walk", period * .88, 24, t => frame(t, "walk")),
        take("trail_gallop", period * .52, 24, t => frame(t, "gallop")),
        take("greeting", 1.52 * period, 32, t => frame(t, "greeting"))];
}
