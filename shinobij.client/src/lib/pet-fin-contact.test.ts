import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { createFinContact, finSupports } from "./pet-fin-contact";

function swimmer(kind: "seal" | "curl" | "runner") {
    const scene = new THREE.Group();
    const root = new THREE.Bone();
    root.name = "root";
    const hip = new THREE.Bone(), rear = new THREE.Bone();
    hip.name = "pelvis";
    hip.position.y = .2;
    rear.name = "hind_pawL";
    rear.position.y = kind === "seal" ? .35 : .06;
    const arm = new THREE.Bone(), tip = new THREE.Bone();
    arm.name = kind === "curl" ? "curl_0_0L" : "front_upperL";
    arm.position.set(.12, .28, .16);
    tip.name = kind === "curl" ? "curl_0_1L" : "front_pawL";
    tip.position.set(.28, -.12, 0);
    arm.add(tip);
    root.add(arm, hip, rear);
    const geometry = new THREE.BufferGeometry();
    // The trailing elemental ribbon dips well below the tangible edge.
    const points = [[0, 0, 0], [.54, .04, .16], [.68, 0, .14], [.68, 0, .23], [.72, -.8, .33]];
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(points.flat(), 3));
    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(
        [0, 1, 2, 2, 2].flatMap(bone => [bone, 0, 0, 0]), 4));
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(
        points.flatMap(() => [1, 0, 0, 0]), 4));
    const paint = new Uint8Array(points.length * 4);
    paint[paint.length - 1] = 19;
    geometry.setAttribute("_affinity", new THREE.Uint8BufferAttribute(paint, 4, true));
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
    scene.add(root, mesh);
    scene.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton([root, arm, tip, hip, rear]));
    const ink = clone(scene);
    const pivot = new THREE.Group();
    pivot.position.set(-4, 3, 2);
    pivot.rotation.set(.1, 1.42, .08);
    pivot.scale.setScalar(2.4);
    pivot.add(scene, ink);
    const floor = (i: number) => {
        pivot.updateMatrixWorld(true);
        return mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld)
            .applyMatrix4(scene.matrixWorld.clone().invert()).y;
    };
    return { scene, ink, pivot, mesh, root, arm, tip, floor };
}

test("a curl clears the floor through its upper joint and keeps the tip's follow-through", () => {
    const { scene, ink, arm, tip, floor, root } = swimmer("curl");
    const contact = createFinContact(scene, ink);
    assert.ok(contact);
    arm.rotation.z = -.27;
    tip.rotation.z = .035;
    const start = arm.quaternion.clone(), bend = tip.quaternion.clone();
    assert.ok(floor(2) < -.1);
    contact.apply();
    assert.ok(floor(2) > 0 && floor(2) < .005);
    assert.ok(floor(3) > 0);
    assert.ok(floor(4) < -.7);
    assert.equal(root.position.y, 0);
    assert.deepEqual(tip.quaternion.toArray(), bend.toArray());
    assert.deepEqual(ink.getObjectByName(arm.name)?.quaternion.toArray(), arm.quaternion.toArray());
    const planted = arm.quaternion.clone();
    contact.apply();
    assert.ok(arm.quaternion.angleTo(planted) < 1e-6);
    contact.restore();
    contact.restore();
    assert.deepEqual(arm.quaternion.toArray(), start.toArray());
    assert.deepEqual(ink.getObjectByName(arm.name)?.quaternion.toArray(), start.toArray());
});

test("a seal braces on its belly and foreflipper without pulling a raised limb down", () => {
    const { scene, ink, root, arm, floor } = swimmer("seal");
    const contact = createFinContact(scene, ink);
    assert.ok(contact);
    root.position.y = -.075;
    arm.rotation.z = -.21;
    contact.apply();
    assert.ok(floor(0) >= 0 && floor(0) < .001);
    assert.ok(floor(2) >= 0 && floor(2) < .005);
    assert.equal(ink.getObjectByName("root")?.position.y, root.position.y);
    contact.restore();
    assert.equal(root.position.y, -.075);
    arm.rotation.z = .48;
    const wave = arm.quaternion.clone();
    contact.apply();
    assert.deepEqual(wave.toArray(), arm.quaternion.toArray());
    assert.ok(floor(2) > .2);
});

test("clones share only the contact indices, and a hidden or footed actor keeps its pose", () => {
    const { scene, ink, pivot, mesh, arm } = swimmer("seal");
    const other = ink.getObjectByProperty("isSkinnedMesh", true) as THREE.SkinnedMesh;
    const patches = finSupports(mesh);
    assert.equal(finSupports(other), patches);
    assert.deepEqual(patches.get("front_upperL")?.slice().sort(), [1, 2, 3]);
    const contact = createFinContact(scene, null);
    assert.ok(contact);
    arm.rotation.z = -.35;
    const pose = arm.quaternion.clone();
    pivot.scale.setScalar(0);
    contact.apply();
    assert.deepEqual(arm.quaternion.toArray(), pose.toArray());
    pivot.scale.setScalar(1);
    contact.apply();
    assert.ok(arm.quaternion.angleTo(pose) > .1);
    assert.equal(ink.getObjectByName(arm.name)?.quaternion.angleTo(new THREE.Quaternion()), 0);
    assert.equal(createFinContact(swimmer("runner").scene, null), undefined);
    assert.equal(createFinContact(new THREE.Group(), null), undefined);
});
