import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { AnimationMixer, Matrix4, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { companionAnimations } from "../../src/lib/companion-animation.ts";
import { parseGlb } from "../lib/pet-glb-core.mjs";
import { runtimePetModels } from "../lib/pet-runtime-audit.mjs";
import { encodeStudioGlb } from "../lib/pet-studio-glb.mjs";
import { companionDelivery } from "./catalog.mjs";

const id = "standard-31";
const { model, path } = runtimePetModels.find(entry => entry.pet.id === id);

for (const low of [false, true]) {
    test("Pebble Crab keeps each claw on its own side through the strike and return, " +
        (low ? "battle" : "full"), async () => {
        const input = low ? path.replace(/[\\/]pet-models[\\/]/, "/pet-models/warfront-lod/") : path;
        let geometry;
        const bytes = await companionDelivery(readFileSync(input), id, model.yawOffset, low,
            sculpt => { geometry = sculpt.geometry; });
        // No browser image decoder is needed for a posed vertex check.
        const { json, bin } = parseGlb(bytes, id);
        json.materials = json.materials.map(() => ({}));
        const rig = encodeStudioGlb(json, bin);
        const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
        const { scene, animations } = await loader.parseAsync(
            rig.buffer.slice(rig.byteOffset, rig.byteOffset + rig.byteLength), "");
        let mesh;
        scene.traverse(node => { if (node.isSkinnedMesh) mesh = node; });
        const thorax = mesh.skeleton.getBoneByName("thorax");
        const claws = geometry.sections.filter(s => ["pincer", "thumb", "palm ridge", "cheliped"].includes(s.name));
        assert.equal(claws.filter(s => s.name === "pincer").length, 2);
        const point = new Vector3();
        const local = new Matrix4();
        const mixer = new AnimationMixer(scene);
        const clips = companionAnimations(animations);
        for (const name of ["idle", "bite", "attack", "swipe", "cast"]) {
            assert.ok(clips.some(clip => clip.name === name), name);
        }
        for (const clip of clips) {
            mixer.stopAllAction();
            const action = mixer.clipAction(clip).reset().play();
            let closest = Infinity;
            for (let frame = 0; frame < 24; frame++) {
                action.time = clip.duration * frame / 24;
                mixer.update(0);
                scene.updateMatrixWorld(true);
                // Use the moving chest plane, including during turns and recoils.
                local.copy(thorax.matrixWorld).invert().multiply(mesh.matrixWorld);
                for (const part of claws) {
                    const sign = Math.sign(geometry.position[3 * part.first]);
                    for (let i = part.first; i < part.first + part.count; i++) {
                        point.fromBufferAttribute(mesh.geometry.attributes.position, i);
                        mesh.applyBoneTransform(i, point).applyMatrix4(local);
                        closest = Math.min(closest, sign * point.x);
                    }
                }
            }
            assert.ok(closest > 0, clip.name + " crossed the chest plane at " + closest);
        }
    });
}
