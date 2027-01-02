import assert from "node:assert/strict";
import { petElements } from "./affinity.mjs";

// Inspect the skin used by the painted surface. Donor nodes with retained
// motion tracks can still contain names such as 'hand' or 'foot'.
const serpents = new Set(["standard-11", "rare-6", "rare-11", "legendary-7"]);
const swimmers = new Set(["standard-32", "standard-34"]);
const wingedBats = new Set(["standard-18", "rare-18"]);
const insects = new Set(["standard-13", "rare-13", "standard-27"]);
const leviathans = new Set(["starter-water-l", "legendary-18", "mythic-11"]);
const twoFeet = new Set([
    "mythic-7","standard-3","rare-3","rare-27","rare-35","rare-36","rare-44",
    "legendary-1","legendary-21","starter-wind","starter-wind-r","starter-wind-l",
    "standard-7","rare-7","legendary-10","standard-38","standard-10","rare-10",
    "standard-44","standard-43","standard-35","standard-36","standard-37","standard-39",
    "standard-14","rare-14","legendary-14","standard-33","standard-17","rare-17",
    "rare-33","rare-37","rare-38","rare-39","legendary-6","legendary-16","mythic-5",
    "mythic-10","legendary-25",
]);
const wingedBeasts = new Set(["legendary-23","legendary-26","mythic-15","legendary-22","legendary-11","legendary-28"]);
// These skeletons use the same pairing convention for arms, flippers,
// or forelegs held high. Their wrists do not rest at ground level.
const raised = new Set(["legendary-27","legendary-29","mythic-9","mythic-2",
    "legendary-19","rare-42","starter-water","starter-water-r","rare-31"]);
const sides = ["L", "R"];

export function verifyAnatomy(id, bones) {
    const names = new Set(bones);
    const need = key => assert(names.has(key), id + ": missing " + key);
    const pair = key => sides.forEach(side => need(key + "." + side));
    const forbid = pattern => {
        for (const name of names) assert(!pattern.test(name), id + ": unexpected " + name);
    };
    assert.equal(names.size, bones.length, id + ": duplicate joint");
    need("root");
    need("head");
    for (const key of names) if (/\.[LR]$/.test(key)) pair(key.slice(0, -2));
    if (serpents.has(id) || swimmers.has(id) || id === "legendary-20") {
        forbid(/^(?:hind_|leg_|ankle|hock|hand|foot|front_paw|wing_)/);
        // The minnow uses the paired front chains for pectoral fins.
        if (id !== "standard-32") forbid(/^front_/);
        if (id === "legendary-20") {
            assert.equal(bones.filter(key => /^curl_\d+_0\./.test(key)).length, 8, id + ": arm count");
            for (let i = 0; i < 4; i++) for (let k = 0; k < 6; k++) pair("curl_" + i + "_" + k);
        } else {
            need("tail_1");
            need("tail_3");
            if (swimmers.has(id)) need("fluke");
            else need("tail_flex_9");
            if (id === "standard-32") pair("front_lower");
        }
    } else if (wingedBats.has(id)) {
        forbid(/^(?:front_|hind_|leg_)/);
        pair("ankle");
        for (const key of ["upper", "mid", "tip"]) pair("bat_wing_" + key);
        for (let k = 0; k < 4; k++) pair("digit_" + k);
    } else if (leviathans.has(id)) {
        forbid(/^(?:hind_|leg_|ankle|hock|hand|foot|wing_)/);
        need("tail_flex_9");
        pair("flipper");
        if (id === "mythic-11") forbid(/^front_/);
        else pair("front_paw");
    } else if (insects.has(id) || id === "standard-31") {
        const crab = id === "standard-31";
        assert.equal(bones.filter(key => /^leg_\w+_foot\./.test(key)).length, crab ? 8 : 6, id + ": leg count");
        if (crab) pair("claw_pincer");
    } else if (twoFeet.has(id)) {
        for (const key of ["hind_upper","hind_lower","hind_paw","wing_upper","wing_mid","wing_tip"]) pair(key);
        forbid(/^(?:front_|leg_|hand|foot)/);
    } else if (petElements.has(id)) {
        for (const end of ["hind", "front"]) for (const part of ["upper", "lower", "paw"]) pair(end + "_" + part);
        forbid(/^(?:leg_|hand|foot|arm[_.])/);
        if (wingedBeasts.has(id)) pair("wing_tip");
        else forbid(/^wing_/);
        return !raised.has(id);
    }
    return false;
}

