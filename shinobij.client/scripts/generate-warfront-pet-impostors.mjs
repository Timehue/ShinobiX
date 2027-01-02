/**
 * Generate deterministic, animated Warfront impostor atlases from the
 * certified battle LOD GLBs. The ordinary 3D assets remain untouched.
 *
 * Usage:
 *   node scripts/generate-warfront-pet-impostors.mjs --critical-only
 *   node scripts/generate-warfront-pet-impostors.mjs --critical-only --check
 *   node scripts/generate-warfront-pet-impostors.mjs --model=standard-3,starter-wind --check
 *   node scripts/generate-warfront-pet-impostors.mjs
 *   node scripts/generate-warfront-pet-impostors.mjs --check
 *   node scripts/generate-warfront-pet-impostors.mjs --manifest-only [--check]
 *   node --import tsx scripts/generate-warfront-pet-impostors.mjs --capture-front [--check]
 *   node --import tsx scripts/generate-warfront-pet-impostors.mjs --cast-origins [--check] (after baking atlases)
 *   node --import tsx scripts/generate-warfront-pet-impostors.mjs --pivots [--check] (resting pose only)
 */
import { createHash } from "node:crypto";
import { petImpostorVertexColor } from "./lib/pet-impostor-vertex-color.mjs";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";
import {
    AnimationMixer,
    BufferAttribute,
    BufferGeometry,
    Texture,
    TextureLoader,
    Vector3,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "meshoptimizer";
import { loadCompanion } from "./painted-companions/delivery.mjs";
import { deliveries } from "./painted-companions/manifest.mjs";

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const publicRoot = resolve(clientRoot, "public");
const lodRoot = resolve(publicRoot, "pet-models/warfront-lod");
const outputRoot = resolve(publicRoot, "pet-models/warfront-impostors");
const lodManifestPath = resolve(lodRoot, "manifest.json");
const jsonManifestPath = resolve(outputRoot, "manifest.json");
const tsUrlManifestPath = resolve(clientRoot, "src/generated/pet-warfront-impostor-url-manifest.ts");

const REVISION = "20260902-warfront-impostor-v1";
const EXPECTED_SOURCE_COUNT = 161;
const captureFront = process.argv.includes("--capture-front");
const CELL_SIZE = captureFront ? 256 : 128;
const COLUMNS = 4;
const ROWS = captureFront ? 1 : 4;
const ATLAS_WIDTH = CELL_SIZE * COLUMNS;
const ATLAS_HEIGHT = CELL_SIZE * ROWS;
const TEXTURE_SAMPLE_SIZE = captureFront ? 1024 : 512;
const FRAME_PADDING = captureFront ? 27 : 7;
const OUTLINE_RADIUS = 1;
const MIN_OCCUPIED_PIXELS = 320;

const FRAMES = Object.freeze([
    { clip: "idle", progress: 0.1 },
    { clip: "idle", progress: 0.35 },
    { clip: "idle", progress: 0.6 },
    { clip: "idle", progress: 0.85 },
    // Shared across the two atlas renderers. Four distinct parts of one
    // cell crossing, in the order sampled by warfrontStrideCell.
    { clip: "gallop", progress: 0.14 },
    { clip: "gallop", progress: 0.37 },
    { clip: "gallop", progress: 0.63 },
    { clip: "gallop", progress: 0.86 },
    { clip: "attack", progress: 0.31 },
    { clip: "attack", progress: 0.54 },
    { clip: "attack", progress: 0.8 },
    { clip: "idle_hitreact1", progress: 0.35 },
    { clip: "death", progress: 0.25 },
    { clip: "death", progress: 0.6 },
    { clip: "death", progress: 0.95 },
    { clip: "cast", progress: 0.34 },
].slice(0, COLUMNS * ROWS));

const CRITICAL_SOURCE_URLS = new Set([
    "/pet-models/roster/mythic-0.glb",
    "/pet-models/roster/mythic-2.glb",
    "/pet-models/roster/mythic-3.glb",
    "/pet-models/roster/mythic-4.glb",
]);

const argv = new Set(process.argv.slice(2));
const checkOnly = argv.has("--check");
const criticalOnly = argv.has("--critical-only");
const quiet = argv.has("--quiet");
const modelFilter = process.argv.slice(2).find((arg) => arg.startsWith("--model="))?.slice(8);
const modelIds = modelFilter ? new Set(modelFilter.split(",").map((id) => id.trim())) : null;

// Re-encode certified metadata without baking or modifying any atlas/model.
if (argv.has('--manifest-only')) {
    const recorded = JSON.parse(await readFile(jsonManifestPath, 'utf8'));
    invariant(recorded.revision === REVISION, 'Certified impostor revision changed');
    invariant(recorded.entries?.length === EXPECTED_SOURCE_COUNT, 'Certified impostor roster is incomplete');
    const source = tsUrlManifest(recorded.entries);
    if (checkOnly) {
        invariant((await readFile(tsUrlManifestPath, 'utf8')).replaceAll('\r\n', '\n') === source, 'Impostor URL revisions are stale');
    } else {
        await writeFile(tsUrlManifestPath, source);
    }
    console.log(`[impostor-manifest] ${checkOnly ? 'checked' : 'generated'} ${recorded.entries.length} certified revisions without modifying assets`);
    process.exit(0);
}

function invariant(condition, message) {
    if (!condition) throw new Error(message);
}

// This script also runs directly under Node. Load the runtime clip
// builder here so the fallback uses the exact same anatomical strike.
const { tsImport } = await import("tsx/esm/api");
const { companionAnimations } = await tsImport("../src/lib/companion-animation.ts", import.meta.url);
const { createPetAttackMotion } = await tsImport("../src/lib/pet-attack-motion.ts", import.meta.url);
const { createPetCombatRigMotion } = await tsImport("../src/lib/pet-combat-rig-motion.ts", import.meta.url);
const { petCombatModel } = await tsImport("../src/lib/pet-3d-models.ts", import.meta.url);
const { stablePetModelPresentationBounds, petPresentationTransform } = await tsImport("../src/lib/pet-model-bounds.ts", import.meta.url);
const { RITE_WORLD_SCALE, riteRigHeight } = await tsImport("../src/lib/pet-warfront-rite-presentation.ts", import.meta.url);
const { WARFRONT_CELL_X } = await tsImport("../src/lib/pet-duel-cinematic.ts", import.meta.url);

// CPU counterpart of the coat and embroidery pass in pet-painted-surface.
// Resolve the same bind-space UVs before reducing a frame to the tiny cells.
const pigment = await sharp(resolve(publicRoot, "pet-pigment-v1.webp")).removeAlpha().raw()
    .toBuffer({ resolveWithObject: true });
const linear = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2);
const inset = x => Math.max(.022, Math.min(.978, x));
const hues = [[1,.032,.001], [.012,.48,1], [.09,1,.52], [1,.5,.012], [.86,.36,.013], [.56,.14,1]];
function paintElement(attributes, ia, ib, ic, wa, wb, wc, shade, cell, offset) {
    const code = Math.round(255 * attributes.getW(ia)) - 1;
    if (code < 0) return;
    const strength = attributes.getZ(ia) * wa + attributes.getZ(ib) * wb + attributes.getZ(ic) * wc;
    if (strength <= 0) return;
    const u = attributes.getX(ia) * wa + attributes.getX(ib) * wb + attributes.getX(ic) * wc;
    const v = attributes.getY(ia) * wa + attributes.getY(ib) * wb + attributes.getY(ic) * wc;
    const x = code >= 18 ? (1.5 + code % 3 + inset(u)) / 4.5 : (code % 3 + inset(u)) / 3;
    const y = (Math.floor(code % 6 / 3) + inset(v)) / 4;
    const { data, info: { width, height } } = pigment;
    const mark = code >= 6 && code < 12 || code >= 18;
    const at = 3 * (Math.floor(x * width) + width * Math.floor((code >= 18 ? .75 + y * .5 : mark ? .5 + y * .5 : y) * height));
    const fire = linear[Math.max(data[at], data[at + 1], data[at + 2])];
    if (code >= 18) {
        const edge = Math.max(0, Math.min(1, (Math.min(u, 1 - u, v, 1 - v) - .004) / .053));
        if (fire * edge * edge * (3 - 2 * edge) < .085) return false;
        for (let c = 0; c < 3; c++) {
            cell[offset + c] = Math.round(255 * Math.min(1, linear[data[at + c]] * (.92 + strength * .67)) ** (1 / 2.2));
        }
        return true;
    }
    const ink = strength * (mark ? .43 * fire : .89);
    const light = strength * (mark ? 1.21 : .14 + .49 * fire);
    for (let c = 0; c < 3; c++) {
        const hue = hues[code % 6][c];
        const white = code === 12 ? .31 : .78;
        const mixed = code >= 12 ? hue * (strength * .94 + .035) + linear[data[at + c]] * (.36 + .54 * strength)
            + strength ** 3 * (hue * (1 - white) + white)
            : linear[cell[offset + c]] * (1 - ink) + linear[data[at + c]] * (ink * shade * shade + light);
        cell[offset + c] = Math.round(255 * Math.min(1, mixed) ** (1 / 2.2));
    }
}

