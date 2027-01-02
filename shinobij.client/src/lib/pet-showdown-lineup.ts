import type { ShowdownEvent, ShowdownPetView } from "./pet-showdown-api";
import { strideProgress } from "./pet-attack-stride";

type Member = Pick<ShowdownPetView, "id" | "ko" | "benched">;
type Swap = Extract<ShowdownEvent, { t: "switch" }>;

/** Who stands where. Fielded pets hold the front slots; sealed reserves wait
 *  offstage until a Beast Seal releases one into the vacated field mark. */
export interface Lineup {
    playerField: string[];
    playerBench: string[];
    enemyField: string[];
    enemyBench: string[];
}

// A KO stays in the match record even after a reserve has taken its place.
// The server sends roster order. Keep the lane the last handoff established
// so a pair never runs through each other when the round settles.
function field(team: readonly Member[], previous: readonly string[] = []) {
    const active = team.filter(p => !p.benched && !p.ko).map(p => p.id);
    const arrivals = active.filter(id => !previous.includes(id));
    const slots = previous.map(id => active.includes(id) ? id : arrivals.shift());
    return slots.filter(id => id !== undefined).concat(arrivals);
}

export function lineupFromState(state: { player: readonly Member[]; enemy: readonly Member[] }, previous?: Lineup): Lineup {
    return {
        playerField: field(state.player, previous?.playerField),
        playerBench: state.player.filter(p => p.benched && !p.ko).map(p => p.id),
        enemyField: field(state.enemy, previous?.enemyField),
        enemyBench: state.enemy.filter(p => p.benched && !p.ko).map(p => p.id),
    };
}

// A reinforcement event can identify an earlier casualty. Anchor it to a
// vacancy on the current field for both the camera and the incoming fighter.
export function fieldSwitch(lineup: Lineup, event: Swap, display: Record<string, { ko: boolean }>): Swap {
    if (!event.reinforcement) return event;
    const ids = event.side === "player" ? lineup.playerField : lineup.enemyField;
    if (ids.includes(event.outId) && display[event.outId]?.ko) return event;
    const vacant = ids.find(id => display[id]?.ko);
    return vacant ? { ...event, outId: vacant } : event;
}

/** Moves a pet between the field and bench lists of its side. The incoming
 *  pet inherits the outgoing pet's formation index and exact arena position. */
export function lineupAfterSwitch(lineup: Lineup, side: "player" | "enemy", outId: string, inId: string, reinforcement: boolean): Lineup {
    const fieldKey = side === "player" ? "playerField" : "enemyField";
    const benchKey = side === "player" ? "playerBench" : "enemyBench";
    const field = lineup[fieldKey].map((id) => (id === outId ? inId : id));
    if (!field.includes(inId)) field.push(inId);
    return {
        ...lineup,
        [fieldKey]: field,
        [benchKey]: lineup[benchKey]
            .filter((id) => id !== inId)
            .concat(!reinforcement && outId !== inId ? [outId] : []),
    };
}

export function lineupPets<T extends { id: string }>(team: T[], field: string[], bench: string[], mirror = false) {
    const ids = (mirror ? [...field].reverse() : field).concat(bench);
    return ids.map(id => team.find(p => p.id === id)).filter(p => p !== undefined);
}

// Losing a fighter changes the open lane, but the remaining pair
// still spans the full arena. Keep its camera and order deck together.
export function usesPairedLanes(lineup: Lineup) {
    return Math.max(lineup.playerField.length, lineup.enemyField.length) === 2;
}

export const FORMATION_SPEED = 7.2;

/** Shift the remaining line toward the open lane. Ease off the old
 * foothold and land on the new mark at the end of a complete stride. */
export function formationProgress(distance: number, elapsed: number) {
    return strideProgress(elapsed / Math.max(.32, distance / FORMATION_SPEED), false);
}
