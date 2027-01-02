import type { Character } from "../types/character";
import { chronicleTableKind } from "./chronicle-pvp-refresh";
import { timedJsonPostInit } from "./json-post-init";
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
    interruptedMatchId?: string;
    matchUnavailable?: boolean;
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

function playableProjection(view: ChronicleProjection | undefined): view is ChronicleProjection {
    return view?.viewerSide === "p1" && chronicleTableKind(view) === "board";
}

async function readAiReply(response: Response, expected?: string, playerName?: string): Promise<ChronicleAiResult> {
    const data = await response.json().catch(() => null) as (ChronicleAiResult & { retired?: boolean }) | null;
    if (!response.ok || data?.ok !== true) {
        const interrupted = data?.interruptedMatchId;
        return {
            ok: false,
            error: typeof data?.error === "string" && data.error ? data.error : "The duel could not be confirmed. Try again.",
            ...(expected === undefined && response.status === 409 && typeof interrupted === "string" && interrupted.trim()
                ? { interruptedMatchId: interrupted } : {}),
            ...(expected !== undefined && (response.status === 404 || response.status === 410
                || (response.status === 409 && data?.retired === true)) ? { matchUnavailable: true } : {}),
        };
    }
    const id = expected ?? data.matchId;
    const table = data.session;
    if (!id || typeof id !== "string" || !id.trim() || table?.matchId !== id
        || (data.matchId != null && data.matchId !== id) || !playableProjection(table)
        || (playerName !== undefined && table.p1.name.trim().toLowerCase() !== playerName.trim().toLowerCase())) {
        return { ok: false, error: "The duel record was incomplete. Retry to recover the table." };
    }
    const outcome = table.status !== "complete" ? undefined
        : table.winner === "p1" ? "player" : table.winner === "p2" ? "opponent" : "draw";
    if ((table.winnerResult != null && table.winnerResult !== outcome)
        || (data.reward && (!outcome || data.reward.result !== outcome))) {
        return { ok: false, error: "The duel result was inconsistent. Retry to recover the table." };
    }
    // A corrupt replay need not hide an intact authoritative board.
    if (data.aiSteps != null && (!Array.isArray(data.aiSteps) || !data.aiSteps.every(step =>
        playableProjection(step) && step.p1.name === table.p1.name && step.p2.name === table.p2.name))) {
        delete data.aiSteps;
    }
    return data;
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
    /** Only an explicit decision to start over may replace this particular Hall match. */
    replaceMatchId: string | null = null,
): Promise<ChronicleAiResult> {
    try {
        const response = await fetch("/api/card-clash/ai-start", timedJsonPostInit({
            playerName, deck, difficulty, externalStakes,
            ...(dungeonRunToken ? { dungeon: { token: dungeonRunToken, ...(dungeonSlot ? { slot: dungeonSlot } : {}) } } : {}),
            ...(echoesEncounterId ? { echoes: { encounterId: echoesEncounterId } } : {}),
            ...(keeperRun ? { keeperRun: true } : {}),
            ...(typeof hallLadderBout === "number" ? { hallLadder: { bout: hallLadderBout } } : {}),
            ...(!externalStakes && !keeperRun && !dungeonRunToken && !echoesEncounterId ? { replaceMatchId } : {}),
        }));
        return await readAiReply(response, undefined, playerName);
    } catch {
        return { ok: false, error: "Could not start the duel." };
    }
}

export async function chronicleAiAction(matchId: string, intent: ChronicleActionIntent, playerName?: string): Promise<ChronicleAiResult> {
    try {
        const response = await fetch("/api/card-clash/ai-move", timedJsonPostInit({ ...intent, matchId }));
        return await readAiReply(response, matchId, playerName);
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