function slash(path) {
    return path.split(sep).join("/");
}

function sha256(bytes) {
    return createHash("sha256").update(bytes).digest("hex");
}

function round(value, places = 6) {
    const scale = 10 ** places;
    return Math.round(value * scale) / scale;
}

function edge(ax, ay, bx, by, px, py) {
    return (px - ax) * (by - ay) - (py - ay) * (bx - ax);
}

// GLTFLoader is used for its exact Three.js animation and skinning semantics.
// The CPU rasterizer reads the embedded atlas separately with sharp, so replace
// browser-only image loading with a harmless placeholder texture in Node.
globalThis.self ??= globalThis;
TextureLoader.prototype.load = function loadOfflineTexture(_url, onLoad) {
    const texture = new Texture();
    texture.flipY = false;
    queueMicrotask(() => onLoad?.(texture));
    return texture;
};

await MeshoptDecoder.ready;
const documentIo = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.decoder": MeshoptDecoder });

const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

async function loadThreeGltf(bytes) {
    const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    return new Promise((resolvePromise, rejectPromise) => {
        gltfLoader.parse(arrayBuffer, "", resolvePromise, rejectPromise);
    });
}

async function loadMaterialTextures(bytes, path) {
    const document = await documentIo.readBinary(bytes);
    const materials = document.getRoot().listMaterials();
    invariant(materials.length > 0, `${path}: missing material definitions`);
    const decodedTextures = new Map();
    const linearToSrgb = value => value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
    return Promise.all(materials.map(async material => {
        const texture = material.getBaseColorTexture();
        const factor = material.getBaseColorFactor();
        if (!texture) {
            // glTF factors are linear. The CPU framebuffer, like decoded atlas
            // pixels, is sRGB; untextured eyes/nose must retain authored colors.
            return {
                pixels: Buffer.from([255, 255, 255, 255]), width: 1, height: 1,
                factor: [...factor.slice(0, 3).map(linearToSrgb), factor[3]],
            };
        }
        invariant(texture.getImage(), `${path}: missing embedded base-colour texture for ${material.getName()}`);
        if (!decodedTextures.has(texture)) {
            decodedTextures.set(texture, sharp(texture.getImage(), { failOn: "error" })
                .resize(TEXTURE_SAMPLE_SIZE, TEXTURE_SAMPLE_SIZE, { fit: "fill", kernel: "lanczos3" })
                .ensureAlpha().raw().toBuffer({ resolveWithObject: true }));
        }
        const decoded = await decodedTextures.get(texture);
        return { pixels: decoded.data, width: decoded.info.width, height: decoded.info.height, factor };
    }));
}

