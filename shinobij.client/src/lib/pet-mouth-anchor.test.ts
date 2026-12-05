import assert from "node:assert/strict";
import test from "node:test";
import { BackSide, Bone, BufferGeometry, Float32BufferAttribute, Group, MeshBasicMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute } from "three";
import { calibratePetMouth, createPetMouthTracker, petCastModelName } from "./pet-mouth-anchor";
import { showdownProjectileSample } from "./showdown-contact-vfx";

test("a cast follows the animated lip of its own rig, including a late model load", () => {
    const scene = new Group(), model = new Group();
    model.name = petCastModelName("suzaku");
    model.position.set(2, 0, 1);
    scene.add(model);
    const sample = createPetMouthTracker();
    assert.equal(sample(scene, "suzaku", 1, 0, 1), undefined);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute([0, 0, 4, 0, 2, -1, 0, 2, 1], 3));
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute([0,0,0,0, 1,0,0,0, 1,0,0,0], 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute([1,0,0,0, 1,0,0,0, 1,0,0,0], 4));
    const mesh = new SkinnedMesh(geometry);
    const body = new Bone(), head = new Bone();
    head.name = "Head";
    body.add(head);
    mesh.add(body);
    mesh.bind(new Skeleton([body, head]));
    model.add(mesh);
    assert.deepEqual(sample(scene, "suzaku", 1, 0, 1)?.toArray(), [2, 2, 2]);
    head.position.y += .75;
    scene.updateMatrixWorld(true);
    assert.deepEqual(sample(scene, "suzaku", 1, 0, 1)?.toArray(), [2, 2.75, 2]);
    const path = { fromX: 2, fromY: 2.75, fromZ: 2, toX: 8, toZ: 0 };
    assert.equal(showdownProjectileSample(path, 0, .35).y, 2.75);
    assert.equal(showdownProjectileSample(path, 1, .35).y, 1.2);
    assert.equal(sample(scene, "other", 2, 0, 1), undefined);
});

function rig(material?: MeshBasicMaterial) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute([0, 0, 4, 0, 2, -1, 0, 2, 1], 3));
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute([0,0,0,0, 1,0,0,0, 1,0,0,0], 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute([1,0,0,0, 1,0,0,0, 1,0,0,0], 4));
    const mesh = material ? new SkinnedMesh(geometry, material) : new SkinnedMesh(geometry);
    const body = new Bone(), head = new Bone();
    head.name = "Head";
    body.add(head);
    mesh.add(body);
    mesh.bind(new Skeleton([body, head]));
    const surface = new Group();
    surface.add(mesh);
    return surface;
}

test("calibration from outside the renderer measures the model in its own axes and skips the ink hull", () => {
    // The pet renderer's mount: cast group > root > body > scale > surface.
    const scene = new Group(), cast = new Group(), root = new Group(), body = new Group();
    const hullScale = new Group(), scale = new Group(), hull = rig(new MeshBasicMaterial({ side: BackSide })), surface = rig();
    cast.name = petCastModelName("kirin");
    cast.position.set(2, 0, 1);
    // The fighter already faces the other way and is squashed mid-motion.
    root.rotation.y = Math.PI;
    body.scale.set(1, 1, .2);
    scale.scale.setScalar(2);
    hullScale.add(hull); scale.add(surface); body.add(hullScale, scale); root.add(body); cast.add(root); scene.add(cast);
    calibratePetMouth(cast, 0, "kirin");
    // Forward is the model's own +z, so the lip is the local (0, 2, 1) vertex of
    // the painted surface: scaled by 2, squashed, turned around, then offset.
    const lip = createPetMouthTracker()(scene, "kirin", 1, 0, 1)!;
    assert.deepEqual(lip.toArray().map(value => Math.round(value * 1e6) / 1e6), [2, 4, .6]);
    // Still mounted: a second call must not move the anchor to a new vertex.
    root.rotation.y = 0;
    calibratePetMouth(cast, Math.PI, "kirin");
    scene.updateMatrixWorld(true);
    assert.deepEqual(createPetMouthTracker()(scene, "kirin", 2, 0, 1)!.toArray().map(value => Math.round(value * 1e6) / 1e6), [2, 4, 1.4]);
    // A reloaded rig is calibrated afresh.
    scale.remove(surface);
    const next = rig();
    scale.add(next);
    calibratePetMouth(cast, Math.PI, "kirin");
    assert.deepEqual(createPetMouthTracker()(scene, "kirin", 3, 0, 1)!.toArray().map(value => Math.round(value * 1e6) / 1e6), [2, 4, .6]);
});
