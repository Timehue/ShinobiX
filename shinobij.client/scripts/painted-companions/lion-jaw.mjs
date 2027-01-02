import { Vector3 } from "three";
import { celestialLionChinLift } from "./affinity.mjs";
import { smooth } from "./sculpt.mjs";
import { ivoryMouthInk } from "./plates.mjs";

// Cut the painted lip along row 12 of the muzzle. At rest the two rims
// meet exactly. The lower half pivots beneath the cheeks and carries
// the tongue while the whisker pads and upper canines stay on the skull.
export function lionJaw(s, pet, mesh) {
    const { eye: [z, y], scale } = pet.head;
    const white = pet.id === "mythic-15";
    // The lion carries its chin higher than the chimera. Add the hinge
    // and tooth roots in the same lifted space as its finished skull.
    const pivot = mesh.joints.get("head").point;
    const rise = white ? -celestialLionChinLift : 0;
    const across = new Vector3(1, 0, 0);
    const lift = p => p.sub(pivot).applyAxisAngle(across, rise).add(pivot);
    const point = (d, h, a) => lift(s.point(z + a * scale, y + h * scale, d * scale));
    const skull = mesh.sections.find(section => section.name === "skull");
    const { stride, first, steps, rings } = skull;
    const rim = first + 12 * steps * stride;
    const head = [...mesh.joints.keys()].indexOf("head");
    const hinge = mesh.joints.size;
    s.joint("lower_jaw", "head", z - 16 * scale, y + 34 * scale);
    lift(mesh.joints.get("lower_jaw").point);
    const extra = { position: [], normal: [], uv: [], ids: [], fractions: [], affinity: [], index: [] };
    const tooth = (u, v) => white ? s.wild("golden feather", .34 + .061 * u, .14 + .25 * v)
        : s.wild("sunfire", .015 + .073 * u, .27 + .14 * v);
    // Never interpolate through unrelated atlas tiles inside the mouth.
    // The tongue catches the light where it curves over the lower lip.
    const shade = white ? ivoryMouthInk : s.wild("lacquer red", .144, .815);
    const glaze = strength => [111, 36, Math.round(255 * strength), 1];
    const baseCount = mesh.position.length / 3;
    const vector = (data, id) => new Vector3().fromArray(data, 3 * id);
    const weight = v => Math.round(255 * smooth((v - .44) / .31));
    function add(pos, normal, uv, jaw, paint) {
        const i = baseCount + extra.position.length / 3;
        extra.position.push(pos.x, pos.y, pos.z);
        extra.normal.push(normal.x, normal.y, normal.z);
        extra.uv.push(...uv);
        extra.affinity.push(...paint);
        extra.ids.push(hinge, head, 0, 0);
        extra.fractions.push(jaw, 255 - jaw, 0, 0);
        return i;
    }
    const pigment = id => mesh.affinity.subarray(4 * id, 4 * id + 4);
    const uv = id => mesh.uv.subarray(2 * id, 2 * id + 2);
    const map = new Map();
    const angle = j => Math.cos(2 * Math.PI * j / stride);
    const edge = Math.ceil(Math.acos(.44) * stride / (2 * Math.PI));
    const upper = [], throat = [], tongue = [], ridge = [], lower = [];
    const up = new Vector3(0, .63, .7766), down = new Vector3(0, -.58, .8146);
    for (let j = -edge; j <= edge; j++) {
        const v = rim + (j + stride) % stride;
        const w = weight(angle(j));
        const lip = vector(mesh.position, v);
        if (w > 0) map.set(v, add(lip, vector(mesh.normal, v), uv(v), w, pigment(v)));
        const depth = smooth(1 - Math.abs(j / edge));
        const mid = lip.clone();
        mid.z -= (2.3 + 22.6 * depth) * scale * s.unit;
        mid.x *= .83;
        mid.y += 1.6 * s.unit * scale;
        const gum = lip.clone().lerp(mid, .19);
        gum.y += 1.5 * scale * s.unit;
        const arch = lip.clone().lerp(mid, .42);
        arch.y += 2.4 * depth * scale * s.unit;
        const warmth = smooth((depth - .29) / .45) * (j === 0 ? .77 : 1);
        upper.push(add(lip, down, shade, 0, glaze(0)));
        throat.push(add(mid, new Vector3(0, 0, 1), shade, Math.round(.33 * w), glaze(0)));
        tongue.push(add(arch, up, shade, Math.round(.69 * w), glaze(.26 * warmth)));
        ridge.push(add(gum, up, shade, Math.round(.86 * w), glaze(.48 * warmth)));
        lower.push(add(lip, up, shade, w, glaze(0)));
    }
    // The outer skin is already shaded and groomed. Change just the
    // triangles below the lip, preserving the continuous cheek at each end.
    const end = first + (rings + 1) * stride;
    for (let i = 0; i < mesh.index.length; i += 3) {
        const hi = Math.max(mesh.index[i], mesh.index[i + 1], mesh.index[i + 2]);
        if (hi < rim + stride || hi >= end) continue;
        for (let k = i; k < i + 3; k++) mesh.index[k] = map.get(mesh.index[k]) ?? mesh.index[k];
    }
    for (let i = rim + stride; i < end; i++) {
        const turn = weight(angle((i - rim) % stride));
        if (!turn) continue;
        mesh.ids.set([hinge, head, 0, 0], i * 4);
        mesh.fractions.set([turn, 255 - turn, 0, 0], i * 4);
    }
    for (const [a, b] of [[upper, throat], [throat, tongue], [tongue, ridge], [ridge, lower]]) {
        for (let i = 0; i < a.length - 1; i++) {
            extra.index.push(a[i], b[i], a[i+1], a[i+1], b[i], b[i+1]);
        }
    }
    // Keep the tips tucked behind the closed lower lip.
    const n = s.low ? 5 : 10;
    for (const side of [-1, 1]) {
        let last = [];
        for (const [h, a, r] of [[35, 18.8, 3.25], [40, 17.6, 2.6], [45, 15.8, 1.57], [50, 12.7, .07]]) {
            const next = [];
            for (let j = 0; j < n; j++) {
                const u = Math.cos(j * 2 * Math.PI / n), v = Math.sin(j * 2 * Math.PI / n);
                const pos = point(side * 10.65 + u * r, h, a + v * r);
                next.push(add(pos, new Vector3(u, -.2, v).normalize().applyAxisAngle(across, rise),
                    tooth((u + 1) / 2, (h - 35) / 15), 0, pigment(rim)));
            }
            if (last.length) for (let j = 0; j < n; j++) {
                const k = (j + 1) % n;
                extra.index.push(last[j], last[k], next[j], last[k], next[k], next[j]);
            }
            last = next;
        }
    }
    for (const [key, values] of Object.entries(extra)) {
        const input = mesh[key];
        const full = new input.constructor(input.length + values.length);
        full.set(input);
        full.set(values, input.length);
        mesh[key] = full;
    }
    if (mesh.position.length / 3 > 65535) throw Error(pet.id + ": jaw vertex budget");
    // The lower rim duplicates skull vertices after the groom pass.
    // Keep those faces, the lining and the fangs in the paint audit.
    mesh.jawPaint = { first: baseCount, count: extra.position.length / 3, name: "jaw" };
    mesh.lowerLip = map.get(rim);
    return mesh;
}
