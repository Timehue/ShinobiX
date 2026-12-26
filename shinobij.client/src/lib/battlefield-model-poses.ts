import type { BattleCue } from "./battlefield-cues";
import type { ModelWeapon } from "../../../shared/model-medallions";
import { throwRelease, type PoseTrack } from "./battlefield-poses";
import { ARENA_IMPACT_LAG_MS as contact, ARENA_MOVE_STEP_MS } from "./combat-presentation";

// The first eight positions are the fighting stance, jab and blocks.
// Number the remaining rows consecutively so all actions can use the
// regular arena clock, including very short replay slots.
const seal = 8, healing = 16, run = 24, kneel = 40;
export function modelPoseCell(cell: number) {
    // This is the empty-handed, one-knee pose before the tracking tool appears.
    if (cell === kneel) return { page: "hunter", index: 5 } as const;
    if (cell >= run) return { page: "travel", index: 16 + cell - run } as const;
    if (cell >= healing) return { page: "healer", index: cell - healing } as const;
    if (cell >= seal) return { page: "jutsu", index: cell - seal } as const;
    return { page: "vanguard", index: cell } as const;
}

const recover: PoseTrack = [[0, healing], [51, healing + 1], [111, healing + 2], [220, healing + 3], [326, 0]];
const guard: PoseTrack = [[0, 4], [57, 5], [156, 6], [227, 4], [289, 0]];

// The first four painted cells are guard, load, contact and follow-through.
// A thrust retracts quickly. A chop commits later and has a longer recovery.
const armed: Record<ModelWeapon, PoseTrack> = {
    sword: [[0, 1], [contact - 20, 2], [164, 3], [229, 4], [292, 0]],
    spear: [[0, 1], [contact - 32, 2], [146, 3], [204, 7], [266, 0]],
    axe: [[0, 1], [contact - 10, 2], [185, 3], [269, 4], [341, 0]],
    staff: [[0, 1], [contact - 16, 2], [166, 3], [244, 4], [318, 0]],
    daggers: [[0, 1], [contact - 37, 2], [133, 3], [199, 4], [253, 0]],
    fan: [[0, 1], [contact - 22, 2], [175, 3], [241, 7], [303, 0]],
};
export function modelPoseTrack(cue: BattleCue, strike: number, runElapsed = 0, weapon?: ModelWeapon): PoseTrack {
    if (cue.flight && (cue.kind === "cast" || cue.kind === "lunge")) {
        const { release, impact } = cue.flight;
        const beat = (fraction: number) => Math.round(release * fraction);
        const follow = release + Math.round((impact - release) * 0.6);
        if (cue.key === "throwable" && weapon) return [
            [0, seal], [beat(0.5), seal + 1], [release, seal + 3], [follow, seal + 6], [impact + 90, 0],
        ];
        if (cue.key === "throwable") return [
            [0, 4], [beat(0.5), 5], [release, 6], [follow, 3], [impact + 90, 0],
        ];
        return [
            [0, seal], [beat(0.24), seal + 1], [beat(0.5), seal + 2], [beat(0.75), seal + 5],
            [release, seal + 7], [follow, seal + 3], [impact, seal + 6], [impact + 92, 4], [impact + 168, 0],
        ];
    }
    switch (cue.kind) {
        case "move": {
            const start = (cue.dir?.y ?? 0) < 0 ? run + 8 : run;
            const step = ARENA_MOVE_STEP_MS / 8;
            const offset = Math.round(runElapsed / step);
            return Array.from({ length: 9 }, (_, i) => [step * i, i === 8 ? 0 : start + (i + offset) % 8] as const);
        }
        case "lunge":
            if (weapon) return cue.key === "throwable"
                ? [[0, seal], [throwRelease, seal + 3], [170, seal + 6], [270, 0]] : armed[weapon];
            if (cue.key === "throwable") return [[0, 4], [throwRelease, 6], [170, 3], [270, 0]];
            if (cue.burst || cue.key === "heavy" || strike % 2 === 1)
                return [[0, 5], [51, 4], [contact - 18, 6], [183, 2], [232, 3], [302, 0]];
            return [[0, 1], [contact - 27, 2], [177, 3], [218, 4], [283, 0]];
        case "cast":
            if (/^(shield|absorb|reflect|guard)$/.test(cue.key ?? "")) return guard;
            if (/^(buff|cleanse|heal)$/.test(cue.key ?? "") || (!cue.point && !cue.target)) return recover;
            return [[0, seal + 4], [48, seal + 5], [contact - 12, seal + 3], [188, seal + 6], [305, 0]];
        case "guard": return guard;
        case "heal": return recover;
        case "hit": return [[0, 5], [100, weapon ? 6 : 4], [175, weapon ? 7 : 1], [242, 0]];
        case "heavy": return [[0, 5, 6], [94, weapon ? 6 : 5], [181, 4], [254, weapon ? 7 : 1], [322, 0]];
        case "ko": return [[0, 5, 5], [121, 4], [226, kneel]];
        case "transform": return [[0, seal], [140, seal + 2], [286, seal + 7], [479, 4], [650, 0]];
    }
}
