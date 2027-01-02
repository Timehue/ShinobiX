import { Matrix4, Quaternion, Vector3, type BufferGeometry, type Object3D, type SkinnedMesh } from "three";

type Supports = Map<string, number[]>;
const cache = new WeakMap<BufferGeometry, Supports>();

// As a joint turns, the contact moves from the palm to an edge. Sample
// the underside from several slopes once, then skin just those vertices.
export function finSupports(mesh: SkinnedMesh): Supports {
    const { geometry } = mesh;
    const cached = cache.get(geometry);
    if (cached) return cached;
    const { position, skinIndex, skinWeight, _affinity } = geometry.attributes;
    const slopes = [[0, 0]];
    const flipper = mesh.skeleton.bones.some(node => node.name === "front_pawL");
    const sides = flipper ? 16 : 8;
    for (const slope of flipper ? [.012, .12, .34, .72, 1.45] : [.25, .67, 1.45]) for (let i = 0; i < sides; i++) {
        const angle = i * 2 * Math.PI / sides;
        slopes.push([slope * Math.sin(angle), slope * Math.cos(angle)]);
    }
    const groups: Supports = new Map();
    const patches = mesh.skeleton.bones.map(bone => {
        const arm = /^curl_([0-3])_\d([LR])$/.exec(bone.name);
        const name = arm ? "curl_" + arm[1] + "_0" + arm[2]
            : bone.name.startsWith("front_") ? "front_upper" + bone.name.at(-1) : "";
        return { name, depth: slopes.map(() => Infinity), tips: [] as number[], edge: [] as number[] };
    });
    for (let i = 0; i < position.count; i++) {
        if (Math.round(_affinity.getW(i) * 255) >= 19) continue;
        let k = 0;
        for (let j = 1; j < 4; j++) if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, k)) k = j;
        const patch = patches[skinIndex.getComponent(i, k)];
        const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
        // A flat flipper rolls across its whole rim during a stroke.
        if (patch.name.startsWith("front_") && Math.abs(y) < .0001) patch.edge.push(i);
        for (let j = 0; j < slopes.length; j++) {
            const value = y + slopes[j][0] * x + slopes[j][1] * z;
            if (value >= patch.depth[j]) continue;
            patch.depth[j] = value;
            patch.tips[j] = i;
        }
    }
    for (const { name, tips, edge } of patches) {
        if (!tips.length) continue;
        const points = groups.get(name) ?? [];
        points.push(...new Set([...tips, ...edge]));
        groups.set(name, points);
    }
    cache.set(geometry, groups);
    return groups;
}

