import { Matrix4, Quaternion, Vector3 } from "three";
import { MeshoptEncoder } from "meshoptimizer";
import { createHash } from "node:crypto";
import { parseGlb, stripTechniqueTakes } from "../lib/pet-glb-core.mjs";
import { encodeStudioGlb } from "../lib/pet-studio-glb.mjs";
import { createCharacterRig } from "../lib/pet-character-motion.mjs";
import { compactGlbDelivery } from "../compact-glb-delivery.mjs";
import { petElements } from "./affinity.mjs";
import { streamBeats, streamKeys } from "./flow.mjs";

export const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const translate = v => new Matrix4().makeTranslation(v.x, v.y, v.z);
const orientation = q => new Matrix4().makeRotationFromQuaternion(q);
const scale = x => new Matrix4().makeScale(x, x, x);
const yAxis = new Vector3(0, 1, 0);
const limbAliases = {
    front_upper: "upper_arm", front_lower: "forearm", front_paw: "hand",
    hind_upper: "thigh", hind_lower: "shin", hind_paw: "foot",
};

function writer(json, base) {
    const chunks = [base];
    let size = base.length;
    function view(data) {
        const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
        const padding = (4 - bytes.length % 4) % 4;
        const result = json.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: bytes.length }) - 1;
        chunks.push(bytes, Buffer.alloc(padding));
        size += bytes.length + padding;
        return result;
    }
    function attr(array, type, options = {}) {
        const divisor = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
        const componentType = array instanceof Float32Array ? 5126 : array instanceof Uint16Array ? 5123
            : array instanceof Int16Array ? 5122 : 5121;
        const count = array.length / divisor;
        let bufferView;
        if (count >= 240) {
            const mode = type === "SCALAR" ? "TRIANGLES" : "ATTRIBUTES";
            const byteStride = divisor * array.BYTES_PER_ELEMENT;
            const payload = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
            const encoded = MeshoptEncoder.encodeGltfBuffer(payload, count, byteStride, mode);
            let buffer = json.buffers.findIndex(b => b.extensions?.EXT_meshopt_compression?.fallback);
            if (buffer < 0) buffer = json.buffers.push({ byteLength: 0, extensions: { EXT_meshopt_compression: { fallback: true } } }) - 1;
            const fallback = json.buffers[buffer];
            const byteOffset = Math.ceil(fallback.byteLength / 4) * 4;
            fallback.byteLength = byteOffset + payload.length;
            const compressed = { buffer: 0, byteOffset: size, byteLength: encoded.length, byteStride, count, mode };
            bufferView = view(encoded);
            json.bufferViews[bufferView] = { buffer, byteOffset, byteLength: payload.length,
                extensions: { EXT_meshopt_compression: compressed } };
        } else {
            bufferView = view(array);
        }
        return json.accessors.push({ bufferView, componentType, count, type, ...options }) - 1;
    }
    return { view, attr, finish() {
        json.buffers[0].byteLength = size;
        return compactGlbDelivery(encodeStudioGlb(json, Buffer.concat(chunks, size)));
    } };
}

// Transform the *pivots* of the bank, leaving every channel, key, tangent,
// interpolation and time untouched. A socket translates from the neutral
// sculpture into the old bone's coordinate system, then back. At rest these
// two frames cancel exactly. That also decouples the new contact IK from
// inherited armature scale and arbitrary old bone roll.
function armature(json, geometry, pet, yaw, out) {
    const { byName, nodes: original } = createCharacterRig(json);
    const base = json.nodes;
    const source = name => original[byName.get(name)];
    const names = new Set();
    const rest = new Map();
    const joints = new Map();
    const inverse = [];
    const nodes = base.map(n => {
        const { translation, rotation, scale, matrix } = n;
        return { name: "bank_" + n.name, translation, rotation, scale, matrix };
    });
    const root = nodes.push({ name: "Companion", children: [], rotation: new Quaternion().setFromAxisAngle(yAxis, -yaw).toArray() }) - 1;
    const append = (parent, node) => {
        const index = nodes.push(node) - 1;
        (nodes[parent].children ??= []).push(index);
        return index;
    };
    const height = source("head").getWorldPosition(new Vector3()).distanceTo(source("root").getWorldPosition(new Vector3()));
    const ratio = geometry.joints.get("head").point.length() / Math.max(height, .001);
    for (const [key, bone] of geometry.joints) {
        const offset = bone.point.clone();
        if (bone.parent) offset.sub(geometry.joints.get(bone.parent).point);
        rest.set(key, offset);
        const parent = joints.get(bone.parent) ?? root;
        const [part, side] = key.split(".");
        const alias = !source(key) && side && limbAliases[part] ? limbAliases[part] + "." + side : key;
        const old = pet.bindings?.[key] ?? alias;
        let socket = parent;
        if (old && source(old)) {
            if (names.has(old)) throw Error(pet.id + ": repeated joint " + old);
            names.add(old);
            const donor = source(old);
            const basis = orientation(donor.getWorldQuaternion(new Quaternion()))
                .multiply(scale(ratio * Math.cbrt(Math.abs(donor.matrixWorld.determinant()))));
            // Rotate the entry and its inverse together. Travel takes and
            // the resting shape are authored in the new joint's own frame.
            if (bone.socketRotation) basis.premultiply(orientation(bone.socketRotation));
            const entry = translate(offset).multiply(basis).multiply(donor.matrix.clone().invert());
            append(parent, { matrix: entry.toArray(), children: [byName.get(old)] });
            socket = append(byName.get(old), { matrix: basis.invert().toArray() });
        }
        const bind = socket === parent ? offset.toArray() : [0, 0, 0];
        const extras = bone.gape ? { gape: bone.gape } : undefined;
        const id = append(socket, { name: key, translation: bind, extras });
        joints.set(key, id);
        inverse.push(...translate(bone.point).invert().toArray());
    }
    // Some assets contain retired joints with live animation channels.
    // Keep the channels reachable but never weight a vertex to a retired joint.
    const used = new Set(json.animations.flatMap(a => a.channels.map(c => c.target.node)));
    for (const i of used) if (!names.has(base[i].name)) nodes[root].children.push(i);
    append(root, { name: pet.id + "_Surface", skin: 0, mesh: 0 });
    json.nodes = nodes;
    json.scenes = [{ nodes: [root] }];
    json.scene = 0;
    json.skins = [{ joints: [...joints.values()], inverseBindMatrices: out.attr(new Float32Array(inverse), "MAT4") }];
    return { joints, rest };
}

