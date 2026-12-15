import type { Character } from "../types/character";
import type { TavernMessage } from "../types/pvp-ui";

/** Both Tavern and Home use the same room identifier, player and quoted line. */
export function postTavernMessage(room: string, character: Character, text: string, reply?: TavernMessage["replyTo"] | null) {
    return fetch(`/api/village/chat?village=${encodeURIComponent(room)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            author: character.name, text, rank: character.rankTitle,
            customTitle: character.customTitle, level: character.level,
            ...(reply ? { replyTo: { author: reply.author, text: reply.text } } : {}),
        }),
    });
}
