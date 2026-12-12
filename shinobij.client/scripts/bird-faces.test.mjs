import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import test from 'node:test';
import * as THREE from 'three';
import { compactGlbDelivery } from './compact-glb-delivery.mjs';
import { BIRD_FACE_REPAIRS, BIRD_FACE_REPAIR_REVISION, birdSkullShare, birdEnvelopeMatrix, loadBird } from './repair-bird-faces.mjs';

const BEAK_SURFACES = JSON.parse(await readFile(new URL('./fixtures/bird-beak-vertices.json', import.meta.url), 'utf8')).models;
const RUNTIME_MODELS = JSON.parse(await readFile(new URL('../public/pet-models/warfront-lod/manifest.json', import.meta.url), 'utf8')).entries;
const BIND_BASELINES=JSON.parse(await readFile(new URL('./fixtures/pet-bind-20261014/manifest.json',import.meta.url))).fixtures;
// Later complete-face repairs rebuild accessor tables. Their historical bird
// metadata indices cannot reconstruct the original mesh inside the new file.
// Use the independently frozen pre-repair assets, with their original hashes.
const COMPLETE_FACE_BASELINES = {
    'standard-39': 'b5044e448829a7a70fb74b616de6e2c05dd7d25667c8c31ce86faf2c116100a0',
    'rare-38': '104ffe0ac4360305cba20af349d411bb0600ec1e4902feaa7593845d06d3bcfc',
    'rare-37': '3296d661f55bd9886845922cdb53ff25bfc898f7e2e1ca6431e65f98c8b5addb',
    'standard-44': 'dbf202c3c55ebbc1b63f94f73263b44d1f3febbee938038ae22d19302c5fa32d',
    'standard-17': '33aab8bafe18f533fb36c0209590e831a2ff2951cab3b823757fcc3eb75bf06c',
    'rare-27': '65e88536b4be529b118cba3e76b0718197366a346b3c5a9a96f0a5aa6219d249',
    'legendary-6': '969f6f0ac6355377d7d6bb3a65799aa98bd2a8591e09c78c8bb3f6badcdd2579',
    'legendary-16': 'd761f0769ecacdd38a5290f5a9536c74f8aeae358fa0cbeb37a9d115880798f8',
};

// Authored beak edges identified independently from the repair envelope using
// the source atlas and bind coordinates. These caught lateral jaw holes that
// a probe restricted to already-rigid skull vertices could not detect.
const BEAK_EDGE_FIXTURES = {
    'rare-17': [[10347, 10356], [10365, 10357]],
    'rare-37': [[16281, 16046], [16055, 16057]],
    'rare-44': [[16715, 16719], [16782, 16744]],
    'legendary-1': [[6779, 6781], [9286, 9281]],
    'legendary-10': [[762, 743]],
};

async function load(id) {
    const kind = id === 'standard-7' ? 'showdown-v2' : id.startsWith('starter-') ? 'base' : 'roster';
    const candidate = process.env.BIRD_FACE_CANDIDATES === '1';
    const path = new URL(candidate ? `../.tmp/bird-face-repair/${kind}-${id}.glb` : `../public/pet-models/${kind === 'base' ? '' : kind + '/'}${id}.glb`, import.meta.url);
    const bytes = await readFile(path), length = bytes.readUInt32LE(12);
    assert.ok(compactGlbDelivery(bytes).length < 1024 * 1024, `${id}: repaired runtime model exceeds the 1 MiB download budget`);
    const json = JSON.parse(bytes.subarray(20, 20 + length)), binary = bytes.subarray(28 + length);
    assert.equal(json.extras?.birdFaceRepair?.revision, BIRD_FACE_REPAIR_REVISION, `${id} is missing its reviewed binding repair`);
    const bodyRepair = json.extras?.skinSeamRepair;
    if (bodyRepair) {
        assert.match(bodyRepair.revision, /^20261012-connected-weight-v[12]$/);
        assert.ok(bodyRepair.changedVertices > 0);
        const sourceUrl = `/pet-models/${kind === 'base' ? '' : kind + '/'}${id}.glb`;
        const certificate = RUNTIME_MODELS.find(entry => entry.sourceUrl === sourceUrl);
        assert.ok(certificate, `${id}: reviewed runtime certificate is missing`);
        assert.equal(createHash('sha256').update(bytes).digest('hex'), certificate.sourceSha256, `${id}: body binding must match its reviewed runtime certificate`);
    }
    const original = structuredClone(json);
    original.meshes[0].primitives[0].attributes = json.extras.birdFaceRepair.original.attributes;
    original.animations = [];
    let before;
    if(BIND_BASELINES[id]){
        const bytes=await readFile(new URL(`./fixtures/pet-bind-20261014/${id}.glb`,import.meta.url));
        assert.equal(createHash('sha256').update(bytes).digest('hex'),BIND_BASELINES[id].sha256);
        const length=bytes.readUInt32LE(12);
        before=await loadBird(JSON.parse(bytes.subarray(20,20+length)),bytes.subarray(28+length));
    } else if (COMPLETE_FACE_BASELINES[id]) {
        const bytes = await readFile(new URL(`./fixtures/pet-complete-face-20261015/${id}-v1.glb`, import.meta.url));
        assert.equal(createHash('sha256').update(bytes).digest('hex'), COMPLETE_FACE_BASELINES[id]);
        const length = bytes.readUInt32LE(12);
        before = await loadBird(JSON.parse(bytes.subarray(20, 20 + length)), bytes.subarray(28 + length));
    } else before=await loadBird(original,binary);
    return { before, after: await loadBird(json, binary), bodyRepair };
}

