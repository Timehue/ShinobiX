import { resolve } from "node:path";
import { petSignaturePerformance } from "../../src/lib/pet-signature-performance.ts";

/**
 * Shared by the pet animation authoring scripts: GLB parsing/encoding, the
 * per-pet identity tuning and the keyframe helpers. author-all-pet-animations
 * writes the core banks; author-pet-technique-takes appends move takes using
 * the same numbers, so both stay in step with one pet's identity sheet.
 */
export const align4 = (value) => (value + 3) & ~3;
export const N = [0, 0, 0];
export const r = (node, values) => ({ node, path: "rotation", values });
export const t = (node, values) => ({ node, path: "translation", values });
export const clip = (name, times, tracks) => ({ name, times, tracks });
export const rootPath = resolve(import.meta.dirname, "../..");
export const manifestPath = resolve(rootPath, "public/pet-models/roster-manifest.json");

export function invariant(condition, message) {
    if (!condition) throw new Error(message);
}

export function parseGlb(file, id) {
    invariant(file.readUInt32LE(0) === 0x46546c67, `${id}: missing GLB magic`);
    invariant(file.readUInt32LE(4) === 2, `${id}: expected glTF 2.0`);
    const jsonLength = file.readUInt32LE(12);
    invariant(file.readUInt32LE(16) === 0x4e4f534a, `${id}: JSON chunk missing`);
    const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString("utf8").replace(/[\0\s]+$/u, ""));
    const binHeader = 20 + jsonLength;
    invariant(file.readUInt32LE(binHeader + 4) === 0x004e4942, `${id}: BIN chunk missing`);
    const binLength = file.readUInt32LE(binHeader);
    return { json, bin: file.subarray(binHeader + 8, binHeader + 8 + binLength) };
}

/**
 * The GLB as it was before author-pet-technique-takes.mjs appended its move
 * takes: those takes sit wholly after `extras.techniqueTakeBoundary`, so the
 * reviewed core bank is recovered exactly. Returns the input when it has none.
 * Tests that pin a reviewed repair chain compare against this.
 */
export function stripTechniqueTakes(file) {
    const bytes = Buffer.isBuffer(file) ? file : Buffer.from(file);
    const { json, bin } = parseGlb(bytes, "technique takes");
    const boundary = json.extras?.techniqueTakeBoundary;
    if (!boundary) return bytes;
    const takeNames = new Set(json.extras.techniqueTakes ?? []);
    json.accessors = json.accessors.slice(0, boundary.accessorCount);
    json.bufferViews = json.bufferViews.slice(0, boundary.bufferViewCount);
    json.animations = json.animations.filter((animation) => !takeNames.has(animation.name));
    delete json.extras.techniqueTakeBoundary;
    delete json.extras.techniqueTakes;
    json.buffers = [{ ...json.buffers[0], byteLength: boundary.bufferByteLength ?? boundary.binLength }, ...json.buffers.slice(1)];
    return Buffer.from(encodeGlb(json, bin.subarray(0, boundary.binLength)));
}

export function encodeGlb(json, binary) {
    const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
    const jsonLength = align4(jsonBytes.byteLength);
    const binLength = align4(binary.byteLength);
    const output = new Uint8Array(12 + 8 + jsonLength + 8 + binLength);
    const view = new DataView(output.buffer);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(4, 2, true);
    view.setUint32(8, output.byteLength, true);
    view.setUint32(12, jsonLength, true);
    view.setUint32(16, 0x4e4f534a, true);
    output.fill(0x20, 20, 20 + jsonLength);
    output.set(jsonBytes, 20);
    const binHeader = 20 + jsonLength;
    view.setUint32(binHeader, binLength, true);
    view.setUint32(binHeader + 4, 0x004e4942, true);
    output.set(binary, binHeader + 8);
    return output;
}

export function hashUnit(value) {
    let hash = 2166136261;
    for (const character of value) {
        hash ^= character.codePointAt(0);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0) / 0xffffffff;
}

