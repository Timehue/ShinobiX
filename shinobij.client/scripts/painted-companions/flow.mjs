import { Euler, Quaternion, Vector3 } from "three";
import { petElements } from "./affinity.mjs";

const parts = new Map(Object.entries({
    vane: ["primary", "wing_high", "wing_low", "pectoral"],
    crown: ["spirit crest", "crown vane", "brow wake", "quail plume", "ear feather",
        "crown lock", "shoulder lock", "brow lock", "brow crest", "forelock", "mane", "tuft", "crest"],
    ruff: ["shoulder plume", "cheek fan", "cheek", "hackles", "hackle", "beard", "whisker", "gill"],
    plume: ["brush", "plume", "fluke", "nape", "crown", "glass fin", "foamy fin"],
    silk: ["linen", "silk", "ribbon", "crest streamer", "streamer", "antenna", "leaf"],
}).flatMap(([kind, entries]) => entries.map(name => [name, kind])));
const smooth = x => (x = Math.max(0, Math.min(1, x)), x*x*(3 - 2*x));
const strongest = skin => skin.reduce((a, b) => a[1] > b[1] ? a : b)[0];

// Split only the owning joint's influence. Unrelated weights, including
// the bend between two tail joints, retain their exact share. At the
// attachment the original skin is unchanged. Never include feet, the
// structural leading edge of a wing or the expression in the flexible skin.
function bend(skin, owner, base, tip, u, flex = 1) {
    const f = flex * smooth((u - .19) / .47);
    const end = tip ? smooth((u - .66) / .34) : 0;
    if (!f) return skin;
    const result = [];
    for (const [name, weight] of skin) {
        if (name !== owner) result.push([name, weight]);
        else if (end > 0) {
            if (end < 1) result.push([base, weight * (1 - end)]);
            result.push([tip, weight * end]);
        } else {
            if (f < 1) result.push([owner, weight * (1 - f)]);
            result.push([base, weight * f]);
        }
    }
    return result;
}

export function flexibleSkin(pet, { joints, weights, positions, sections }) {
    const element = petElements.get(pet.id);
    const groups = new Map();
    const center = (part, u) => {
        const p = new Vector3();
        const first = part.first + Math.round(u * part.rings) * part.stride;
        for (let i = 0; i < part.stride; i++) {
            const a = (first + i) * 3;
            p.x += positions[a]; p.y += positions[a+1]; p.z += positions[a+2];
        }
        return p.divideScalar(part.stride);
    };
    let feather = 0;
    function include(part, kind) {
        const end = part.first + part.rings * part.stride;
        const owner = strongest(weights[end]);
        // A painted flare on a flexible section inherits its entire skin.
        if (owner.startsWith("flow_")) return;
        const far = center(part, 1);
        const side = Math.abs(far.x) < .017 ? "C" : far.x > 0 ? "L" : "R";
        // Stagger the outer, middle and inner flight feathers so a wave
        // can pass from the leading edge to the back of the folded wing.
        const lane = (pet.character || pet.design?.plumes || pet.design?.upright || pet.design?.seal || pet.design?.line) && kind === "silk" ? +(far.y > center(part, 0).y)
            : kind === "vane" ? Math.floor(((feather++) % 7) * 3 / 7)
            : kind === "crown" || kind === "ruff" ? +(far.y > joints.get("head").point.y + .06)
            : 0;
        const key = [kind, side, lane, owner].join("/");
        if (!groups.has(key)) groups.set(key, { owner, kind, side, lane, pieces: [] });
        groups.get(key).pieces.push(part);
    }
    function bindGroups() {
        let i = 0;
        for (const { pieces, owner, kind, side, lane } of groups.values()) {
            const stem = ["flow", kind, side, lane, i++].join("_");
            const base = stem + "_0";
            const tip = ["crown", "vane", "plume", "silk"].includes(kind) ? stem + "_1" : null;
            const attach = (name, parent, u) => {
                const point = new Vector3();
                for (const part of pieces) point.add(center(part, u));
                point.divideScalar(pieces.length);
                joints.set(name, { name, parent, point });
            };
            attach(base, owner, .31);
            if (tip) attach(tip, base, .68);
            // A trailing brush attached at ankle height sweeps much farther
            // than a small tuft at the same joint angle. Let the planted paw
            // retain most of the weight so its sparks skim above the ground.
            const ankle = (pet.trim || pet.contour) && kind === "wisp" && /_paw\.[LR]$/.test(owner);
            for (const { first, stride, rings, seam } of pieces) {
                for (let r = 0; r <= rings; r++) for (let k = 0; k < stride; k++) {
                    const local = r*stride+k, index = first+local;
                    const skin = bend(weights[index], owner, base, tip, r / rings, ankle ? .36 : 1);
                    weights[index] = skin;
                    if (seam?.has(local)) weights[seam.get(local)] = skin;
                }
            }
        }
        groups.clear();
        if (joints.size > 256) throw Error(pet.id + ": too many joints for the packed skin");
    }
    const bareTail = pet.tail && pet.portrait && !sections.some(s => ["brush", "tail_scale", "tail_band"].includes(s.name));
    for (const part of sections) {
        const name = part.name.replace(/\.[LR]$/, "");
        // The rocky points are rigid. The soft energy around them has its
        // own hinge. Serpents also use "tail" for the whole axial skeleton.
        if (element === "Earth" && name === "spirit crest") continue;
        const kind = pet.id === "standard-9" && name === "mantle" ? "crown"
            : pet.trim && (name === "quill" || name === "ember quill") ? "quill"
            : pet.id === "legendary-13" && name === "scarf" ? "silk"
            : name === "tail" && (pet.design?.flight || bareTail && !pet.design?.scales)
            ? "plume" : parts.get(name);
        if (kind) include(part, kind);
    }
    bindGroups();
    // A rigid ornament sewn to a moving lock inherits the final blend
    // of that ring, including any secondary motion allocated above.
    for (const {pin, first, count} of sections) {
        if (pin !== undefined) weights.fill(weights[pin], first, first + count);
    }
    return {
        trail(first, rings, stride) { include({ first, rings, stride }, "wisp"); },
        finish: bindGroups,
    };
}

