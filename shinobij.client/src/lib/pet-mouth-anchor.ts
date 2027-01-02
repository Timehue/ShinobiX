import { BackSide, Box3, Matrix4, type Object3D, type SkinnedMesh, Vector3 } from "three";
import { petCastSkin, petCastVertex, type PetCastAction, type PetCastSkin } from "./pet-cast-sockets";

export const petCastModelName = (actorId: string) => `showdown-cast-model:${actorId}`;

type Mouth = { node: Object3D } | { mesh: SkinnedMesh; vertex: number };
const cache = new WeakMap<Object3D, Mouth>();

// Legacy authoring rigs only. The delivered models use exact sweep vertices.
// Reviewed against the painted surface from the front and side. Coordinates
// are fractions of the neutral model bounds (side, height, forward).
const reviewedMouths: Record<string, readonly [number, number, number]> = {
    // 2026-12-11 audit of every pet in its turned battle frame: the automatic
    // pick found headbands, eyes, or (on birds) the chest. Front of the mouth/beak.
    "standard-0": [.637, .500, .975], // Red Fox, under the snout tip (the jaw band found the headband)
    "standard-16": [.578, .591, 1], // headband
    "standard-21": [.592, .563, 1], // headband
    "standard-40": [.580, .630, 1], // headband
    "standard-45": [.513, .617, 1], // eye
    "rare-0": [.435, .572, 1], // headband
    "rare-1": [.608, .717, .942], // Frost Hare, crown of the head
    "rare-2": [.692, .679, 1], // eye
    "rare-3": [.501, .762, 1], // chest; beak tip
    "rare-17": [.228, .621, 1], // eye; hooked beak
    "rare-18": [.554, .643, .981], // brow
    "rare-27": [.499, .760, 1], // chest; beak tip
    "rare-29": [.366, .593, 1], // eye
    "rare-35": [.354, .731, 1], // eye; beak
    "rare-37": [.671, .547, 1], // eye; beak
    "rare-41": [.653, .667, .998], // eye mask
    "legendary-10": [.255, .690, 1], // Void Raven, chest; beak tip
    "legendary-11": [.737, .577, 1], // eye; end of the snout
    "legendary-15": [.327, .534, 1], // eye; jaw
    "starter-fire-r": [.403, .537, .999], // Ember Wolf, mid-face; snout
    "starter-wind-r": [.653, .549, 1], // forehead; beak
    "standard-13": [.502, .377, .970], // Iron Beetle, between the mandibles
    "standard-31": [.530, .378, .941], // Pebble Crab
    "rare-13": [.491, .368, .750], // Steel Beetle, under the horn
    "rare-39": [.551, .757, .977], // Drift Albatross, end of its hooked beak
    "rare-47": [.749, .338, .972], // Quartz Aardvark, tip of its angled snout
    "legendary-3": [.493, .625, .990], // Spirit Deer
    "legendary-5": [.551, .629, .968], // Azure Kirin
    "legendary-20": [.516, .615, .842], // Abyss Kraken, below the facial crown
    "mythic-4": [.577, .527, .973], // Abyssal Oni Hound
};

function remainsMounted(node: Object3D, group: Object3D): boolean {
    for (let parent: Object3D | null = node; parent; parent = parent.parent) {
        if (parent === group) return true;
    }
    return false;
}

/** Prefer the front of the face near the jaw. Head skin weights can extend
 * into horns, whiskers, and even the Iron Beetle's front feet. With `frame`,
 * the model is measured in that object's space instead of the world's. */
