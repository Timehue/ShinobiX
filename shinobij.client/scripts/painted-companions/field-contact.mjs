import assert from "node:assert/strict";
import { AnimationMixer, Box3, MathUtils, Vector3 } from "three";
import { loadPreviewRig } from "./preview-measure.mjs";
import { fieldCapture, frameBounds, growthCamera } from "./field-camera.mjs";

// The lowest pixel of a whole take might belong to a tail in full stride.
// Use the standing animal's support patch. A coil or a belly can carry
// weight even when the creature also has front limbs.
function supportCentre(mesh, paws, coiled) {
    const { position, skinIndex } = mesh.geometry.attributes;
    const body = new Box3();
    const foot = new Box3();
    const p = new Vector3();
    for (let i = 0; i < position.count; i++) {
        mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
        body.expandByPoint(p);
        if (paws[skinIndex.getX(i)]) foot.expandByPoint(p);
    }
    const height = body.max.y - body.min.y;
    const onFeet = !coiled && foot.min.y < body.min.y + .025 * height;
    const floor = (onFeet ? foot : body).min.y;
    const patch = new Box3();
    for (let i = 0; i < position.count; i++) {
        if (onFeet && !paws[skinIndex.getX(i)]) continue;
        mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
        if (p.y <= floor + height * .011) patch.expandByPoint(p);
    }
    assert(!patch.isEmpty());
    return patch.getCenter(p).setY(floor);
}

// Publish one anchor per heading. The same plane serves all three cycles
// so a run can leave the ground and land without the shadow jumping.
export async function measureFieldContacts(file, model, preview = true) {
    const { scene, clips, mesh } = await loadPreviewRig(file, model);
    const { poses, degrees, pitch, coverage, base } = growthCamera(fieldCapture, model.visualId, preview);
    // Bats and swimmers keep the open space below their bodies.
    const names = new Set(mesh.skeleton.bones.map(bone => bone.name));
    if (names.has("bat_wing_upperL") || names.has("fluke")) return null;
    const coiled = names.has("tail_flex_9");
    const paws = mesh.skeleton.bones.map(bone => /paw|foot/.test(bone.name));
    const mixer = new AnimationMixer(scene);
    const contact = new Vector3();
    let samples = 0;
    const pose = ([name, phase]) => {
        mixer.stopAllAction();
        const clip = clips.find(c => c.name === name);
        assert(clip, model.visualId + ": missing " + name);
        const action = mixer.clipAction(clip).reset().play();
        action.time = phase * clip.duration;
        mixer.update(0);
        scene.updateMatrixWorld(true);
        if (name === "idle") {
            contact.add(supportCentre(mesh, paws, coiled));
            samples++;
        }
    };
    const heading = model.yawOffset;
    const tilt = MathUtils.degToRad(pitch);
    const bounds = frameBounds({ poses, degrees, tilt, heading, pose, meshes: [mesh] });
    mixer.stopAllAction();
    mixer.uncacheRoot(scene);
    assert.equal(samples, 8);
    const { x, y, z } = contact.divideScalar(samples);
    const span = Math.max(...bounds.map(([l, r, b, t]) => Math.max(r - l, t - b))) / coverage;
    return degrees.flatMap((degree, i) => {
        const [l, r, bottom] = bounds[i];
        const angle = heading + MathUtils.degToRad(degree);
        const u = x * Math.cos(angle) + z * Math.sin(angle);
        const w = y * Math.cos(tilt) - (z * Math.cos(angle) - x * Math.sin(angle)) * Math.sin(tilt);
        const anchor = [.5 + (u - (l + r) / 2) / span, base + (bottom - w) / span];
        assert(anchor.every(v => v > 0 && v < 1), model.visualId + ": footprint outside the field cell");
        return anchor.map(v => Math.round(v * 1000));
    });
}
