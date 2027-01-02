import { petArenaStyle } from "./pet-arena-style";
import { PET_CAST_SOCKETS } from "../generated/pet-cast-sockets";
import { PET_IDLE_MOUTH } from "../generated/pet-pose-cast";

// This is a point in the local coordinate system of the entire sprite plane,
// including the padding that surrounds a grounded cutout.
export function petIdleMouth(id: string | null | undefined, width: number, height: number): [number, number, number] {
    const lip = id && Object.hasOwn(PET_IDLE_MOUTH, id) ? PET_IDLE_MOUTH[id] : undefined;
    return lip ? [lip[0] * width, lip[1] * height, 0] : [0, .09 * height, 0];
}

export type PetCastSkin = (typeof PET_CAST_SOCKETS)[string][number];
export interface PetCastAction {
    moveName: string;
    moveKind: string;
    delivery: string;
    /** Secondary origin for a fan that follows the leading talon. */
    feather?: boolean;
}

// The indexed surfaces are shared by the clip preview and the battle.
type HandForm = "monkey" | "ape" | "guardian" | "golem" | "treant" | "claw" | "storm" | "tentacle";
const handForms: Readonly<Partial<Record<string, HandForm>>> = {
    "standard-20": "monkey", "rare-20": "ape",
    "legendary-27": "golem", "mythic-2": "guardian", "mythic-9": "guardian",
    "legendary-29": "treant", "legendary-28": "claw", "mythic-8": "storm", "legendary-20": "tentacle",
};

export function petHandForm(id: string | undefined) {
    return id && Object.hasOwn(handForms, id) ? handForms[id] : undefined;
}

const forms = new WeakMap<PetCastSkin, string>();
for (const [id, skins] of Object.entries(PET_CAST_SOCKETS)) for (const skin of skins) forms.set(skin, id);

const hands = new Set<PetCastSkin>(Object.keys(handForms).flatMap(id => PET_CAST_SOCKETS[id]));
const stingers = new Set<PetCastSkin>(PET_CAST_SOCKETS["legendary-26"]);
const beetleHorns = new Set<PetCastSkin>(PET_CAST_SOCKETS["rare-13"]);
const pincers = new Set<PetCastSkin>(PET_CAST_SOCKETS["standard-31"]);

