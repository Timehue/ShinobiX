import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createCoilBrace, createCoilGroundProbe, petModelGroundY } from './pet-model-ground-contact';

test('collapse ground contact follows visible torso rotation and parent scale', () => {
    const parent = new THREE.Group(), surface = new THREE.Group(); parent.add(surface);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1)); surface.add(mesh);
    mesh.position.y = .3; mesh.rotation.z = Math.PI / 2; parent.position.y = 2; parent.scale.setScalar(2);
    assert.ok(Math.abs(petModelGroundY(surface)! - 1.6) < 1e-6);
    parent.position.y += .4;
    assert.ok(Math.abs(petModelGroundY(surface)! - 2) < 1e-6);
});
test('empty fallback surfaces do not invent a floor offset', () => {
    assert.equal(petModelGroundY(new THREE.Group()), null);
});

test('authored collapse contact catches a narrow paw omitted by the ordinary torso sample', () => {
    const positions = new Float32Array(2048 * 3);
    for (let i = 0; i < 2048; i++) positions[i * 3 + 1] = .1;
    // This vertex lies between the ordinary four-vertex stride samples.
    positions[3 + 1] = -.47;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const parent = new THREE.Group(), surface = new THREE.Group();
    parent.position.y = 2; parent.scale.setScalar(2); parent.add(surface);
    surface.add(new THREE.Mesh(geometry));
    assert.ok(Math.abs(petModelGroundY(surface)! - 2.2) < 1e-6);
    assert.ok(Math.abs(petModelGroundY(surface, true)! - 1.06) < 1e-6);
    geometry.dispose();
});

test('a curling tip stays above a tilted parent floor without carrying previous frame’s lift', () => {
    const parent = new THREE.Group(), root = new THREE.Group(), surface = new THREE.Group();
    parent.position.y = 3;
    parent.rotation.set(-.02, 1.35, .14);
    parent.scale.setScalar(1.42);
    parent.add(root); root.add(surface);
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(2050 * 3);
    for (let i = 0; i < 2050; i++) {
        positions[i * 3 + 1] = .11;
        positions[i * 3 + 2] = -i / 2050;
    }
    positions[2049 * 3 + 1] = .02;
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mesh = new THREE.Mesh(geometry);
    surface.add(mesh);
    const probe = createCoilGroundProbe(surface);
    assert.equal(probe(parent), 0);
    surface.rotation.x = -.22;
    root.position.y = probe(parent);
    assert.ok(root.position.y > .18);
    assert.ok(probe(parent) < 1e-6);
    surface.rotation.x = 0;
    root.position.y = 0;
    assert.equal(probe(parent), 0);
    parent.scale.setScalar(0);
    assert.equal(probe(parent), 0);
    geometry.dispose();
    mesh.material.dispose();
});

test('the upper edge of a rolling fin can become the ground contact', () => {
    const parent = new THREE.Group(), fin = new THREE.Group();
    parent.add(fin);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, .1, 0, 0, .51, 0], 3));
    const mesh = new THREE.Mesh(geometry);
    fin.add(mesh);
    const probe = createCoilGroundProbe(fin);
    assert.equal(probe(parent), 0);
    fin.rotation.z = Math.PI;
    assert.ok(Math.abs(probe(parent, true) - .51) < 1e-6);
    geometry.dispose();
    mesh.material.dispose();
});

test('a moving tail joint updates the sampled contact in the same frame', () => {
    const parent = new THREE.Group(), surface = new THREE.Group();
    parent.add(surface);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, .22, 0, 0, .02, -1], 3));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0,0,0,0, 1,0,0,0], 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1,0,0,0, 1,0,0,0], 4));
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
    const base = new THREE.Bone(), tip = new THREE.Bone();
    mesh.add(base); base.add(tip); surface.add(mesh);
    mesh.bind(new THREE.Skeleton([base, tip]));
    const probe = createCoilGroundProbe(surface);
    assert.equal(probe(parent), 0);
    assert.ok(Math.abs(probe(parent, true) + .02) < 1e-6);
    surface.position.y = .35;
    assert.equal(probe(parent), 0);
    assert.ok(Math.abs(probe(parent, true) + .37) < 1e-6);
    surface.position.y = 0;
    tip.position.y = -.16;
    assert.ok(Math.abs(probe(parent) - .14) < 1e-6);
    tip.position.y = 0;
    assert.equal(probe(parent), 0);
    mesh.skeleton.dispose();
    geometry.dispose();
    mesh.material.dispose();
});

