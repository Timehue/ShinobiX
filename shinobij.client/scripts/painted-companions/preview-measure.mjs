import assert from "node:assert/strict";
import { AnimationMixer, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "meshoptimizer";
import { encodeGlb, parseGlb } from "../lib/pet-glb-core.mjs";
import { measuredContact } from "./measured-contact.mjs";
import { createPetAttackMotion } from "../../src/lib/pet-attack-motion.ts";
import { companionAnimations } from "../../src/lib/companion-animation.ts";
import { petPresentationTransform, stablePetModelPresentationBounds } from "../../src/lib/pet-model-bounds.ts";

export async function loadPreviewRig(file, model) {
    const { json, bin } = parseGlb(file, model.visualId);
    // Only the rig and geometry are needed. Leave the on-disk GLB untouched.
    for (const mesh of json.meshes) for (const part of mesh.primitives) delete part.material;
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const { scene, animations } = await loader.parseAsync(encodeGlb(json, bin).buffer, "");
    const clips = companionAnimations(animations);
    const meshes = [];
    scene.traverse(node => { if (node.isSkinnedMesh) meshes.push(node); });
    assert.equal(meshes.length, 1);
    const mesh = meshes[0];
    return { scene, clips, mesh };
}

// Run at publication. Store the swept radius and vertical reach for a complete
// turn in the inspector, in hundredths of the renderer's target height. This
// avoids skinning a second time on mobile or resizing the pet on every step.
export async function measurePreview(file, model) {
    const { scene, clips, mesh } = await loadPreviewRig(file, model);
    const idle = clips.find(c => c.name === "idle");
    assert(idle);
    const bounds = stablePetModelPresentationBounds(scene, idle);
    const { offset, fitSize } = petPresentationTransform(bounds, model.fit, !!scene.getObjectByName("bat_wing_upperL"));
    const center = new Vector3(...offset);
    const contact = measuredContact(scene, center);
    const mixer = new AnimationMixer(scene);
    const point = new Vector3();
    const count = mesh.geometry.attributes.position.count;
    let reachSquared = 0, top = 0, below = 0;
    const perform = createPetAttackMotion(scene, idle, model.visualId, model.profile);
    assert(perform, model.visualId);
    const measure = names => {
        for (const name of names) {
            const take = clips.find(c => c.name === name);
            if (!take) continue;
            const braced = ["cast", "attack", "guard", "rest", "victory"].includes(name);
            const clip = braced ? perform(take, name === "cast") : take;
            const action = mixer.clipAction(clip).reset().play();
            for (let i = 0; i < 8; i++) {
                action.time = i * clip.duration / 8;
                mixer.update(0);
                contact.apply(braced);
                for (let j = 0; j < count; j += 3) {
                    mesh.getVertexPosition(j, point).applyMatrix4(mesh.matrixWorld).add(center);
                    reachSquared = Math.max(reachSquared, point.x * point.x + point.z * point.z);
                    top = Math.max(top, point.y);
                    below = Math.max(below, -point.y);
                }
                contact.restore();
            }
            mixer.stopAllAction();
        }
        assert(top > 0 && reachSquared > 0 && Number.isFinite(top + below + reachSquared), model.visualId);
        return [Math.sqrt(reachSquared), top, below].map(v => Math.ceil(100 * v / fitSize));
    };
    // Cumulative envelopes include the starting stance for crossfades.
    const rest = measure(["idle"]);
    const travel = measure(["walk", "gallop", "greeting"]);
    const moves = measure(["attack", "cast", "guard", "rest", "victory"]);
    mixer.uncacheRoot(scene);
    return [...rest, ...travel, ...moves];
}
