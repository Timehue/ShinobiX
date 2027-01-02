import * as THREE from 'three';
import { finSupports } from './pet-fin-contact';

/** A bounded skin sample used only during collapse, after the mixer and body
 * accents. Ground the visible mass rather than an imported skeleton's origin. */
export function petModelGroundY(surface: THREE.Object3D, exact: boolean | 1 = false): number | null {
    surface.updateWorldMatrix(true, true);
    surface.updateMatrixWorld(true);
    const heights: number[] = [], point = new THREE.Vector3();
    surface.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        if (node instanceof THREE.SkinnedMesh) node.skeleton.update();
        const positions = node.geometry.getAttribute('position');
        if (!positions) return;
        const stride = exact ? 1 : Math.max(1, Math.ceil(positions.count / 512));
        for (let i = 0; i < positions.count; i += stride) {
            node.getVertexPosition(i, point).applyMatrix4(node.matrixWorld);
            if (Number.isFinite(point.y)) heights.push(point.y);
        }
    });
    if (!heights.length) return null;
    heights.sort((a, b) => a - b);
    return heights[exact ? 0 : Math.floor((heights.length - 1) * .005)];
}

// Coils are bound straight along the length of the animal. A regular
// vertex stride can skip a thin tail segment completely. Retain the lowest
// point on both sides of every cross section, including the taper and tip.
// Only the rig changes over time, so clones can share these indices.
const underside = new WeakMap<THREE.BufferGeometry, number[]>();

function coilContacts(geometry: THREE.BufferGeometry) {
    const cached = underside.get(geometry);
    if (cached) return cached;
    const position = geometry.getAttribute('position');
    if (!position?.count) return [];
    const box = new THREE.Box3().setFromBufferAttribute(position as THREE.BufferAttribute);
    const length = Math.max(.001, box.max.z - box.min.z);
    const width = Math.max(.001, box.max.x - box.min.x);
    // A sweeping fluke can rotate past vertical, turning its top edge
    // into the first point of contact. Keep both extremes in each cell.
    const rows = 96, columns = 6;
    const low: number[] = [], high: number[] = [];
    // A flat foreflipper can share the belly's rest height. As it rolls
    // into a strike, its outer edge becomes the support. Preserve the
    // port and starboard tips even when they lose the height tie.
    const left: number[] = [], right: number[] = [];
    for (let i = 0; i < position.count; i++) {
        const z = Math.min(rows - 1, Math.floor((position.getZ(i) - box.min.z) / length * rows));
        const x = Math.min(columns - 1, Math.floor((position.getX(i) - box.min.x) / width * columns));
        const cell = z * columns + x;
        if (low[cell] === undefined || position.getY(i) < position.getY(low[cell])) low[cell] = i;
        if (high[cell] === undefined || position.getY(i) > position.getY(high[cell])) high[cell] = i;
        if (left[z] === undefined || position.getX(i) < position.getX(left[z])) left[z] = i;
        if (right[z] === undefined || position.getX(i) > position.getX(right[z])) right[z] = i;
    }
    const indices = Array.from(new Set([...low, ...high, ...left, ...right].filter(Number.isInteger)));
    underside.set(geometry, indices);
    return indices;
}

/** Sample the skinned underside in the actor's floor space. The neck
 * can lift a coil in an authored take. Keep that body planted during its
 * strike while allowing a real jump to clear the ground. */
export function createCoilGroundProbe(surface: THREE.Object3D) {
    const probes: Array<[THREE.Mesh, number[]]> = [];
    surface.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        const indices = coilContacts(node.geometry);
        if (node instanceof THREE.SkinnedMesh && node.geometry.attributes._affinity && surface.getObjectByName("front_pawL")) {
            // The foreflipper can be wider than its supporting coil. Sample
            // the underside as it rolls from tip to near edge.
            const pads = finSupports(node);
            probes.push([node, [...indices, ...(pads.get("front_upperL") ?? []), ...(pads.get("front_upperR") ?? [])]]);
        } else probes.push([node, indices]);
    });
    const floor = new THREE.Matrix4(), transform = new THREE.Matrix4(), point = new THREE.Vector3();
    return (parent: THREE.Object3D, planted = false) => {
        surface.updateWorldMatrix(true, false);
        surface.updateMatrixWorld(true);
        if (Math.abs(parent.matrixWorld.determinant()) < 1e-10) return 0;
        floor.copy(parent.matrixWorld).invert();
        let height = planted ? Infinity : 0;
        for (const [mesh, indices] of probes) {
            transform.multiplyMatrices(floor, mesh.matrixWorld);
            for (const i of indices) {
                mesh.getVertexPosition(i, point).applyMatrix4(transform);
                if (point.y < height) height = point.y;
            }
        }
        return Number.isFinite(height) && height !== 0 ? -height : 0;
    };
}

// Follow the floor from the pelvis to the taper. A heavy take can lever
// the whole animal onto a single tail tip. Keep its horizontal sweep and
// the chest's strike by stabilising the supporting segments.
export function createCoilBrace(surfaces: readonly (THREE.Object3D | null)[]) {
    const chains: THREE.Bone[][] = [];
    const saved: [THREE.Bone, THREE.Quaternion][] = [];
    for (const surface of surfaces) {
        const names = ["pelvis", "spine", "tail_1", "tail_flex_2", "tail_flex_3", "tail_2", "tail_flex_5", "tail_flex_6", "tail_3"];
        const chain = names.map(name => surface?.getObjectByName(name));
        if (!chain.every((node): node is THREE.Bone => node instanceof THREE.Bone)) continue;
        chains.push(chain);
        for (const bone of chain) saved.push([bone, bone.quaternion.clone()]);
    }
    const floor = new THREE.Matrix4(), local = new THREE.Matrix4();
    const neck = new THREE.Quaternion(), inverse = new THREE.Quaternion();
    let active = false;
    function restore() {
        if (!active) return;
        for (const [bone, rotation] of saved) bone.quaternion.copy(rotation);
        active = false;
    }
    function apply(parent: THREE.Object3D) {
        restore();
        if (!chains.length) return;
        parent.updateWorldMatrix(true, false);
        if (Math.abs(parent.matrixWorld.determinant()) < 1e-10) return;
        floor.copy(parent.matrixWorld).invert();
        for (const [bone, rotation] of saved) rotation.copy(bone.quaternion);
        active = true;
        for (const chain of chains) {
            const spine = chain[1];
            spine.getWorldQuaternion(neck);
            for (const joint of chain) {
                if (joint === spine) {
                    // Carry the original upper-body performance through
                    // the pelvis adjustment, including the authored yaw.
                    if (!spine.parent) continue;
                    spine.parent.getWorldQuaternion(inverse);
                    spine.quaternion.multiplyQuaternions(inverse.invert(), neck);
                    continue;
                }
                joint.updateWorldMatrix(true, false);
                const m = local.multiplyMatrices(floor, joint.matrixWorld).elements;
                // Align the ventral side with the arena. An authored bank
                // about Z would otherwise twist the fin through the floor.
                // Pass that impulse along the ground as a lateral sweep.
                const roll = Math.atan2(m[1], m[5]);
                const pitch = Math.atan2(m[9], Math.hypot(m[1], m[5]));
                joint.rotateZ(-roll);
                joint.rotateX(pitch);
                if (joint !== chain[0]) joint.rotateY(.5 * Math.sin(roll));
            }
        }
    }
    return { apply, restore };
}
