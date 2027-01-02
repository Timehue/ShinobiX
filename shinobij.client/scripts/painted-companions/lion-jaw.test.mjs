import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { AnimationMixer, LoopOnce, Vector3 } from "three";
import { createPetAttackMotion } from "../../src/lib/pet-attack-motion.ts";
import { petCastSkin } from "../../src/lib/pet-cast-sockets.ts";
import { runtimePetModels } from "../lib/pet-runtime-audit.mjs";
import { companionDelivery } from "./catalog.mjs";
import { checkPanels } from "./check-panels.mjs";
import { client, deliveries, fingerprint } from "./manifest.mjs";
import { loadPreviewRig } from "./preview-measure.mjs";

for (const { id, path, yaw, low, expected } of deliveries().values()) {
    if (id !== "mythic-15" && id !== "legendary-15") continue;
    test(id + (low ? " battle" : " full") + " plants its paws and opens the painted muzzle into the roar", async () => {
        const raw = readFileSync(resolve(client, "public", path));
        const data = await companionDelivery(raw, id, yaw, low, sculpture => {
            const { geometry } = sculpture;
            assert.ok(geometry.jawPaint.first <= geometry.lowerLip);
            assert.equal(geometry.jawPaint.first + geometry.jawPaint.count, geometry.uv.length / 2);
            checkPanels(sculpture);
            // Retarget just one rim vertex into the lining on a test copy.
            // The two regions must never interpolate across a triangle.
            const uv = geometry.uv.slice();
            uv.copyWithin(2 * geometry.lowerLip, 2 * geometry.jawPaint.first, 2 * geometry.jawPaint.first + 2);
            assert.throws(() => checkPanels({ ...sculpture, geometry: { ...geometry, uv } }), /crosses paint regions/);
        });
        const proof = fingerprint(raw, data, id);
        for (const field of ["sourceSha256", "coreSha256", "coreChannelsSha256", "channelsSha256"]) {
            assert.ok(proof[field], field);
            assert.equal(proof[field], expected[field], field);
        }
        assert.ok(!low || proof.triangles <= 15_000);
        const { scene, clips, mesh } = await loadPreviewRig(data, { visualId: id });
        const idle = clips.find(clip => clip.name === "idle");
        const jaws = scene.getObjectByName("lower_jaw");
        assert.equal(jaws.parent.name, "head");
        const skin = petCastSkin(id, mesh.geometry.attributes.position.count);
        assert.ok(skin);
        const measure = i => mesh.getVertexPosition(i, new Vector3());
        const { profile } = runtimePetModels.find(e => e.pet.id === id).model;
        const perform = createPetAttackMotion(scene, idle, id, profile);
        const mixer = new AnimationMixer(scene);
        const paws = mesh.skeleton.bones.filter(b => /^(front|hind)_paw[LR]$/.test(b.name));
        assert.equal(paws.length, 4);
        const pose = (clip, t) => {
            const action = mixer.clipAction(clip).reset().setLoop(LoopOnce, 1).play();
            action.paused = true;
            action.time = clip.duration * t;
            mixer.update(0);
            scene.updateMatrixWorld(true);
        };
        pose(idle, 0);
        const ready = paws.map(b => b.getWorldPosition(new Vector3()));
        mixer.stopAllAction();
        for (const name of ["blast", "roar", "bite"]) {
            const original = clips.find(c => c.name === name);
            const attack = perform(original, name !== "bite");
            assert.notEqual(attack, original);
            assert.equal(attack.duration, original.duration);
            assert.ok(attack.tracks.every(t => t.name === "root.position" || t.name.endsWith(".quaternion")));
            for (let i = 0; i <= 100; i++) {
                pose(attack, i / 100);
                const gap = measure(skin[1]).distanceTo(measure(skin[7]));
                if (i === 0 || i === 100 || (name === "bite" && i === 54)) assert.ok(gap < .001, name + " leaked");
                if (i === (name === "bite" ? 45 : 34)) assert.ok(gap > .04, name + " stayed closed");
                assert.ok(jaws.rotation.x >= 0 && jaws.rotation.x <= .56);
                for (const [j, paw] of paws.entries()) {
                    const slip = paw.getWorldPosition(new Vector3()).distanceTo(ready[j]);
                    assert.ok(slip < .001, name + " lifted " + paw.name + " at " + i);
                }
            }
            mixer.stopAllAction();
        }
        pose(idle, 0);
        assert.equal(jaws.rotation.x + 0, 0);
        assert.ok(measure(skin[1]).distanceTo(measure(skin[7])) < 1e-5);
    });
}