for (const [id, envelope] of Object.entries(BIRD_FACE_REPAIRS)) {
    test(`${id} retains its mesh and wings while the eyes/beak remain cohesive in all clips`, async () => {
        const { before, after, bodyRepair } = await load(id);
        const oldMesh = before.surface, mesh = after.surface, geometry = mesh.geometry;
        for (const name of ['position', 'normal', 'uv']) assert.deepEqual(geometry.attributes[name].array, oldMesh.geometry.attributes[name].array, `${id}: ${name} must remain unchanged`);
        assert.deepEqual(geometry.index.array, oldMesh.geometry.index.array);
        const joints = geometry.attributes.skinIndex, weights = geometry.attributes.skinWeight;
        const oldJoints = oldMesh.geometry.attributes.skinIndex, oldWeights = oldMesh.geometry.attributes.skinWeight;
        const head = mesh.skeleton.bones.findIndex(bone => bone.name === 'head');
        // The anatomical fixture is defined before the starter rig's scale
        // normalization; select the same vertices in that original bind frame.
        const correction = birdEnvelopeMatrix(oldMesh);
        const points = [], skull = new Set();
        const beakFixture = BEAK_SURFACES[id], beakVertices = new Set(beakFixture?.vertices ?? []);
        if (beakFixture) {
            const position = geometry.attributes.position;
            const values = Float32Array.from({ length: position.count * 3 }, (_, index) => position.getComponent(Math.floor(index / 3), index % 3));
            assert.equal(createHash('sha256').update(Buffer.from(values.buffer)).digest('hex'), beakFixture.positionSha256, 'authored beak fixture requires review after a mesh replacement');
        }
        let unchanged = 0, restDrift = 0;
        for (let vertex = 0; vertex < joints.count; vertex++) {
            let total = 0;
            for (let slot = 0; slot < 4; slot++) {
                const joint = joints.getComponent(vertex, slot), weight = weights.getComponent(vertex, slot);
                assert.ok(Number.isInteger(joint) && joint >= 0 && joint < mesh.skeleton.bones.length);
                assert.ok(Number.isFinite(weight) && weight >= 0 && weight <= 1);
                total += weight;
            }
            assert.ok(Math.abs(total - 1) < 1e-6, `${id}: body weights must remain normalized`);
            const point = mesh.getVertexPosition(vertex, new THREE.Vector3());
            points.push(point);
            restDrift = Math.max(restDrift, point.distanceTo(oldMesh.getVertexPosition(vertex, new THREE.Vector3())));
            const bind = new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, vertex).applyMatrix4(correction);
            const share = birdSkullShare(bind, envelope);
            if (share === 0) {
                unchanged++;
                // Face-only candidates retain the original wing/body binding.
                // Reviewed whole-body seam repairs instead pin the runtime hash
                // above, while keeping the independent facial pose tests below.
                if (!bodyRepair) for (let slot = 0; slot < 4; slot++) {
                    assert.equal(joints.getComponent(vertex, slot), oldJoints.getComponent(vertex, slot), 'wing/body joints must stay unchanged');
                    assert.ok(Math.abs(weights.getComponent(vertex, slot) - oldWeights.getComponent(vertex, slot)) < 1e-7, 'wing/body weights must stay unchanged');
                }
            }
            if (share > 0.999999 || beakVertices.has(vertex)) {
                let headWeight = 0;
                for (let slot = 0; slot < 4; slot++) if (joints.getComponent(vertex, slot) === head) headWeight += weights.getComponent(vertex, slot);
                assert.ok(headWeight > 0.999, beakVertices.has(vertex) ? 'independently selected beak surface must not follow a wing joint' : 'skull vertices must not follow a wing joint');
                skull.add(vertex);
            }
        }
        assert.ok(restDrift < 1e-5, `${id}: bind mesh moved by ${restDrift}`);
        assert.ok(skull.size > 300 && unchanged > joints.count * 0.35, 'the repair must isolate the skull and preserve the lower body/wings');
        const index = geometry.index, uniqueEdges = new Map();
        for (let triangle = 0; triangle < index.count; triangle += 3) for (const [from, to] of [[0, 1], [1, 2], [2, 0]]) {
            const a = index.getX(triangle + from), b = index.getX(triangle + to);
            if ((!skull.has(a) || !skull.has(b)) && (!beakVertices.has(a) || !beakVertices.has(b))) continue;
            const length = points[a].distanceTo(points[b]);
            if (length > 0.002) uniqueEdges.set(a < b ? `${a},${b}` : `${b},${a}`, { a, b, length });
        }
        assert.ok(uniqueEdges.size > 300, 'insufficient facial topology for the deformation probe');
        const stride = Math.max(1, Math.ceil(uniqueEdges.size / 1200));
        const edges = [...uniqueEdges.values()].filter((edge, index) => index % stride === 0 || (beakVertices.has(edge.a) && beakVertices.has(edge.b)));
        for (const [a, b] of BEAK_EDGE_FIXTURES[id] ?? []) {
            assert.ok(a < points.length && b < points.length, 'authored beak fixture is missing');
            edges.push({ a, b, length: points[a].distanceTo(points[b]), authoredBeak: true });
        }
        const vertices = [...new Set(edges.flatMap(edge => [edge.a, edge.b]))];
        const posed = new Map(vertices.map(vertex => [vertex, new THREE.Vector3()]));
        const bind = mesh.skeleton.bones.map(bone => ({ p: bone.position.clone(), q: bone.quaternion.clone(), s: bone.scale.clone() }));
        const mixer = new THREE.AnimationMixer(after.scene);
        // 13 reviewed clips, then the listed move takes; the face check runs on all of them.
        assert.equal(after.animations.length, 13 + (after.parser.json.extras?.techniqueTakes?.length ?? 0));
        for (const clip of after.animations) {
            mixer.stopAllAction();
            mesh.skeleton.bones.forEach((bone, index) => { bone.position.copy(bind[index].p); bone.quaternion.copy(bind[index].q); bone.scale.copy(bind[index].s); });
            const action = mixer.clipAction(clip).reset().play();
            const times = [...new Set(clip.tracks.flatMap(track => [...track.times]))].sort((a, b) => a - b);
            for (const time of [...times, ...times.slice(1).map((time, index) => (time + times[index]) / 2)]) {
                action.time = time; mixer.update(0); after.scene.updateMatrixWorld(true); mesh.skeleton.update();
                for (const vertex of vertices) mesh.getVertexPosition(vertex, posed.get(vertex));
                for (const edge of edges) {
                    const ratio = posed.get(edge.a).distanceTo(posed.get(edge.b)) / edge.length;
                    assert.ok(ratio > 1 / 1.7 && ratio < 1.7, `${id}/${clip.name}: ${edge.authoredBeak ? "authored beak" : "skull"} edge ${edge.a}/${edge.b} deforms by ${ratio.toFixed(3)}x`);
                }
            }
        }
        mixer.stopAllAction();
    });
}
