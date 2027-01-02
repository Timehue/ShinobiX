import * as THREE from "three";
import { collectPetFootPads, petFootPoint } from "./pet-foot-pads";

export type PetModelPresentationBounds = Readonly<{
    /** Exact sampled bounds, retained as a safe fallback and diagnostic. */
    raw: THREE.Box3;
    /** Central visible-mass envelope used for presentation scale and centering. */
    fit: THREE.Box3;
    /** Sparse tips cannot lift the creature; meaningful low geometry still plants it. */
    groundY: number;
    /** A free swimmer needs room below its fluke for the power stroke. */
    swimming?: boolean;
}>;

const FIT_LOW = 0.02;
const FIT_HIGH = 0.98;
const GROUND_LOW = 0.005;
const MIN_ROBUST_SAMPLES = 128;
const MAX_SAMPLES_PER_MESH = 24_000;
const MIN_DEFORM_RATIO = 0.08;
const MAX_DEFORM_RATIO = 12;

function percentile(sorted: readonly number[], ratio: number): number {
    if (!sorted.length) return 0;
    const position = Math.max(0, Math.min(1, ratio)) * (sorted.length - 1);
    const lower = Math.floor(position);
    const upper = Math.ceil(position);
    if (lower === upper) return sorted[lower];
    return THREE.MathUtils.lerp(sorted[lower], sorted[upper], position - lower);
}

/**
 * Measures creature vertices rather than trusting raw Box3 extrema.
 *
 * Generated animal GLBs can contain a few proxy/cage vertices far outside the
 * visible body, while legitimate wings and tails also create sparse extrema.
 * A central percentile envelope therefore owns scale and horizontal centering,
 * and a more conservative lower percentile owns floor contact. The complete
 * mesh still renders; this only prevents sparse geometry from shrinking or
 * levitating the animal's readable mass.
 */
export function petModelPresentationBounds(root: THREE.Object3D, deformed = false): PetModelPresentationBounds {
    const raw = new THREE.Box3();
    const xs: number[] = [];
    const ys: number[] = [];
    const zs: number[] = [];
    const point = new THREE.Vector3();

    root.updateWorldMatrix(true, false);
    // SkeletonUtils clones retain the source bind matrix but start with a stale
    // bindMatrixInverse. updateWorldMatrix only refreshes Object3D matrices;
    // SkinnedMesh.updateMatrixWorld also refreshes the attached skin's inverse.
    // Measure after both, or rotated rigs (Celestial Lion) are grounded on the
    // wrong axis and lifted above the floor when their skin first renders.
    root.updateMatrixWorld(true);
    root.traverse((node) => {
        // The exporter loads the rig and the runtime sampler through separate
        // Three module instances. Mesh identity must survive that boundary.
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        const position = mesh.geometry.getAttribute("position");
        if (!position?.count) return;
        const stride = Math.max(1, Math.ceil(position.count / MAX_SAMPLES_PER_MESH));
        for (let index = 0; index < position.count; index += stride) {
            if (deformed && (mesh as THREE.SkinnedMesh).isSkinnedMesh) mesh.getVertexPosition(index, point);
            else point.set(position.getX(index), position.getY(index), position.getZ(index));
            point.applyMatrix4(node.matrixWorld);
            if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) continue;
            raw.expandByPoint(point);
            xs.push(point.x);
            ys.push(point.y);
            zs.push(point.z);
        }
    });

    if (raw.isEmpty()) {
        const zero = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3());
        return { raw: zero.clone(), fit: zero, groundY: 0 };
    }
    if (ys.length < MIN_ROBUST_SAMPLES) {
        return { raw, fit: raw.clone(), groundY: raw.min.y };
    }

    xs.sort((left, right) => left - right);
    ys.sort((left, right) => left - right);
    zs.sort((left, right) => left - right);
    const fit = new THREE.Box3(
        new THREE.Vector3(percentile(xs, FIT_LOW), percentile(ys, FIT_LOW), percentile(zs, FIT_LOW)),
        new THREE.Vector3(percentile(xs, FIT_HIGH), percentile(ys, FIT_HIGH), percentile(zs, FIT_HIGH)),
    );
    const groundY = Math.min(fit.min.y, percentile(ys, GROUND_LOW));
    return { raw, fit, groundY };
}

