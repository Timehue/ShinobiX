import { ARENA_IMPACT_LAG_MS, ARENA_MOVE_STEP_MS } from "./combat-presentation";
import type { BattleCue, CastFlight } from "./battlefield-cues";

// Frames are grounded at the same point. A lift is reserved for a true
// airborne pose. It is measured in the 160 px source cell, before board zoom.
type Key = readonly [ms: number, cell: number, lift?: number];
export type PoseTrack = readonly Key[];
// Every sheet ends with a dedicated run cycle. The residents and starters
// use all eight strides from the field, and other creatures have four.
export type SheetSize = 12 | 20 | 40;

const contact = ARENA_IMPACT_LAG_MS;
const jab: PoseTrack = [[0, 1], [contact - 35, 2], [contact + 36, 3], [210, 1], [285, 0]];
const kick: PoseTrack = [[0, 12], [contact - 32, 13], [184, 12], [247, 4], [303, 0]];
const knee: PoseTrack = [[0, 14], [46, 12, 5], [contact - 22, 15, 17], [165, 15, 9], [213, 14], [296, 0]];
const dash: PoseTrack = [[0, 1], [contact - 35, 2, 10], [156, 2, 5], [215, 1], [305, 0]];
const slam: PoseTrack = [[0, 6], [54, 6, 8], [contact - 14, 7], [204, 1], [311, 0]];
const counter: PoseTrack = [[0, 8], [contact - 28, 9, 5], [185, 8], [252, 1], [307, 0]];
// The blade should leave the hand on the first open-palm frame.
export const throwRelease = 58;
const sword: PoseTrack = [[0, 16], [39, 17], [contact - 18, 18], [189, 19], [296, 0]];
const thrust: PoseTrack = [[0, 20], [41, 21], [contact - 26, 22], [182, 23], [285, 0]];
const throwKnife: PoseTrack = [[0, 24], [26, 25], [throwRelease, 26], [152, 27], [289, 0]];
const finisher: PoseTrack = [[0, 28], [41, 29], [contact - 25, 30], [202, 31], [328, 0]];
const guardKeys = /^(shield|absorb|reflect|guard)$/;
const restorative = /^(buff|cleanse|heal)$/;

/** Close a short melee gap with the painting alone. Leave room for the
 * extended arm, the target and the anchor's own ten-pixel follow-through.
 * At long range the flying cut travels instead of crossing the whole board. */
export function meleeApproach(gap: number, width: number, targetWidth: number) {
    if (width <= 0 || gap > 4.5 * width) return 0;
    return Math.max(0, gap - width * 0.62 - targetWidth * 0.31 - 10);
}

export const dashStart = 33;
export const dashEnd = contact - 9;
export const dashRelease = contact + 40;
export const dashReturn = 285;
export const formRelease = 289;

/** A simultaneous shove should keep the struck pose. Both fighters can
 * step on the next action beat, even though recoil starts later than the swing. */
export function canStartStride(previous: BattleCue, at: number) {
    if (previous.kind === "move") return true;
    if (previous.kind === "ko") return false;
    if (previous.flight && at - previous.at < previous.flight.release) return false;
    const reaction = previous.kind === "heavy" || previous.kind === "hit"
        || previous.kind === "guard" || previous.kind === "heal";
    const actionStart = previous.at - (reaction ? ARENA_IMPACT_LAG_MS : 0);
    return at - actionStart >= 235;
}

/** A ranged gesture winds up at the caster's tile. The first open palm
 * and the moving projectile share an exact release time on both tiers. */
function rangedPoses(count: SheetSize, flight: CastFlight, key?: string): PoseTrack {
    const { release, impact } = flight;
    const sign = (fraction: number) => Math.round(release * fraction);
    const follow = Math.round(release + (impact - release) * 0.62);
    if (count === 40) {
        if (key === "throwable") return [
            [0, 24], [sign(0.52), 25], [release, 26], [follow, 27], [impact, 1], [impact + 150, 0],
        ];
        // Crossed guard, high seal, low seal, gather, then two open hands.
        return [
            [0, 4], [sign(0.18), 5], [sign(0.46), 28], [sign(0.72), 29],
            [release, 30], [follow, 7], [impact, key?.endsWith("60") ? 31 : 6],
            [impact + 100, 1], [impact + 188, 0],
        ];
    }
    if (count === 20) return [
        [0, 10], [sign(0.28), 6], [sign(0.72), 1], [release, 3],
        [impact, 10], [impact + 142, 0],
    ];
    return [[0, 1], [sign(0.34), 6], [release, 3], [impact, 1], [impact + 160, 0]];
}

