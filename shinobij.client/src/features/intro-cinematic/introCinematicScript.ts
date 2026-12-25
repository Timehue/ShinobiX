/*
 * Intro-cinematic script — pure data for the post-account-creation cinematic
 * (features/intro-cinematic/IntroCinematic.tsx). A spirit fox draws the newly
 * created shinobi to a fading waterfall shrine, warns that the human-built
 * old machinery beneath the road is active again, gifts the starter companion (the pet-selection
 * beat that used to live in the tutorial's StarterPetSelect overlay), speaks a
 * few lines of village lore (replacing the retired VillageLoreScreen wall of
 * text), and sends the player off with "Please... save this land."
 *
 * Lines support four placeholders, resolved by resolveCinematicLine():
 *   {name}      — the player's character name
 *   {pet}       — the chosen companion's name (post-gift lines only)
 *   {village}   — the player's village ("Ashen Leaf")
 *   {bloodline} — the player's starter bloodline ("Shadow Lotus")
 *
 * Kept short on purpose (2026-12): a first-time streamer skipped this scene
 * saying they were "not in the mood to read". The opening now starts in the
 * player's own village and shows their bloodline, so it is about them.
 */
import { academyVowDefinition, type AcademyVow } from "../../lib/academy-narrative";
import type { IntroFilmShot } from "./introShots";

export const FOX_NAME = "Shiranui";

export type CinematicLine = {
    /** narrator lines render as unlabeled italics; fox lines get a speaker pill. */
    speaker: "narrator" | "fox";
    /** Speaker-pill override (the fox is "???" until it introduces itself). */
    label?: string;
    text: string;
    /** Show the Hollow Gate vision panel while this line plays. */
    vision?: boolean;
    /** Shake the stage while this line plays (the Gate stirring). */
    rumble?: boolean;
    /** The fox's spirit is guttering — dims the fox art for the farewell. */
    fading?: boolean;
    /** Open the veil onto the player's chosen village and hold that world. */
    worldReveal?: boolean;
    /** The opening shot: the player's own village road, before the shrine. */
    villageScene?: boolean;
    /** Show the player's bloodline art (their chakra flaring). */
    bloodlineFlare?: boolean;
    /** A moment of the opening film replaces the shrine stage for this line
     *  (introShots.ts). */
    shot?: IntroFilmShot;
    /** The shrine stage cuts to Shiranui's face. */
    closeUp?: boolean;
};

// ── Beat 1-3: awakening → warning → gift offer (before pet selection) ────────
// The summon plays as a film (introShots.ts): the narrator's lines are its
// subtitles, and each of Shiranui's lines names the moment of it that replays.
// The story the scene has to land (docs/story-bible.md §2-3, told only as far
// as Shiranui has seen it): the Gate reads travelers and quietly takes
// something from them; it could not read you; it will come back. So he asks
// what matters most, because a thing you name is a thing you can hold on to.
// The Academy's later beats pay that off (the dummy repeats your answer, the
// road rings shift when you say it).
// Owner, 2026-12-18: the player is a stranger who JOINS the village to enter
// the main story. It is not their home yet, so no line here calls it home.
// Owner, 2026-12-18: the three answers have to "make sense", so Shiranui
// names the three things he has seen it take (a memory, a dream, the people
// someone loves) just before he asks. Each answer is one of them.
export const PRE_GIFT_LINES: CinematicLine[] = [
    { speaker: "narrator", villageScene: true, text: "You awoke on a strange road." },
    { speaker: "narrator", shot: "pull", rumble: true, text: "You could see lanterns at a village gate when the road split open and pulled you under." },
    { speaker: "narrator", shot: "waking", text: "You came to beside a waterfall shrine, soaked. A white fox spirit was sitting there, watching you." },
    { speaker: "fox", label: "???", bloodlineFlare: true, text: "Easy. Your {bloodline} chakra is still flickering. You fought it the whole way down." },
    { speaker: "fox", text: `I am ${FOX_NAME}. I keep this shrine, and I watch the old road beneath it.` },
    { speaker: "fox", shot: "gate", vision: true, text: "Under that road is a machine called the Hollow Gate. The Sunken Court built it long ago, before its city fell. It reads the people who pass over it." },
    { speaker: "fox", shot: "taken", vision: true, text: "I have watched what it takes. One man forgot his own name. One woman gave up her dream. One father walked past his children. They all walked on smiling." },
    { speaker: "fox", shot: "blank", vision: true, rumble: true, text: "When it read you, its record went blank. It tried again and again, and it still could not name you. I used that delay to pull you free." },
    { speaker: "fox", shot: "hold", text: "It will try again, and it takes quietly. Your memories, your dream, or your people. Tell me which one you will not let it have." },
];