function findMouth(group: Object3D, towardX: number, towardZ: number, visualId?: string, frame?: Object3D): Mouth | undefined {
    const cached = cache.get(group);
    if (cached && remainsMounted("mesh" in cached ? cached.mesh : cached.node, group)) return cached;
    group.updateWorldMatrix(true, false);
    // SkinnedMesh refreshes its inverse bind transform in updateMatrixWorld.
    // Using only Object3D.updateWorldMatrix applies the actor's offset twice.
    group.updateMatrixWorld(true);
    const local = frame && new Matrix4().copy(frame.matrixWorld).invert();
    const meshes: SkinnedMesh[] = [];
    let socket: Object3D | undefined;
    group.traverse(node => {
        if (/^(mouth|muzzle|beak)([_ -]?socket)?$/i.test(node.name)) socket ??= node;
        const mesh = node as SkinnedMesh;
        if (mesh.isSkinnedMesh) meshes.push(mesh);
    });
    let mouth: Mouth | undefined;
    if (socket) mouth = { node: socket };
    else {
        const point = new Vector3();
        let best = -Infinity, head: Object3D | undefined;
        const bounds = new Box3();
        const candidates: { mesh: SkinnedMesh; points: number[] }[] = [];
        const reviewed = visualId && reviewedMouths[visualId];
        const length = Math.hypot(towardX, towardZ) || 1;
        const dx = towardX / length, dz = towardZ / length;
        for (const mesh of meshes) {
            const index = mesh.skeleton.bones.findIndex(bone => /^(?:.*[:|])?head$/i.test(bone.name));
            if (index < 0) continue;
            head ??= mesh.skeleton.bones[index];
            const { skinIndex, skinWeight } = mesh.geometry.attributes;
            if (!skinIndex || !skinWeight) continue;
            const points: number[] = [];
            for (let i = 0; i < skinIndex.count; i++) {
                if (!reviewed) {
                    let weight = 0;
                    for (let k = 0; k < 4; k++) {
                        if (skinIndex.getComponent(i, k) === index) weight += skinWeight.getComponent(i, k);
                    }
                    if (weight < .48) continue;
                }
                mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
                if (local) point.applyMatrix4(local);
                const side = point.x * dz - point.z * dx;
                const forward = point.x * dx + point.z * dz;
                bounds.expandByPoint(point.set(side, point.y, forward));
                points.push(i, side, point.y, forward);
            }
            if (points.length) candidates.push({ mesh, points });
        }
        if (head && candidates.length) {
            const span = bounds.getSize(new Vector3());
            const width = Math.max(.00001, span.x), height = Math.max(.00001, span.y), depth = Math.max(.00001, span.z);
            head.getWorldPosition(point);
            if (local) point.applyMatrix4(local);
            const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
            const side = clamp(point.x * dz - point.z * dx, bounds.min.x + .33 * span.x, bounds.max.x - .33 * span.x);
            const jaw = clamp(point.y - .08 * span.y, bounds.min.y + .34 * span.y, bounds.min.y + .58 * span.y);
            for (const { mesh, points } of candidates) {
                for (let i = 0; i < points.length; i += 4) {
                    const offset = Math.abs(points[i + 1] - side) / width;
                    const rise = Math.abs(points[i + 2] - jaw) / height;
                    const reach = (points[i + 3] - bounds.min.z) / depth;
                    const score = reviewed
                        ? -(((points[i + 1] - bounds.min.x) / width - reviewed[0]) ** 2
                            + ((points[i + 2] - bounds.min.y) / height - reviewed[1]) ** 2 + (reach - reviewed[2]) ** 2)
                        : reach - 2 * Math.max(0, offset - .1) - 2.5 * Math.max(0, rise - .12);
                    if (score > best) { best = score; mouth = { mesh, vertex: points[i] }; }
                }
            }
        }
        if (!mouth && head) mouth = { node: head };
    }
    if (mouth) cache.set(group, mouth);
    return mouth;
}

interface Calibration {
    mesh: SkinnedMesh;
    skin?: PetCastSkin;
    mouth?: Mouth;
}

const calibrated = new WeakMap<Object3D, Calibration>();

/** Resolve each mounted skin once, before the first pose. The ink outline
 * shares the source geometry but has its own scale and is never a socket. */
