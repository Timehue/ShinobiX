/*
 * chronicle-scribe — the one-time "traveler's codex" road event that introduces
 * the Shinobi Chronicle card game in-fiction.
 *
 * Scribe Ihara keeps the starter decks at the Esplanade Record House. The
 * grant is server-authoritative: POST /api/card-clash/claim-starter tops the
 * collection up to the SAME starter floor the lazy first-duel grant already
 * applies (api/card-clash/_starter-cards.ts) and sets the one-time
 * `starterCardsClaimed` latch that retires this NPC.
 */
import type { Character } from "../types/character";
import type { Biome } from "../types/core";
import type { CreatorEvent } from "../types/vn";
import type { Wanderer } from "./wanderers";
import { sectorWandererHomeTile } from "./wanderer-placement";
import { SCRIBE_SECTOR } from "./chronicle-lock";

export const SCRIBE_WANDERER_ID = "chronicle-scribe";
/** Sentinel choice trait WorldMap intercepts (never stored as a story trait). */
export const SCRIBE_ACCEPT_MARKER = "__chronicle-scribe-accept";
export const SCRIBE_NAME = "Scribe Ihara";
export { SCRIBE_MIN_LEVEL } from "./chronicle-lock";
import { SCRIBE_MIN_LEVEL } from "./chronicle-lock";
/** Ihara's own face (public/portraits, generated 2026-07-24 via gen-asset.mjs):
 *  gray bun with an ink brush, ink-stained fingers holding a worn card, satchel
 *  of scrolls. Used for the map standee, the tap dialog, and the VN speaker. */
const SCRIBE_PORTRAIT = "/portraits/chronicle-scribe-ihara.webp";

/** Whether the scribe still has business with this shinobi. */
export function scribeEligible(character: Pick<Character, "level" | "starterCardsClaimed">): boolean {
    if ((character.level ?? 0) < SCRIBE_MIN_LEVEL) return false;
    return character.starterCardsClaimed !== true;
}

/** A guaranteed desk visit, independent of the road roster and time of day. */
export function scribeWandererFor(character: Character, sector: number | null, _now: Date = new Date()): Wanderer[] {
    if (sector !== SCRIBE_SECTOR || !scribeEligible(character)) return [];
    return [synthChronicleScribe(sector)];
}

/** Ihara at the Record House; talking to her opens the codex VN. */
export function synthChronicleScribe(sector: number): Wanderer {
    const home = sectorWandererHomeTile(SCRIBE_WANDERER_ID, sector);
    return {
        id: SCRIBE_WANDERER_ID,
        name: SCRIBE_NAME,
        archetype: "courier",
        verb: "quest",
        level: 30,
        homeTile: home,
        waypoints: [home],
        movement: "stationary",
        greeting: "I've kept your deck dry under the register. Come and see whose names made the cut.",
        tellTint: "#f0c463",
        avatarKey: "courier",
        avatarImage: SCRIBE_PORTRAIT,
    };
}

type ScribePage = { title: string; scene: string; dialogue: string[] };

// The conversation. Voice: humanization contract v2 (docs/world-cohesion.md) —
// spoken TO the player, plain words, gruff-warm. Canon carried: the Chronicle
// predates the villages (begun during the Sunken Court's final age); the
// Hollow burns archives, so the record lives as cards; the Chronicle is a
// LIVING record that changes as the world does.
const SCRIBE_PAGES: ScribePage[] = [
    {
        title: "The Record House",
        scene: "An old scribe waves you over from the Record House steps. A bulging satchel rests at her feet.",
        dialogue: [
            "There you are. I have your name on the academy list and a parcel for you. Humor me a minute.",
            "Ihara. Chronicle scribe, forty years. The satchel is the Chronicle. Well, a corner of it.",
        ],
    },
    {
        title: "The Cards",
        scene: "She unbuckles the satchel. Hundreds of cards sit inside, sorted with string.",
        dialogue: [
            "You've seen the cards around. Kids trade them, and gamblers fleece each other with them on the roads. Hardly anyone stops to think that every one is about something that really happened.",
            "Player: If every card points to something real, who decides what belongs on one?",
            "Witnesses argue. I record what witnesses saw and leave the disagreement attached. Nobody fits on one card. That's why the satchel weighs this much.",
        ],
    },
    {
        title: "Older Than Your Village",
        scene: "She holds up a card so worn the art is only shadows.",
        dialogue: [
            "The Chronicle began in the Sunken Court's last age. The Hollow Gate was a civic engine then, one machine that kept a whole city lit and fed. People were seeing choices the Court's ledgers kept erasing, and they wanted them written down somewhere.",
            "So the first scribes pressed them onto cards, because you can walk out of a city with a card up your sleeve. This one's from then. Don't breathe on it.",
        ],
    },
    {
        title: "Why Cards",
        scene: "She wraps the old card away again, gentle as a splint.",
        dialogue: [
            "A library is one fire. You can't burn what's in a thousand pockets.",
            "So the record changes as the world does. A Kage falls, we press the card. A beast makes a name on the sand, we press that too. The Chronicle doesn't close.",
        ],
    },
    {
        title: "The Traveler's Codex",
        scene: "She pulls a wrapped deck from the bottom of the satchel. It still smells of press-ink.",
        dialogue: [
            "Which brings me to you. The academies used to hand every graduate a traveler's codex: forty cards, the old teaching set. Mostly commons, a few that aren't. Argue with tradition, not with me.",
            "Take it. Learn the game at the Card Hall, or off any road gambler brave enough to sit with you. Plenty of those cards are about ugly days. Look for the ones about who came to help.",
        ],
    },
];

