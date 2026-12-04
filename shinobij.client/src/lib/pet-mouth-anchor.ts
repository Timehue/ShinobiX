import { type Object3D, type SkinnedMesh, Vector3 } from "three";

export const petCastModelName = (actorId: string) => `showdown-cast-model:${actorId}`;

type Mouth = { node: Object3D } | { mesh: SkinnedMesh; vertex: number };
const cache = new WeakMap<Object3D, Mouth>();

function remainsMounted(node: Object3D, group: Object3D): boolean {
    for (let parent: Object3D | null = node; parent; parent = parent.parent) {
        if (parent === group) return true;
    }
    return false;
}

/** The roster rigs have a head bone but no mouth socket. Pick the forward lip
 * on the head-weighted surface once, then sample just that skinned vertex. */
function findMouth(group: Object3D, towardX: number, towardZ: number): Mouth | undefined {
    const cached = cache.get(group);
    if (cached && remainsMounted("mesh" in cached ? cached.mesh : cached.node, group)) return cached;
    group.updateWorldMatrix(true, false);
    // SkinnedMesh refreshes its inverse bind transform in updateMatrixWorld.
    // Using only Object3D.updateWorldMatrix applies the actor's offset twice.
    group.updateMatrixWorld(true);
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
        for (const mesh of meshes) {
            const index = mesh.skeleton.bones.findIndex(bone => /^(?:.*[:|])?head$/i.test(bone.name));
            if (index < 0) continue;
            head ??= mesh.skeleton.bones[index];
            const { skinIndex, skinWeight } = mesh.geometry.attributes;
            if (!skinIndex || !skinWeight) continue;
            for (let i = 0; i < skinIndex.count; i++) {
                let weight = 0;
                for (let k = 0; k < 4; k++) {
                    if (skinIndex.getComponent(i, k) === index) weight += skinWeight.getComponent(i, k);
                }
                if (weight < .48) continue;
                mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
                const forward = point.x * towardX + point.z * towardZ;
                if (forward > best) { best = forward; mouth = { mesh, vertex: i }; }
            }
        }
        if (!mouth && head) mouth = { node: head };
    }
    if (mouth) cache.set(group, mouth);
    return mouth;
}

/** Scope lookups to the scene and cast, including a model still loading at release. */
export function createPetMouthTracker() {
    const world = new Vector3();
    let lastScene: Object3D | undefined, lastActor = "", lastCast = -1;
    let mouth: Mouth | undefined;
    return (scene: Object3D, actorId: string, cast: number, dx: number, dz: number): Vector3 | undefined => {
        if (!mouth || cast !== lastCast || actorId !== lastActor || scene !== lastScene) {
            const group = scene.getObjectByName(petCastModelName(actorId));
            mouth = group && findMouth(group, dx, dz);
            lastScene = scene; lastActor = actorId; lastCast = cast;
        }
        if (!mouth) return;
        if ("node" in mouth) return mouth.node.getWorldPosition(world);
        const { mesh, vertex } = mouth;
        mesh.updateWorldMatrix(true, false);
        mesh.updateMatrixWorld();
        const { skinIndex, skinWeight } = mesh.geometry.attributes;
        for (let k = 0; k < 4; k++) {
            if (skinWeight.getComponent(vertex, k) > 0) mesh.skeleton.bones[skinIndex.getComponent(vertex, k)].updateWorldMatrix(true, false);
        }
        return mesh.getVertexPosition(vertex, world).applyMatrix4(mesh.matrixWorld);
    };
}
