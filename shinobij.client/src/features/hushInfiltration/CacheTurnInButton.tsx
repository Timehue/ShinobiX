// Turns in the caches an Anbu vault raid drops. The server owns the exchange
// (api/village/hush-infiltration.ts, action "turn-in"): it clamps the credit to the
// clan point caps and consumes only what it credits. Hidden while none are held.
import { useState } from "react";
import type { Character, VersionedCharacterCommit } from "../../types/character";
import { countItem } from "../../lib/inventory";
import { gameToast } from "../../components/GameToast";
import { INFIL_CACHE_ITEM_IDS, turnInInfilCaches, type InfilCachePool } from "../../lib/hush-infiltration-api";

const COPY: Record<InfilCachePool, { name: string; reward: (points: number) => string }> = {
    warSupply: {
        name: "War Supply Caches",
        reward: (points) => `${points.toLocaleString()} clan point${points === 1 ? "" : "s"}`,
    },
    warResources: {
        name: "War Resource Caches",
        reward: (points) => `${points.toLocaleString()} village merit`,
    },
};

const REFUSALS: Record<string, string> = {
    "nothing-to-turn-in": "You have no caches to turn in.",
    "cap-reached": "You have reached this week's clan point limit. Turn the rest in next week.",
};

export function CacheTurnInButton({ character, cache, onVersionedCharacter, inline = false }: {
    character: Character;
    cache: InfilCachePool;
    onVersionedCharacter: VersionedCharacterCommit;
    /** Render just the button, for a hall that already has a button row. */
    inline?: boolean;
}) {
    const [busy, setBusy] = useState(false);
    const held = countItem(character, INFIL_CACHE_ITEM_IDS[cache]);
    if (held <= 0) return null;
    const copy = COPY[cache];

    async function turnIn() {
        setBusy(true);
        try {
            const result = await turnInInfilCaches(character.name, cache);
            if (!result.ok) {
                gameToast(REFUSALS[result.reason] ?? "The caches could not be turned in. Please try again.");
                return;
            }
            if (!onVersionedCharacter(result.character, result._saveVersion)) return;
            const left = result.remaining > 0 ? ` ${result.remaining.toLocaleString()} left.` : "";
            gameToast(`Turned in ${result.consumed.toLocaleString()} ${copy.name} for ${copy.reward(result.points)}.${left}`);
        } catch (err) {
            gameToast(err instanceof Error ? err.message : "The caches could not be turned in. Please try again.");
        } finally {
            setBusy(false);
        }
    }

    const button = (
        <button type="button" disabled={busy} onClick={() => void turnIn()}>
            {busy ? "Turning in…" : `Turn in ${held.toLocaleString()} ${copy.name}`}
        </button>
    );
    return inline ? button : <div className="menu">{button}</div>;
}
