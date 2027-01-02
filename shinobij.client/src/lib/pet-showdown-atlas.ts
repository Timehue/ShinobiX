import { Vector3, type Camera } from "three";
import type { PetModelFrame } from "../components/PetModel3D";

const probe = new Vector3();

/** A lens can put the far fighter on the other side of the image from
 * the camera's world-space right axis. Face the projected opponent.
 * Hold the last heading while the two points line up on screen. */
export function showdownAtlasSign(camera: Camera, x: number, y: number, z: number, dx: number, dz: number, last: number) {
    const from = probe.set(x, y, z).project(camera).x;
    const to = probe.set(x + dx, y, z + dz).project(camera).x;
    return Math.abs(to - from) < .005 ? Math.sign(last) : to > from ? -1 : 1;
}

type Pose = Pick<PetModelFrame, "motion" | "casting" | "attackPhaseProgress" | "attackTravel" | "crossing" | "timeline">;

/** Both rig files failed. Sample the baked poses on the same beat as the
 * live rig. A long melee run takes two bounds, retraced facing the target. */
export function showdownAtlasFrame(f: Pose, height: number, downMs: number, reduced: boolean) {
    const motion = f.motion;
    if (motion === "dead") return reduced ? 14 : 12 + Math.min(2, Math.floor(downMs / 200));
    if (reduced) return 0;
    if (motion === "stagger") return 11;
    if (motion === "windup" || motion === "guard") return 8;
    if (motion === "strike") return f.casting ? 15 : 9;
    if (motion === "recover" && (f.casting || !f.attackTravel)) return 10;
    if (motion === "dash" || motion === "recover" || f.crossing) {
        const retreat = motion === "recover" || f.crossing?.retreat;
        const steps = f.crossing?.steps ?? ((f.attackTravel ?? 0) > height * 2 ? 2 : 1);
        const t = f.crossing?.time ?? f.attackPhaseProgress ?? 0;
        const frame = t >= 1 ? 3 : Math.floor(t * steps % 1 * 4);
        return 4 + (retreat ? 3 - frame : frame);
    }
    return Math.floor((f.timeline ?? 0) * 4) % 4;
}
