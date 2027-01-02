import { Quaternion, Vector3, type SkinnedMesh } from "three";

// On long hanging tails the lowest part can be a fan of scales halfway
// down the tail, well below the last joint. Measure the painted surface in
// bind space once. Keep the extremes so the contact can move along the
// underside as the tail tilts. All lengths below are in skeleton space.
function measure(mesh: SkinnedMesh) {
    const { bones, boneInverses } = mesh.skeleton;
    const rest = (name: string) => {
        const inverse = boneInverses[bones.findIndex(node => node.name === name)];
        return inverse && new Vector3().setFromMatrixPosition(inverse).negate();
    };
    const seat = rest("pelvis"), foot = rest("hind_pawL");
    const base = rest("tail_1"), middle = rest("tail_2"), end = rest("tail_3");
    if (!seat || !foot || !base || !middle || !end || seat.y <= foot.y) return;
    const stride = seat.y - foot.y;
    if (Math.min(middle.y, end.y) > 1.2 * stride) return;
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    if (!position || !skinIndex || !skinWeight) return;

    const probes = [0, -.23, .23].map(slope => ({ slope, low: Infinity, tip: false, point: new Vector3() }));
    const vertex = new Vector3();
    for (let i = 0; i < position.count; i++) {
        if (position.getY(i) > .48 * stride || position.getZ(i) > base.z - .3 * stride) continue;
        let strongest = 0;
        for (let j = 1; j < 4; j++) {
            if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, strongest)) strongest = j;
        }
        const name = bones[skinIndex.getComponent(i, strongest)].name;
        if (name !== "tail_2" && name !== "tail_3") continue;
        vertex.fromBufferAttribute(position, i);
        for (const probe of probes) {
            const low = vertex.y + probe.slope * vertex.z;
            if (low >= probe.low) continue;
            probe.low = low;
            probe.tip = name === "tail_3";
            probe.point.copy(vertex).sub(probe.tip ? end : middle);
        }
    }
    if (!Number.isFinite(probes[0].low)) return;
    const mount = base.clone().sub(seat), first = middle.clone().sub(base), second = end.clone().sub(middle);
    const point = new Vector3(), hinge = new Vector3(), pitch = new Quaternion();
    const axis = new Vector3(1, 0, 0);
    return (position: Vector3, hips: Quaternion, root: Quaternion, lower: Quaternion, tip: Quaternion) => {
        hinge.copy(mount).applyQuaternion(hips).add(seat).add(position);
        let angle = 0;
        for (const probe of probes) {
            point.copy(probe.point);
            if (probe.tip) point.applyQuaternion(tip).add(second);
            point.applyQuaternion(lower).add(first).applyQuaternion(root);
            const reach = Math.max(.3 * stride, -point.z);
            const gap = (point.applyQuaternion(hips).y + hinge.y) / stride;
            if (gap >= .048) continue;
            // Begin to lift gradually. Only the base turns, leaving the
            // wave free to travel down the rest of the chain.
            const lift = gap < .012 ? .03 - gap : (.048 - gap) ** 2 / .072;
            angle = Math.max(angle, lift * stride / reach);
        }
        if (angle) root.premultiply(pitch.setFromAxisAngle(axis, Math.min(.38, angle)));
    };
}

const cache = new WeakMap<SkinnedMesh, ReturnType<typeof measure>>();

/** The keyed pose and the final spring pass share the same underside. */
export function petTailClearance(mesh: SkinnedMesh) {
    if (!cache.has(mesh)) cache.set(mesh, measure(mesh));
    return cache.get(mesh);
}
