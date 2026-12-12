import { Matrix4, type Mesh, type Object3D, type SkinnedMesh, Vector3 } from "three";

/** A defensive ward sized to the pet that wears it, in the fighter's own units
 * (the frame its status rings and shells are drawn in). `radius` is the dome's
 * horizontal reach around the pet's vertical axis; `height` is its reach above
 * `base`. The dome is round about the vertical axis, so it still covers the pet
 * after it turns to face a new target. */
export interface PetWardFit {
    radius: number;
    height: number;
    base: number;
    /** The body itself, unpadded: its highest point and its farthest reach
     * from the vertical axis. Absent until the model has been measured. */
    body?: { top: number; reach: number };
}

/** The wards were drawn at one size for every pet: a domed radius of about
 * 1.36 starting 0.26 above the floor. Big and long pets poked out of them. A
 * measured ward never shrinks below that, so small pets look exactly as before. */
export const PET_WARD_BASE = 0.26;
export const PET_WARD_MIN_RADIUS = 1.36;
const MARGIN = 1.08;
const MAX_SAMPLES_PER_MESH = 8000;

const fits = new Map<string, { fit: PetWardFit; owner: Object3D }>();
const measured = new WeakMap<Object3D, Object3D>();
/** The measured ward for a fighter, or the classic one while its model loads. */
export function petWardFit(actorId: string | undefined): PetWardFit {
    return (actorId && fits.get(actorId)?.fit) || { radius: PET_WARD_MIN_RADIUS, height: PET_WARD_MIN_RADIUS, base: PET_WARD_BASE };
}

/** Smallest dome (an ellipsoid cap round about y, centred `base` above the
 * floor) that holds every point, from points given as [x, y, z, ...]. */
export function fitWardToPoints(points: ArrayLike<number>, base = PET_WARD_BASE): PetWardFit {
    let reach = 0, top = base;
    for (let i = 0; i < points.length; i += 3) {
        reach = Math.max(reach, Math.hypot(points[i], points[i + 2]));
        top = Math.max(top, points[i + 1]);
    }
    const a = Math.max(reach, 1e-4), b = Math.max(top - base, 1e-4);
    let worst = 0;
    for (let i = 0; i < points.length; i += 3) {
        const rise = Math.max(0, points[i + 1] - base);
        worst = Math.max(worst, (Math.hypot(points[i], points[i + 2]) / a) ** 2 + (rise / b) ** 2);
    }
    const grow = Math.sqrt(Math.max(1, worst)) * MARGIN;
    return {
        radius: Math.max(PET_WARD_MIN_RADIUS, a * grow),
        height: Math.max(PET_WARD_MIN_RADIUS, b * grow),
        base,
        body: { top, reach },
    };
}

/** The status auras were placed for a pet about this tall. */
const AURA_REFERENCE_TOP = 2.2;

/** Where a status aura sits on a pet of the measured size. Icons over the
 * head (stun, confuse, mark) follow the head up or down, so they neither sit
 * inside a big pet's face nor float far above a small one. Body auras only
 * grow, so they still wrap a large pet and look as they did on the rest. */
export function statusAuraPlacement(aura: { scale: number; y: number }, top: number, reach: number) {
    if (aura.y >= 1.5) return { y: aura.y * top / AURA_REFERENCE_TOP, scale: aura.scale };
    const grow = Math.max(1, top / AURA_REFERENCE_TOP, reach / 1.5);
    return { y: aura.y * Math.max(1, top / AURA_REFERENCE_TOP), scale: aura.scale * grow };
}

function firstMesh(group: Object3D): Object3D | undefined {
    let found: Object3D | undefined;
    group.traverse(node => { if (!found && (node as Mesh).isMesh) found = node; });
    return found;
}

function stillMounted(node: Object3D, group: Object3D): boolean {
    for (let at: Object3D | null = node; at; at = at.parent) if (at === group) return true;
    return false;
}

/** Measure the posed model under the fighter's cast group once it has loaded
 * (and again if the model is swapped). Call every frame; it returns at once
 * while the measured model is still mounted. The cast group carries the
 * presentation scale; its parents are the summon wrapper, which is at rest
 * once the pet stands, so the cast group's own scale maps to fighter units. */
export function measurePetWard(actorId: string, castGroup: Object3D) {
    const last = measured.get(castGroup);
    if (last && stillMounted(last, castGroup)) return;
    const anchor = firstMesh(castGroup);
    if (!anchor) return;
    castGroup.updateMatrixWorld(true);
    const toCast = new Matrix4().copy(castGroup.matrixWorld).invert();
    const scale = castGroup.scale.x || 1;
    const point = new Vector3();
    const points: number[] = [];
    let bad = 0;
    castGroup.traverse(node => {
        const mesh = node as Mesh;
        const position = mesh.isMesh ? mesh.geometry?.attributes.position : undefined;
        if (!position || !mesh.visible) return;
        const stride = Math.max(1, Math.ceil(position.count / MAX_SAMPLES_PER_MESH));
        const skinned = (mesh as SkinnedMesh).isSkinnedMesh;
        for (let i = 0; i < position.count; i += stride) {
            if (skinned) (mesh as SkinnedMesh).getVertexPosition(i, point);
            else point.fromBufferAttribute(position, i);
            point.applyMatrix4(mesh.matrixWorld).applyMatrix4(toCast).multiplyScalar(scale);
            // A skinned vertex read before its skeleton is ready comes back NaN,
            // and one NaN made the whole ward NaN: every shield drew at no size.
            if (Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z)) points.push(point.x, point.y, point.z);
            else bad++;
        }
    });
    // Measure again next frame until the pose reads cleanly.
    if (!points.length || bad > points.length / 3 * 0.02) return;
    const fit = fitWardToPoints(points);
    if (![fit.radius, fit.height, fit.body!.top, fit.body!.reach].every(Number.isFinite)) return;
    measured.set(castGroup, anchor);
    fits.set(actorId, { fit, owner: castGroup });
}

/** Forget a fighter's ward when its model leaves, unless another took its place. */
export function releasePetWard(actorId: string, castGroup: Object3D) {
    if (fits.get(actorId)?.owner === castGroup) fits.delete(actorId);
}