// Check the actual rest positions. A hand at chest height could still be
// called a paw. The exported inverse binds are translation-only matrices.
export function verifyStance(id, point) {
    for (const side of sides) {
        const front = point("front_paw." + side);
        const back = point("hind_paw." + side);
        const length = front[2] - back[2];
        assert(length > 0 && Math.abs(front[1] - back[1]) <= .16 * length,
            id + ": fore and rear paws must share a ground plane");
        for (const [end, foot] of [["front", front], ["hind", back]]) {
            assert(point(end + "_upper." + side)[1] > foot[1], id + ": inverted " + end + " leg");
        }
    }
}

// Secondary motion uses uncompressed normalized signed shorts. Check
// actual rotations after packing so a lost track or a seam fails delivery.
export function verifyRig({json, bin}, id) {
    const joints = json.skins[0].joints;
    const name = j => json.nodes[j].name;
    const plume = new Set(joints.filter(j => name(j).startsWith("flow_")));
    const bones = joints.filter(j => !plume.has(j)).map(name);
    if (verifyAnatomy(id, bones)) {
        const inverse = json.accessors[json.skins[0].inverseBindMatrices];
        const view = json.bufferViews[inverse.bufferView];
        assert(inverse.type === "MAT4" && inverse.count === joints.length && inverse.componentType === 5126 &&
            !view.extensions && !inverse.sparse, id + ": invalid bind matrices");
        const base = (view.byteOffset ?? 0) + (inverse.byteOffset ?? 0);
        const order = new Map(joints.map((node, index) => [name(node),index]));
        verifyStance(id, key => {
            const start = base + order.get(key) * (view.byteStride ?? 64);
            return [12,13,14].map(k => -bin.readFloatLE(start + 4 * k));
        });
    }
    assert(plume.size, id + ": missing secondary motion joints");
    for (const clip of json.animations.slice(-4)) {
        const missing = new Set(plume);
        const key = id + " " + clip.name;
        for (const {target, sampler} of clip.channels) {
            if (!plume.has(target.node)) continue;
            assert(target.path === "rotation" && missing.delete(target.node), key + ": invalid secondary motion");
            const {input, output} = clip.samplers[sampler];
            const access = json.accessors[output];
            const view = json.bufferViews[access.bufferView];
            const base = (view.byteOffset ?? 0) + (access.byteOffset ?? 0);
            const stride = view.byteStride ?? 8;
            assert(!view.extensions && !access.sparse && access.normalized && access.type === "VEC4" &&
                access.componentType === 5122 && access.count > 2 && access.count === json.accessors[input].count,
                key + ": invalid rotation keys");
            const first = bin.readBigUInt64LE(base);
            let changed = false;
            for (let i = 0; i < access.count; i++) {
                const offset = base + i * stride;
                const value = bin.readBigUInt64LE(offset);
                if (i === access.count - 1) assert.equal(value, first, key + ": open loop");
                changed ||= value !== first;
                let lengthSquared = 0;
                for (let k = 0; k < 4; k++) lengthSquared += (bin.readInt16LE(offset + k * 2) / 32767) ** 2;
                assert(Math.abs(lengthSquared - 1) < .0001, key + ": invalid rotation");
            }
            assert(changed, key + ": still secondary joint");
        }
        assert.equal(missing.size, 0, key + ": missing secondary track");
    }
    return bones;
}