function addTake(json, out, rig, { name, duration, frames }, element) {
    const time = Float32Array.from(frames, (_, i) => duration * i / (frames.length - 1));
    const input = out.attr(time, "SCALAR", { min: [0], max: [time.at(-1)] });
    const samplers = [], channels = [];
    const count = streamBeats(name);
    let cycle;
    for (const [key, node] of rig.joints) if (key.startsWith("flow_")) {
        cycle ??= out.attr(Float32Array.from({ length: count+1 }, (_, k) => duration * k / count),
            "SCALAR", { min: [0], max: [time.at(-1)] });
        const output = out.attr(streamKeys(key, element, name), "VEC4", { normalized: true });
        const sampler = samplers.push({ input: cycle, output, interpolation: "LINEAR" }) - 1;
        channels.push({ sampler, target: { node, path: "rotation" } });
    }
    for (const [key, node] of rig.joints) for (const path of ["translation", "rotation"]) {
        if (key.startsWith("flow_")) continue;
        const isRotation = path === "rotation";
        const neutral = isRotation ? [0, 0, 0, 1] : json.nodes[node].translation;
        const values = frames.flatMap(frame => frame.get(key)?.[path]?.toArray() ?? neutral);
        if (values.every((v, i) => Math.abs(v - neutral[i % neutral.length]) < 1e-7)) continue;
        const output = out.attr(new Float32Array(values), isRotation ? "VEC4" : "VEC3");
        const sampler = samplers.push({ input, output, interpolation: "LINEAR" }) - 1;
        channels.push({ sampler, target: { node, path } });
    }
    json.animations.push({ name, samplers, channels });
}

export async function assemble(source, geometry, paint, pet, yaw, motion = []) {
    await MeshoptEncoder.ready;
    const { json, bin } = parseGlb(source, pet.id);
    const out = writer(json, bin);
    const rig = armature(json, geometry, pet, yaw, out);
    const { bounds, position, normal, uv, ids, fractions, index } = geometry;
    const attributes = {
        POSITION: out.attr(position, "VEC3", { min: bounds.min.toArray(), max: bounds.max.toArray() }),
        NORMAL: out.attr(normal.map(x => Math.round(x * 2048) / 2048), "VEC3"),
        TEXCOORD_0: out.attr(Uint16Array.from(uv, x => Math.round(Math.max(0, Math.min(1, x)) * 65535)), "VEC2", { normalized: true }),
        JOINTS_0: out.attr(ids, "VEC4"),
        _AFFINITY: out.attr(geometry.affinity, "VEC4", { normalized: true }),
        WEIGHTS_0: out.attr(fractions, "VEC4", { normalized: true }),
    };
    json.meshes = [{ primitives: [{ attributes, indices: out.attr(index, "SCALAR"), material: 0 }] }];
    json.images = [{ bufferView: out.view(paint), mimeType: "image/webp" }];
    json.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }];
    json.textures = [{ sampler: 0, extensions: { EXT_texture_webp: { source: 0 } } }];
    for (const list of ["extensionsUsed", "extensionsRequired"]) {
        json[list] = [...new Set([...(json[list] ?? []), "EXT_texture_webp", "EXT_meshopt_compression"])];
    }
    json.materials = [{ name: "Painted travel coat", doubleSided: true,
        pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: .85 } }];
    for (const take of motion) addTake(json, out, rig, take, petElements.get(pet.id));
    // The source GLB alone owns the byte offsets preceding its technique
    // takes. Carry their digest, never stale offsets, into the compact GLB.
    const { characterMotion, techniqueTakes, properAnimationFamily, deathPoseRepair } = json.extras;
    json.extras = { characterMotion, techniqueTakes, properAnimationFamily, deathPoseRepair,
        companionPaint: { id: pet.id, element: petElements.get(pet.id),
            sourceSha256: sha256(source), coreSha256: sha256(stripTechniqueTakes(source)),
            textureSha256: sha256(paint), takes: motion.map(t => t.name) } };
    return out.finish();
}