export function poseTrack(count: SheetSize, cue: BattleCue, strike: number, runElapsed = 0): PoseTrack {
    if (cue.flight && (cue.kind === "cast" || cue.kind === "lunge")) {
        return rangedPoses(count, cue.flight, cue.key);
    }
    const starter = count === 40;
    const resident = count === 20;
    const steps = count === 12 ? 4 : 8;
    switch (cue.kind) {
        case "transform":
            // A short gathering pose, then open the silhouette as the seal breaks.
            return starter ? [[0, 5], [159, 6], [formRelease, 7], [495, 4], [680, 0]]
                : [[0, resident ? 10 : 1], [146, 6], [formRelease, 3], [501, 6], [684, 0]];
        case "move": {
            // Fast multi-hex paths can advance before a run cycle has ended.
            // Continue from that stride so each foot gets a turn to lead.
            const offset = Math.round(runElapsed * steps / ARENA_MOVE_STEP_MS);
            return Array.from({ length: steps + 1 }, (_, i): Key => {
                if (i === steps) return [ARENA_MOVE_STEP_MS, 0];
                const frame = (i + offset) % steps;
                return [i * ARENA_MOVE_STEP_MS / steps, count - steps + frame, steps === 4 && frame % 2 === 0 ? 6 : 0];
            });
        }
        case "lunge":
            if (cue.key === "throwable") return starter ? throwKnife : dash;
            if (cue.key === "pierce") return starter ? thrust : dash;
            if (starter && (cue.key === "weapon" || cue.key === "namedWeapon" || cue.key === "slash")) return sword;
            if (cue.key === "heavy" || cue.burst) return starter ? knee : slam;
            if (!starter) return resident ? [dash, counter, slam][strike % 3] : [dash, slam][strike % 2];
            return [jab, kick, knee][strike % 3];
        case "cast":
            if (guardKeys.test(cue.key ?? "")) return starter
                ? [[0, 5], [76, 4], [269, 0]] : [[0, 1], [64, 6], [278, 0]];
            if (resident) return [[0, 10], [contact - 22, 3], [224, 10], [313, 0]];
            if (!starter) return [[0, 1], [48, 6], [contact - 16, 3], [235, 1], [313, 0]];
            if (cue.key?.endsWith("60")) return finisher;
            if ((!cue.target && !cue.point) || restorative.test(cue.key ?? ""))
                return [[0, 6], [68, 5], [248, 6], [321, 0]];
            return [[0, 5], [54, 6], [contact - 16, 7], [213, 6], [305, 0]];
        case "guard":
            return [[0, starter ? 4 : 6], [192, 1], [246, 0]];
        case "heal":
            return starter ? [[0, 5], [167, 6], [315, 0]] : [[0, resident ? 10 : 6], [147, 3], [303, 0]];
        case "hit":
            return starter ? [[0, 8], [92, 9], [180, 4], [255, 0]] : [[0, 4], [126, 1], [245, 0]];
        case "heavy":
            return starter ? [[0, 8, 6], [125, 10], [246, 9], [328, 0]]
                : [[0, 4, 8], [98, 4], [156, resident ? 11 : 1], [245, 1], [325, 0]];
        case "ko":
            // The last painting is held until the defeated actor is removed.
            return starter ? [[0, 8, 6], [95, 9], [169, 10], [281, 11]]
                : [[0, 4, 5], [125, resident ? 11 : 1], [243, 5]];
    }
}

export function poseAt(track: PoseTrack, elapsed: number) {
    let i = 0;
    while (i + 1 < track.length && track[i + 1][0] <= elapsed) i++;
    const [, cell, lift = 0] = track[i];
    return { cell, lift, next: track[i + 1]?.[0] };
}
