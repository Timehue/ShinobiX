import { FREE_PLAY_TABLE_KEY } from "../lib/free-play-table";
import type { Character } from "../types/character";
import { rememberedCircuitTrial } from '../features/dojo-circuit/client';
import type { Screen } from "../types/core";
import { CardClashDuelScreen, type CardClashDuelConfig } from "./ClanWarTileCardDuel";
import { freePlayWaitEnded, freePlayWaitEndedTitle, freePlayWaitingNote } from "../lib/card-clash-freeplay-wait";

const FREEPLAY_CARD_CONFIG: CardClashDuelConfig = {
    stashKey: FREE_PLAY_TABLE_KEY,
    endpoint: "/api/card-clash/match",
    title: "Free-Play Chronicle Showdown",
    backScreen: "shinobiTiles",
    backLabel: "Back to Card Hall",
    emptyTitle: "No active Chronicle showdown",
    emptyNote: "Return to the Card Hall to find an opponent and start a new match.",
    emptyBackLabel: "Back to Card Hall",
    awaitingNote: "Waiting for your opponent to join the showdown.",
    // 90 s join window (api/card-clash/_freeplay-join-window.ts): a countdown
    // while waiting, the no-show result after, and leaving calls the table off.
    waitingNote: (waiting) => freePlayWaitingNote(waiting),
    waitingEnded: freePlayWaitEnded,
    waitingEndedTitle: freePlayWaitEndedTitle,
    cancelOnLeave: true,
    forfeitConfirm: "Forfeit the showdown? Your opponent takes the win.",
    // The Chronicle Point line under this note comes from the server's result.
    doneNote: (won, draw) => draw
        ? "Technical draw. Free play is unranked."
        : won ? "Victory. Free play is unranked, so no rating changes." : "Defeat. No rating was lost.",
    autoJoin: true,
};

export function CardClashFreePlay({ character, setScreen, sharedImages = {}, onVersionedCharacter }: { character: Character; setScreen: (s: Screen) => void; sharedImages?: Record<string, string>; onVersionedCharacter?: (character: Character, saveVersion: number) => boolean }) {
    return <CardClashDuelScreen character={character} setScreen={setScreen} config={rememberedCircuitTrial(character.name) === 'cards' ? CIRCUIT_CARD_CONFIG : FREEPLAY_CARD_CONFIG} sharedImages={sharedImages} onVersionedCharacter={onVersionedCharacter} />;
}
const CIRCUIT_CARD_CONFIG: CardClashDuelConfig = { ...FREEPLAY_CARD_CONFIG, title: 'Dojo Circuit · Card Clash', eventLabel: 'CIRCUIT', backScreen: 'dojoCircuit', backLabel: 'Return to Circuit',
    doneNote: (won, draw) => draw ? 'A drawn trial. No seal is awarded.' : won ? 'Return to the Circuit to view your seal. A completed duel with meaningful play from both sides qualifies; early forfeits do not.' : 'The trial remains open. Try again when you are ready.' };
