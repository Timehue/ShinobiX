import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import { petModelPresentationBounds, petPresentationTransform, stablePetModelPresentationBounds } from "./pet-model-bounds";

function pointMesh(points: readonly [number, number, number][]): THREE.Mesh {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(points.flat(), 3));
    return new THREE.Mesh(geometry);
}

test("a rig from a different loader still measures its skinned surface", () => {
    const root = new THREE.Group();
    const geometry = pointMesh([[-1, 0, -1], [1, 2, 1]]).geometry;
    // Model the exporter boundary without sharing the local Mesh prototype.
    const foreign = Object.assign(new THREE.Object3D(), {
        geometry, isMesh: true, isSkinnedMesh: true,
        getVertexPosition(i: number, point: THREE.Vector3) {
            return point.fromBufferAttribute(geometry.getAttribute("position"), i).multiplyScalar(1.5);
        },
    });
    root.add(foreign);
    assert.equal(foreign instanceof THREE.Mesh, false);
    assert.equal(petModelPresentationBounds(root).fit.max.y, 2);
    assert.equal(stablePetModelPresentationBounds(root).fit.max.y, 3);
});

test("presentation bounds ignore sparse proxy geometry when fitting a creature", () => {
    const root = new THREE.Group();
    const body: [number, number, number][] = [];
    for (let layer = 0; layer < 20; layer += 1) {
        for (let row = 0; row < 10; row += 1) {
            for (let column = 0; column < 10; column += 1) {
                body.push([
                    -1 + column * (2 / 9),
                    layer * (2 / 19),
                    -0.5 + row * (1 / 9),
                ]);
            }
        }
    }
    root.add(pointMesh(body));
    root.add(pointMesh([
        [-40, -40, -40],
        [40, -40, -40],
        [-40, 40, -40],
        [40, 40, -40],
        [-40, -40, 40],
        [40, -40, 40],
        [-40, 40, 40],
        [40, 40, 40],
    ]));

    const bounds = petModelPresentationBounds(root);
    assert.equal(bounds.raw.min.x, -40);
    assert.equal(bounds.raw.max.y, 40);
    assert.ok(bounds.fit.getSize(new THREE.Vector3()).x < 2.1);
    assert.ok(bounds.fit.getSize(new THREE.Vector3()).y < 2.1);
    assert.ok(bounds.groundY > -1);
});

test("presentation grounding keeps a meaningful low contact patch", () => {
    const root = new THREE.Group();
    const body: [number, number, number][] = [];
    for (let index = 0; index < 1_000; index += 1) {
        body.push([(index % 20) / 10 - 1, (index % 50) / 25, (index % 10) / 10 - 0.5]);
    }
    const feet: [number, number, number][] = Array.from({ length: 20 }, (_, index) => [
        index < 10 ? -0.55 : 0.55,
        -0.12,
        (index % 10) / 20 - 0.25,
    ]);
    root.add(pointMesh([...body, ...feet, [0, -25, 0]]));

    const bounds = petModelPresentationBounds(root);
    assert.ok(bounds.groundY <= -0.11);
    assert.ok(bounds.groundY > -1);
});

test("small meshes retain exact bounds instead of overfitting percentiles", () => {
    const root = new THREE.Group();
    root.add(pointMesh([[-2, -1, -3], [4, 5, 6]]));
    const bounds = petModelPresentationBounds(root);
    assert.deepEqual(bounds.fit.min.toArray(), [-2, -1, -3]);
    assert.deepEqual(bounds.fit.max.toArray(), [4, 5, 6]);
    assert.equal(bounds.groundY, -1);
});

test("stable bounds preserve ordinary unskinned meshes", () => {
    const root = new THREE.Group();
    root.add(pointMesh(Array.from({ length: 200 }, (_, index) => [
        (index % 10) / 5 - 1,
        (index % 20) / 10,
        (index % 8) / 8 - 0.5,
    ])));
    const direct = petModelPresentationBounds(root);
    const stable = stablePetModelPresentationBounds(root);
    assert.deepEqual(stable.fit.min.toArray(), direct.fit.min.toArray());
    assert.deepEqual(stable.fit.max.toArray(), direct.fit.max.toArray());
});

test("cloned rotated rigs are grounded from the rendered skin, not a stale bind inverse", () => {
    const source = new THREE.Group();
    const geometry = pointMesh(Array.from({ length: 200 }, (_, index) => [
        (index % 10) / 5 - 1,
        (index % 20) / 10,
        (index % 8) / 8 - 0.5,
    ])).geometry;
    const count = geometry.getAttribute("position").count;
    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(
        Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4,
    ));
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
    mesh.rotation.x = Math.PI / 2;
    const bone = new THREE.Bone();
    source.add(mesh, bone);
    source.updateMatrixWorld(true);
    // GLTFLoader binds to identity; the attached mesh refreshes its inverse
    // during rendering. SkeletonUtils.bind resets that inverse on the clone.
    mesh.bind(new THREE.Skeleton([bone]), new THREE.Matrix4());
    source.updateMatrixWorld(true);
    const expected = stablePetModelPresentationBounds(source);
    const cloned = cloneSkeleton(source);
    const actual = stablePetModelPresentationBounds(cloned);

    assert.ok(Math.abs(actual.groundY - expected.groundY) < 1e-6);
    assert.ok(actual.fit.min.distanceTo(expected.fit.min) < 1e-6);
    assert.ok(actual.fit.max.distanceTo(expected.fit.max) < 1e-6);
    assert.ok(Math.abs(actual.groundY) < 1e-6, "the soles stay at zero after cloning");
});