/**
 * Prefers the actual skinned creature while rejecting broken armature-space
 * calculations. A handful of legacy FBX-derived rigs expand roughly 100× when
 * skinning is evaluated; their stable bind-pose percentile envelope remains the
 * correct fallback.
 */
export function stablePetModelPresentationBounds(root: THREE.Object3D, idle?: THREE.AnimationClip): PetModelPresentationBounds {
    if (!idle) return measurePresentationBounds(root);
    const skin = root.getObjectByProperty("isSkinnedMesh", true) as THREE.SkinnedMesh | undefined;
    const painted = skin?.geometry.getAttribute("_affinity");
    // Coils are bound at full extension. Fit their resting curl once. For
    // other painted bodies keep the bind framing, even with a wing raised.
    const bounds = painted && !root.getObjectByName("tail_flex_9") ? measurePresentationBounds(root) : null;
    const pads = bounds ? collectPetFootPads(root) : [];
    const rear = root.getObjectByName("hind_pawL");
    const hips = root.getObjectByName("pelvis");
    const point = new THREE.Vector3();
    // A seal's rear flippers trail above its hips. Its belly supports the
    // body, even while the flippers are paddling.
    if (bounds && (root.getObjectByName("curl_0_0L")
        || (rear && hips && rear.getWorldPosition(point).y > hips.getWorldPosition(point).y))) {
        // The belly and curls are supported in the rig's own floor space.
        return { ...bounds, groundY: root.getWorldPosition(point).y };
    }
    if (bounds && !pads.length) return root.getObjectByName("fluke") ? { ...bounds, swimming: true } : bounds;

    const mixer = new THREE.AnimationMixer(root);
    try {
        mixer.clipAction(idle).play();
        mixer.setTime(bounds ? 0 : idle.duration * .25);
        if (!bounds) return measurePresentationBounds(root);
        // Narrow hooves can fall entirely below the lowest half-percent of
        // the mesh. Place the resting soles on the floor before the first
        // step. Never refit the body mid-stride.
        const groundY = Math.min(...pads.map(pad => petFootPoint(pad, point).y));
        return Number.isFinite(groundY) ? { ...bounds, groundY } : bounds;
    } finally {
        mixer.stopAllAction();
        mixer.uncacheRoot(root);
        root.updateMatrixWorld(true);
    }
}

function measurePresentationBounds(root: THREE.Object3D): PetModelPresentationBounds {
    const bind = petModelPresentationBounds(root, false);
    const deformed = petModelPresentationBounds(root, true);
    const bindLongest = Math.max(...bind.fit.getSize(new THREE.Vector3()).toArray());
    const deformedLongest = Math.max(...deformed.fit.getSize(new THREE.Vector3()).toArray());
    const ratio = deformedLongest / Math.max(0.001, bindLongest);
    return Number.isFinite(ratio) && ratio >= MIN_DEFORM_RATIO && ratio <= MAX_DEFORM_RATIO ? deformed : bind;
}

/** Keep the offline inspection camera and live renderer in the same units. */
export function petPresentationTransform(presentationBounds: PetModelPresentationBounds, fit: "longest" | "height", flying: boolean) {
    const size = presentationBounds.fit.getSize(new THREE.Vector3());
    const center = presentationBounds.fit.getCenter(new THREE.Vector3());
    const fitSize = flying ? Math.max(size.y, size.x * 0.69, size.z * 0.69)
        : fit === "longest" ? Math.max(size.x, size.y, size.z) : size.y;
    // Keep enough room for a bat's downstroke or a swimming tail. Folded
    // wings and fins give an unreliable measure of the lowest point.
    const height = flying || presentationBounds.swimming ? .08 * fitSize : -presentationBounds.groundY;
    const offset: [number, number, number] = [-center.x, height, -center.z];
    return { size, offset, fitSize: Math.max(.001, fitSize) };
}