function collectMeshDescriptors(scene, materialTextures, associations) {
    const descriptors = [];
    scene.traverse((object) => {
        if (!object.isMesh) return;
        const position = object.geometry.getAttribute("position");
        const uv = object.geometry.getAttribute("uv");
        invariant(position && uv, `${object.name}: impostor input needs POSITION and TEXCOORD_0`);
        const indices = object.geometry.getIndex();
        invariant(indices, `${object.name}: impostor input must be indexed`);
        const uvs = new Float32Array(uv.count * 2);
        for (let index = 0; index < uv.count; index++) {
            uvs[index * 2] = uv.getX(index);
            uvs[index * 2 + 1] = uv.getY(index);
        }
        const materialIndex = associations.get(object.material)?.materials;
        invariant(Number.isInteger(materialIndex) && materialTextures[materialIndex],
            `${object.name}: cannot resolve its glTF primitive material`);
        const colors = object.geometry.getAttribute("color");
        const affinity = object.geometry.getAttribute("_affinity");
        invariant(affinity?.count === position.count, "Missing elemental coat coordinates");
        descriptors.push({ object, position, indices: indices.array, uvs, colors, affinity, texture: materialTextures[materialIndex] });
    });
    invariant(descriptors.length > 0, "GLB has no rasterizable meshes");
    return descriptors;
}

function sampleAnimatedFrame(scene, mixer, clip, progress, descriptors, gesture) {
    mixer.stopAllAction();
    mixer.time = 0;
    const action = mixer.clipAction(clip);
    action.reset().setEffectiveWeight(1).play();
    mixer.update(clip.duration * progress);
    if (gesture) gesture.apply({
        motion: "strike", contact: false, billOpen: 1, phase: progress, delta: 0, timeline: progress,
        galloping: false, locomotion: false, wingPhase: null, breath: 1, lookYaw: 0,
    }, clip);
    scene.updateMatrixWorld(true);
    scene.traverse((object) => object.isSkinnedMesh && object.skeleton.update());

    const sampled = [];
    const point = new Vector3();
    for (const descriptor of descriptors) {
        const { object, position } = descriptor;
        const positions = new Float32Array(position.count * 3);
        for (let vertex = 0; vertex < position.count; vertex++) {
            object.getVertexPosition(vertex, point);
            point.applyMatrix4(object.matrixWorld);
            positions[vertex * 3] = point.x;
            positions[vertex * 3 + 1] = point.y;
            positions[vertex * 3 + 2] = point.z;
        }
        sampled.push(positions);
    }
    gesture?.restore();
    return sampled;
}

const cameraTowardViewer = (captureFront ? new Vector3(0, 0.10, 1) : new Vector3(1, 0.72, 0.34)).normalize();
const screenRight = new Vector3().crossVectors(new Vector3(0, 1, 0), cameraTowardViewer).normalize();
const screenUp = new Vector3().crossVectors(cameraTowardViewer, screenRight).normalize();
const lightDirection = new Vector3(0.35, 0.9, 0.48).normalize();

// In a head-on view fine whiskers nearly follow a pixel row. Resolve them
// with a denser grid so the outline has a continuous edge to follow.
const pixelScale = captureFront ? 4 : 2;
const rasterSide = CELL_SIZE * pixelScale;
function projectedFrame(samples) {
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const frame of samples) for (const positions of frame) {
        for (let offset = 0; offset < positions.length; offset += 3) {
            const x = positions[offset];
            const y = positions[offset + 1];
            const z = positions[offset + 2];
            const u = x * screenRight.x + y * screenRight.y + z * screenRight.z;
            const v = x * screenUp.x + y * screenUp.y + z * screenUp.z;
            minU = Math.min(minU, u);
            maxU = Math.max(maxU, u);
            minV = Math.min(minV, v);
            maxV = Math.max(maxV, v);
        }
    }
    invariant(Number.isFinite(minU) && maxU > minU && maxV > minV, "animated model has invalid projected bounds");
    const width = maxU - minU;
    const height = maxV - minV;
    const available = rasterSide - FRAME_PADDING * 2 * pixelScale;
    return {
        centerU: (minU + maxU) / 2,
        centerV: (minV + maxV) / 2,
        scale: Math.min(available / width, available / height),
        projectedWidth: width,
        projectedHeight: height,
    };
}

function wrap01(value) {
    return value - Math.floor(value);
}

function textureSample(texture, u, v, shade, output, offset, tint) {
    const x = wrap01(u) * (texture.width - 1);
    const y = wrap01(v) * (texture.height - 1);
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = (x0 + 1) % texture.width;
    const y1 = (y0 + 1) % texture.height;
    const tx = x - x0;
    const ty = y - y0;
    const sample = (sx, sy, channel) => texture.pixels[(sy * texture.width + sx) * 4 + channel];
    for (let channel = 0; channel < 4; channel++) {
        const top = sample(x0, y0, channel) * (1 - tx) + sample(x1, y0, channel) * tx;
        const bottom = sample(x0, y1, channel) * (1 - tx) + sample(x1, y1, channel) * tx;
        const value = top * (1 - ty) + bottom * ty;
        output[offset + channel] = Math.max(0, Math.min(255, Math.round(
            petImpostorVertexColor(value, tint?.[channel] ?? 1, channel === 3) * texture.factor[channel] * (channel === 3 ? 1 : shade),
        )));
    }
}

function outlineCell(cell) {
    const source = Buffer.from(cell);
    for (let y = 0; y < rasterSide; y++) for (let x = 0; x < rasterSide; x++) {
        const offset = (y * rasterSide + x) * 4;
        if (source[offset + 3] > 0) continue;
        let coverage = 0;
        for (let dy = -OUTLINE_RADIUS; dy <= OUTLINE_RADIUS; dy++) {
            const sy = y + dy;
            if (sy < 0 || sy >= rasterSide) continue;
            for (let dx = -OUTLINE_RADIUS; dx <= OUTLINE_RADIUS; dx++) {
                const sx = x + dx;
                if (sx < 0 || sx >= rasterSide || (dx === 0 && dy === 0)) continue;
                coverage += source[(sy * rasterSide + sx) * 4 + 3];
            }
        }
        // Isolated subpixel tips must taper away. Giving one whisker sample
        // the full contour makes a row of dark dots at game size.
        if (coverage > 0) {
            cell[offset] = 19;
            cell[offset + 1] = 22;
            cell[offset + 2] = 28;
            cell[offset + 3] = Math.min(210, Math.round(coverage / 4));
        }
    }
}

