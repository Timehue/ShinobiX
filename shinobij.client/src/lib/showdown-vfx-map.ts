/*
 * The move -> painted-effect mapping, kept as a PURE module so it can be unit
 * tested. It used to live inside PetShowdownVfx.tsx next to three.js imports and
 * asset URLs, which made the single most important table in the VFX layer
 * impossible to assert on — and it was wrong in ways nobody could see: 20 of the
 * 25 move kinds ignored the caster's element entirely, five mechanically
 * different kinds shared one explosion, and every signature collapsed onto the
 * same sprite.
 */
/** Element tints. Every burst is tinted by the caster's element, which is what
 *  makes a Fire stun and a Water stun different objects — 20 of the 25 move
 *  kinds used to ignore element completely, so 80% of the game's moves painted
 *  the same grey-white sprite whatever cast them. */
export const VFX_ELEMENT_TINT: Record<string, string> = {
    Fire: "#ff8a45", Water: "#4fc3f7", Wind: "#7ff0d4",
    Lightning: "#ffe066", Earth: "#d8a86a", None: "#c9b8ff",
};

export function vfxElementTint(element: string): string {
    return VFX_ELEMENT_TINT[element] ?? VFX_ELEMENT_TINT.None;
}

// Celestial Lion's authored techniques blend Wind turquoise with the ivory
// and gold of its model. Common Wind moves retain their shared element tint.
const CELESTIAL_LION_MOVE_TINT: Readonly<Record<string, string>> = {
    "Zephyr Aegis": "#b7f9e8",
    "Galeclaw Pounce": "#8cebd2",
    "Tempest Roar": "#79e5d4",
    "Cloudborne Mending": "#d9fff2",
    "Skywing Leap": "#a6f4e2",
    "Celestial Tempest: Lion's Descent": "#91f5dc",
    "Gale Challenge": "#b4efe0",
};

export function celestialLionTechniqueTint(moveName: string): string | null {
    return CELESTIAL_LION_MOVE_TINT[moveName] ?? null;
}

export function vfxMoveTint(element: string, moveName: string): string {
    return celestialLionTechniqueTint(moveName) ?? vfxElementTint(element);
}

/** Every move kind the Showdown engine can put on an action event, including
 * the two synthesized commands. Keeping the presentation list exported makes
 * missing VFX a test failure instead of a silent generic fallback. */
export const SHOWDOWN_MOVE_VFX_KINDS = [
    "damage", "crush", "lifesteal", "push", "pull", "pivot",
    "dot", "burn", "wound", "stun", "freeze", "confuse", "debuff",
    "mark", "slow", "movelock", "buff", "haste", "move", "shield",
    "barrier", "absorb", "taunt", "heal", "weather", "protect", "cleanse",
    "guard", "rest",
] as const;

/** A unique motion grammar per mechanic. Element supplies color/material;
 * family supplies silhouette and movement, so readability never depends on
 * hue alone. */
// Numeric family ids keep the full per-mechanic grammar without shipping the
// same descriptive string dozens of times through the 3D animation branches.
// The values are deliberately literal so the client compiler can inline every
// comparison instead of retaining a runtime enum/lookup object.
const MOVE_ACCENT_FAMILY = {
    damage: 1,
    crush: 2,
    lifesteal: 3,
    push: 4,
    pull: 5,
    pivot: 6,
    dot: 7,
    burn: 8,
    wound: 9,
    lacerate: 9,
    stun: 10,
    freeze: 11,
    confuse: 12,
    debuff: 13,
    mark: 14,
    slow: 15,
    movelock: 16,
    buff: 17,
    haste: 18,
    move: 19,
    shield: 20,
    barrier: 21,
    absorb: 22,
    taunt: 23,
    heal: 24,
    weather: 25,
    protect: 26,
    guard: 27,
    rest: 28,
    cleanse: 29,
} as const;

export type MoveAccentFamily = typeof MOVE_ACCENT_FAMILY[keyof typeof MOVE_ACCENT_FAMILY];

export function moveAccentFamily(kind: string): MoveAccentFamily | null {
    const normalized = String(kind ?? "").toLowerCase() as keyof typeof MOVE_ACCENT_FAMILY;
    return MOVE_ACCENT_FAMILY[normalized] ?? null;
}