export function calibratePetMouth(group: Object3D, yawOffset: number, visualId: string) {
    const last = calibrated.get(group);
    if (last && remainsMounted(last.mesh, group)) return;
    let surface: SkinnedMesh | undefined;
    group.traverse(node => {
        const mesh = node as SkinnedMesh;
        if (surface || !mesh.isSkinnedMesh || [mesh.material].flat().some(material => material.side === BackSide)) return;
        surface = mesh;
    });
    if (!surface) return;
    const skin = surface.geometry.attributes._affinity && petCastSkin(visualId, surface.geometry.attributes.position.count);
    if (skin) {
        calibrated.set(group, { mesh: surface, skin });
        return;
    }
    // Older scene graphs can have an extra group for the collapse pose.
    // Locate the imported scene below its fitting transform without counting
    // an assumed number of ancestors from the fighter.
    const ancestor = surface.parent;
    let rig: Object3D = ancestor && ancestor !== group ? ancestor : surface;
    while (rig.parent && rig.parent !== group && rig.parent.type !== "Group") rig = rig.parent;
    const mouth = findMouth(rig, -Math.sin(yawOffset), Math.cos(yawOffset), visualId, rig.parent ?? group);
    if (mouth) calibrated.set(group, { mesh: surface, mouth });
}

/** One pooled sample per effect. The release point of a detached shot is
 * latched once. A beam, live windup or physical strike keeps following the
 * posed skin. Remounting or recalling the fighter cannot re-use a stale rig. */
export function createPetMouthTracker() {
    const world = new Vector3(), upper = new Vector3();
    let lastScene: Object3D | undefined, lastActor = "", lastCast = -1;
    let owner: Object3D | undefined, mount: Calibration | undefined;
    let mouth: Mouth | undefined, latched = false;
    return (scene: Object3D, actorId: string, cast: number, dx: number, dz: number,
        action?: PetCastAction, detached = false): Vector3 | undefined => {
        if (cast !== lastCast || actorId !== lastActor || scene !== lastScene) {
            lastScene = scene; lastActor = actorId; lastCast = cast;
            latched = false;
            owner = undefined;
        }
        if (latched) return world;
        if (!mouth || !owner || !remainsMounted(owner, scene) || mount !== calibrated.get(owner)
            || !remainsMounted("mesh" in mouth ? mouth.mesh : mouth.node, owner)) {
            owner = scene.getObjectByName(petCastModelName(actorId));
            if (!owner) return undefined;
            mount = calibrated.get(owner);
            if (mount && !remainsMounted(mount.mesh, owner)) mount = undefined;
            mouth = mount?.skin
                ? { mesh: mount.mesh, vertex: petCastVertex(mount.skin, action) }
                : mount?.mouth ?? findMouth(owner, dx, dz);
        }
        if (!mouth) return undefined;
        latched = detached;
        if ("node" in mouth) return mouth.node.getWorldPosition(world);
        const { mesh, vertex } = mouth;
        mesh.updateWorldMatrix(true, false);
        mesh.updateMatrixWorld();
        const { skinIndex, skinWeight } = mesh.geometry.attributes;
        const palate = mount?.skin && vertex === mount.skin[1] ? mount.skin[7] : -1;
        for (let i = 0; i < (palate >= 0 ? 2 : 1); i++) {
            const index = i ? palate : vertex;
            for (let k = 0; k < 4; k++) {
                if (skinWeight.getComponent(index, k) > 0) {
                    mesh.skeleton.bones[skinIndex.getComponent(index, k)].updateWorldMatrix(true, false);
                }
            }
            mesh.getVertexPosition(index, i ? upper : world);
        }
        // Emit through the gap between the two moving surfaces. With a
        // closed bill these points meet on the painted beak seam.
        if (palate >= 0) world.lerp(upper, .5);
        return world.applyMatrix4(mesh.matrixWorld);
    };
}