// Light the actual skinned pose. Adjacent triangles share one light value
// at each joint, while separate indices retain hard plate and beak edges.
function poseLighting(positions, indices) {
    const mesh = new BufferGeometry();
    mesh.setAttribute("position", new BufferAttribute(positions, 3));
    mesh.setIndex(new BufferAttribute(indices, 1));
    mesh.computeVertexNormals();
    const normals = mesh.getAttribute("normal");
    const normal = new Vector3();
    const values = new Float32Array(normals.count);
    for (let i = 0; i < normals.count; i++) {
        normal.fromBufferAttribute(normals, i);
        if (normal.dot(cameraTowardViewer) < 0) normal.negate();
        values[i] = 0.8 + 0.23 * Math.max(0, normal.dot(lightDirection));
    }
    return values;
}

function rasterizeFrame(descriptors, sampled, frame) {
    const cell = Buffer.alloc(rasterSide * rasterSide * 4);
    const depth = new Float32Array(rasterSide * rasterSide);
    depth.fill(-Infinity);
    let triangles = 0;
    for (let meshIndex = 0; meshIndex < descriptors.length; meshIndex++) {
        const descriptor = descriptors[meshIndex];
        const positions = sampled[meshIndex];
        const count = positions.length / 3;
        const projected = new Float32Array(count * 3);
        for (let vertex = 0; vertex < count; vertex++) {
            const x = positions[vertex * 3];
            const y = positions[vertex * 3 + 1];
            const z = positions[vertex * 3 + 2];
            const u = x * screenRight.x + y * screenRight.y + z * screenRight.z;
            const v = x * screenUp.x + y * screenUp.y + z * screenUp.z;
            projected[vertex * 3] = (u - frame.centerU) * frame.scale + rasterSide / 2;
            projected[vertex * 3 + 1] = rasterSide / 2 - (v - frame.centerV) * frame.scale;
            projected[vertex * 3 + 2] = x * cameraTowardViewer.x + y * cameraTowardViewer.y + z * cameraTowardViewer.z;
        }
        const indices = descriptor.indices;
        const lights = poseLighting(positions, indices);
        const { colors } = descriptor;
        const tint = colors && new Array(colors.itemSize);
        for (let indexOffset = 0; indexOffset + 2 < indices.length; indexOffset += 3) {
            const ia = Number(indices[indexOffset]);
            const ib = Number(indices[indexOffset + 1]);
            const ic = Number(indices[indexOffset + 2]);
            const ax = projected[ia * 3];
            const ay = projected[ia * 3 + 1];
            const bx = projected[ib * 3];
            const by = projected[ib * 3 + 1];
            const cx = projected[ic * 3];
            const cy = projected[ic * 3 + 1];
            const area = edge(ax, ay, bx, by, cx, cy);
            if (Math.abs(area) < 1e-7) continue;
            triangles++;
            const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
            const maxX = Math.min(rasterSide - 1, Math.ceil(Math.max(ax, bx, cx)));
            const minY = Math.max(0, Math.floor(Math.min(ay, by, cy)));
            const maxY = Math.min(rasterSide - 1, Math.ceil(Math.max(ay, by, cy)));
            if (minX > maxX || minY > maxY) continue;

            const inverseArea = 1 / area;
            for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
                const px = x + 0.5;
                const py = y + 0.5;
                const wa = edge(bx, by, cx, cy, px, py) * inverseArea;
                const wb = edge(cx, cy, ax, ay, px, py) * inverseArea;
                const wc = 1 - wa - wb;
                if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue;
                const pixel = y * rasterSide + x;
                const z = wa * projected[ia * 3 + 2] + wb * projected[ib * 3 + 2] + wc * projected[ic * 3 + 2];
                if (z <= depth[pixel]) continue;
                const shade = wa * lights[ia] + wb * lights[ib] + wc * lights[ic];
                const u = wa * descriptor.uvs[ia * 2] + wb * descriptor.uvs[ib * 2] + wc * descriptor.uvs[ic * 2];
                const v = wa * descriptor.uvs[ia * 2 + 1] + wb * descriptor.uvs[ib * 2 + 1] + wc * descriptor.uvs[ic * 2 + 1];
                if (colors) for (let channel = 0; channel < colors.itemSize; channel++) {
                    tint[channel] = wa * colors.getComponent(ia, channel) + wb * colors.getComponent(ib, channel) + wc * colors.getComponent(ic, channel);
                }
                const strip = descriptor.affinity.getW(ia) * 255 >= 18.5;
                if (strip) {
                    if (!paintElement(descriptor.affinity, ia, ib, ic, wa, wb, wc, shade, cell, pixel * 4)) continue;
                    cell[pixel * 4 + 3] = 255;
                } else {
                    textureSample(descriptor.texture, u, v, shade, cell, pixel * 4, tint);
                    paintElement(descriptor.affinity, ia, ib, ic, wa, wb, wc, shade, cell, pixel * 4);
                }
                if (cell[pixel * 4 + 3] > 0) depth[pixel] = z;
            }
        }
    }
    outlineCell(cell);
    let occupiedPixels = 0;
    for (let offset = 3; offset < cell.length; offset += 4) occupiedPixels += cell[offset] > 0 ? 1 : 0;
    invariant(occupiedPixels >= MIN_OCCUPIED_PIXELS * pixelScale ** 2, `frame raster is too sparse (${occupiedPixels} pixels)`);
    return { cell, triangles, occupiedPixels };
}

