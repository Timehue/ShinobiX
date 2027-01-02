import { Matrix4, Quaternion, Vector3 } from "three";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { companionSculpt, studyById } from "./catalog.mjs";
import { petElements } from "./affinity.mjs";
import { streamKeys } from "./flow.mjs";
import { poseJoints } from "./performance.mjs";

const root = resolve(import.meta.dirname, "../../../.ci-evidence/companions");

// Reproduce the packed clip (including its coarser secondary tracks).
// Check both sides of the closed cycle while the feet transfer weight.
function flexibleTracks(names, id, take) {
    return names.filter(key => key.startsWith("flow_")).map(key => {
        const values = streamKeys(key, petElements.get(id), take);
        const keys = Array.from({ length: values.length / 4 }, (_, i) =>
            new Quaternion().fromArray(values, 4 * i).normalize());
        return { key, keys };
    });
}

// Recover each posed point using the same normalized joint weights as
// the GLB. This catches ground penetration even when an occluding limb
// hides it in a particular projection. Values are fractions of bind height.
export function trackContacts(id, low = false, includeFlow = true, preview = true) {
    const { pet, geometry } = companionSculpt(id, low, preview);
    const { position, ids, fractions, joints, bounds } = geometry;
    const motion = studyById(id).moves(pet, geometry);
    const height = bounds.max.y - bounds.min.y;
    const entries = [...joints.values()];
    const names = entries.map(j => j.name);
    const groups = names.map(name => /^(fan_|tail_|fluke|abdomen)/.test(name) ? "tail"
        : /paw|foot|claw|hand|toe/.test(name) ? "feet" : "body");
    const one = new Vector3(1,1,1);
    const frames = [];
    for (const { name, frames: take } of motion) {
        const tracks = includeFlow ? flexibleTracks(names, id, name) : [];
        for (const [t, frame] of take.entries()) {
            const pose = poseJoints(joints);
            for (const [key, { rotation, translation }] of frame) pose.set(key, rotation, translation);
            for (const { key, keys } of tracks) {
                const phase = (keys.length - 1) * t / (take.length - 1);
                const k = Math.min(keys.length - 2, Math.floor(phase));
                pose.set(key, keys[k].clone().slerp(keys[k+1], phase-k));
            }
            const skin = entries.map(bone => {
                const { p, q } = pose.world(bone.name);
                return new Matrix4().compose(p, q, one)
                    .multiply(new Matrix4().makeTranslation(-bone.point.x, -bone.point.y, -bone.point.z)).elements;
            });
            const contacts = {};
            const lowest = {};
            for (let i = 0, j = 0; i < position.length; i += 3, j += 4) {
                let strongest = j, sum = 0;
                for (let k = j; k < j + 4; k++) {
                    const f = fractions[k];
                    if (!f) continue;
                    if (f > fractions[strongest]) strongest = k;
                    const m = skin[ids[k]];
                    sum += f * (m[1] * position[i] + m[5] * position[i+1] + m[9] * position[i+2] + m[13]);
                }
                const y = sum / (255 * height);
                if (!Number.isFinite(y)) throw Error(id + ": invalid skin " + name);
                const key = groups[ids[strongest]];
                if (!(key in contacts) || contacts[key] > y) {
                    contacts[key] = y;
                    lowest[key] = { bone: names[ids[strongest]], vertex: i / 3 };
                }
            }
            frames.push({ name, t, ...contacts, lowest });
        }
    }
    const min = field => Math.min(...frames.map(f => f[field] ?? Infinity));
    return { id, low, limits: ["tail","feet","body"].map(min), frames };
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
    for (const id of process.argv.slice(2)) {
        const check = [trackContacts(id), trackContacts(id, true)];
        await writeFile(resolve(root, id, "clearance.json"), JSON.stringify(check, null, 2) + "\n");
        console.log(id, ...check.map(c => c.limits.map(n => n.toFixed(3)).join(" ")));
        for (const pass of check) for (const group of ["tail","feet","body"]) {
            const frame = pass.frames.reduce((a,b)=>a[group]<b[group]?a:b);
            if (frame[group] < -.0001) console.log(pass.low?"battle":"source",frame.name,frame.t,frame.lowest[group]);
        }
    }
}
