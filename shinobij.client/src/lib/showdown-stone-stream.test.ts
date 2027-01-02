import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { stoneFragment, updateStoneStream } from './showdown-technique-geometry';

function stream() {
    return new THREE.InstancedMesh(stoneFragment(), new THREE.MeshBasicMaterial(), 12);
}

test('stone fragments stay between the casting surface and the advancing tip', () => {
    const chips = stream(), pose = new THREE.Object3D(), transform = new THREE.Matrix4();
    const position = new THREE.Vector3();
    for (const count of [5, 8, 12]) {
        chips.count = count;
        for (let frame = 0; frame <= 60; frame++) {
            const length = frame * .18;
            updateStoneStream(chips, pose, length, .86, frame / 120);
            for (let i = 0; i < count; i++) {
                chips.getMatrixAt(i, transform);
                const vertices = chips.geometry.attributes.position;
                for (let v = 0; v < vertices.count; v++) {
                    position.fromBufferAttribute(vertices, v).applyMatrix4(transform);
                    assert.ok(position.z >= 0 && position.z <= length);
                    assert.ok(Math.hypot(position.x, position.y) <= .94);
                }
            }
        }
    }
});

test('the visible chips wrap around the stream at every quality level', () => {
    const chips = stream(), pose = new THREE.Object3D(), matrix = new THREE.Matrix4();
    for (const count of [5, 8, 11, 12]) {
        chips.count = count;
        for (let frame = 1; frame <= 60; frame++) {
            updateStoneStream(chips, pose, frame / 6, .86, frame / 120);
            const x: number[] = [], y: number[] = [];
            for (let i = 0; i < count; i++) {
                chips.getMatrixAt(i, matrix);
                x.push(matrix.elements[12]);
                y.push(matrix.elements[13]);
            }
            assert.ok(Math.min(...x) < 0 && Math.max(...x) > 0, 'left and right');
            assert.ok(Math.min(...y) < 0 && Math.max(...y) > 0, 'above and below');
        }
    }
});

test('shortened volleys overwrite the last pose and reduced motion stays still', () => {
    const chips = stream(), pose = new THREE.Object3D();
    chips.count = 5;
    const visible = () => Array.from(chips.instanceMatrix.array.slice(0, chips.count * 16));
    updateStoneStream(chips, pose, 4, .86, .35);
    const still = visible();
    chips.count = 12;
    updateStoneStream(chips, pose, 7, .86, .4);
    chips.count = 5;
    updateStoneStream(chips, pose, 4, .86, .4);
    assert.notDeepEqual(visible(), still);
    updateStoneStream(chips, pose, 4, .86, .35);
    assert.deepEqual(visible(), still);
});