async function buildAtlas(lodPath, turn = Math.atan2(1, .34) - Math.PI / 4, sockets) {
    const path = slash(relative(publicRoot, lodPath));
    const model = deliveries().get(path);
    const bytes = await loadCompanion(path);
    invariant(model?.low && bytes, `Missing battle companion ${path}`);
    const [gltf, materialTextures] = await Promise.all([loadThreeGltf(bytes), loadMaterialTextures(bytes, path)]);
    const clips = new Map(companionAnimations(gltf.animations).map((clip) => [clip.name, clip]));
    for (const frame of FRAMES) invariant(clips.has(frame.clip), `${lodPath}: missing authored clip ${frame.clip}`);
    let gesture, crossing;
    if (!captureFront) {
        const profile = petCombatModel({ id: model.id, evolutionStage: 0, rarity: "standard" });
        invariant(profile?.visualId === model.id, model.id + ": missing combat profile");
        const perform = createPetAttackMotion(gltf.scene, clips.get("idle"), model.id, profile.profile);
        invariant(perform, model.id + ": missing attack skeleton");
        // Measure in the same bind frame as PetModel3D, before turning the
        // camera. Keep one scale across all sixteen poses including flight.
        const idle = gltf.scene.getObjectByName("tail_flex_9") ? clips.get("idle") : undefined;
        const bounds = stablePetModelPresentationBounds(gltf.scene, idle);
        const flying = !!gltf.scene.getObjectByName("bat_wing_upperL");
        const { fitSize } = petPresentationTransform(bounds, profile.fit, flying);
        const height = riteRigHeight(profile);
        invariant(fitSize > .001 && Number.isFinite(fitSize), model.id + ": no measurable battle surface");
        const distance = WARFRONT_CELL_X * RITE_WORLD_SCALE * fitSize / height;
        crossing = time => perform(clips.get("gallop"), false, { distance, steps: 1, time });
        clips.set("attack", perform(clips.get("attack"), false));
        clips.set("cast", perform(clips.get("cast"), true));
        clips.set("idle_hitreact1", perform(clips.get("idle_hitreact1"), false));
        gesture = createPetCombatRigMotion([gltf.scene], true, model.id);
    }
    gltf.scene.rotation.y += model.yaw + turn;
    const descriptors = collectMeshDescriptors(gltf.scene, materialTextures, gltf.parser.associations);
    const mixer = new AnimationMixer(gltf.scene);
    const samples = FRAMES.map((frame) => sampleAnimatedFrame(
        gltf.scene,
        mixer,
        frame.clip === "gallop" ? crossing(frame.progress) : clips.get(frame.clip),
        frame.progress,
        descriptors,
        frame.clip === "cast" ? gesture : undefined,
    ));
    const frame = projectedFrame(samples);
    if (sockets) {
        // Use the same camera, animation sample and framing as the actual
        // atlas. One packed pair of UV bytes per frame, with V pointing up.
        const skin = sockets[model.id][1];
        const [count, mouth] = skin;
        invariant(descriptors.length === 1 && descriptors[0].position.count === count, model.id + ": stale cast skin");
        const project = vertex => samples.map(([positions]) => {
            const tip = new Vector3().fromArray(positions, 3 * vertex);
            if (vertex === mouth && skin[7] >= 0) tip.lerp(new Vector3().fromArray(positions, 3 * skin[7]), .5);
            const u = Math.round((.5 + (tip.dot(screenRight) - frame.centerU) * frame.scale / rasterSide) * 255);
            const v = Math.round((.5 + (tip.dot(screenUp) - frame.centerV) * frame.scale / rasterSide) * 255);
            invariant(u > 0 && u < 255 && v > 0 && v < 255, model.id + ": off-atlas casting point " + vertex);
            return u + 256 * v;
        });
        // petCastVertex selects a surface vertex, even for learned moves.
        // Keep only the parts that this particular rig actually has.
        const parts = {};
        for (const vertex of new Set(skin.slice(2, 7))) {
            if (vertex >= 0 && vertex !== mouth) parts[vertex] = project(vertex);
        }
        return { lip: project(mouth), parts };
    }
    const atlas = Buffer.alloc(ATLAS_WIDTH * ATLAS_HEIGHT * 4 * pixelScale ** 2);
    const occupiedPixels = [];
    let trianglesPerFrame = 0;
    for (let frameIndex = 0; frameIndex < FRAMES.length; frameIndex++) {
        const raster = rasterizeFrame(descriptors, samples[frameIndex], frame);
        trianglesPerFrame = Math.max(trianglesPerFrame, raster.triangles);
        occupiedPixels.push(Math.round(raster.occupiedPixels / pixelScale ** 2));
        const cellX = frameIndex % COLUMNS;
        const cellY = Math.floor(frameIndex / COLUMNS);
        for (let row = 0; row < rasterSide; row++) {
            const sourceStart = row * rasterSide * 4;
            const targetStart = ((cellY * rasterSide + row) * ATLAS_WIDTH * pixelScale + cellX * rasterSide) * 4;
            raster.cell.copy(atlas, targetStart, sourceStart, sourceStart + rasterSide * 4);
        }
    }
    mixer.stopAllAction();
    const webp = await sharp(atlas, { raw: { width: ATLAS_WIDTH * pixelScale, height: ATLAS_HEIGHT * pixelScale, channels: 4 } })
        .resize(ATLAS_WIDTH, ATLAS_HEIGHT)
        .webp({ quality: captureFront ? 57 : 92, alphaQuality: captureFront ? 60 : 100, effort: captureFront ? 6 : 5, smartSubsample: true })
        .toBuffer();
    const webpMetadata = await sharp(webp).metadata();
    invariant(
        webpMetadata.width === ATLAS_WIDTH
            && webpMetadata.height === ATLAS_HEIGHT
            && webpMetadata.hasAlpha,
        `encoded atlas lost its ${ATLAS_WIDTH}x${ATLAS_HEIGHT} alpha surface`,
    );
    const durationByClip = Object.fromEntries(
        [...new Set(FRAMES.map((item) => item.clip))].map((name) => [name, round(clips.get(name).duration)]),
    );
    return {
        webp,
        paintedLodSha256: sha256(bytes),
        durationByClip,
        frameTimesSeconds: FRAMES.map((item) => round(clips.get(item.clip).duration * item.progress)),
        occupiedPixels,
        trianglesPerFrame,
        projectedAspect: round(frame.projectedWidth / frame.projectedHeight),
    };
}
function atlasPaths(sourceUrl) {
    invariant(sourceUrl.startsWith("/pet-models/") && !sourceUrl.includes("?"), `invalid source URL ${sourceUrl}`);
    const relativePath = sourceUrl.slice("/pet-models/".length).replace(/\.glb$/u, ".webp");
    invariant(relativePath.endsWith(".webp"), `source URL is not a GLB: ${sourceUrl}`);
    return {
        path: resolve(outputRoot, relativePath),
        url: `/pet-models/warfront-impostors/${slash(relativePath)}`,
    };
}

function lodPathFromUrl(lodUrl) {
    const pathname = new URL(lodUrl, "https://offline.invalid").pathname;
    const prefix = "/pet-models/warfront-lod/";
    invariant(pathname.startsWith(prefix), `LOD URL is outside certified bank: ${lodUrl}`);
    return resolve(lodRoot, pathname.slice(prefix.length));
}