// The order here also handles cross-trained moves. A serpent doing a rake
// strikes with its jaws. A bird uses the base of a flight feather to throw
// a blade, the talon for a maul and the lower beak for an exhalation.
export function petCastVertex(skin: PetCastSkin, action?: PetCastAction): number {
    const [, mouth, arm, wing, tail, horn, shell] = skin;
    if (!action) return mouth;
    const { moveName: name, moveKind: kind, delivery } = action;
    const id = forms.get(skin);
    if (action.feather && wing >= 0) return wing;
    if (delivery === "melee" && name === "Tackle") {
        const strike = petArenaStyle(id)?.strike;
        if (arm >= 0 && (strike === "pounce" || (strike === "dive" && wing >= 0))) return arm;
        if (horn >= 0 && strike === "gore") return horn;
    }
    if (delivery === "ranged") {
        if (tail >= 0 && id === "rare-4" && /^(?:Tide Otter Strike|Frozen Lash)$/i.test(name)) return tail;
        if (arm >= 0 && id === "rare-12" && /^(?:Mist Lynx Strike|Frozen Lash)$/i.test(name)) return arm;
    }
    // The Steel Beetle leads with its forward horn. The Iron Beetle's
    // antlers rise above its brow and never make the first contact.
    if (horn >= 0 && beetleHorns.has(skin) && (
        (delivery === "melee" && /^Tackle$/i.test(name))
        || /^(?:Steel Beetle Strike|Steel Beetle Magnetic Shackle|Shock Sigil|Voltaic Sunder)$/i.test(name)
    )) return horn;
    // Fighters with a guard up meet a charge knuckles, pincers or arms
    // first. Their ordinary mouth and breath sockets stay on the face.
    if (arm >= 0 && ((delivery === "melee" && /^Tackle$/i.test(name) && (hands.has(skin) || pincers.has(skin)))
        || (pincers.has(skin) && /^(?:Pebble Crab Strike|Frost Shatter)$/i.test(name)))) return arm;
    // The same damage kind can describe a jet, an overhead blow or light
    // gathered at an antler. Use the named technique before generic words.
    if (arm >= 0 && /^(?:Skytalon: Tempest Dive|Glacier Crush|Frozen World Slam|Continental Slam|Titanfall: Seismic Ruin)$/i.test(name)) return arm;
    // Turtle Duck dives bill first, then launches its ranged finale from a wing.
    if (/^Heavenfall: Crow Tempest$/i.test(name)) return mouth;
    if (wing >= 0 && /^Tengu Sky Requiem$/i.test(name)) return wing;
    // The Manticore arches its sting above the wing, clearing the head.
    if (tail >= 0 && stingers.has(skin) && /^(?:Galvanic Manticore Death Mark|Thunderbreak|Heaven's Sundering)$/i.test(name)) return tail;
    if (horn >= 0 && (
        /^(?:Blinding Flash|Sunfall Judgment|Supernova: Solar Communion)$/i.test(name)
        || /^(?:Thundergod Arc|Stormgod Judgement|Skyglass Tempest|Skyglass Horizon: Celestial Stampede)$/i.test(name)
        || /^(?:Blooming Bolt|Stormgarden Brand|Stormgarden Judgment|Thunderbloom: Stormgarden Dominion)$/i.test(name)
    )) return horn;
    if (delivery === "ranged" && arm >= 0 && hands.has(skin) && /\b(?:strike|mountain crush)$/i.test(name)) return arm;
    // Several pet names include "fang", "wing" or "talon". The named
    // technique at the end of a personalised move takes precedence.
    if (/\b(?:maul|talon rake|claw|fist|punch|pincer|talons?)$/i.test(name)) return arm >= 0 ? arm : mouth;
    if (/\b(?:breath|bite|maw|jaws?|snap|crunch|howl|roar|peck|devour|fang|ashfall|burst|spit|shot)\b/i.test(name)) return mouth;
    if (/\b(?:horn|antler|gore)\b/i.test(name) && horn >= 0) return horn;
    if (/\b(?:shell|carapace)\b/i.test(name) && shell >= 0) return shell;
    if (/\b(?:wing|dustwing|feather|gale slash|crosswind slash|wind slash|skydance|skyshear|gust)\b/i.test(name) && wing >= 0) return wing;
    if (/\b(?:tail|lash|coil|whip)\b/i.test(name)) {
        if (!/\btail\b/i.test(name)) {
            if (wing >= 0) return wing;
            // Elemental lashes travel forward. A rearward tail would send
            // them through the animal’s body as it faces the opponent.
            if (delivery !== "melee") return mouth;
        }
        if (tail >= 0) return tail;
        if (arm >= 0) return arm;
    }
    if (/\b(?:claws?|talons?|fist|punch|rake|maul|paw|hook|slash|rend|pincer|tentacle|grasp|grip|lacerate|galeclaw)\b/i.test(name)) {
        return arm >= 0 ? arm : mouth;
    }
    if (/^(?:taunt|shield|barrier|protect|absorb|buff|haste|move|heal|cleanse|weather)$/.test(kind)) {
        return horn >= 0 ? horn : shell >= 0 ? shell : mouth;
    }
    if (delivery === "melee" && /\b(?:ram|headbutt|charge)\b/i.test(name) && horn >= 0) return horn;
    if (delivery === "melee" && /\b(?:slam|crush|press|strike|pounce|smash)\b/i.test(name) && arm >= 0) return arm;
    return mouth;
}

// These two mouths have a separate lower lip animated in the attack take.
export function hasPetJaw(visualId: string): boolean {
    return visualId === "mythic-15" || visualId === "legendary-15";
}

export function usesPetBill(visualId: string, action: PetCastAction): boolean {
    if (action.delivery !== "ranged" || hasPetJaw(visualId) || !Object.hasOwn(PET_CAST_SOCKETS, visualId)) return false;
    const full = PET_CAST_SOCKETS[visualId][0];
    return full[7] >= 0 && petCastVertex(full, action) === full[1];
}

export function usesPetFist(visualId: string, action: PetCastAction): boolean {
    if (action.delivery === "self" || !Object.hasOwn(PET_CAST_SOCKETS, visualId)) return false;
    const full = PET_CAST_SOCKETS[visualId][0];
    if (!hands.has(full)) return false;
    return full[2] >= 0 && petCastVertex(full, action) === full[2];
}

// A swipe can be a separate ranged technique even when the animal
// normally leads with its shoulder, horns or jaws.
export function hasPetForepawCast(visualId: string): boolean {
    return petArenaStyle(visualId)?.strike === "pounce" || visualId === "legendary-13"
        || visualId === "mythic-1" || visualId === "mythic-14";
}

/** Match the active casting limb even on a winged feline. Breath and
 * support moves keep their planted stances, including other Wind moves
 * in the very same kit as a ranged claw. */
export function usesPetForepaw(visualId: string, action: PetCastAction): boolean {
    if (action.delivery !== "ranged" || !hasPetForepawCast(visualId)) return false;
    const skin = PET_CAST_SOCKETS[visualId]?.[0];
    return !!skin && skin[2] >= 0 && petCastVertex(skin, action) === skin[2];
}

export function usesPetTalons(visualId: string, action: PetCastAction): boolean {
    if (action.delivery === "self" || !Object.hasOwn(PET_CAST_SOCKETS, visualId)) return false;
    const full = PET_CAST_SOCKETS[visualId][0];
    const [, , arm, wing] = full;
    return arm >= 0 && wing >= 0 && petCastVertex(full, action) === arm;
}

export function petCastSkin(visualId: string, count: number) {
    return Object.hasOwn(PET_CAST_SOCKETS, visualId)
        ? PET_CAST_SOCKETS[visualId].find(([vertices]) => vertices === count)
        : undefined;
}
