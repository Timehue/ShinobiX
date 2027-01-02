import assert from "node:assert/strict";
import test from "node:test";
import { Matrix4, Vector3 } from "three";
import { createSignatureCrystals } from "./showdown-signature-crystals";

const marks = [[-2.56, 0, 5.12], [2.56, 0, 3.08], [0, 0, -4.1]];
const eye = new Vector3(11, 7, 9);

test("the upheaval opens around each landed hit and leaves its front clear at every quality", () => {
    const instance = new Matrix4();
    for (const layers of [1, 2, 3]) {
        const { mesh, erupt } = createSignatureCrystals(layers);
        assert.equal(mesh.visible, false);
        const matrix = mesh.instanceMatrix;
        for (let n = 1; n <= 3; n++) {
            const hits = marks.slice(0, n);
            erupt(n, .45, false, hits, eye);
            assert.equal(mesh.visible, true);
            const perHit = 2 * (layers + 1);
            assert.equal(mesh.count, n * perHit);
            assert.ok(mesh.count <= matrix.count);
            for (let k = 0; k < mesh.count; k++) {
                const [x, , z] = hits[Math.floor(k / perHit)];
                mesh.getMatrixAt(k, instance);
                assert.ok(instance.elements.every(Number.isFinite));
                const p = new Vector3().setFromMatrixPosition(instance);
                assert.ok(p.y < 0, "base is set into the stone");
                const offset = new Vector3(p.x - x, 0, p.z - z);
                assert.ok(offset.length() > 1 && offset.length() < 1.8);
                assert.ok(offset.normalize().dot(new Vector3(eye.x - x, 0, eye.z - z).normalize()) < .3);
            }
            assert.equal(mesh.instanceMatrix, matrix);
        }
        for (const age of [-.2, 0, 1, 1.2]) {
            erupt(4, age, true, marks, eye);
            assert.equal(mesh.visible, false);
        }
        erupt(5, .5, false, [], eye);
        assert.equal(mesh.visible, false);
    }
});

test("a camera cut cannot drag planted spires and the next freeze reuses the pool", () => {
    const { mesh, erupt } = createSignatureCrystals(2);
    const reverse = new Vector3(-12, 8, -11);
    const height = () => {
        const m = new Matrix4();
        mesh.getMatrixAt(0, m);
        return new Vector3().setFromMatrixScale(m).y;
    };
    erupt(8, .32, false, marks, eye);
    const planted = mesh.instanceMatrix.array.slice();
    const rock = height();
    assert.ok(rock > 3);
    assert.equal(mesh.material.uniforms.ice.value, 0);
    erupt(8, .5, false, marks, reverse);
    assert.deepEqual(mesh.instanceMatrix.array, planted);
    erupt(8, .96, false, marks, reverse);
    assert.ok(height() < rock / 8);
    erupt(9, .025, true, marks, reverse);
    assert.ok(height() < rock / 8);
    erupt(9, .5, true, marks, reverse);
    assert.equal(mesh.material.uniforms.ice.value, 1);
    assert.notDeepEqual(mesh.instanceMatrix.array, planted);
    // The instance matrix stores the rotated basis as Float32 components.
    assert.ok(Math.abs(height() - rock) < 1e-6);
    assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
    assert.ok(mesh.geometry.attributes.normal.array.every(Number.isFinite));
});