async function writeStable(path, bytes) {
    if (argv.has("--preview")) path = resolve(clientRoot, "../.ci-evidence/pet-export", relative(clientRoot, path));
    await mkdir(dirname(path), { recursive: true });
    const content = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    try {
        if ((await readFile(path)).equals(content)) return;
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
    }
    // Stage complete bytes before replacement so a failed rebuild cannot
    // truncate an existing atlas or the full manifest.
    const temporary = `${path}.${process.pid}.tmp`;
    try {
        await writeFile(temporary, content);
        await rename(temporary, path);
    } finally {
        await unlink(temporary).catch((error) => { if (error.code !== "ENOENT") throw error; });
    }
}

function tsUrlManifest(entries) {
    const prefix = '/pet-models/';
    const rows = entries.map(entry => {
        invariant(typeof entry.sourceUrl === 'string' && entry.sourceUrl.startsWith(prefix), `${entry.sourceUrl}: unexpected impostor source prefix`);
        invariant(typeof entry.atlasSha256 === 'string' && /^[a-f0-9]{64}$/.test(entry.atlasSha256), `${entry.sourceUrl}: invalid certified atlas SHA-256`);
        return [entry.sourceUrl.slice(prefix.length), entry.atlasSha256.slice(0, 12)];
    });
    const ranges = [['legendary', 30], ['mythic', 16], ['rare', 50], ['standard', 50]];
    const excluded = ['roster/rare-1.glb', 'roster/standard-7.glb'];
    const extras = [
        'showdown-v2/rare-1.glb', 'showdown-v2/standard-7.glb',
        'showdown-v2/starter-fire-l.glb', 'showdown-v2/starter-lightning-l.glb',
        'starter-earth-l.glb', 'starter-earth-r.glb', 'starter-earth.glb', 'starter-fire-r.glb', 'starter-fire.glb',
        'starter-lightning-r.glb', 'starter-lightning.glb', 'starter-water-l.glb', 'starter-water-r.glb',
        'starter-water.glb', 'starter-wind-l.glb', 'starter-wind-r.glb', 'starter-wind.glb',
    ];
    const sources = ranges.flatMap(([rarity, count]) => Array.from({ length: count }, (_, index) => `roster/${rarity}-${index}.glb`)
        .sort().filter(source => !excluded.includes(source))).concat(extras);
    // Fail rather than losing or reassociating a future roster entry. Revision
    // hashes are positional, so the complete reviewed insertion order matters.
    invariant(rows.length === EXPECTED_SOURCE_COUNT && JSON.stringify(sources) === JSON.stringify(rows.map(([source]) => source)), 'Certified impostor source inventory/order changed; review compact ranges, exclusions and extras');
    const revisions = rows.map(([, revision]) => revision).join('');
    invariant(revisions.length === EXPECTED_SOURCE_COUNT * 12 && /^[a-f0-9]+$/.test(revisions), 'Certified impostor revisions must each contain twelve hexadecimal characters');
    return '/** Generated by scripts/generate-warfront-pet-impostors.mjs. Do not edit. */\n'
        + '// Exact readonly literal types are retained without repeating filenames in emitted JavaScript.\n'
        + `declare const _revisionRows: readonly [\n${rows.map(row => `    readonly ${JSON.stringify(row)}`).join(',\n')}\n];\n`
        + `const sources = (${JSON.stringify(ranges)} as const).flatMap(([rarity, count]) => Array.from({ length: count }, (_, index) => \`roster/\${rarity}-\${index}.glb\`).sort().filter(source => source !== ${JSON.stringify(excluded[0])} && source !== ${JSON.stringify(excluded[1])}));\n`
        + `const extras = ${JSON.stringify(extras)};\n`
        + `const revisions = ${JSON.stringify(revisions)}.match(/.{12}/g)!;\n`
        + 'export const WARFRONT_IMPOSTOR_ATLAS_REVISIONS = Object.fromEntries([...sources, ...extras].map((source, index) => [\n'
        + '    `/pet-models/${source}`, revisions[index],\n'
        + '])) as { readonly [Row in typeof _revisionRows[number] as `/pet-models/${Row[0]}`]: Row[1] };\n';
}

const lodManifest = JSON.parse(await readFile(lodManifestPath, "utf8"));
invariant(lodManifest.entries?.length === EXPECTED_SOURCE_COUNT, `expected ${EXPECTED_SOURCE_COUNT} certified LODs, found ${lodManifest.entries?.length ?? 0}`);
let selected = [...lodManifest.entries].sort((a, b) => a.sourceUrl.localeCompare(b.sourceUrl));
if (criticalOnly) selected = selected.filter((entry) => CRITICAL_SOURCE_URLS.has(entry.sourceUrl));
if (modelIds) {
    selected = selected.filter((entry) => modelIds.has(entry.sourceUrl.split("/").at(-1).slice(0, -4)));
    for (const id of modelIds) invariant(id && selected.some((entry) => entry.sourceUrl.endsWith(`/${id}.glb`)), `Requested model ${JSON.stringify(id)} is absent from the selected runtime inventory`);
}
invariant(selected.length > 0, "no Warfront LOD inputs selected");
if (criticalOnly && !modelFilter) invariant(selected.length === CRITICAL_SOURCE_URLS.size, "critical LOD inventory is incomplete");