/** A cut already has a painted impact pinned to the striking limb.
 * Keep its silhouette and rhythm distinct without drawing another mark
 * in a camera-facing coordinate system. */
export function moveContactPaint(kind: string) {
    const accent = moveAccentFamily(kind);
    if (accent === 9) return { accent: null, aspect: 1, duration: .8 };
    if (accent === 6) return { accent: null, aspect: .6, duration: .55 };
    return { accent, aspect: 1, duration: 1 };
}

/** Stable per-technique art direction. Same-kind techniques share a readable
 * grammar but receive one of four rotations/cadences from their authored name,
 * so a whole catalog does not look like one cloned effect. */
export function moveAccentVariant(moveName: string): 0 | 1 | 2 | 3 {
    let hash = 2166136261;
    for (const ch of String(moveName ?? "")) {
        hash ^= ch.charCodeAt(0);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0) % 4 as 0 | 1 | 2 | 3;
}

/** Windup paint is mechanic-aware. Previously every melee move gathered the
 * same aura and every ranged move gathered the same charge, erasing a move's
 * intent before it even left the caster. */
export function castFlipbookKey(moveKind: string, delivery: string): string {
    switch (String(moveKind ?? "").toLowerCase()) {
        case "rest": return "";
        case "guard": case "protect": return "eshield";
        case "heal": return "heal";
        case "cleanse": return "aura";
        case "shield": case "barrier": return "shield";
        case "absorb": return "vortex";
        case "buff": return "buff";
        case "haste": case "move": return "charge";
        case "weather": return "aura";
        case "taunt": case "mark": return "power";
        case "debuff": return "shadow";
        case "slow": case "movelock": case "confuse": return "vortex";
        case "stun": return "spark";
        case "freeze": return "ice";
        case "burn": case "dot": return "burn";
        case "wound": case "lifesteal": return "blood";
        case "crush": return "power";
        case "push": case "pull": case "pivot": return "aura";
        default: return delivery === "ranged" ? "charge" : "aura";
    }
}

/** Which painted frame set a move detonates.
 *
 *  KIND chooses the shape, because the shape is what the move DOES; element is
 *  carried by the tint (above) rather than by swapping the sprite. Previously
 *  this was a kind-first ladder that fell through to the element only for plain
 *  damage, so five mechanically different kinds (damage / crush / push / pull /
 *  and, absurdly, REST) all detonated the caster's element explosion — a Fire
 *  pet catching its breath set off a fireball on its own head.
 *
 *  `superCast` no longer short-circuits: a signature keeps its kind's silhouette
 *  and the caller layers the kaboom over it, so a lifesteal finisher and a pure
 *  damage finisher are no longer the same frame. */
export function impactFlipbookKey(element: string, moveKind: string, superCast: boolean): string {
    switch (moveKind) {
        // Rest detonates NOTHING. It is self-recovery: the stamina bar and the
        // cue carry it, and the caller skips the spawn on an empty key. This
        // used to fall through to the element branch, so a Fire pet catching
        // its breath set off a fireball on its own head.
        case "rest": return "";
        case "guard": case "protect": return "eshield";
        case "heal": return "heal";
        case "cleanse": return "aura";
        case "burn": case "dot": return "burn";
        case "wound": case "lacerate": return "slash";
        case "freeze": return "ice";
        case "lifesteal": return "blood";
        case "debuff": return "shadow";
        // Split apart: a stolen turn must not look like an order change.
        case "confuse": return "vortex";
        case "slow": case "movelock": return "magma";
        case "stun": return "spark";
        case "mark": return "power";
        case "taunt": return "power";
        case "buff": return "buff";
        case "haste": case "move": return "charge";
        case "weather": return "aura";
        case "shield": case "barrier": case "absorb": return "eshield";
        // Offense: crush lands heavier, shoves land as blunt contact.
        case "crush": return "bighit";
        case "push": case "pull": return "impact";
        case "pivot": return "slash";
        default: break;
    }
    if (superCast) return "explosion";
    const el = element.toLowerCase();
    if (el === "fire" || el === "water" || el === "earth" || el === "wind" || el === "lightning") return el;
    return "none";
}
