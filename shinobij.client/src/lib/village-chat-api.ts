import type { Character } from "../types/character";
import type { TavernMessage } from "../types/pvp-ui";

/** Both endpoints return the transcript filtered for the current reader. */
export function isTavernTranscript(value: unknown): value is TavernMessage[] {
    return Array.isArray(value) && value.every(line =>
        typeof line?.author === "string" && typeof line.text === "string" && Number.isFinite(line.ts)
        && (line.system == null || typeof line.system === "boolean")
        && (line.level == null || Number.isFinite(line.level))
        && (line.legacyStage == null || Number.isFinite(line.legacyStage))
        && [line.rank, line.customTitle, line.customTitleStyle, line.customTitleIcon, line.avatarBanner]
            .every(field => field == null || typeof field === "string")
        && (line.replyTo == null || (typeof line.replyTo.author === "string" && typeof line.replyTo.text === "string")));
}

/** The service appends the writer's own line before returning the reader's
 * transcript. An empty read can be valid. An empty send receipt cannot. */
export const UNKNOWN_CHAT_DELIVERY = "Couldn’t confirm delivery. Check the room before sending again.";

export async function postTavernMessage(room: string, character: Pick<Character, "name">, text: string, reply?: TavernMessage["replyTo"] | null): Promise<TavernMessage[]> {
    const response = await fetch(`/api/village/chat?village=${encodeURIComponent(room)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout?.(20_000),
        body: JSON.stringify({
            author: character.name, text,
            ...(reply ? { replyTo: { author: reply.author, text: reply.text } } : {}),
        }),
    }).catch(() => { throw new Error(UNKNOWN_CHAT_DELIVERY); });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
        throw new Error(typeof data?.error === "string" && data.error ? data.error : `Could not send (${response.status}).`);
    }
    if (!isTavernTranscript(data)) throw new Error(UNKNOWN_CHAT_DELIVERY);
    const sent = data.at(-1);
    if (!sent || sent.system || sent.author !== character.name || !sent.text.trim()) throw new Error(UNKNOWN_CHAT_DELIVERY);
    return data;
}

/** A push can finish reading our new post and later lines before the send
 * response arrives. Keep that newer read, even if the full log rolled over. */
export function receiptAlreadySeen(current: TavernMessage[] | undefined, receipt: TavernMessage[]) {
    const sent = receipt.at(-1);
    return !!sent && !!current?.some((line, index) => index < current.length - 1
        && line.ts === sent.ts && line.author === sent.author && line.text === sent.text);
}
