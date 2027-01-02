// Bundled only by the offline art exporter. The pose comes exclusively from
// the selected animal's skeleton. Camera fit is shared across the whole take.
import * as T from "three";
import { frameBounds } from "../painted-companions/field-camera.mjs";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "meshoptimizer";
import { paintPetMesh, PET_PIGMENT } from "../../src/lib/pet-painted-surface.ts";
import { companionAnimations } from "../../src/lib/companion-animation.ts";

const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
renderer.setClearColor(0, 0);
renderer.autoClear = false;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const brush = new T.TextureLoader().loadAsync(PET_PIGMENT);
const scene = new T.Scene(), pivot = new T.Group();
const sky = new T.HemisphereLight(0xfff0df, 0x736683, 1.68);
const sun = new T.DirectionalLight(0xffe6bf, 2.1);
sun.position.set(-3, 5, 3);
scene.add(pivot, sky, sun);
const camera = new T.OrthographicCamera(-1, 1, 1, -1, .01, 1000);
let gltf, mixer, heading, diameter;
const meshes = [];

async function load({ url, yawOffset, original }) {
    if (gltf) {
        mixer.stopAllAction();
        mixer.uncacheRoot(gltf.scene);
        pivot.remove(gltf.scene);
        const textures = new Set();
        for (const mesh of meshes) {
            mesh.geometry.dispose();
            mesh.skeleton.dispose();
            for (const m of [mesh.material].flat()) {
                for (const v of Object.values(m)) if (v?.isTexture) textures.add(v);
                m.dispose();
            }
        }
        for (const texture of textures) { texture.image?.close?.(); texture.dispose(); }
        meshes.length = 0;
    }
    const pigment = await brush;
    pigment.wrapS = pigment.wrapT = T.RepeatWrapping;
    gltf = await loader.loadAsync(url);
    gltf.animations = companionAnimations(gltf.animations);
    gltf.scene.traverse(mesh => {
        if (!mesh.isMesh) return;
        if (!mesh.isSkinnedMesh || !mesh.geometry.attributes.skinWeight) throw Error("Unbound surface " + mesh.name);
        mesh.frustumCulled = false;
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(m => m.clone()) : mesh.material.clone();
        for (const m of [mesh.material].flat()) {
            m.metalness = 0;
            m.roughness = .8;
        }
        if (!original) paintPetMesh(mesh, pigment);
        meshes.push(mesh);
    });
    if (!meshes.length) throw Error("Blank model " + url);
    heading = yawOffset;
    pivot.rotation.y = 0;
    pivot.add(gltf.scene);
    mixer = new T.AnimationMixer(gltf.scene);
    pose(["idle", 0]);
    const box = new T.Box3().setFromObject(pivot, true);
    diameter = box.getSize(new T.Vector3()).length();
    return { clips: Object.fromEntries(gltf.animations.map(c => [c.name, c.duration])), meshes: meshes.length,
        bones: meshes[0].skeleton.bones.map(b => b.name), diameter };
}

function pose([name, phase, next, blend]) {
    mixer.stopAllAction();
    function apply(id, t, weight) {
        const clip = gltf.animations.find(c => c.name === id);
        if (!clip) throw Error("Missing clip " + id);
        const action = mixer.clipAction(clip).reset().setLoop(T.LoopOnce, 1);
        action.clampWhenFinished = true;
        action.setEffectiveWeight(weight).play();
        action.time = t * clip.duration;
    }
    apply(name, phase, next ? 1 - blend : 1);
    if (next) apply(next, .18, blend);
    mixer.update(0);
    pivot.updateMatrixWorld(true);
}

function render({ poses, degrees, pitch = 18, size, columns = poses.length, coverage = .91, base = .96, uniform = true, focus }) {
    const tilt = T.MathUtils.degToRad(pitch);
    const distance = diameter * 5;
    camera.near = distance * .01;
    camera.far = distance * 2;
    camera.position.set(0, Math.sin(tilt) * distance, Math.cos(tilt) * distance);
    camera.lookAt(0, 0, 0);
    pivot.rotation.y = 0;
    const bounds = frameBounds({ poses, degrees, tilt, focus: focus ? new RegExp(focus) : null, heading, pose, meshes });
    const spans = bounds.map(([l, r, b, t]) => Math.max(r - l, t - b));
    const rows = Math.ceil(poses.length / columns);
    renderer.setSize(columns * size, rows * degrees.length * size, false);
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setScissorTest(true);
    for (const [i, take] of poses.entries()) {
        pose(take);
        for (const [a, angle] of degrees.entries()) {
            const [l, r, bottom] = bounds[a];
            const span = (uniform ? Math.max(...spans) : spans[a]) / coverage;
            if (!(Number.isFinite(span) && span > .00001)) throw Error("Invalid animated bounds");
            camera.left = (l + r - span) / 2;
            camera.right = camera.left + span;
            camera.bottom = bottom - (1 - base) * span;
            camera.top = camera.bottom + span;
            camera.updateProjectionMatrix();
            pivot.rotation.y = heading + T.MathUtils.degToRad(angle);
            const x = (i % columns) * size;
            const y = ((degrees.length - a) * rows - Math.floor(i / columns) - 1) * size;
            renderer.setScissor(x, y, size, size);
            renderer.setViewport(x, y, size, size);
            renderer.render(scene, camera);
        }
    }
    if (renderer.getContext().isContextLost()) throw Error("Lost WebGL context");
    return renderer.domElement.toDataURL("image/png").split(",")[1];
}

window.stage = { load, render };