// At 128px a tapered crest, talon or antler can thin to nothing before
// its last vertex. Keep the projected point if there is paint within a
// texel. Otherwise follow the nearest visible edge of this pose. Refuse
// a larger discrepancy, which indicates a stale atlas or wrong part.
function visibleRelease(uv, pose, alpha, id) {
    const left = (pose % COLUMNS) * CELL_SIZE;
    const top = Math.floor(pose / COLUMNS) * CELL_SIZE;
    const x = (uv & 255) / 255 * CELL_SIZE;
    const y = (1 - (uv >>> 8) / 255) * CELL_SIZE;
    let nearest = Infinity, edgeX = 0, edgeY = 0;
    for (let j = Math.max(0, Math.floor(y) - 3); j <= Math.min(CELL_SIZE - 1, Math.floor(y) + 3); j++) {
        for (let i = Math.max(0, Math.floor(x) - 3); i <= Math.min(CELL_SIZE - 1, Math.floor(x) + 3); i++) {
            if (alpha[(top + j) * ATLAS_WIDTH + left + i] < 96) continue;
            const distance = Math.hypot(i + .5 - x, j + .5 - y);
            if (distance < nearest) {
                nearest = distance;
                edgeX = i + .5;
                edgeY = j + .5;
            }
        }
    }
    if (nearest < 1) return uv;
    invariant(nearest <= 3, id + ": off-surface release in pose " + pose);
    // Leave half a texel toward the original tip, allowing for byte rounding.
    const u = (edgeX + .5 * (x - edgeX) / nearest) / CELL_SIZE;
    const v = 1 - (edgeY + .5 * (y - edgeY) / nearest) / CELL_SIZE;
    return Math.round(u * 255) + 256 * Math.round(v * 255);
}

// The sixteen poses share a camera. Measure the resting silhouette once
// and leave the pivot there while a runner is airborne or a wing unfolds.
function restingPivot(alpha, id) {
    const centres = [], soles = [];
    for (let i = 0; i < COLUMNS; i++) {
        let left = CELL_SIZE, right = 0, bottom = 0;
        for (let y = 0; y < CELL_SIZE; y++) for (let x = 0; x < CELL_SIZE; x++) {
            if (alpha[y * ATLAS_WIDTH + i * CELL_SIZE + x] <= 64) continue;
            left = Math.min(left, x);
            right = Math.max(right, x + 1);
            bottom = y + 1;
        }
        invariant(bottom && right > left, id + ": empty resting pose " + i);
        centres.push((left + right) / 2);
        soles.push(bottom);
    }
    function median(values) {
        const [, a, b] = values.sort((a, b) => a - b);
        return Math.round((a + b) / 2);
    }
    // Keep the lowest wingbeat clear of the ground. The minnow and eel
    // drift slightly above their mark, even at the bottom of the stroke.
    const bat = id === "standard-18" || id === "rare-18";
    const swimmer = id === "standard-32" || id === "standard-34";
    const floor = bat || swimmer ? Math.max(...soles) + (bat ? 8 : 4) : median(soles);
    invariant(floor <= CELL_SIZE, id + ": resting pose has no room for its hover");
    return [median(centres) / CELL_SIZE, floor / CELL_SIZE];
}

const pivotsOnly = argv.has("--pivots") && !argv.has("--cast-origins");
if (pivotsOnly || argv.has("--cast-origins")) {
    invariant(selected.length === EXPECTED_SOURCE_COUNT && !captureFront, "Casting requires the full battle atlas");
    const { PET_CAST_SOCKETS } = await import("../src/generated/pet-cast-sockets.ts");
    const manifest = JSON.parse(await readFile(jsonManifestPath, "utf8"));
    const atlases = new Map(manifest.entries.map(entry => [entry.sourceUrl, entry]));
    const lines = [
        "// Generated by generate-warfront-pet-impostors.mjs --cast-origins.",
        "// Texture-space mouth, packed as U + 256 * V for all sixteen poses.",
        "export const WARFRONT_CAST_UV: Readonly<Record<string, readonly number[]>> = {",
    ];
    const surfaces = [
        "// Other release points by battle skin vertex, in the same order as the atlas.",
        "export const WARFRONT_PART_UV: Readonly<Record<string, Readonly<Record<number, readonly number[]>>>> = {",
    ];
    const pivots = [
        "// Generated by generate-warfront-pet-impostors.mjs --pivots.",
        "// Normalized ground contact from the left and top of a painted cell.",
        "export const PET_ATLAS_PIVOTS: Readonly<Record<string, readonly [number, number]>> = {",
    ];
    let points = 0;
    for (const source of selected) {
        const id = source.sourceUrl.split("/").at(-1).slice(0, -4);
        const entry = atlases.get(source.sourceUrl);
        const file = await readFile(atlasPaths(source.sourceUrl).path);
        invariant(entry?.atlasSha256 === sha256(file) && entry.lodSha256 === source.lodSha256, id + ": stale atlas");
        const { data, info } = await sharp(file).extractChannel("alpha").raw().toBuffer({ resolveWithObject: true });
        invariant(info.width === ATLAS_WIDTH && info.height === ATLAS_HEIGHT && info.channels === 1, id + ": bad atlas size");
        pivots.push("    " + JSON.stringify(id) + ": " + JSON.stringify(restingPivot(data, id)) + ",");
        if (pivotsOnly) continue;
        const { lip, parts } = await buildAtlas(lodPathFromUrl(source.lodUrl), undefined, PET_CAST_SOCKETS);
        for (const row of [lip, ...Object.values(parts)]) {
            for (const [pose, uv] of row.entries()) row[pose] = visibleRelease(uv, pose, data, id);
        }
        lines.push("    " + JSON.stringify(id) + ": " + JSON.stringify(lip) + ",");
        if (Object.keys(parts).length) surfaces.push("    " + JSON.stringify(id) + ": " + JSON.stringify(parts) + ",");
        points += lip.length * (1 + Object.keys(parts).length);
    }
    const pivotFile = resolve(clientRoot, "src/generated/pet-atlas-pivots.ts");
    const pivotSource = [...pivots, "};", ""].join("\n");
    if (checkOnly) invariant((await readFile(pivotFile, "utf8")).replaceAll("\r\n", "\n") === pivotSource, "Battle atlas pivots are stale");
    else await writeStable(pivotFile, pivotSource);
    console.log("Verified " + selected.length + " resting pivots");
    if (pivotsOnly) process.exit(0);
    const file = resolve(clientRoot, "src/generated/pet-warfront-cast.ts");
    const output = [...lines, "};", "", ...surfaces, "};", ""].join("\n");
    if (checkOnly) invariant((await readFile(file, "utf8")).replaceAll("\r\n", "\n") === output, "Warfront casting points are stale");
    else await writeStable(file, output);
    console.log("Verified " + points + " atlas launch points");
    process.exit(0);
}

