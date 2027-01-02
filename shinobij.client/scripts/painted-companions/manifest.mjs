import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { parseGlb } from "../lib/pet-glb-core.mjs";
import { verifyCompanionBank } from "./bank.mjs";
import { verifyRig } from "./rig-review.mjs";
import { petElements } from "./affinity.mjs";

export const client = resolve(import.meta.dirname, "../..");
export const manifest = resolve(client, "art-source/painted-companions/production.json");
export const digest = buffer => createHash("sha256").update(buffer).digest("hex");
export const distancePath = path => path.replace(/^pet-models\//, "pet-models/warfront-lod/");

// Track the authoring inputs independently from the actual GLBs served by
// Vite. The authoring rigs are the original source of the move banks.
export function fingerprint(source, file, id) {
    const bank = verifyCompanionBank(source, file, id);
    const { json, bin } = parseGlb(file, id);
    assert.equal(json.meshes.length, 1);
    assert.equal(json.skins.length, 1);
    const anatomy = verifyRig({ json, bin }, id);
    const { primitives } = json.meshes[0];
    assert.equal(primitives.length, 1);
    const { POSITION, _AFFINITY } = primitives[0].attributes;
    assert.equal(json.extras.companionPaint.element, petElements.get(id), id + ": wrong elemental paint");
    const brush = json.accessors[_AFFINITY];
    assert(brush?.normalized && brush.componentType === 5121 && brush.type === "VEC4" &&
        brush.count === json.accessors[POSITION].count, id + ": invalid brush coordinates");
    const triangles = json.accessors[primitives[0].indices].count / 3;
    assert(Number.isInteger(triangles) && triangles > 0);
    const { byteOffset = 0, byteLength } = json.bufferViews[json.images[0].bufferView];
    const textureSha256 = digest(bin.subarray(byteOffset, byteOffset + byteLength));
    assert.equal(textureSha256, json.extras.companionPaint.textureSha256);
    return {
        sourceSha256: digest(source), sha256: digest(file), bytes: file.length, triangles,
        textureSha256, anatomySha256: digest(JSON.stringify(anatomy)), ...bank,
    };
}

let models;
export function deliveries() {
    if (models) return models;
    const { entries } = JSON.parse(readFileSync(manifest, "utf8"));
    const index = new Map();
    assert.equal(entries.length, 161);
    assert.equal(new Set(entries.map(p => p.id)).size, entries.length);
    for (const { id, path, yaw, source, battle } of entries) {
        assert(/^pet-models\/(?:roster\/|showdown-v2\/)?[a-z0-9-]+\.glb$/.test(path));
        assert(Number.isFinite(yaw));
        assert(battle.triangles <= Math.min(15_000, source.triangles * .4), id + ": battle budget");
        assert.equal(battle.anatomySha256, source.anatomySha256, id + ": mismatched battle skeleton");
        index.set(path, { id, path, yaw, low: false, expected: source });
        index.set(distancePath(path), { id, path: distancePath(path), yaw, low: true, expected: battle });
    }
    assert.equal(index.size, 322);
    models = index;
    return models;
}

export function verifyDelivery(path, source, file) {
    const model = deliveries().get(path);
    assert(model, "Unknown companion " + path);
    assert.deepEqual(fingerprint(source, file, model.id), model.expected, path + ": delivery or bank differs from the reviewed model");
}
