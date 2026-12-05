import type { Character } from "../types/character";
import type { EchoesBattleBeat } from "../../../shared/echoes-witness";
import type { TileCard } from "../data/tile-cards";
import { CHRONICLE_PAINTED_ART } from "../../../shared/chronicle-painted-art";
import {
    CHRONICLE_CARD_CATALOG,
    CHRONICLE_TOKEN_CARDS,
    MAIN_DECK_SIZE,
    countChronicleCardsWithStarter,
    deckLimitForCard,
    getChronicleCard,
    migrateLegacyDeck,
    previewChronicleBattle,
    tributeCountForLevel,
    validateDeckIds,
    type ChronicleActionIntent,
    type ChronicleAiDifficulty,
    type ChronicleCard,
    type ChronicleProjection,
} from "../../../shared/chronicle-duel";

export type ChronicleDisplayCard = ChronicleCard & { image?: string };
/** Server-computed Echoes of War payout, attached to the settle reward. */
export type EchoesSettleSummary = {
    encounterId: string;
    floor: number;
    points: number;
    basePoints: number;
    firstClear: boolean;
    firstClearBonus: number;
    bossBonus: number;
    /** First paid repeat win of the UTC day. Optional: receipts settled before
     *  the bonus shipped replay without it. */
    dailyFirstWinBonus?: number;
    wins: number;
    balance: number;
    unlockedFloor: number | null;
    battleBeat?: EchoesBattleBeat;
};
/** What a Keeper's Path duel did to its run, from the server's settle receipt. */
export type KeeperSettleSummary = { result: "win" | "loss" | "draw"; finished: boolean; chroniclePoints: number; title?: string };
/** A counted Hall Ladder win, from the server's settle receipt. */
export type HallLadderSettleSummary = {
    bout: number;
    advanced: boolean;
    cleared: number;
    /** Chronicle Points this win paid: the bout's first-win amount, else 0.
     *  Optional: receipts settled before the ladder paid replay without it. */
    chroniclePoints?: number;
};
export type ChronicleAiResult = {
    ok: boolean;
    error?: string;
    /** Save version accompanying a server-owned deck write or terminal settlement. */
    _saveVersion?: number;
    matchId?: string;
    session?: ChronicleProjection & {
        matchId: string;
        aiDifficulty: ChronicleAiDifficulty;
        aiDeckName: string;
        winnerResult?: "player" | "opponent" | "draw";
        /** The Hall Ladder bout the server sealed this duel for, if any. */
        hallLadderBout?: number;
    };
    /** The committed player action followed by individual AI replies. These
     * snapshots let the client show each cause before the next response. */
    aiSteps?: ChronicleProjection[];
    reward?: { result: "player" | "opponent" | "draw"; ryo: number; dailyBonus: boolean; echoes?: EchoesSettleSummary; keeperPath?: KeeperSettleSummary; hallLadder?: HallLadderSettleSummary };
    /** Chronicle Points a won Dungeon Card seal paid (absent when it paid none). */
    chroniclePoints?: number;
    character?: Character;
    migratedDeck?: string[];
};

export function displayCatalog(tileCards: readonly TileCard[]): ChronicleDisplayCard[] {
    const art = new Map(tileCards.filter((card) => card.image).map((card) => [card.id, card.image!]));
    return CHRONICLE_CARD_CATALOG.map((card) => CHRONICLE_PAINTED_ART[card.id]
        ? { ...card, image: CHRONICLE_PAINTED_ART[card.id] }
        : art.has(card.id) ? { ...card, image: art.get(card.id) } : { ...card });
}

export type ChronicleInventoryCard = {
    id: string;
    name: string;
    rarity: ChronicleDisplayCard["rarity"];
    element: string;
    description: string;
    image?: string;
};

/** The backpack includes story, legacy and companion cards as well as the
 * original tile set. Reuse the same art precedence as the Card Hall. */
export function chronicleInventoryCatalog(tileCards: readonly TileCard[]): ChronicleInventoryCard[] {
    const catalog = displayCatalog(tileCards);
    const ids = new Set(catalog.map(card => card.id));
    return [
        ...catalog.map(card => ({
            id: card.id, name: card.name, rarity: card.rarity,
            element: card.cardClass === "monster" ? card.element : card.cardClass === "magic" ? "Jutsu" : "Snare",
            description: card.lore, image: card.image,
        })),
        ...tileCards.filter(card => !ids.has(card.id)),
    ];
}

/** Every card the board can show by id: the catalog plus field-only tokens
 *  (a Shadow Double). Tokens are never owned, so collection and deck views,
 *  which list owned ids or displayCatalog, never surface one. */
export function displayCardsById(tileCards: readonly TileCard[]): Record<string, ChronicleDisplayCard> {
    return Object.fromEntries(
        [...displayCatalog(tileCards), ...CHRONICLE_TOKEN_CARDS].map((card) => [card.id, card]),
    );
}