/** Index of the first line the fox speaks: the deity appears on it. */
export const FOX_ENTRANCE_INDEX = PRE_GIFT_LINES.findIndex((line) => line.speaker === "fox");

// The player's answer is a narrative identity, not a build choice. It earns an
// immediate response here, returns after the spar, and is engraved into the
// first field seal so the choice has visible continuity without changing power.
export function buildVowResponseLines(vow: AcademyVow): CinematicLine[] {
    return [
        { speaker: "fox", text: academyVowDefinition(vow).shiranuiResponse },
        { speaker: "fox", text: "You should not face it alone. Five young spirits shelter at this shrine, one for each element. Choose the one who will walk beside you, {name}." },
    ];
}

// ── Beat 4: one line of village lore, spoken by the fox. Keyed by the same
// village names data/sectors.ts `villages` uses.
export const VILLAGE_LORE_LINES: Record<string, string> = {
    "Stormveil Village": "Stormveil settles its quarrels in the arena. Fighters write their reasons on the challenge board first.",
    "Ashen Leaf Village": "Ashen Leaf writes every shinobi's name and ambition into a living cedar wall, the Branch Register.",
    "Frostfang Village": "Frostfang counts everyone inside its walls when a storm comes. Give the gate guard your name.",
    "Moonshadow Village": "Moonshadow keeps its records sealed, and half its people go by other names.",
};

const FALLBACK_LORE_LINE = "Your village is just beyond the veil. Earn its trust.";

// ── Beats 5-6: post-gift thanks → lore → farewell ────────────────────────────
export function buildPostGiftLines(village: string, vow: AcademyVow = "unbound"): CinematicLine[] {
    const lore = VILLAGE_LORE_LINES[village] ?? FALLBACK_LORE_LINE;
    const vowDef = academyVowDefinition(vow);
    return [
        { speaker: "fox", text: "{pet} picked you too. Good. Look after each other." },
        { speaker: "fox", worldReveal: true, text: lore },
        { speaker: "fox", worldReveal: true, text: `Go to {village} and train, {name}. If you ever feel something slipping away, say your answer out loud: “${vowDef.quote}”` },
        { speaker: "fox", worldReveal: true, fading: true, text: "My light is fading. I wish I could walk the rest of this road with you. Do not let the Gate take from you." },
    ];
}

/** "Ashen Leaf Village" → "Ashen Leaf", for lines that name the village. */
export function shortVillageName(village: string): string {
    return village.replace(/\s+Village$/i, "").trim() || "your village";
}

export function resolveCinematicLine(
    text: string,
    playerName: string,
    petName: string,
    context: { village?: string; bloodline?: string } = {},
): string {
    return text
        .replaceAll("{name}", playerName)
        .replaceAll("{pet}", petName)
        .replaceAll("{village}", context.village ? shortVillageName(context.village) : "your village")
        .replaceAll("{bloodline}", context.bloodline || "bloodline");
}

// ── Companion intro (the beat between the shrine cinematic's white-out and
// the tutorial UI): the chosen companion stands over the live village screen,
// gives its own take on the village, and asks to guide the player. Different
// angle than Shiranui's lore lines so the two beats never repeat each other.
export const COMPANION_VILLAGE_FLAVOR: Record<string, string> = {
    "Stormveil Village": "I can hear the arena bell from here. Also three people arguing about odds and one person selling soup. Loud place.",
    "Ashen Leaf Village": "That cedar wall must be the Branch Register. Everyone keeps lowering their voice when they walk past it.",
    "Frostfang Village": "Gate lanterns, rope lines, roll callers. They plan for storms here the way other villages plan supper.",
    "Moonshadow Village": "Two names on half the doors and no names on the rest. One of us had better learn the local rules fast.",
};

export function buildCompanionIntroLines(village: string, petName: string, vow: AcademyVow = "unbound"): CinematicLine[] {
    const flavor = COMPANION_VILLAGE_FLAVOR[village]
        ?? "I don't know this place yet. Let's have a look around.";
    // Two lines, then straight to gear and the first fight (the tutorial's
    // first coach beats since 2026-12).
    return [
        { speaker: "fox", label: petName, text: `So this is ${village}. ${flavor}` },
        { speaker: "fox", label: petName, text: `${academyVowDefinition(vow).companionCallback} Grab your gear, {name}. Your first fight is waiting.` },
    ];
}