export const FAMILY_TUNING = Object.freeze({
    pouncer: { pace: 0.9, stride: 1.06, bounce: 1.08, crouch: 1.18, attack: 1.14, air: 1.18, weight: 0.88, tail: 1.2 },
    "pack-hunter": { pace: 0.94, stride: 1, bounce: 0.92, crouch: 1.05, attack: 1.08, air: 0.98, weight: 1, tail: 1.05 },
    charger: { pace: 1.02, stride: 0.94, bounce: 0.8, crouch: 0.82, attack: 1.2, air: 0.72, weight: 1.22, tail: 0.78 },
    "burrow-grappler": { pace: 0.98, stride: 0.8, bounce: 0.72, crouch: 1.25, attack: 0.98, air: 0.74, weight: 1.18, tail: 0.72 },
    armored: { pace: 1.18, stride: 0.66, bounce: 0.48, crouch: 0.72, attack: 0.96, air: 0.46, weight: 1.45, tail: 0.5 },
    avian: { pace: 0.86, stride: 0.92, bounce: 1.12, crouch: 0.72, attack: 1.12, air: 1.38, weight: 0.72, tail: 0.72 },
    serpentine: { pace: 1.02, stride: 0.58, bounce: 0.62, crouch: 0.88, attack: 1.08, air: 0.66, weight: 0.9, tail: 1.42 },
    amphibious: { pace: 1.04, stride: 0.78, bounce: 0.78, crouch: 1.05, attack: 0.94, air: 0.88, weight: 1.05, tail: 1.1 },
    hopper: { pace: 0.82, stride: 1.06, bounce: 1.42, crouch: 1.32, attack: 1.04, air: 1.5, weight: 0.72, tail: 0.9 },
    reptilian: { pace: 0.94, stride: 0.86, bounce: 0.64, crouch: 1.05, attack: 1.12, air: 0.82, weight: 0.94, tail: 1.35 },
    rodent: { pace: 0.76, stride: 1.18, bounce: 1.08, crouch: 0.94, attack: 0.94, air: 1.12, weight: 0.62, tail: 1.2 },
    primate: { pace: 0.92, stride: 0.94, bounce: 0.9, crouch: 0.96, attack: 1.2, air: 0.9, weight: 1.06, tail: 0.7 },
    aquatic: { pace: 1.08, stride: 0.6, bounce: 0.54, crouch: 0.82, attack: 1.04, air: 0.62, weight: 0.92, tail: 1.52 },
    dragon: { pace: 1.16, stride: 0.82, bounce: 0.74, crouch: 0.86, attack: 1.28, air: 0.92, weight: 1.36, tail: 1.32 },
    skirmisher: { pace: 0.94, stride: 0.98, bounce: 0.9, crouch: 0.96, attack: 1, air: 1, weight: 0.94, tail: 0.9 },
});

export function tuningFor(pet, family, profile) {
    const id = pet.id;
    const base = FAMILY_TUNING[family] ?? FAMILY_TUNING.skirmisher;
    const signature = petSignaturePerformance({
        id,
        name: pet.name,
        element: pet.element,
        rarity: pet.rarity,
        profile,
    });
    // Family language remains the foundation, but no two species inherit the
    // same numeric take. These dimensions are already consumed throughout all
    // core banks, so the identity sheet changes breathing, gait, airborne
    // travel, anticipation, contact extension, tail follow-through and collapse
    // directly in the exported skeletal keyframes.
    return {
        ...base,
        pace: base.pace / signature.cadence,
        stride: base.stride * (0.91 + hashUnit(`${id}:stride`) * 0.18) * (0.96 + signature.agility * 0.04),
        bounce: base.bounce * (0.9 + hashUnit(`${id}:bounce`) * 0.2) * signature.breath,
        crouch: base.crouch * (0.9 + hashUnit(`${id}:crouch`) * 0.18) * signature.anticipation,
        attack: base.attack * (0.88 + hashUnit(`${id}:attack`) * 0.18) * signature.strikeDrive,
        air: base.air * (0.88 + hashUnit(`${id}:air`) * 0.2) * signature.dodgeLift,
        weight: base.weight * (0.9 + hashUnit(`${id}:weight`) * 0.18) * (0.78 + signature.weight * 0.22),
        tail: base.tail * (0.86 + hashUnit(`${id}:tail`) * 0.28),
        side: signature.asymmetry,
        signature,
    };
}

export function scaledTimes(values, pace) {
    return values.map((value) => Number((value * pace).toFixed(4)));
}

export function rigType(nodes) {
    if (nodes.has("claw_upper.L")) return "crab";
    if (nodes.has("wing_high.L")) return "moth";
    if (nodes.has("thorax")) return "insect";
    if (nodes.has("bat_wing_upper.L")) return "bat";
    if (nodes.has("wing_upper.L")) return "avian";
    if (nodes.has("upper_arm.L")) return "biped";
    if (nodes.has("front_upper.L")) return "quadruped";
    throw new Error("Unknown production pet rig topology");
}

export function modelPath(id) {
    return id.startsWith("starter-")
        ? resolve(rootPath, `public/pet-models/${id}.glb`)
        : resolve(rootPath, `public/pet-models/roster/${id}.glb`);
}

export function starterProfile(id) {
    if (id.startsWith("starter-wind")) return "avian";
    if (id.startsWith("starter-water")) return "serpentine";
    if (id.startsWith("starter-earth")) return "heavy";
    return "quadruped";
}
