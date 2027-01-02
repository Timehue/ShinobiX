import { type Object3D, Vector3 } from "three";
import { createPetMouthTracker } from "./pet-mouth-anchor";
import type { WarfrontActionVisual } from "./pet-warfront-action-vfx";

/** The elemental projectile, its short trail and the featured move share
 * the same posed point. Keep separate samples for overlapping attacks
 * from a single pet and clear old releases on a replay seek. */
export function createWarfrontRigReleases() {
    let samples = new WeakMap<WarfrontActionVisual, ReturnType<typeof createPetMouthTracker>>();
    let previous = -1;
    return (scene: Object3D, action: WarfrontActionVisual, tick: number) => {
        if (tick < previous) samples = new WeakMap();
        previous = tick;
        let track = samples.get(action);
        if (!track) {
            track = createPetMouthTracker();
            samples.set(action, track);
        }
        const detach = action.technique.delivery === "melee" ? action.contact : action.start;
        return track(scene, action.actorId, action.contact, action.tx - action.ox, action.tz - action.oz,
            action.technique, tick >= detach);
    };
}

/** Track the receiving torso in the same frame as the striking limb. After
 * contact the burst stays at the point of impact as the target recoils. */
export function createWarfrontRigImpacts() {
    const torsos = new Map<string, Object3D>();
    let landed = new WeakMap<WarfrontActionVisual, Vector3>();
    const aim = new Vector3();
    let previous = -1;
    return {
        bind(id: string, model: Object3D | null) {
            const torso = model?.getObjectByName("chest") ?? model?.getObjectByName("thorax") ?? model?.getObjectByName("pelvis");
            if (torso) torsos.set(id, torso);
            else torsos.delete(id);
        },
        point(action: WarfrontActionVisual, tick: number) {
            if (tick < previous) landed = new WeakMap();
            previous = tick;
            if (action.effect !== "strike") return;
            const hit = landed.get(action);
            if (hit) return hit;
            const torso = torsos.get(action.targetId);
            if (!torso) return;
            const point = torso.getWorldPosition(tick >= action.contact ? new Vector3() : aim);
            if (tick >= action.contact) landed.set(action, point);
            return point;
        },
    };
}
