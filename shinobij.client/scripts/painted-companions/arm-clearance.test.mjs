import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { AnimationMixer, Box3, Ray, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { companionAnimations } from "../../src/lib/companion-animation.ts";
import { createPetAttackMotion } from "../../src/lib/pet-attack-motion.ts";
import { runtimePetModels } from "../lib/pet-runtime-audit.mjs";
import { createPetCombatRigMotion } from "../../src/lib/pet-combat-rig-motion.ts";
import { petCastSkin } from "../../src/lib/pet-cast-sockets.ts";
import { attackClipWindow } from "../../src/lib/pet-combat-performance.ts";
import { parseGlb } from "../lib/pet-glb-core.mjs";
import { encodeStudioGlb } from "../lib/pet-studio-glb.mjs";
import { companionDelivery } from "./catalog.mjs";
import { client, deliveries } from "./manifest.mjs";

// A leading fingertip alone can pass even while the wrist cuts through
// the cheek. Check actual triangle surfaces on both skinned deliveries.
function surface(mesh, part) {
    assert.ok(part);
    const { first, count } = part;
    const points = Array.from({ length: count }, () => new Vector3());
    const triangles = [];
    const index = mesh.geometry.index.array;
    for (let i = 0; i < index.length; i += 3) {
        const start = index[i] - first;
        if (start < 0 || start >= count) continue;
        const a = points[start], b = points[index[i + 1] - first], c = points[index[i + 2] - first];
        assert.ok(a && b && c);
        triangles.push({ a, b, c, box: new Box3() });
    }
    assert.ok(triangles.length);
    const bounds = new Box3();
    return {
        triangles, bounds,
        pose() {
            for (const [i, point] of points.entries()) mesh.getVertexPosition(first + i, point);
            bounds.setFromPoints(points);
            for (const { a, b, c, box } of triangles) {
                box.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c);
            }
        },
    };
}

const ray = new Ray(), hit = new Vector3();
function crosses(p, q, { a, b, c }) {
    ray.origin.copy(p);
    ray.direction.subVectors(q, p);
    return ray.intersectTriangle(a, b, c, false, hit) && hit.distanceToSquared(p) <= ray.direction.lengthSq();
}
function pierces({ a, b, c }, face) {
    return crosses(a, b, face) || crosses(b, c, face) || crosses(c, a, face);
}
function overlaps(face, gear) {
    if (!face.bounds.intersectsBox(gear.bounds)) return false;
    const near = face.triangles.filter(t => t.box.intersectsBox(gear.bounds));
    return gear.triangles.some(a => a.box.intersectsBox(face.bounds) &&
        near.some(b => a.box.intersectsBox(b.box) && (pierces(a, b) || pierces(b, a))));
}

const cases = {
    "legendary-27": ["arm guard", "palm"],
    "rare-20": ["stone sleeve", "binding", "palm"],
    "mythic-8": ["binding", "front_paw.L"],
};
for (const { id, low, path, yaw } of deliveries().values()) {
    if (!Object.hasOwn(cases, id)) continue;
    test(id + (low ? " battle" : " full") + " clears its face with the striking hand and cuff", async () => {
        let geometry;
        const bytes = await companionDelivery(readFileSync(resolve(client, "public", path)), id, yaw, low,
            sculpt => { geometry = sculpt.geometry; });
        const { json, bin } = parseGlb(bytes, id);
        json.materials = json.materials.map(() => ({}));
        const data = encodeStudioGlb(json, bin);
        const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
        const { scene, animations } = await loader.parseAsync(
            data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), "");
        let mesh;
        scene.traverse(node => { if (node.isSkinnedMesh) mesh = node; });
        const { sections, ids, joints } = geometry;
        const keys = [...joints.keys()];
        const skull = surface(mesh, sections.find(p => p.name === "skull"));
        const guards = cases[id].map(name => surface(mesh, sections.find(p =>
            p.name === name && /^front_.+\.L$/.test(keys[ids[p.first * 4]]))));
        const mixer = new AnimationMixer(scene);
        const clips = companionAnimations(animations);
        const reach = createPetCombatRigMotion([scene], true, id);
        const [, mouth, hand] = petCastSkin(id, mesh.geometry.attributes.position.count);
        const tip = index => mesh.getVertexPosition(index, new Vector3()).applyMatrix4(mesh.matrixWorld);
        assert.ok(reach.hasFist);
        const profile = runtimePetModels.find(entry => entry.pet.id === id).model.profile;
        const perform = createPetAttackMotion(scene, clips.find(clip => clip.name === "idle"), id, profile);
        assert.ok(perform);
        const contact = attackClipWindow("strike", true);
        const preparation = new Map();
        for (const name of ["attack", "swipe", "slam", "cast", "blast"]) {
            const source = clips.find(take => take.name === name);
            assert.ok(source);
            const standing = name === "cast" || name === "blast";
            for (const clip of [source, perform(source, standing)]) {
                mixer.stopAllAction();
                mixer.clipAction(clip).play();
                const phases = [.35, .46, contact.start, .61, contact.end];
                // Check the outside arc at maximal load, before the hand
                // straightens. It reaches its low point near .315.
                if (clip !== source && name === "swipe") phases.unshift(.30, .315, .33);
                for (const phase of phases) {
                    mixer.setTime(clip.duration * phase);
                    reach.apply({ motion: "strike", contact: true, fistReach: 1, phase, timeline: phase, delta: 0,
                        galloping: false, locomotion: false, wingPhase: null, lookYaw: 0, breath: 1 }, clip);
                    scene.updateMatrixWorld(true);
                    const note = (clip === source ? "recorded " : "performed ") + name + " at " + phase;
                    assert.ok(tip(hand).z > tip(mouth).z, note + " leads with the face");
                    if (clip !== source && phase === .35) preparation.set(name, tip(hand));
                    skull.pose();
                    for (const [i, piece] of guards.entries()) {
                        piece.pose();
                        assert.equal(overlaps(skull, piece), false, note + " clips " + cases[id][i]);
                    }
                    reach.restore();
                }
            }
        }
        const straight = preparation.get("attack");
        assert.ok(preparation.get("swipe").x > straight.x + .05, "swipe needs an outside arc");
        assert.ok(preparation.get("slam").y > straight.y + .05, "slam needs a raised hand");
    });
}
