import { Quaternion, Vector3, type Object3D } from "three";

const up = new Vector3(0, 1, 0);
const ease = (t: number) => t * t * (3 - 2 * t);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const point = (bone: Object3D) => new Vector3().setFromMatrixPosition(bone.matrixWorld);
const orientation = (bone: Object3D) => bone.getWorldQuaternion(new Quaternion());
const align = (a: Vector3, b: Vector3) => new Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());

/** Turn over the old prints, then set each diagonal pair down on the new
 * heading. Use the actual posed joints: a pet can still be breathing,
 * rearing or gathering for an attack when its opponent changes lanes. */
export function createPetTurnSteps(surface: Object3D, outline: Object3D | null, supports: readonly string[]) {
    if (!supports.length) return null;
    const legs = supports.flatMap(name => {
        // Delivered skeletons preserve the bank's rotation and scale pivots
        // between the anatomical bones. Never pose those helper objects.
        const part = name.slice(0, name.lastIndexOf("_") + 1), side = name.slice(-1);
        const hock = part === "hind_" ? surface.getObjectByName("hock" + side) : null;
        const ankle = hock ?? surface.getObjectByName(name);
        const lower = surface.getObjectByName(part + "lower" + side);
        const upper = surface.getObjectByName(part + "upper" + side);
        if (!lower?.parent || !upper?.parent || !ankle?.parent) return [];
        const joints = [upper, lower, ankle].map(bone => ({
            bone, edge: outline?.getObjectByName(bone.name), saved: new Quaternion(),
        }));
        const alternating = name.startsWith("hind_") || name.startsWith("leg_mid_") || name.startsWith("leg_outer_");
        return [{ upper, lower, ankle, joints, first: name.endsWith("L") !== alternating }];
    });
    if (!legs.length) return null;
    let applied = false, span = 0, phase = 1;
    const restore = () => {
        if (!applied) return;
        for (const leg of legs) for (const { bone, edge, saved } of leg.joints) {
            bone.quaternion.copy(saved);
            edge?.quaternion.copy(saved);
        }
        applied = false;
    };
    const reset = () => { restore(); span = 0; phase = 1; };
    const advance = (yaw: number, goal: number, dt: number, limit = Math.PI, available = Infinity) => {
        if (dt <= 0) return yaw;
        if (phase >= 1) {
            span = wrap(goal - yaw);
            // Don't shuffle in response to tiny changes in the opponent's aim.
            if (Math.abs(span) < .045) return yaw;
        }
        const duration = .118 + .092 * Math.min(1, Math.abs(span) / 1.3);
        if (phase >= 1) {
            // Don't lift a diagonal pair just to cut off the turn on the
            // first frame of a run. A bound can turn while airborne.
            if (duration > available) return yaw;
            phase = 0;
        }
        // The derivative of smoothstep peaks at 1.5. Respect a stage's
        // per-frame turn limit even after a long frame or at fast speed.
        const next = Math.min(1, phase + Math.min(dt / duration, limit / (1.5 * Math.abs(span))));
        const delta = (ease(next) - ease(phase)) * span;
        phase = next;
        return yaw + delta;
    };

    function apply(pivot: Object3D) {
        if (phase <= 0 || phase >= 1 || !span || applied) return;
        pivot.updateWorldMatrix(true, true);
        const origin = point(pivot);
        const axis = up.clone().applyQuaternion(orientation(pivot));
        const size = Math.abs(span);
        const lag = Math.min(.38, .13 / Math.sqrt(size));
        const height = Math.min(.23, .058 + .22 * size);
        for (const { upper, lower, ankle, joints, first } of legs) {
            for (const { bone, saved } of joints) saved.copy(bone.quaternion);
            const lead = first === (span > 0);
            const t = Math.max(0, Math.min(1, (phase - (lead ? 0 : lag)) / (1 - lag)));
            // Unweight the pads before sweeping them round, and finish the
            // sweep just before they take the weight of the new stance.
            const swing = Math.max(0, Math.min(1, (t - .055) / .89));
            const correction = new Quaternion().setFromAxisAngle(axis, (ease(swing) - ease(phase)) * span);
            const hip = point(upper), knee = point(lower), foot = point(ankle);
            const a = knee.sub(hip), b = foot.clone().sub(hip).sub(a);
            const reach = a.length() + b.length();
            // Rotating the ankle AND its orientation holds the toes fixed
            // even on the dogs' and cats' long, sloping rear hocks.
            const target = foot.sub(origin).applyQuaternion(correction).add(origin).sub(hip)
                .addScaledVector(axis, Math.sin(Math.PI * t) ** 2 * height * reach);
            const length = Math.max(.00001, Math.min(reach, target.length()));
            const direction = target.normalize();
            const along = (length ** 2 + a.lengthSq() - b.lengthSq()) / (2 * length);
            const bend = Math.sqrt(Math.max(0, a.lengthSq() - along ** 2));
            const line = a.clone().add(b).normalize();
            const pole = a.clone().addScaledVector(line, -a.dot(line));
            if (pole.lengthSq() < 1e-10) {
                pole.set(0, 0, 1).applyQuaternion(orientation(pivot));
                pole.addScaledVector(line, -pole.dot(line));
            }
            pole.normalize().applyQuaternion(align(line, direction));
            const thigh = direction.clone().multiplyScalar(along).addScaledVector(pole, bend);
            const shin = direction.multiplyScalar(length).sub(thigh);
            const hipRotation = align(a, thigh).multiply(orientation(upper));
            const kneeRotation = align(b, shin).multiply(orientation(lower));
            const toeRotation = correction.multiply(orientation(ankle));
            upper.quaternion.copy(orientation(upper.parent!).invert().multiply(hipRotation));
            lower.quaternion.copy(orientation(lower.parent!).invert().multiply(kneeRotation));
            ankle.quaternion.copy(orientation(ankle.parent!).invert().multiply(toeRotation));
            for (const { bone, edge } of joints) edge?.quaternion.copy(bone.quaternion);
        }
        applied = true;
    }
    return { advance, apply, restore, reset };
}
