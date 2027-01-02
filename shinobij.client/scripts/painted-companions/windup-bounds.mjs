// Run node --import tsx scripts/painted-companions/windup-bounds.mjs --write
// after publishing the rigs. Measure once at export so battle cameras do
// not reskin thousands of vertices every frame or chase the flapping tips.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { AnimationMixer, LoopOnce, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "meshoptimizer";
import { hasPetForepawCast, petCastSkin } from "../../src/lib/pet-cast-sockets.ts";
import { createPetCombatRigMotion } from "../../src/lib/pet-combat-rig-motion.ts";
import { companionAnimations } from "../../src/lib/companion-animation.ts";
import { measuredContact } from "./measured-contact.mjs";
import { createPetAttackMotion } from "../../src/lib/pet-attack-motion.ts";
import { petDuelModelCalibration } from "../../src/lib/pet-duel-model-presentation.ts";
import { petPresentationTransform, stablePetModelPresentationBounds } from "../../src/lib/pet-model-bounds.ts";
import { showdownRarityScale } from "../../src/lib/pet-showdown-choreography.ts";
import { runtimePetModels } from "../lib/pet-runtime-audit.mjs";
import { loadCompanion } from "./delivery.mjs";
import { deliveries } from "./manifest.mjs";

// Skeleton measurements have no dependence on the image decoder.
globalThis.self ??= globalThis;
globalThis.createImageBitmap ??= async () => ({ width: 1, height: 1, close() {} });
await MeshoptDecoder.ready;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