// These short supplementary tracks are baked into the four new cycles.
// One stride drives two load transfers. The tips finish each transfer a
// fraction of a cycle after the shafts. All oscillators close at the seam.
export function streamPose(name, element, take, t) {
    const [, kind, side, lane, serial, end] = name.split("_");
    const sign = side === "L" ? 1 : side === "R" ? -1 : 0;
    const run = take === "trail_gallop", walk = take === "trail_walk", greet = take === "greeting";
    const stride = walk || run;
    const light = kind === "wisp" || kind === "crown";
    const wing = kind === "vane";
    const silk = kind === "silk";
    const tail = kind === "plume";
    const delay = .087 * Number(lane) + .038 * sign + .134 * Number(end)
        + (wing ? .09 : tail ? .35 : .177 + .073 * (Number(serial) % 5));
    const wave = (speed, shift = 0) => Math.sin(Math.PI * 2 * (speed*t - delay + shift));
    if(kind==="jaw"){
        const open = (greet ? .172 * Math.sin(Math.PI*t)**2 : 0) + (run ? .043 : .023)*wave(stride?2:1);
        return new Quaternion().setFromAxisAngle(new Vector3(1,0,0),open);
    }
    const lift = wave(stride ? 2 : 1);
    const ripple = wave(stride ? 3 : 2, .19);
    const magic = element === "Water" ? .42 * wave(1,.18)
        : element === "Wind" ? .48 * ripple + .17 * wave(3,-.17)
        : element === "Fire" ? .43 * wave(3,.11) + .23 * wave(4,-.06)
        : element === "Lightning" ? .36 * wave(4,.07) * (.57 + .43 * lift) + .23 * ripple
        : .11 * ripple;
    const power = (run ? 1.44 : walk ? 1.18 : 1) * (end === "1" ? 1.13 : 1);
    const soft = element === "Earth" ? .72 : element === "Wind" ? 1.1 : 1;
    const width = (wing ? .064 : tail ? .101 : silk ? .111 : kind === "ruff" ? .096
        : kind === "quill" ? .057 : kind === "watch" ? .088 : kind === "coat" ? .123 : .139) * power * soft;
    const flick = lift + magic * (light || tail ? 1 : .51);
    const sweep = (run ? 1 : walk ? .43 : 0) + (greet ? Math.sin(Math.PI*t)**2 * .74 : 0);
    const pitch = width*flick + sweep*(wing ? .026 : silk ? .071 : light ? -.119 : 0);
    const turn = width*(.69*wave(1,.12) + .21*ripple - sign * (wing ? .48 : .23) * sweep);
    const roll = width*((sign || .63)*.63*wave(2,.23) + .27*magic);
    return new Quaternion().setFromEuler(new Euler(pitch,turn,roll,"ZXY"));
}

export const streamBeats = take => take === "trail_idle" ? 16 : 12;

export function streamKeys(key, element, take) {
    const count = streamBeats(take);
    const keys = new Int16Array(4 * (count + 1));
    for (let k = 0; k <= count; k++) {
        const rotation = streamPose(key, element, take, (k % count) / count);
        keys.set(rotation.toArray().map(x => Math.round(x * 32767)), 4 * k);
    }
    return keys;
}
