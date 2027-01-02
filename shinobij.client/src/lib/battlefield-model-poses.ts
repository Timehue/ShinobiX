import type { BattleCue } from "./battlefield-cues";
import type { ModelWeapon } from "../../../shared/model-medallions";
import { throwRelease, type PoseTrack } from "./battlefield-poses";
import { ARENA_IMPACT_LAG_MS as contact, ARENA_MOVE_STEP_MS } from "./combat-presentation";

// Vanguard has four strike poses followed by flinch, recoil, stagger and defeat.
// Older revisions use the two empty-handed tracking poses before the
// feather appears. Their second row was painted for a different action.
const seal = 8, healing = 16, run = 24;
export function modelPoseCell(cell: number, reactions = true) {
    if (cell >= run) return { page: "travel", index: 16 + cell - run } as const;
    if (cell >= healing) return { page: "healer", index: cell - healing } as const;
    if (cell >= seal) return { page: "jutsu", index: cell - seal } as const;
    if (!reactions && cell >= 5) return { page: "hunter", index: cell === 7 ? 5 : 4 } as const;
    if (!reactions && cell === 4) cell = 0;
    return { page: "vanguard", index: cell } as const;
}

const recover: PoseTrack = [[0, healing], [51, healing + 1], [contact, healing + 2], [220, healing + 3], [326, 0]];

// The first four painted cells are guard, load, contact and follow-through.
// A thrust retracts quickly. A chop commits later and has a longer recovery.
const armed: Record<ModelWeapon, PoseTrack> = {
    sword: [[0, 1], [contact - 20, 2], [164, 3], [292, 0]],
    spear: [[0, 1], [contact - 32, 2], [146, 3], [266, 0]],
    axe: [[0, 1], [contact - 10, 2], [185, 3], [341, 0]],
    staff: [[0, 1], [contact - 16, 2], [166, 3], [318, 0]],
    daggers: [[0, 1], [contact - 37, 2], [133, 3], [253, 0]],
    fan: [[0, 1], [contact - 22, 2], [175, 3], [303, 0]],
};
export function modelPoseTrack(cue: BattleCue, strike: number, runElapsed = 0, weapon?: ModelWeapon, reactions = true): PoseTrack {
    // Older weapon sets have a low recovery pose. Keep the weapon in hand
    // through damage and only switch to the empty-handed kneel on defeat.
    if (weapon && !reactions) {
        if (cue.kind === "hit") return [[0, 4], [98, 3], [232, 0]];
        if (cue.kind === "heavy") return [[0, 4], [54, 3], [274, 4], [357, 0]];
        if (cue.kind === "ko") return [[0, 4], [65, 3], [241, 7]];
    }
    if (cue.flight && (cue.kind === "cast" || cue.kind === "lunge")) {
        const { release, impact } = cue.flight;
        const beat = (fraction: number) => Math.round(release * fraction);
        const follow = release + Math.round((impact - release) * 0.6);
        if (cue.key === "throwable") return [
            [0, seal], [beat(0.5), seal + 1], [release, seal + 3], [follow, seal + 6], [impact + 90, 0],
        ];
        return [
            [0, seal], [beat(0.24), seal + 1], [beat(0.5), seal + 2], [beat(0.75), seal + 5],
            [release, seal + 7], [follow, seal + 3], [impact, seal + 6], [impact + 168, 0],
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
            if (cue.key === "throwable") return [[0, seal], [throwRelease, seal + 3], [170, seal + 6], [270, 0]];
            if (weapon) return armed[weapon];
            if (cue.burst || cue.key === "heavy") return [[0, 1], [contact - 14, 2], [195, 3], [318, 0]];
            return [[0, 1], [contact - 27, 2], [strike % 2 ? 152 : 177, 3], [277, 0]];
        case "cast":
            if (cue.key === "heal") return recover;
            if (!cue.point && !cue.target) return [[0, seal], [55, seal + 4], [112, seal + 5], [281, 0]];
            return [[0, seal + 4], [48, seal + 5], [contact - 12, seal + 3], [188, seal + 6], [305, 0]];
        case "guard": return [[0, 0]];
        case "heal": return recover;
        case "hit": return [[0, 4], [98, 6], [232, 0]];
        case "heavy": return [[0, 4], [43, 5], [143, 6], [202, 7], [286, 6], [357, 0]];
        case "ko": return [[0, 4], [51, 5], [144, 6], [241, 7]];
        case "transform": return [[0, seal], [140, seal + 2], [286, seal + 7], [479, seal + 6], [650, 0]];
    }
}