async function measure(path, { pet, model }) {
    const bytes = await loadCompanion(path);
    const { scene, animations } = await loader.parseAsync(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "",
    );
    const idle = companionAnimations(animations).find(clip => clip.name === "idle");
    const bounds = stablePetModelPresentationBounds(scene, idle);
    const flying = !!scene.getObjectByName("bat_wing_upperL");
    const { offset, fitSize } = petPresentationTransform(bounds, model.fit, flying);
    const { modelScale, groundOffset } = petDuelModelCalibration(model);
    assert(fitSize > .001 && Number.isFinite(fitSize), pet.id + ": no measurable battle surface");
    const scale = model.targetHeight * modelScale * showdownRarityScale(pet.rarity) / fitSize;
    const pose = createPetAttackMotion(scene, idle, model.visualId, model.profile);
    const meshes = [];
    scene.traverse(child => { if (child.isSkinnedMesh) meshes.push(child); });
    assert(pose && meshes.length, pet.id);
    const mixer = new AnimationMixer(scene);
    const origin = new Vector3(...offset);
    const floor = measuredContact(scene, origin);
    const v = new Vector3();
    let height = 0, radiusSq = 0;
    // The cut to the lane follows the release at .34. Melee attacks leave
    // this shot sooner. Include the lip opening and the rising primaries.
    const takesAtLaunch = ["attack", "swipe", "slam", "roar", "blast", "cast"];
    if (hasPetForepawCast(model.visualId)) takesAtLaunch.push("clawCast");
    for (const shot of takesAtLaunch) {
        const name = shot === "clawCast" ? "swipe" : shot;
        const source = animations.find(clip => clip.name === name);
        assert(source, pet.id + " " + name);
        const ranged = ["roar", "blast", "cast", "clawCast"].includes(shot);
        const take = pose(source, ranged, !ranged);
        const action = mixer.clipAction(take).setLoop(LoopOnce, 1).play();
        action.paused = true;
        for (const phase of ranged ? [0, .18, .27, .34, .39] : [0, .18, .27]) {
            action.time = phase * take.duration;
            mixer.update(0);
            floor.apply(true);
            for (const mesh of meshes) {
                mesh.skeleton.update();
                for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
                    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).add(origin);
                    height = Math.max(height, v.y);
                    radiusSq = Math.max(radiusSq, v.x * v.x + v.z * v.z);
                }
            }
            floor.restore();
        }
        action.stop();
    }
    // The length of a muzzle is independent of standing height. Sample the
    // forward surface along the attack lane, including off-centre snake
    // heads. A sweeping tail or wingtip should never stop a charge early.
    const up = new Vector3(0, 1, 0), across = new Vector3(1, 0, 0);
    const rig = createPetCombatRigMotion([scene], true, model.visualId);
    // Project the rear outline at 30-degree intervals. A long tail,
    // a high shell and a fanned wing need different space as the view
    // turns side-on. Include the ground stance for the defending end.
    const outline = [0, 0, 0, 0];
    let crest = height * scale + groundOffset;
    let reachSquared = radiusSq * scale * scale;
    // The top of a dive and the reach of a landing wing occur at
    // different times. Keep the planted silhouette for the low lens.
    let planted = crest;
    // Distance on the floor needed to contain a resting pet at any heading.
    // The command lens slopes down, so a raised wing or tail needs less
    // room below the mark than a low hind foot at the same distance.
    let footprint = 0;
    const cosine = Math.sqrt(3) / 2;
    function forward(name, limb = false, phase = .54, distance = 2.6) {
        const source = animations.find(a => a.name === name);
        const take = name === "idle" ? idle : pose(source, false, { time: phase, distance: distance / scale });
        const action = mixer.clipAction(take).setLoop(LoopOnce, 1).play();
        action.paused = true;
        action.time = phase * take.duration;
        mixer.update(0);
        const talons = limb && rig.hasTalons;
        if (limb) {
            rig.apply({
                motion: "strike", contact: true, phase: .54, timeline: 0, delta: 0,
                fistReach: Number(rig.hasFist), talonReach: Number(talons), talonDive: talons,
                galloping: false, locomotion: false, wingPhase: null, breath: 0, lookYaw: 0,
            }, take);
        }
        floor.apply(name !== "idle");
        let front = 0;
        const grounded = name === "idle_hitreact1";
        for (const mesh of meshes) {
            const count = mesh.geometry.attributes.position.count;
            const skin = petCastSkin(model.visualId, count);
            const pigment = mesh.geometry.getAttribute("_affinity");
            if (skin) assert(pigment, pet.id + ": missing painted surface codes");
            mesh.skeleton.update();
            for (let i = 0; i < count; i++) {
                mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).add(origin)
                    .applyAxisAngle(up, model.yawOffset).multiplyScalar(scale);
                if (talons) v.applyAxisAngle(across, -.56);
                const side = Math.abs(v.x), rear = -v.z;
                outline[0] = Math.max(outline[0], rear);
                outline[1] = Math.max(outline[1], cosine * rear + .5 * side);
                outline[2] = Math.max(outline[2], .5 * rear + cosine * side);
                outline[3] = Math.max(outline[3], side);
                crest = Math.max(crest, v.y + groundOffset);
                if (grounded) planted = Math.max(planted, v.y + groundOffset);
                reachSquared = Math.max(reachSquared, side * side + rear * rear);
                if (name === "idle") footprint = Math.max(footprint, Math.hypot(side, rear) - .5 * (v.y + groundOffset));
                // Keep the complete silhouette in the camera. The six
                // cutout flare tiles (codes 19–24) extend beyond the blade,
                // horn or claw and have transparent corners on screen.
                if (skin && Math.round(255 * pigment.getW(i)) < 19
                    && ((side < .35 && v.y > .35) || i === skin[1] || (limb && i === skin[2]))) {
                    front = Math.max(front, v.z);
                }
            }
        }
        assert(Number.isFinite(front) && front > 0, pet.id + " " + name);
        floor.restore();
        rig.restore();
        action.stop();
        return front;
    }
    const rest = forward("idle", false, 0);
    // Keep the reach tied to the ready pose. The defender's tail and
    // crest can sweep a wider arc while it waits to receive the hit.
    for (let i = 1; i < 8; i++) forward("idle", false, i / 8);
    // Pouncing, biting and sweeping place the same muzzle at different
    // distances. Keep each take and the optional extended fist/talon pose.
    const takes = ["attack", "bite", "swipe", "slam"];
    const body = takes.map(name => forward(name));
    const extended = rig.hasTalons || rig.hasFist ? takes.map(name => forward(name, true)) : [];
    const strike = Math.max(...body), limb = extended.length ? Math.max(...extended) : strike;
    planted = Math.max(planted, crest);
    // The same phase can be near the top of a short pounce or between
    // bounds on a long diagonal. Include both peaks and the backward jump.
    for (const phase of [.34, .38, .44, .5, .86]) forward("attack", false, phase, 2.6);
    for (const phase of [.4, .44, .48, .81, .86, .91]) forward("attack", false, phase, 7.6);
    for (const phase of [.13, .24]) forward("idle_hitreact1", false, phase);
    outline.push(crest, Math.sqrt(reachSquared));
    assert(outline.every(distance => Number.isFinite(distance) && distance > 0), pet.id);
    mixer.uncacheRoot(scene);
    for (const mesh of meshes) {
        mesh.skeleton.dispose();
        mesh.geometry.dispose();
    }
    return {
        bounds: [height * scale + groundOffset, Math.sqrt(radiusSq) * scale, ...outline, planted, footprint],
        contact: [rest, strike, limb, ...body, ...extended],
    };
}