/** The codex VN. Accepting fires SCRIBE_ACCEPT_MARKER (WorldMap claims server-side). */
export function scribeIntroEvent(biome: Biome): CreatorEvent {
    const last = SCRIBE_PAGES.length - 1;
    return {
        id: SCRIBE_WANDERER_ID,
        name: "The Traveler's Codex",
        biome,
        icon: "cardHall",
        eventKind: "visualNovel",
        trigger: "manual",
        vnTitle: SCRIBE_PAGES[0].title,
        vnScene: SCRIBE_PAGES[0].scene,
        vnSpeaker: SCRIBE_NAME,
        vnPages: SCRIBE_PAGES.map((page, index) => ({
            title: page.title,
            scene: page.scene,
            speaker: SCRIBE_NAME,
            dialogue: page.dialogue,
            choices: index === last
                ? [
                    {
                        text: "Take the traveler's codex",
                        nextPage: last,
                        trait: SCRIBE_ACCEPT_MARKER,
                        conclusion: "She presses the deck into your hands and stands with a grunt. \"The Card Hall will deal you in now. Tell them Ihara sent you. Next time you do something worth pressing, send me the witnesses. I have enough ink for their arguments.\"",
                    },
                    {
                        text: "Not now",
                        nextPage: last,
                        conclusion: "\"Ha. They all say that.\" She heaves the satchel back up. \"Come back to the Record House when you're ready. I'll keep your deck here.\"",
                    },
                ]
                : undefined,
        })),
        levelReq: SCRIBE_MIN_LEVEL,
        xpReward: 0,
        ryoReward: 0,
        staminaReward: 0,
        dialogue: SCRIBE_PAGES.flatMap((p) => p.dialogue),
    };
}

// ── Server call (server-authoritative; the client never grants) ──────────────

export type CodexClaimResult = {
    ok: boolean;
    _saveVersion?: number;
    granted?: string[];
    starterGranted?: string[];
    progressionGranted?: string[];
    replayed?: boolean;
    tileCards?: string[];
    reason?: "already-claimed" | "level" | "offline" | "error";
};

/**
 * How many of the codex's cards the cinematic stops to FLIP.
 *
 * The grant is 40 copies across 28 distinct faces, and the pack cinematic costs
 * a tap per flip — 28 taps is not an introduction, it is a chore. So the
 * tap-through is the standouts only (CardPackOpening orders the reveal by
 * rarity, so this is the rarest ten, ending on the best card), while the
 * summary fan that follows shows every distinct face the player received.
 */
export const CODEX_FLIP_LIMIT = 10;

/**
 * The distinct faces to show for a codex grant, in grant order.
 *
 * Duplicates are dropped because flipping the same Smoke Bomb three times is
 * padding, not a reveal — the copy count is stated in the summary line instead.
 * `granted` is what the SERVER says it added, so a repeat/top-up claim shows
 * only the top-up and an already-complete collection shows nothing at all.
 */
export function codexRevealCards(granted: readonly string[]): string[] {
    return [...new Set(granted)];
}

export async function claimTravelersCodex(playerName: string, fetchImpl: typeof fetch = fetch): Promise<CodexClaimResult> {
    try {
        const res = await fetchImpl("/api/card-clash/claim-starter", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName }),
        });
        const data = await res.json().catch(() => null) as
            | { ok?: boolean; _saveVersion?: number; granted?: string[]; starterGranted?: string[]; progressionGranted?: string[]; replayed?: boolean; character?: { tileCards?: string[] }; error?: string }
            | null;
        if (res.ok && data?.ok) {
            return {
                ok: true,
                _saveVersion: data._saveVersion,
                granted: data.granted ?? [],
                starterGranted: data.starterGranted ?? [],
                progressionGranted: data.progressionGranted ?? [],
                replayed: data.replayed === true,
                tileCards: data.character?.tileCards,
            };
        }
        const reason = data?.error === "already-claimed" || data?.error === "level" ? data.error : "error";
        return { ok: false, reason };
    } catch {
        return { ok: false, reason: "offline" };
    }
}