export function ownedChronicleCounts(tileCardIds: readonly string[]): Map<string, number> {
    return countChronicleCardsWithStarter(tileCardIds);
}

export function buildChronicleDeck(savedIds: readonly string[], ownedIds: readonly string[]): string[] {
    return migrateLegacyDeck(savedIds, ownedIds, true).deck;
}

export function canAddChronicleCard(deck: readonly string[], id: string, owned: ReadonlyMap<string, number>): string | null {
    if (!getChronicleCard(id)) return "That card is not in the Chronicle catalog.";
    const ownedCopies = owned.get(id) ?? 0;
    if (ownedCopies <= 0) return "You do not own that card.";
    if (deck.length >= MAIN_DECK_SIZE) return `Your Main Deck already has ${MAIN_DECK_SIZE} cards.`;
    const limit = deckLimitForCard(id);
    const included = deck.filter((entry) => entry === id).length;
    if (included >= ownedCopies) return `You own only ${ownedCopies} ${ownedCopies === 1 ? "copy" : "copies"} of that card.`;
    if (included >= limit) return `You may include at most ${limit} ${limit === 1 ? "copy" : "copies"} of that card.`;
    return null;
}

export function validateOwnedChronicleDeck(deck: readonly string[], owned: ReadonlyMap<string, number>) {
    return validateDeckIds(deck, owned);
}

export async function startChronicleAi(
    playerName: string,
    deck: readonly string[],
    difficulty: ChronicleAiDifficulty = "medium",
    externalStakes = false,
    dungeonRunToken?: string,
    echoesEncounterId?: string,
    /** Keeper's Path: fight the run's chosen node; the server names the opponent. */
    keeperRun = false,
    /** Hall Ladder: fight this bout; the server names the duelist and difficulty. */
    hallLadderBout?: number,
    /** "hold": the Card Hold duel inside an Elemental Dungeon boss fight. */
    dungeonSlot?: "hold",
): Promise<ChronicleAiResult> {
    try {
        const response = await fetch("/api/card-clash/ai-start", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                playerName,
                deck,
                difficulty,
                externalStakes,
                // Only this nested envelope is eligible for a Dungeon proof.
                // A generic external-stakes duel stays economically neutral but
                // cannot impersonate the run-bound Card seal.
                ...(dungeonRunToken ? { dungeon: { token: dungeonRunToken, ...(dungeonSlot ? { slot: dungeonSlot } : {}) } } : {}),
                // Echoes of War campaign seal: the server fixes the opponent
                // deck, difficulty and Chronicle Point reward from this id.
                ...(echoesEncounterId ? { echoes: { encounterId: echoesEncounterId } } : {}),
                ...(keeperRun ? { keeperRun: true } : {}),
                ...(typeof hallLadderBout === "number" ? { hallLadder: { bout: hallLadderBout } } : {}),
            }),
        });
        const body = await response.json().catch(() => ({})) as ChronicleAiResult;
        return response.ok && body.ok ? body : { ...body, ok: false, error: body.error ?? "Could not start the duel." };
    } catch {
        return { ok: false, error: "Could not start the duel." };
    }
}

export async function chronicleAiAction(matchId: string, intent: ChronicleActionIntent): Promise<ChronicleAiResult> {
    try {
        const response = await fetch("/api/card-clash/ai-move", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ matchId, ...intent }),
        });
        const body = await response.json().catch(() => ({})) as ChronicleAiResult;
        return response.ok && body.ok ? body : { ...body, ok: false, error: body.error ?? "That action was not legal." };
    } catch {
        return { ok: false, error: "The duel server could not be reached." };
    }
}

export {
    CHRONICLE_CARD_CATALOG,
    MAIN_DECK_SIZE,
    countChronicleCardsWithStarter,
    deckLimitForCard,
    getChronicleCard,
    migrateLegacyDeck,
    previewChronicleBattle,
    tributeCountForLevel,
    validateDeckIds,
};
export {
    CHRONICLE_FOUNDING_FORMAT,
    CHRONICLE_ELEMENTS,
    CHRONICLE_FIXED_FALLBACK_DECK,
    CHRONICLE_ROOM_TITLE,
    CHRONICLE_RULES_VERSION,
    MAX_COPIES_PER_CARD,
    STARTING_LIFE_POINTS,
    TURN_TIMEOUT_MS,
    callOnlySummonBlocker,
    createMatch,
    projectMatchForViewer,
    summoningJutsuBlocker,
} from "../../../shared/chronicle-duel";
export type {
    ChronicleActionIntent,
    ChronicleAiDifficulty,
    ChronicleBattlePreview,
    ChronicleCard,
    ChroniclePresentationEvent,
    ChronicleProjection,
} from "../../../shared/chronicle-duel";