const entries = new Map(runtimePetModels.map(row => [row.pet.id, row]));
const extent = new Map();
// Only the close rig appears in Showdown, including on phones. A larger
// Warfront distance mesh must not make it stop short of its opponent.
const contact = new Map();
for (const [path, { id, low }] of deliveries()) {
    const { bounds: frame, contact: depths } = await measure(path, entries.get(id));
    if (!low) contact.set(id, depths);
    const [height, radius] = frame;
    assert(Number.isFinite(height + radius) && height > 0 && radius > 0, id);
    const frames = extent.get(id) ?? [];
    frames.push(frame);
    extent.set(id, frames);
}
assert.equal(extent.size, entries.size);
assert.equal(contact.size, entries.size);
function rows(columns) {
    return Array.from(extent, ([id, frames]) => {
        assert.equal(frames.length, 2, id);
        const values = columns.map(i => Math.ceil(100 * Math.max(...frames.map(frame => frame[i]))) / 100);
        return "    " + JSON.stringify(id) + ": [" + values.join(", ") + "],";
    });
}
const output = [
    "// Generated by scripts/painted-companions/windup-bounds.mjs. Arena units across both rigs.",
    "export const PET_WINDUP_BOUNDS: Readonly<Record<string, readonly [height: number, radius: number]>> = {",
    ...rows([0, 1]),
    "};",
    "",
    "// Standing and maximum reach, then per-take depths with optional talon or fist extension.",
    "type Reach = readonly [rest: number, strike: number, limb: number, attack: number, bite: number, swipe: number, slam: number,",
    "    extendedAttack?: number, extendedBite?: number, extendedSwipe?: number, extendedSlam?: number];",
    "export const PET_CONTACT_DEPTH: Readonly<Record<string, Reach>> = {",
    ...Array.from(contact, ([id, depths]) => {
        const values = depths.map(value => Math.round(value * 100) / 100);
        return "    " + JSON.stringify(id) + ": [" + values.join(", ") + "],";
    }),
    "};",
    "",
    "export const PET_RUSH_OUTLINE: Readonly<Record<string, readonly [rear: number, rear30: number, rear60: number, side: number, crest: number, radius: number, footprint: number]>> = {",
    ...rows([2, 3, 4, 5, 6, 7, 9]),
    "};",
    "",
    "// Additional height above the planted silhouette during a leap.",
    "export const PET_RUSH_LIFT: Readonly<Partial<Record<string, number>>> = {",
    ...Array.from(extent, ([id, frames]) => {
        const lift = Math.floor(100 * (Math.max(...frames.map(f => f[6])) - Math.max(...frames.map(f => f[8]))));
        return lift > 8 ? "    " + JSON.stringify(id) + ": " + lift / 100 + "," : "";
    }).filter(Boolean),
    "};",
    "",
].join("\n");
const file = new URL("../../src/generated/pet-windup-bounds.ts", import.meta.url);
if (process.argv.includes("--write")) await writeFile(file, output);
else assert.equal((await readFile(file, "utf8")).replaceAll("\r\n", "\n"), output, "Stale attack camera measurements");
console.log("Checked", extent.size, "attack envelopes and contact distances.");