// Work in the actor's own space. The upper joint swings toward the
// horizon only as far as needed to keep the underside off the floor.
// This leaves the authored bend and the tip's follow-through intact.
export function createFinContact(surface: Object3D, outline: Object3D | null) {
    const root = surface.getObjectByName("root");
    const mesh = surface.getObjectByProperty("isSkinnedMesh", true) as SkinnedMesh | undefined;
    if (!root || !mesh?.geometry.attributes._affinity) return;
    const { bones, boneInverses } = mesh.skeleton;
    const height = (name: string) => -(boneInverses[bones.findIndex(bone => bone.name === name)]?.elements[13] ?? NaN);
    const seal = height("hind_pawL") > height("pelvis");
    const flippers = surface.getObjectByName("tail_flex_9") && surface.getObjectByName("front_upperL");
    if (!seal && !flippers && !surface.getObjectByName("curl_0_0L")) return;
    const groups = finSupports(mesh);
    const arms = Array.from(groups).flatMap(([name, points]) => {
        const joint = name && surface.getObjectByName(name);
        if (!joint || !joint.parent) return [];
        const end = name.startsWith("curl_") ? name.replace(/_0([LR])$/, "_3$1") : "front_paw" + name.at(-1);
        return [{ joint, parent: joint.parent, ink: outline?.getObjectByName(name),
            tip: surface.getObjectByName(end), saved: new Quaternion(), points }];
    });
    const belly = (seal && groups.get("")) || [];
    const inkRoot = outline?.getObjectByName("root");
    const toFloor = new Matrix4(), skin = new Matrix4(), turn = new Matrix4();
    // All limbs share the same bind, so compute the skin matrices once.
    // Each contact needs only the height component until the lowest
    // point is known. Keep the hot loop free of matrix allocations.
    const matrices = bones.map(() => new Matrix4());
    const { position, skinWeight, skinIndex } = mesh.geometry.attributes;
    const hinge = new Vector3(), point = new Vector3(), low = new Vector3(), axis = new Vector3();
    const swing = new Quaternion(), leading = new Vector3();
    const world = new Matrix4();
    const sample = (i: number) => {
        const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
        let h = 0;
        for (let j = 0; j < 4; j++) {
            const w = skinWeight.getComponent(i, j);
            if (!w) continue;
            const m = matrices[skinIndex.getComponent(i, j)].elements;
            h += w * (m[1] * x + m[5] * y + m[9] * z + m[13]);
        }
        return h;
    };
    let savedY: number | undefined;
    const restore = () => {
        if (savedY === undefined) return;
        for (const { joint, ink, saved } of arms) {
            joint.quaternion.copy(saved);
            ink?.quaternion.copy(saved);
        }
        root.position.y = savedY;
        if (inkRoot) inkRoot.position.y = savedY;
        savedY = undefined;
    };
    const apply = () => {
        restore();
        surface.updateWorldMatrix(true, false);
        surface.updateMatrixWorld(true);
        if (Math.abs(surface.matrixWorld.determinant()) < 1e-10) return;
        toFloor.copy(surface.matrixWorld).invert();
        skin.multiplyMatrices(toFloor, mesh.matrixWorld);
        world.multiplyMatrices(skin, mesh.bindMatrixInverse);
        for (let j = 0; j < matrices.length; j++) {
            matrices[j].multiplyMatrices(world, bones[j].matrixWorld).multiply(boneInverses[j]).multiply(mesh.bindMatrix);
        }
        let lift = 0;
        for (const i of belly) lift = Math.max(lift, .0005 - sample(i));
        for (const { joint, parent, ink, points, saved, tip } of arms) {
            saved.copy(joint.quaternion);
            hinge.setFromMatrixPosition(joint.matrixWorld).applyMatrix4(toFloor);
            hinge.y += lift;
            turn.multiplyMatrices(toFloor, parent.matrixWorld).invert();
            // Lift in the limb's own plane. As contact rolls from one
            // side to the other, the tip keeps its direction of travel.
            if (tip) leading.setFromMatrixPosition(tip.matrixWorld).applyMatrix4(toFloor).sub(hinge).setY(0).normalize();
            // The first turn can bring a different part of a curl into
            // contact. Recheck only the chain that moved.
            for (let pass = 0; pass < 3; pass++) {
                const clearance = .0036;
                // Ease the last part of the approach into contact. A hard
                // stop makes a long tip flick as soon as it leaves the floor.
                const band = pass ? 0 : Math.min(.1, .12 * Math.max(0, hinge.y));
                let depth = clearance + band;
                let at = -1;
                for (const i of points) {
                    const h = lift + (pass === 0 ? sample(i) : mesh.getVertexPosition(i, point).applyMatrix4(skin).y);
                    if (h < depth) { at = i; depth = h; }
                }
                if (at < 0) break;
                mesh.getVertexPosition(at, low).applyMatrix4(skin);
                low.y = depth;
                low.sub(hinge);
                const projected = tip ? low.dot(leading) : 0;
                const horizontal = Math.hypot(low.x, low.z);
                const aligned = projected > .4 * horizontal;
                const radius = aligned ? projected : horizontal;
                if (radius < .0001) break;
                const gap = clearance - depth;
                const target = gap >= band ? clearance : depth + (band + gap) ** 2 / (4 * band);
                const sine = (target - hinge.y) / Math.hypot(radius, low.y);
                const angle = Math.asin(Math.max(-1, Math.min(1, sine))) - Math.atan2(low.y, radius);
                if (angle <= .00001) break;
                const dir = aligned ? leading : low;
                axis.set(-dir.z, 0, dir.x).transformDirection(turn);
                joint.quaternion.premultiply(swing.setFromAxisAngle(axis, Math.min(.6, angle)));
                joint.updateMatrixWorld(true);
            }
            ink?.quaternion.copy(joint.quaternion);
        }
        savedY = root.position.y;
        root.position.y += lift;
        if (inkRoot) inkRoot.position.y = root.position.y;
    };
    return { apply, restore };
}
