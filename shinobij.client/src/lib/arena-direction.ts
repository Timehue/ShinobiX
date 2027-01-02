import type { ShowdownEvent } from "../../../shared/pet-showdown-contract";
import { petArenaStyle, type PetArenaStyle, type ArenaStroke } from "./pet-arena-style";
import { showdownActionTargetId } from "./showdown-contact-vfx";

type Event = Extract<ShowdownEvent, { t: "action" }>;
export interface ArenaDirection {
    style: PetArenaStyle;
    id: string;
    element: string;
    paint?: ArenaStroke | "tentacle" | "roar" | "snap" | "breaker" | "avalanche" | "seal" | "bind";
    helper?: string;
    protector?: string;
    intercept?: { x: number; z: number; distance: number };
    partnerLost?: string;
    assisted?: string;
    mending?: boolean;
}

export function followsCaster(paint: ArenaDirection["paint"]) {
    return paint === "tentacle" || paint === "fangs" || paint === "snap" || paint === "roar";
}

// Keep the animal's primary gesture for its ordinary elemental attack.
// Learned attacks of the same element get their own travelling shape.
// Choose by technique so reordering a kit cannot reshuffle its effects.
function technique(style: PetArenaStyle, move: Event): ArenaDirection["paint"] {
    const { moveName: name, moveKind: kind } = move;
    if (kind === "mark") return "seal";
    if (kind === "slow" || kind === "movelock") return "bind";
    if (kind === "stun") return style.stroke === "lance" ? "spines" : "lance";
    if (kind === "debuff") return "drops";
    if (kind === "confuse") return style.stroke === "spiral" ? "crescent" : "spiral";
    if (name === "Ember Lash" || name === "Frozen Lash") return style.stroke === "crescent" ? "brush" : "crescent";
    if (kind === "freeze") return style.stroke === "spines" ? "crescent" : "spines";
    if (kind === "burn") return style.stroke === "comet" ? "brush" : "comet";
    if (kind === "lifesteal") return "fangs";
    if (kind === "crush") return "spines";
    if (kind !== "damage") return "spiral";
    if (/^(Tempest Roar|Skyglass Tempest)$/.test(name)) return "roar";
    if (/^(Arc Crunch|Stormgarden Judgment)$/.test(name)) return "snap";
    if (/^(Riptide Slam|Frozen World Slam)$/.test(name)) return "breaker";
    if (/^(Granite Ram|Mountainwake)$/.test(name)) return "avalanche";
    if (/^(Cyclone Rake|Skydance Blades)$/.test(name)) return "claws";
    if (/^(Tsunami Surge|Leviathan Deluge)$/.test(name)) return "wave";
    if (name === "Continental Slam") return "spines";
    if (name === "Phoenix Firestorm") return "feathers";
    if (name === "Phoenix Ashfall") return "comet";
    if (/\b(?:lash|whip)$/i.test(name)) return "crescent";
    if (/\b(?:spark|bolt|lance)$/i.test(name)) return "lance";
    return style.stroke;
}

/** The event is already resolved. Never infer a save or a combination from
 * a pet's name, role, animation, or an order its owner tried to submit. */
export function directArenaMove(id: string | undefined, element: string, event: Event,
    partner: (id: string) => string | undefined, reduced = false): ArenaDirection | undefined {
    const style = petArenaStyle(id);
    if (!style || !id) return;
    const primary = showdownActionTargetId(event);
    const hit = event.targets.find(t => t.id === primary && !t.splash);
    const aid = event.targets.find(t => t.applied === "heal" || t.applied === "cleanse" || t.heal > 0);
    const fallen = event.targets.find(t => t.ko);
    const guard = hit?.coveredBy ?? (hit?.procs?.includes("Partner: Bulwark") ? partner(hit.id) : undefined);
    const helper = event.targets.some(t => t.synergy || t.procs?.some(p => p === "Partner: Hunt" || p === "Partner: Sanctuary"))
        ? partner(event.actorId) : undefined;
    const assisted = event.moveKind === "cover" ? primary : aid && aid.id !== event.actorId ? aid.id : undefined;
    const profile: ArenaDirection = {
        id, style, element, helper, protector: guard, assisted,
        partnerLost: fallen && partner(fallen.id),
        mending: !!aid && aid.id !== event.actorId && (aid.heal > 0 || aid.applied === "cleanse"),
    };
    if (reduced || event.super || !primary || primary === event.actorId || event.delivery === "self" || assisted) return profile;
    if (style.strike === "lash" && event.delivery === "melee") profile.paint = "tentacle";
    else if (event.element !== "None" && event.delivery === "ranged" && event.moveKind !== "heal") {
        profile.paint = technique(style, event);
    }
    return profile;
}