test('a heavy strike braces the length of the belly and preserves the neck aim on both skins', () => {
    const parent = new THREE.Group(), root = new THREE.Group();
    parent.position.set(1, 4, -2);
    parent.rotation.set(.04, -.7, .06);
    parent.scale.setScalar(1.2);
    parent.add(root);
    root.rotation.set(.02, .48, 0, 'YXZ');
    function makeRig() {
        const surface = new THREE.Group(), hip = new THREE.Bone(), neck = new THREE.Bone();
        root.add(surface);
        hip.name = 'pelvis';
        hip.rotation.set(-.27, .24, 0, 'YXZ');
        neck.name = 'spine';
        neck.rotation.set(.37, -.21, .02);
        surface.add(hip);
        hip.add(neck);
        const tail: THREE.Bone[] = [];
        let last = hip;
        for (const name of ['tail_1', 'tail_flex_2', 'tail_flex_3', 'tail_2', 'tail_flex_5', 'tail_flex_6', 'tail_3']) {
            const bone = new THREE.Bone();
            bone.name = name;
            bone.position.z = -.25;
            bone.rotation.y = .19;
            if (name === 'tail_2') bone.rotation.x = -.21;
            if (name === 'tail_1' || name === 'tail_2' || name === 'tail_3') bone.rotateZ(-1.08);
            last.add(bone);
            tail.push(bone);
            last = bone;
        }
        const original = [hip, neck, ...tail].map(b => [b, b.quaternion.clone()] as const);
        return { surface, neck, tail, original, aim: neck.getWorldQuaternion(new THREE.Quaternion()) };
    }
    const skins = [makeRig(), makeRig()];
    const brace = createCoilBrace(skins.map(skin => skin.surface));
    const gap = (bone: THREE.Bone) => Math.abs(parent.worldToLocal(bone.getWorldPosition(new THREE.Vector3())).y);
    assert.ok(gap(skins[0].tail[0]) > .05);
    for (let frame = 0; frame < 3; frame++) {
        brace.apply(parent);
        for (const { neck, aim, tail } of skins) {
            assert.ok(neck.getWorldQuaternion(new THREE.Quaternion()).angleTo(aim) < 1e-6);
            for (const segment of tail) {
                assert.ok(gap(segment) < 1e-6);
                const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(segment.getWorldQuaternion(new THREE.Quaternion()));
                const up = new THREE.Vector3(0, 1, 0).applyQuaternion(parent.quaternion);
                assert.ok(normal.dot(up) > .99999, "belly stays below the flukes through the sweep");
            }
        }
    }
    brace.restore();
    for (const { original } of skins) {
        for (const [bone, rotation] of original) assert.ok(bone.quaternion.equals(rotation));
    }
});

test('a flat flipper can land on either outside edge during a bank', () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([
        -.8, 0, 0, .8, 0, 0, -.76, .1, 0, .76, .1, 0,
        -1, 0, 0, 1, 0, 0,
    ], 3));
    const parent = new THREE.Group(), surface = new THREE.Mesh(geometry);
    parent.add(surface);
    const probe = createCoilGroundProbe(surface);
    for (const bank of [-.47, 0, .47]) {
        surface.rotation.z = bank;
        assert.ok(Math.abs(probe(parent, true) - Math.abs(Math.sin(bank))) < 1e-6);
    }
    geometry.dispose();
});

test('incomplete or hidden rigs keep their authored pose', () => {
    const partial = new THREE.Bone();
    partial.name = 'pelvis';
    partial.rotation.x = .4;
    const brace = createCoilBrace([null, partial]);
    brace.apply(new THREE.Group());
    assert.ok(Math.abs(partial.rotation.x - .4) < 1e-6);
    brace.restore();
});
