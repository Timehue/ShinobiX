import { BackSide, Box3, MathUtils, Matrix4, Vector3, type BufferGeometry, type Object3D, type SkinnedMesh, type Vector4 } from "three";
import { WARFRONT_MAX_FEET, collectWarfrontFeet, isPetFoot } from "./pet-warfront-footing";

type Sole = { index: number; center: Vector3; radius: number };
export type PetFootPad = { joint: Object3D; center: Vector3; radius: number };
const measured = new WeakMap<BufferGeometry, Sole[]>();

// A crab's ankle can stand half a unit above the ground. Project the
// underside of the claw itself. Scan the bind mesh once and share the
// resulting offsets between instances, never sharing the animated bones.
function soles(mesh: SkinnedMesh) {
    const geometry = mesh.geometry;
    const previous = measured.get(geometry);
    if (previous) return previous;
    const { position, skinIndex, skinWeight, _affinity: paint } = geometry.attributes;
    if (!position || !skinIndex || !skinWeight) return [];
    const groups: { box: Box3; samples: number[] }[] = [];
    const point = new Vector3();
    const bones = mesh.skeleton.bones;
    for (let i = 0; i < bones.length; i++) {
        if (isPetFoot(bones[i].name)) groups[i] = { box: new Box3(), samples: [] };
    }
    const result: Sole[] = [];
    if (groups.length) {
        for (let i = 0; i < position.count; i++) {
            if (paint && Math.round(paint.getW(i) * 255) >= 19) continue;
            for (let k = 0; k < 4; k++) {
                const part = groups[skinIndex.getComponent(i, k)];
                if (!part || skinWeight.getComponent(i, k) <= .5) continue;
                part.box.expandByPoint(point.fromBufferAttribute(position, i));
                part.samples.push(i);
                break;
            }
        }
        groups.forEach(({ box, samples }, index) => {
            if (!samples.length || result.length >= WARFRONT_MAX_FEET) return;
            const edge = box.min.y + .18 * (box.max.y - box.min.y);
            const footprint = new Box3();
            for (const i of samples) {
                if (position.getY(i) <= edge) footprint.expandByPoint(point.fromBufferAttribute(position, i));
            }
            const center = footprint.getCenter(new Vector3());
            center.y = box.min.y;
            center.applyMatrix4(mesh.bindMatrix).applyMatrix4(mesh.skeleton.boneInverses[index]);
            const radius = .84 * Math.max(footprint.max.x - footprint.min.x, footprint.max.z - footprint.min.z);
            result.push({ index, center, radius });
        });
    }
    measured.set(geometry, result);
    return result;
}

export function collectPetFootPads(body: Object3D): PetFootPad[] {
    let skin: SkinnedMesh | undefined;
    body.traverse(node => {
        const mesh = node as SkinnedMesh;
        if (skin || !mesh.isSkinnedMesh || [mesh.material].flat().some(material => material.side === BackSide)) return;
        skin = mesh;
    });
    if (!skin) return [];
    const bones = skin.skeleton.bones;
    if (!skin.geometry.attributes._affinity) {
        return collectWarfrontFeet(body).map(joint => ({ joint, center: new Vector3(), radius: 0 }));
    }
    return soles(skin).map(({ index, center, radius }) => ({ joint: bones[index], center, radius }));
}

export function petFootPoint(pad: PetFootPad, point: Vector3) {
    pad.joint.updateWorldMatrix(true, false);
    return point.copy(pad.center).applyMatrix4(pad.joint.matrixWorld);
}

/** Turn the world-space soles into soft spots on the existing shadow
 * plane. A lifted foot leaves no spot. The larger body shadow remains. */
export function createPetPadProjection() {
    const inverse = new Matrix4();
    const point = new Vector3();
    return (pads: readonly PetFootPad[], mark: Object3D, output: readonly Vector4[]) => {
        mark.updateWorldMatrix(true, false);
        inverse.copy(mark.matrixWorld).invert();
        const depth = point.setFromMatrixColumn(mark.matrixWorld, 1).length();
        const aspect = point.setFromMatrixColumn(mark.matrixWorld, 0).length() / depth;
        let active = 0;
        for (const pad of pads) {
            petFootPoint(pad, point).applyMatrix4(inverse);
            const weight = 1 - MathUtils.smoothstep(point.z / mark.scale.y, .012, .112);
            if (weight <= 0) continue;
            if (active === output.length) break;
            const radius = MathUtils.clamp(pad.radius * pad.joint.matrixWorld.getMaxScaleOnAxis() / depth, .105, .31);
            output[active++].set(point.x, point.y, radius, weight);
        }
        for (let i = active; i < output.length; i++) output[i].set(0, 0, 1, 0);
        return aspect;
    };
}
