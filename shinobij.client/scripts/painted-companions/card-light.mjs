import { growthCamera } from "./field-camera.mjs";
import assert from "node:assert/strict";
import { AnimationMixer, Group, TextureLoader, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "meshoptimizer";
import sharp from "sharp";

// Leave negative space between the raised arms, or between bat ears and wings.
export function cardCamera(id, preview = true) {
    if(id==="legendary-23")
        return { poses: [["idle", .075]], degrees:[25],size:1152,pitch:5,base:.94,coverage:.911 };
    if (id === "mythic-15" || id === "legendary-15") {
        const lion = id === "mythic-15";
        return { poses: [["idle", .15]], degrees: [lion ? 46 : 4], size: 1152, pitch: lion ? 5 : 6,
            base: .94, coverage: .905 };
    }
    if (id === "standard-18" || id === "rare-18")
        return { poses: [["idle", .088]], degrees: [32], size: 1152, pitch: 8, base: .94, coverage: .87 };
    const angle = id === "legendary-20" ? 21 : /^starter-(lightning|fire)/.test(id)
        ? id.endsWith("-l") ? 43 : id.endsWith("-r") ? 47 : 29 : 38;
    return growthCamera({ poses: [["idle", .15]], degrees: [angle], size: 1152, pitch: 9, base: .94, coverage: .87 }, id, preview);
}

// The ground pass needs skinned positions only. Do not decode a browser
// texture or create a WebGL context when building the contact mask in Node.
export async function footMesh(bytes, yaw, camera) {
    const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const original = TextureLoader.prototype.load;
    globalThis.self ??= globalThis;
    let actor;
    try {
        TextureLoader.prototype.load = (_url, ready) => {
            const empty = new Texture();
            queueMicrotask(() => ready(empty));
            return empty;
        };
        actor = await gltf.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), "");
    } finally {
        TextureLoader.prototype.load = original;
    }
    const pivot = new Group();
    pivot.add(actor.scene);
    const mixer = new AnimationMixer(actor.scene);
    // Match the reviewed hero camera and the precise instant of its idle take.
    const idle = actor.animations.find(clip => clip.name === "trail_idle");
    assert(idle);
    mixer.clipAction(idle).play();
    mixer.update(idle.duration * camera.poses[0][1]);
    pivot.rotation.y = yaw + Math.PI * camera.degrees[0] / 180;
    pivot.updateMatrixWorld(true);
    const tilt = Math.PI * camera.pitch / 180;
    const h = Math.sin(tilt), v = Math.cos(tilt);
    let left = Infinity, right = -Infinity, low = Infinity, high = -Infinity, floor = Infinity;
    const point = new Vector3(), vertices = [], indices = [];
    actor.scene.traverse(mesh => {
        if (!mesh.isSkinnedMesh) return;
        const offset = vertices.length;
        for (const index of mesh.geometry.index.array) indices.push(offset + index);
        for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
            const { x, y, z } = mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
            const projected = y * v - z * h;
            left = Math.min(x, left);
            right = Math.max(x, right);
            low = Math.min(projected, low);
            high = Math.max(projected, high);
            floor = Math.min(y, floor);
            vertices.push([x, y, z]);
        }
    });
    const span = Math.max(right - left, high - low) / camera.coverage;
    assert(span > 0);
    return { vertices, indices, mid: (right + left) / 2, low, floor, high, span, v, h };
}

function mask(size, points, indices) {
    const data = Buffer.alloc(size * size);
    for (let i = 0; i < indices.length; i += 3) {
        const [ax, ay, av] = points[indices[i]];
        const [bx, by, bv] = points[indices[i + 1]];
        const [cx, cy, cv] = points[indices[i + 2]];
        if (av + bv + cv < 1) continue;
        const cross = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
        if (Math.abs(cross) < .001) continue;
        const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
        const x1 = Math.min(size, Math.ceil(Math.max(ax, bx, cx)));
        const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)));
        const y1 = Math.min(size, Math.ceil(Math.max(ay, by, cy)));
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
            const dx = x + .5 - cx, dy = y + .5 - cy;
            const a = ((by - cy) * dx + (cx - bx) * dy) / cross;
            const b = ((cy - ay) * dx + (ax - cx) * dy) / cross;
            const c = 1 - a - b;
            if (a < 0 || b < 0 || c < 0) continue;
            const p = x + y * size;
            data[p] = Math.max(data[p], Math.round(a * av + b * bv + c * cv));
        }
    }
    return data;
}

export async function cardLight(source, yaw, size, id) {
    const camera = cardCamera(id);
    const { vertices, indices, low, high, mid, span, floor, v, h } = await footMesh(source, yaw, camera);
    const zoom = size / span;
    // Anchor tall and broad silhouettes independently. Leave enough room
    // under low-slung bodies for the cast shadow in a landscape card crop.
    const lift = Math.round(size * (camera.base - Math.min(.927, .55 + .44 * (high - low) / span)));
    const plane = size * camera.base - lift + (low - floor * v) * zoom;
    const blur = async (data, radius) => sharp(data, { raw: { width: size, height: size, channels: 1 } })
        .blur(radius).greyscale().raw().toBuffer();
    const contact = mask(size, vertices.map(([x, y, z]) => [
        size / 2 + (x - mid) * zoom, plane + z * h * zoom,
        255 * Math.exp(-Math.max(0, y - floor) * 12 / span),
    ]), indices);
    const cast = mask(size, vertices.map(([x, y, z]) => [
        size / 2 + (x - mid + (y - floor) * .55) * zoom,
        plane + (z - (y - floor) * .75) * h * zoom, 255,
    ]), indices);
    const [soles, shade, soft] = await Promise.all([blur(contact, 2.6), blur(cast, 9), blur(contact, 19)]);
    const rgba = Buffer.alloc(size * size * 4);
    for (let i = 0; i < soles.length; i++) {
        rgba[i * 4] = 12;
        rgba[i * 4 + 1] = 9;
        rgba[i * 4 + 2] = 20;
        rgba[i * 4 + 3] = Math.min(230, Math.round(soles[i] * .83 + shade[i] * .48 + soft[i] * .54));
    }
    return { lift, shade: { input: rgba, raw: { width: size, height: size, channels: 4 } } };
}
