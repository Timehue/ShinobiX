import { trimChronicleCardsToPackableCap } from '../card-clash/_collection-cap.js';
import { countChronicleCardsWithStarter, validateDeckIds, CHRONICLE_RULES_VERSION } from '../../shared/chronicle-duel.js';
import { isChronicleProgressionCardId } from '../card-clash/_progression-cards.js';
import { normalizePetTutorialProgress } from '../../shared/pet-tutorial.js';

export function sanitizeCardsAndHistory(char: Record<string, unknown>, exChar: Record<string, unknown>) {

    // Packs, trades and progression change the collection on the server.
    // A client can have the latest save version and still be rendering the
    // collection from before a purchase or sale. Never settle that draft.
    if ('tileCards' in char || Array.isArray(exChar.tileCards)) {
        const keptProgression = new Set<string>();
        char.tileCards = trimChronicleCardsToPackableCap(exChar.tileCards).filter(id => {
            if (!isChronicleProgressionCardId(id)) return true;
            if (keptProgression.has(id)) return false;
            keptProgression.add(id);
            return true;
        });
    }

    // A stale deck is preserved until the player explicitly saves a legal
    // current-rules replacement. Forged, malformed or unowned submissions can
    // never overwrite the last valid deck.
    if ('cardClashDeck' in char) {
        const requestedDeck = Array.isArray(char.cardClashDeck)
            ? char.cardClashDeck.filter((id): id is string => typeof id === 'string')
            : [];
        const ownedCards = countChronicleCardsWithStarter(
            Array.isArray(char.tileCards)
                ? char.tileCards.filter((id): id is string => typeof id === 'string')
                : [],
        );
        if (validateDeckIds(requestedDeck, ownedCards).valid) {
            char.cardClashDeck = requestedDeck;
        } else if (Array.isArray(exChar.cardClashDeck)) {
            char.cardClashDeck = structuredClone(exChar.cardClashDeck);
        } else {
            delete char.cardClashDeck;
        }
    }
    if ('cardClashTutorialVersion' in char) {
        char.cardClashTutorialVersion = Math.max(
            0,
            Math.min(
                CHRONICLE_RULES_VERSION,
                Math.floor(Number(char.cardClashTutorialVersion) || 0),
            ),
        );
    }
    if ('petTutorialProgress' in char) {
        char.petTutorialProgress = normalizePetTutorialProgress(char.petTutorialProgress);
    }

    // ─── battleHistory caps ───────────────────────────────────────────────────
    // Display-only "recent fights" reflection log (Profile → Battles). Carries no
    // rewards, so it needs no reward gating — just bound the size so a forged
    // save can't bloat KV: cap the number of battles kept and the actions per
    // battle. Keep the newest entries (client stores newest-first).
    const BATTLE_HISTORY_CAP = 10;
    const BATTLE_ACTIONS_CAP = 120;
    if ('battleHistory' in char) {
        if (!Array.isArray(char.battleHistory)) {
            delete (char as Record<string, unknown>).battleHistory;
        } else {
            char.battleHistory = (char.battleHistory as Array<Record<string, unknown>>)
                .slice(0, BATTLE_HISTORY_CAP)
                .map((b) => {
                    if (b && Array.isArray((b as { actions?: unknown }).actions) && (b.actions as unknown[]).length > BATTLE_ACTIONS_CAP) {
                        return { ...b, actions: (b.actions as unknown[]).slice(-BATTLE_ACTIONS_CAP) };
                    }
                    return b;
                });
        }
    }
}