const results = [];
const startedAt = performance.now();
if (captureFront) {
    const { petCaptureFacing } = await import("../src/lib/pet-capture-facing.ts");
    for (const source of selected) {
        const id = source.sourceUrl.split("/").at(-1).slice(0, -4);
        const model = petCombatModel({ id, evolutionStage: 0, rarity: "standard" });
        invariant(model?.visualId === id, `Missing capture model for ${id}`);
        const lodPath = lodPathFromUrl(source.lodUrl);
        invariant(sha256(await readFile(lodPath)) === source.lodSha256, `${id}: certified LOD hash changed`);
        const built = await buildAtlas(lodPath, petCaptureFacing(id));
        const path = resolve(publicRoot, "pet-capture", `${id}.webp`);
        if (checkOnly) invariant((await readFile(path)).equals(built.webp), `Stale capture artwork for ${id}`);
        else await writeStable(path, built.webp);
    }
    console.log(`[pet-capture] ${checkOnly ? 'checked' : 'rendered'} ${selected.length} front-facing idle strips`);
    process.exit(0);
}
for (const [index, source] of selected.entries()) {
    const lodPath = lodPathFromUrl(source.lodUrl);
    const lodBytes = await readFile(lodPath);
    invariant(sha256(lodBytes) === source.lodSha256, `${source.sourceUrl}: certified LOD hash changed`);
    const built = await buildAtlas(lodPath);
    const output = atlasPaths(source.sourceUrl);
    const result = {
        sourceUrl: source.sourceUrl,
        lodUrl: source.lodUrl,
        lodSha256: source.lodSha256,
        paintedLodSha256: built.paintedLodSha256,
        atlasUrl: output.url,
        atlasSha256: sha256(built.webp),
        atlasBytes: built.webp.byteLength,
        width: ATLAS_WIDTH,
        height: ATLAS_HEIGHT,
        columns: COLUMNS,
        rows: ROWS,
        cellWidth: CELL_SIZE,
        cellHeight: CELL_SIZE,
        frames: FRAMES,
        frameTimesSeconds: built.frameTimesSeconds,
        clipDurationsSeconds: built.durationByClip,
        occupiedPixels: built.occupiedPixels,
        trianglesPerFrame: built.trianglesPerFrame,
        projectedAspect: built.projectedAspect,
    };
    if (checkOnly) {
        const existing = await readFile(output.path);
        invariant(existing.equals(built.webp), `${source.sourceUrl}: atlas is stale or non-reproducible`);
    } else {
        await writeStable(output.path, built.webp);
    }
    results.push(result);
    if (!quiet) console.log(`[${index + 1}/${selected.length}] ${source.sourceUrl} -> ${output.url} (${built.webp.byteLength} bytes)`);
}

// A filtered rebuild replaces only the requested atlas entries, preserving the
// rest of the certified bank and the full runtime manifest.
let manifestEntries = results;
if (!checkOnly && results.length < EXPECTED_SOURCE_COUNT) {
    let previousEntries = [];
    try { previousEntries = JSON.parse(await readFile(jsonManifestPath, "utf8")).entries ?? []; }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    const bySource = new Map(previousEntries.map(entry => [entry.sourceUrl, entry]));
    for (const result of results) bySource.set(result.sourceUrl, result);
    manifestEntries = [...bySource.values()].sort((a, b) => a.sourceUrl.localeCompare(b.sourceUrl));
}
const manifest = {
    revision: REVISION,
    generatedBy: "scripts/generate-warfront-pet-impostors.mjs",
    sourceLodRevision: lodManifest.revision,
    policy: {
        format: "webp",
        quality: 92,
        pixelScale,
        heading: -45,
        width: ATLAS_WIDTH,
        height: ATLAS_HEIGHT,
        columns: COLUMNS,
        rows: ROWS,
        cellSize: CELL_SIZE,
        framePadding: FRAME_PADDING,
        textureSampleSize: TEXTURE_SAMPLE_SIZE,
        outlineRadius: OUTLINE_RADIUS / pixelScale,
        viewTowardViewer: cameraTowardViewer.toArray().map((value) => round(value)),
        frames: FRAMES,
    },
    selectedCount: manifestEntries.length,
    complete: manifestEntries.length === EXPECTED_SOURCE_COUNT,
    entries: manifestEntries,
};
const jsonBytes = `${JSON.stringify(manifest, null, 2)}\n`;
// Filtered checks certify their selected atlases below and compare the full
// recorded map; their partial result is never emitted as a runtime inventory.
const tsUrlBytes = checkOnly && results.length < EXPECTED_SOURCE_COUNT ? null : tsUrlManifest(manifestEntries);
// Git may check generated text out with CRLF on Windows. Compare its logical
// content so a clean checkout passes the same certification as Linux CI.
const normalizeNewlines = (value) => value.replaceAll("\r\n", "\n");
if (checkOnly) {
    const existingJsonBytes = await readFile(jsonManifestPath, "utf8");
    const existingManifest = JSON.parse(existingJsonBytes);
    if (results.length === EXPECTED_SOURCE_COUNT) {
        invariant(normalizeNewlines(existingJsonBytes) === jsonBytes, "JSON impostor manifest is stale");
        invariant(normalizeNewlines(await readFile(tsUrlManifestPath, "utf8")) === tsUrlBytes, "Impostor URL revisions are stale");
    } else {
        const existingBySource = new Map(existingManifest.entries?.map((entry) => [entry.sourceUrl, entry]));
        for (const result of results) {
            invariant(
                JSON.stringify(existingBySource.get(result.sourceUrl)) === JSON.stringify(result),
                `${result.sourceUrl}: manifest entry is missing or stale`,
            );
        }
        invariant(
            normalizeNewlines(await readFile(tsUrlManifestPath, "utf8")) === tsUrlManifest(existingManifest.entries ?? []),
            "Impostor URL revisions are not synchronized with JSON",
        );
    }
} else {
    await writeStable(jsonManifestPath, jsonBytes);
    await writeStable(tsUrlManifestPath, tsUrlBytes);
}

if (!quiet) {
    const totalBytes = results.reduce((sum, entry) => sum + entry.atlasBytes, 0);
    console.log(`${checkOnly ? "Certified" : "Generated"} ${results.length} deterministic Warfront impostor atlases (${totalBytes} bytes) in ${round((performance.now() - startedAt) / 1000, 2)}s.`);
}
