/**
 * The Card guardian of each Elemental Relic Dungeon (docs/elemental-relic-dungeons-plan.md).
 *
 * Every deck is built on the Card Hall's Medium deck, the deck this seal used
 * before the dungeons took an element: the same Level curve (1 / 8 / 4 / 4 /
 * 5 / 2 Monsters at Levels 1, 2, 4, 5, 7 and 8) and the same 16 support slots.
 * Each Monster is replaced with one of its own element at that Level, and three
 * support slots (two Guard Stances and a Substitution Log) become that
 * element's Field Jutsu and two of its element Snares. The guardian is still
 * piloted at Medium. `scripts/dungeon-guardian-deck-audit.ts` measures each
 * deck against the starter deck beside the Medium deck, and
 * `_dungeon-guardian-decks.test.ts` keeps every list legal and on that curve.
 */
import { isDungeonElement, type DungeonElement } from "../../shared/elemental-dungeons.js";

export interface DungeonGuardianDeck {
    /** The guardian's name on the board. */
    name: string;
    /** The deck's board name. */
    deckName: string;
    deck: readonly string[];
}

const d = (counts: Record<string, number>): readonly string[] =>
    Object.freeze(Object.entries(counts).flatMap(([id, n]) => Array(n).fill(id) as string[]));

/** The support every guardian keeps from the Medium deck (13 cards). */
const SHARED_SUPPORT: Record<string, number> = {
    "chronicle-hollow-breach": 1,
    "chronicle-recon-scroll": 1,
    "chronicle-medical-salve": 2,
    "chronicle-soldier-pill": 2,
    "chronicle-pitfall-tag-array": 1,
    "chronicle-smoke-bomb": 2,
    "chronicle-substitution-log": 1,
    "chronicle-explosive-tag": 2,
    "chronicle-sealing-circle": 1,
};

export const DUNGEON_GUARDIAN_DECKS: Readonly<Record<DungeonElement, DungeonGuardianDeck>> = Object.freeze({
    Fire: {
        name: "Kiln Guardian",
        deckName: "Banked Coals",
        deck: d({
            "tc-01": 1,
            "tc-08": 1, "tc-56": 1, "tc-61": 2, "chronicle-ember-binturong": 1, "chronicle-cindercrest-quail": 1,
            "chronicle-kilnback-gecko": 1, "chronicle-fluebrush-jester": 1,
            "tc-67": 2, "chronicle-firebrick-caracal": 1, "chronicle-flintfang-jackal": 1,
            "tc-78": 2, "tc-83": 2,
            "tc-54": 3, "tc-74": 2,
            "tc-70": 2,
            ...SHARED_SUPPORT,
            "chronicle-field-volcano": 1, "chronicle-ashen-veil": 1, "chronicle-guard-stance": 1,
        }),
    },
    Water: {
        name: "Tide Guardian",
        deckName: "Slow Undertow",
        deck: d({
            "chronicle-ripple-nautilus": 1,
            "tc-86": 2, "tc-102": 2, "tc-91": 1, "tc-107": 2, "chronicle-reedglass-frog": 1,
            "tc-62": 1, "tc-27": 1, "tc-77": 1, "tc-98": 1,
            "tc-23": 2, "tc-38": 1, "tc-73": 1,
            "tc-09": 2, "tc-120": 1, "tc-34": 2,
            "tc-15": 1, "tc-95": 1,
            ...SHARED_SUPPORT,
            "chronicle-field-ocean": 1, "chronicle-tidal-deflection": 1, "chronicle-floodgate-mist": 1,
        }),
    },
    Wind: {
        name: "Gale Guardian",
        deckName: "Open Sky",
        deck: d({
            "chronicle-cloudruff-alpaca": 1,
            "tc-31": 1, "tc-36": 2, "tc-06": 1, "tc-112": 1, "tc-16": 2, "chronicle-spindle-winder": 1,
            "tc-02": 2, "tc-10": 1, "tc-85": 1,
            "tc-93": 2, "tc-18": 1, "tc-49": 1,
            "tc-64": 3, "tc-84": 2,
            "tc-55": 2,
            ...SHARED_SUPPORT,
            "chronicle-field-sky": 1, "chronicle-gale-reversal": 1, "chronicle-skyhook-snare": 1,
        }),
    },
    Earth: {
        name: "Stone Guardian",
        deckName: "Bedrock Wall",
        deck: d({
            "chronicle-tuber-mandrake": 1,
            "tc-21": 2, "tc-24": 1, "tc-26": 1, "tc-130": 1, "tc-47": 2, "chronicle-clayplate-armadillo": 1,
            "tc-07": 1, "tc-121": 1, "tc-43": 1, "tc-48": 1,
            "tc-03": 1, "legacy-iron-fist": 1, "tc-114": 1, "legacy-shielding-palm": 1,
            "tc-110": 1, "tc-59": 1, "tc-79": 1, "tc-89": 1, "tc-105": 1,
            "tc-30": 1, "tc-96": 1,
            ...SHARED_SUPPORT,
            "chronicle-field-desert": 1, "chronicle-ironwood-bulwark": 1, "chronicle-sand-coffin-counter": 1,
        }),
    },
    Lightning: {
        name: "Storm Guardian",
        deckName: "Gathered Charge",
        deck: d({
            "chronicle-coil-patcher": 1,
            "tc-11": 3, "chronicle-induction-bobbin": 2, "chronicle-stormtuft-stoat": 2, "tc-76": 1,
            "tc-22": 1, "tc-32": 1, "tc-52": 2,
            "tc-88": 2, "tc-63": 2,
            "tc-04": 2, "tc-14": 2, "tc-29": 1,
            "tc-65": 1, "tc-25": 1,
            ...SHARED_SUPPORT,
            "chronicle-field-lightning-storm": 1, "chronicle-thunder-cage": 1, "chronicle-heavenfall-verdict": 1,
        }),
    },
});

/**
 * The opponent a dungeon run's Card seal faces: the guardian of the run's
 * element, or undefined for a run with no element, which keeps the Medium deck.
 * The deck is copied so a match can shuffle it.
 */
export function dungeonGuardianOpponent(element: unknown): { name: string; deck: string[]; deckName: string } | undefined {
    if (!isDungeonElement(element)) return undefined;
    const guardian = DUNGEON_GUARDIAN_DECKS[element];
    return { name: guardian.name, deckName: guardian.deckName, deck: [...guardian.deck] };
}
