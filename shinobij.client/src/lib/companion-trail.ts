import type { Character } from "../types/character";
import { petCombatModel } from "./pet-3d-models";
import type { FieldPetMotion } from "./field-pet-motion";

// Only the equipped companion appears. Reading a save must never assign a
// different pet or mutate an expedition, a training timer or the party.
export function travellingPet(character?: Pick<Character, "pets" | "activePetId" | "petBreeding">, now = Date.now()) {
    const id = character?.activePetId;
    if (!id || !Array.isArray(character.pets)) return;
    const session = character.petBreeding;
    if (session?.state === "breeding" && now < session.readyAt && session.parentIds?.includes(id)) return;
    const selected = character.pets.find(p => p?.id === id);
    if (selected && !selected.training && !selected.expedition) return petCombatModel(selected)?.visualId;
}

export type CompanionLeader = { x: number; y: number; tilePx: number; running: boolean };
export type CompanionPose = { x: number; y: number; heading: number; motion: FieldPetMotion; start: number };

type Point = Pick<CompanionPose, "x" | "y">;
const followDistance = .74;
const clearance = .66;

// Walk the recorded path backwards, including the initial step from the
// companion to the player. A fixed starting point keeps short stops stable.
function trailingPoint(path: Point[]) {
    let remaining = followDistance;
    for (let i = path.length - 2; i >= 0; i--) {
        const a = path[i + 1], b = path[i];
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length >= remaining) {
            if (i > 0) path.splice(0, i);
            const t = remaining / length;
            return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        }
        remaining -= length;
    }
    return path[0];
}

// On a U-turn the old path runs right under the player's feet. Take a
// short arc to the nearer side and rejoin the same route after the turn.
function passBeside(at: Point, target: Point, from: Point, pet: Point, distance: number) {
    const dx = target.x - at.x, dy = target.y - at.y;
    if (Math.hypot(dx, dy) >= clearance) return target;
    const ux = (at.x - from.x) / distance, uy = (at.y - from.y) / distance;
    const along = dx * ux + dy * uy;
    const side = (pet.y - at.y) * ux - (pet.x - at.x) * uy;
    const across = (side < -.001 ? -1 : 1) * Math.sqrt(Math.max(0, clearance ** 2 - along ** 2));
    return { x: at.x + along * ux - across * uy, y: at.y + along * uy + across * ux };
}

// Tile-space points keep the trail independent of camera pans and zoom.
export function companionTrail() {
    let previous: Point | undefined;
    let pose: CompanionPose;
    let target: Point;
    const path: Point[] = [];
    let last = 0;
    return function follow(leader: CompanionLeader, now: number, still = false) {
        const { x, y, running } = leader;
        const dt = Math.min(.75, Math.max(0, now - last) / 1000);
        last = now;
        if (!previous || Math.hypot(previous.x - x, previous.y - y) > 2.5 || still) {
            path.length = 0;
            previous = { x, y };
            pose = { x: x - .68, y: y + .19, heading: Math.PI / 4, motion: "idle", start: now };
            target = pose;
            path.push(target, previous);
            return pose;
        }
        const travelled = Math.hypot(x - previous.x, y - previous.y);
        if (travelled > .024) {
            const at = { x, y };
            path.push(at);
            target = passBeside(at, trailingPoint(path), previous, pose, travelled);
            previous = at;
        } else if (pose.motion === "idle") return pose;
        const dx = target.x - pose.x, dy = target.y - pose.y;
        const gap = Math.hypot(dx, dy);
        const moving = gap > .008;
        if (!moving && pose.motion === "idle") return pose;
        // A slow paint can put several walking steps into one sample. Allow
        // that distance before asking the companion to sprint to catch up.
        const behind = gap > Math.max(.65, dt * 3.6);
        const motion = moving ? running || behind ? "run" : "walk" : now - pose.start < 75 ? pose.motion : "idle";
        const fraction = moving ? Math.min(1, dt * (motion === "run" ? 9.2 : 5.7) / gap, 1 - Math.exp(-dt * 18)) : 0;
        const angle = Math.atan2(dx, dy);
        const turn = Math.atan2(Math.sin(angle - pose.heading), Math.cos(angle - pose.heading));
        pose = { x: pose.x + dx * fraction, y: pose.y + dy * fraction,
            heading: moving && Math.abs(turn) > .15 ? angle : pose.heading, motion,
            start: motion === pose.motion ? pose.start : now };
        return pose;
    };
}
