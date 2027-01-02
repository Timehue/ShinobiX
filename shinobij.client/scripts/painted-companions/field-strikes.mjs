// Run with node --import tsx after publishing the field sheets. Measure the
// same idle pose, skin and camera used by the painted battle turnarounds.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { wildSheetName } from "../../../shared/first-pact-meadows.ts";
import { AnimationMixer, MathUtils, Vector3 } from "three";
import { PET_CAST_SOCKETS } from "../../src/generated/pet-cast-sockets.ts";
import { collectPetFootPads, petFootPoint } from "../../src/lib/pet-foot-pads.ts";
import { fieldCapture, frameBounds, growthCamera } from "./field-camera.mjs";
import { loadPreviewRig } from "./preview-measure.mjs";
import { deliveries } from "./manifest.mjs";
import { loadCompanion } from "./delivery.mjs";

// A very fine antler can disappear at field resolution. If the projected
// point is transparent, choose its nearest painted pixel on that pose.
// A large miss is an export mismatch, never a reason to move the effect.
async function fieldSurface(id) {
    const file = new URL("../../src/assets/first-pact/journey/" + wildSheetName(id) + ".webp", import.meta.url);
    const { data, info } = await sharp(await readFile(file)).ensureAlpha().extractChannel("alpha").raw().toBuffer({ resolveWithObject: true });
    const tile = info.width / fieldCapture.columns;
    assert.equal(info.height, tile * 24);
    // The road battle puts the nearest paw at 97% of the cell. The world
    // pivots about the centre of the stance instead. Measure the visible
    // edge once per angle so entering a stride leaves the shadow in place.
    const floor = fieldCapture.degrees.map((_, angle) => {
        for (let y = tile - 1; y >= 0; y--) {
            let pixels = 0;
            const start = (angle * 3 * tile + y) * info.width;
            for (let x = 0; x < tile; x++) {
                if (data[start + x] < 100 || ++pixels < 2) continue;
                return y < tile * .8 ? 930 : Math.round(1000 * (y + 1) / tile);
            }
        }
        throw new Error(id + ": missing field pose " + angle);
    });
    const pixel = (direction, x, y) => {
        const u = Math.round(x * 255), v = Math.round(y * 255);
        const alpha = (a, b) => a >= 0 && b >= 0 && a < tile && b < tile &&
            data[(direction * 3 * tile + b) * info.width + a] >= 52;
        if (alpha(Math.floor(u * tile / 255), Math.floor(v * tile / 255))) return u + 256 * v;
        const px = x * tile - .5, py = y * tile - .5;
        let best = tile * .05, result;
        for (let b = Math.ceil(py - best); b <= py + best; b++) {
            for (let a = Math.ceil(px - best); a <= px + best; a++) {
                const distance = Math.hypot(px - a, py - b);
                if (distance >= best || !alpha(a, b)) continue;
                best = distance;
                result = Math.round(255 * (a + .5) / tile) + 256 * Math.round(255 * (b + .5) / tile);
            }
        }
        assert(result, id + ": missing painted surface at heading " + direction);
        return result;
    };
    return { floor, pixel };
}

async function measure(path, id, heading) {
    const { scene, clips, mesh } = await loadPreviewRig(await loadCompanion(path), { visualId: id });
    const { poses, degrees, pitch, coverage, base } = growthCamera(fieldCapture, id);
    const tilt = MathUtils.degToRad(pitch);
    const mixer = new AnimationMixer(scene);
    function pose([name, phase]) {
        mixer.stopAllAction();
        const clip = clips.find(c => c.name === name);
        const action = mixer.clipAction(clip).reset().play();
        action.time = phase * clip.duration;
        mixer.update(0);
        scene.updateMatrixWorld(true);
    }
    const bounds = frameBounds({ poses, degrees, tilt, heading, pose, meshes: [mesh] });
    const span = Math.max(...bounds.map(([l, r, b, t]) => Math.max(r - l, t - b))) / coverage;
    const point = i => mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld);
    const skin = PET_CAST_SOCKETS[id][0];
    assert.equal(skin[0], mesh.geometry.attributes.position.count, id + ": stale field skin");
    pose(["idle", 0]);
    const torso = ["chest", "thorax", "pelvis", "head"].map(name => mesh.skeleton.getBoneByName(name)).find(Boolean);
    assert(torso, id + ": missing centre");
    const sockets = [torso.getWorldPosition(new Vector3()), ...skin.slice(1, 7).map(i => i < 0 ? null : point(i))];
    if (skin[7] >= 0) sockets[1].lerp(point(skin[7]), .5);
    const surface = await fieldSurface(id);
    const uv = sockets.flatMap(p => degrees.map((degree, i) => {
        if (!p) return 0;
        const [l, r, bottom] = bounds[i];
        const a = heading + MathUtils.degToRad(degree);
        const u = p.x * Math.cos(a) + p.z * Math.sin(a);
        const w = p.y * Math.cos(tilt) - (p.z * Math.cos(a) - p.x * Math.sin(a)) * Math.sin(tilt);
        const x = .5 + (u - (l + r) / 2) / span;
        const y = base + (bottom - w) / span;
        assert(x > 0 && x < 1 && y > 0 && y < 1, id + ": attachment outside its tile");
        return surface.pixel(i, x, y);
    }));

    // A planted pad moves backwards relative to the body. Its speed at
    // ground contact gives the ground distance covered in one run cycle.
    const pads = collectPetFootPads(scene);
    const steps = [];
    const track = pads.map(() => []);
    for (let frame = 0; frame < 8; frame++) {
        pose(["gallop", frame / 8]);
        pads.forEach((pad, i) => track[i].push(petFootPoint(pad, new Vector3())));
    }
    const axis = new Vector3(-Math.sin(heading), 0, Math.cos(heading));
    const floor = Math.min(...track.flat().map(p => p.y));
    for (const samples of track) samples.forEach((p, i) => {
        const q = samples[(i + 1) % 8];
        if (Math.max(p.y, q.y) > floor + span * .042) return;
        const length = (p.dot(axis) - q.dot(axis)) * 8 / span;
        if (length > .08) steps.push(length);
    });
    steps.sort((a, b) => a - b);
    const stride = steps[Math.floor(steps.length / 2)] ?? 0;
    mixer.stopAllAction();
    mixer.uncacheRoot(scene);
    return [Math.round(1000 * stride), ...uv, ...surface.floor];
}

const rows = [];
for (const [path, { id, yaw, low }] of deliveries()) {
    if (low) continue;
    const measurements = await measure(path, id, yaw);
    rows.push("    " + JSON.stringify(id) + ": " + JSON.stringify(measurements) + ",");
    if (rows.length % 20 === 0) console.log("Measured", rows.length);
}
const file = new URL("../../src/generated/pet-field-strikes.ts", import.meta.url);
const output = [
    "// Generated by scripts/painted-companions/field-strikes.mjs",
    "// Run distance in thousandths of a tile, then eight UVs per surface, south first.",
    "// Torso, mouth, arm, wing, tail, horn, shell, then eight visible floor edges in thousandths.",
    "export const PET_FIELD_STRIKES: Readonly<Record<string, readonly number[]>> = {",
    ...rows.sort(), "};", "",
].join("\n");
if (process.argv.includes("--write")) await writeFile(file, output);
else assert.equal((await readFile(file, "utf8")).replaceAll("\r\n", "\n"), output);
console.log("Verified", rows.length, "companions across eight field directions.");
