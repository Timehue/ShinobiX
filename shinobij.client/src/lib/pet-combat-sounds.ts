import { primeGameAudio, type GameSfxCue } from "./game-audio";
import type { PetArenaStyle } from "./pet-arena-style";
import { petBattleElement, type PetBattleElement } from "./pet-element-vfx";

const elements: Record<PetBattleElement, GameSfxCue> = {
    Water: "duel-water", Fire: "duel-fire", Wind: "arena-gust",
    Earth: "duel-earth", Lightning: "duel-lightning", None: "impact-light",
};

/** The same physical gesture has the same material in both battle modes.
 * Save the downstroke for takeoff and the talons for contact. */
export function petStrikeSound(style?: PetArenaStyle): GameSfxCue {
    switch (style?.strike) {
        case "bite": case "coil": return "arena-bite";
        case "pounce": case "skitter": case "dive": case "swoop": return "arena-claw";
        case "swim": case "lash": return "duel-water";
        case "ram": case "slam": case "gore": return "arena-ram";
        case "palm": return "impact-heavy";
        default: return "impact-light";
    }
}

// The shared palm sample has a much stronger transient than the creature
// recordings. Match it to a ram so a basic punch cannot bury a signature.
export function petImpactGain(cue: GameSfxCue, gain: number) {
    return cue === "impact-heavy" ? gain * .4 : gain;
}

export function petElementSound(element: string, move = "", kind = ""): GameSfxCue {
    const material = petBattleElement(element);
    if (material === "Water" && (kind === "freeze" || /Frost|Icefall|Frozen|Glaci|Rime |Absolute Zero/.test(move))) {
        return "duel-fracture";
    }
    return elements[material];
}

export function primeArenaSounds() {
    primeGameAudio([...Object.values(elements), "impact-heavy", "duel-strike", "duel-vanish", "duel-collapse",
        "duel-fracture", "arena-draw", "arena-land", "arena-brace", "arena-restore", "arena-bite", "arena-wing",
        "arena-claw", "arena-ram", "arena-snarl", "command", "paper", "card-place", "victory-seal", "crowd"], true);
}
