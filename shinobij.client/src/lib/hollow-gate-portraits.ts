export const HOLLOW_GATE_HOUND_COMBAT = "/hollow-gate/hollow-hound-idle.webp";
export const HOLLOW_GATE_ALPHA_CINEMATIC = "/hollow-gate/hollow-hound-alpha-cinematic.webp";

export function hollowGateHoundCombatImage(sharedImages: Readonly<Record<string, string>>): string {
    return sharedImages["shrine:hollow-hound"]
        || sharedImages["shrine:tile-hollow-beast"]
        || HOLLOW_GATE_HOUND_COMBAT;
}

export function hollowGateAlphaCinematicImage(sharedImages: Readonly<Record<string, string>>): string {
    return sharedImages["shrine:hollow-hound-alpha-cinematic"]
        || HOLLOW_GATE_ALPHA_CINEMATIC;
}