function narrowSupport(flipper = false) {
    const root = new THREE.Group();
    const hips = new THREE.Bone();
    hips.name = "pelvis";
    hips.position.y = .7;
    const ankle = new THREE.Bone();
    ankle.name = "hind_pawL";
    ankle.position.y = flipper ? 1 : .15;
    // Only one vertex of the hoof touches the floor. The much lower
    // elemental wisp must not prop up the body.
    const body: [number, number, number][] = Array.from({ length: 600 }, (_, i) =>
        [(i % 20) / 30, .26 + (i % 35) / 40, (i % 14) / 12]);
    const points: [number, number, number][] = [[0, 0, .24], [.04, .19, .19], [0, -1, .4], ...body];
    const geometry = pointMesh(points).geometry;
    const indices = points.flatMap((_, i) => [i < 3 ? 1 : 0, 0, 0, 0]);
    const weights = points.flatMap(() => [1, 0, 0, 0]);
    const paint = new Uint8Array(points.length * 4);
    paint[11] = 19;
    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(indices, 4));
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
    geometry.setAttribute("_affinity", new THREE.Uint8BufferAttribute(paint, 4, true));
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
    root.add(mesh, hips, ankle);
    root.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton([hips, ankle]));
    const idle = new THREE.AnimationClip("idle", 1, [
        new THREE.VectorKeyframeTrack("hind_pawL.position", [0, .25, 1], [0, .18, 0, 0, .32, 0, 0, .18, 0]),
    ]);
    return { root, ankle, idle };
}

test("a painted hoof sets the floor from its ready stance without changing the framing or rig", () => {
    const { root, ankle, idle } = narrowSupport();
    const bind = stablePetModelPresentationBounds(root);
    assert.ok(bind.groundY > .2);
    const measured = stablePetModelPresentationBounds(root, idle);
    assert.ok(Math.abs(measured.groundY - .03) < 1e-6);
    assert.deepEqual(measured.fit, bind.fit);
    assert.deepEqual(measured.raw, bind.raw);
    assert.equal(ankle.position.y, .15);
    assert.deepEqual(stablePetModelPresentationBounds(root, idle), measured);
});

test("rear flippers above the pelvis leave the resting belly in charge of floor contact", () => {
    const { root, idle } = narrowSupport(true);
    assert.deepEqual(stablePetModelPresentationBounds(root, idle), { ...stablePetModelPresentationBounds(root), groundY: 0 });
});

test("only free swimmers and active flyers reserve clearance for their downstroke", () => {
    const { root, ankle, idle } = narrowSupport();
    ankle.name = "fluke";
    idle.tracks[0].name = "fluke.position";
    const swimmer = stablePetModelPresentationBounds(root, idle);
    assert.equal(swimmer.swimming, true);
    const bat = petPresentationTransform(stablePetModelPresentationBounds(root), "height", true);
    const fish = petPresentationTransform(swimmer, "longest", false);
    for (const rig of [bat, fish]) assert.equal(rig.offset[1], .08 * rig.fitSize);
    const normal = stablePetModelPresentationBounds(root);
    assert.equal(petPresentationTransform(normal, "height", false).offset[1], -normal.groundY);
});

test("a curled body is centred on its resting coil without changing the next pose", () => {
    const root = new THREE.Group();
    const trunk = pointMesh([[-.2, 0, .8], [.2, 1.5, 1.2]]);
    const tail = pointMesh([[-.2, 0, -.2], [.2, .2, .2]]);
    tail.name = "tailTip";
    tail.position.z = -3;
    root.add(trunk, tail);
    const idle = new THREE.AnimationClip("idle", 1, [
        new THREE.VectorKeyframeTrack("tailTip.position", [0, .25, 1], [0, 0, -3, -1, 0, 0, 0, 0, -3]),
    ]);
    const before = stablePetModelPresentationBounds(root);
    const coil = stablePetModelPresentationBounds(root, idle);
    assert.ok(coil.fit.getSize(new THREE.Vector3()).z < 1.5);
    assert.ok(coil.fit.getCenter(new THREE.Vector3()).distanceTo(new THREE.Vector3(-.5, .75, .5)) < 1e-5);
    assert.equal(coil.groundY, 0);
    assert.deepEqual(tail.position.toArray(), [0, 0, -3]);
    assert.deepEqual(stablePetModelPresentationBounds(root), before);
});
