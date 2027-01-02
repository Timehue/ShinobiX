import type { Pet } from "../types/pet";
import { petVisualId } from "../data/pet-evolutions";
import type { PetModelFrame, PetModelMotion } from "../components/PetModel3D";
import type { petCareReaction } from "./pet-yard-interactions";
import { usesPetBill, usesPetFist, usesPetTalons } from "./pet-cast-sockets";

export type PetPreviewMove = {
    name: string; kind: string; cls?: unknown; element?: unknown; signature?: unknown; tier?: unknown;
};
export type PetPreviewCycle = "idle" | "walk" | "gallop" | "greeting";

export function petMotionLabels(pet: Pet): [PetPreviewCycle, string][] {
    const id = petVisualId(pet);
    const [idle, walk, run] = locomotion(id);
    return [
        ["idle", idle],
        ["walk", walk],
        ["gallop", run],
        ["greeting", "Greeting"],
    ];
}

function locomotion(id: string): [string, string, string] {
    if (["standard-18", "rare-18"].includes(id)) return ["Hover", "Glide", "Swoop"];
    if (["standard-11", "rare-6", "rare-11", "legendary-7"].includes(id)) return ["Idle", "Slither", "Surge"];
    if (["standard-32", "standard-34", "legendary-20", "legendary-18", "mythic-11", "starter-water-l"].includes(id)) {
        return ["Idle", "Swim", "Surge"];
    }
    if (["starter-water", "starter-water-r", "rare-31"].includes(id)) return ["Idle", "Paddle", "Surge"];
    if (["standard-1", "standard-8", "standard-19", "rare-1", "rare-8", "rare-19", "rare-42"].includes(id)) {
        return ["Idle", "Hop", "Leap"];
    }
    if (["standard-13", "rare-13", "standard-27", "standard-31"].includes(id)) return ["Idle", "Scuttle", "Dash"];
    return ["Idle", "Walk", "Run"];
}

// The inspector compresses anticipation, contact and recovery into one
// short take. Keep the same contact surface as the live command.
export function petPreviewDelivery(move: PetPreviewMove) {
    if (["heal", "cleanse", "weather", "protect", "buff", "haste", "move", "absorb", "barrier", "shield", "taunt", "redirect", "intercept"].includes(move.kind)) return "self";
    if (move.signature || move.tier === "signature") return "ranged";
    if (move.element === "None" || move.cls === "physical") return "melee";
    if (move.cls || move.tier === "basic") return "ranged";
    return ["crush", "wound", "push", "pull", "pivot", "lifesteal"].includes(move.kind) ? "melee" : "ranged";
}

/** A care response takes priority over a move. Both return to the selected
 * cycle and keep its clock stopped when the inspector is paused. */
export function petPreviewAction(cycle: PetPreviewCycle, take: number, age: number, move: PetPreviewMove | undefined,
    reaction: ReturnType<typeof petCareReaction> | null, visualId?: string) {
    const acting = take > 0 && age >= 0 && age < 1.4 && !reaction?.active ? move : undefined;
    let motion: PetModelMotion = cycle === "walk" || cycle === "gallop" ? "run" : cycle;
    if (reaction?.active) motion = reaction.motion;
    else if (acting) {
        if (["protect", "barrier", "shield", "absorb", "intercept"].includes(acting.kind)) motion = "guard";
        else if (acting.kind === "heal" || acting.kind === "cleanse") motion = "rest";
        else motion = age < .38 ? "windup" : age < .64 ? "strike" : "recover";
    }
    const previewGait = motion === "run" && (cycle === "walk" || cycle === "gallop") ? cycle : undefined;
    const progress = motion === "windup" ? age / .38 : motion === "strike" ? (age - .38) / .26
        : motion === "recover" ? (age - .64) / .76 : undefined;
    const delivery = acting && petPreviewDelivery(acting);
    const attack = acting && delivery && progress !== undefined
        ? { moveName: acting.name, moveKind: acting.kind, delivery } : undefined;
    const t = motion === "strike" ? 1 : motion === "recover" ? 1 - (progress ?? 0) : progress ?? 0;
    const reach = t * t * (3 - 2 * t);
    return {
        motion, previewGait, moving: !!previewGait, speed: previewGait === "walk" ? 1.4 : previewGait ? 4.8 : 0,
        moveName: acting?.name, moveKind: acting?.kind,
        casting: !!attack && delivery !== "melee", attackPhaseProgress: progress, contactPose: motion === "strike",
        plantedStrike: !!attack && delivery === "melee",
        billOpen: attack && visualId && usesPetBill(visualId, attack) ? reach : 0,
        talonReach: attack && visualId && usesPetTalons(visualId, attack) ? reach * (delivery === "ranged" ? .87 : 1) : 0,
        fistReach: attack && visualId && usesPetFist(visualId, attack) ? reach : 0,
        victorious: reaction?.victorious ?? false,
    } satisfies Partial<PetModelFrame>;
}
