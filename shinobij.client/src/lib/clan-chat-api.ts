/*
 * Client wrappers for clan chat (api/clan/chat/*). Auth headers are attached by
 * the global fetch interceptor; we pass playerName + clan for the membership
 * check. GET uses a `since` cursor so idle polls transfer an empty list.
 */
import { capturePlayerSession } from '../authFetch';

/** The server stamps the sender and time, and may clean the submitted text. */
export type ClanChatMessage = { id: string; name: string; text: string; ts: number };

function message(value: unknown): value is ClanChatMessage {
    const line = value as Partial<ClanChatMessage> | null;
    return !!line && typeof line.id === 'string' && !!line.id.trim()
        && typeof line.name === 'string' && !!line.name.trim()
        && typeof line.text === 'string' && !!line.text.trim()
        && Number.isSafeInteger(line.ts) && Number(line.ts) > 0;
}

function transcript(lines: unknown): lines is ClanChatMessage[] {
    return Array.isArray(lines) && lines.every(message)
        && new Set(lines.map(line => line.id)).size === lines.length;
}

export class ClanChatUnavailable extends Error {
    readonly denied: boolean;
    constructor(denied: boolean) {
        super("Could not read clan messages.");
        this.denied = denied;
    }
}

export async function fetchClanChat(player: string, clan: string, since = 0): Promise<ClanChatMessage[]> {
    const current = capturePlayerSession();
    const r = await fetch(`/api/clan/chat/get?playerName=${encodeURIComponent(player)}&clan=${encodeURIComponent(clan)}&since=${since}`,
        { signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new ClanChatUnavailable(!current() || r.status === 401 || r.status === 403);
    const data = await r.json().catch(() => null);
    if (!current() || !transcript(data?.messages) || data.ok === false || data.error) {
        throw new ClanChatUnavailable(!current());
    }
    return data.messages;
}

export const CLAN_CHAT_SEND_FAILED = "Could not confirm your message. Check the chat before sending again.";

export async function sendClanChat(player: string, clan: string, text: string): Promise<{ ok: boolean; error?: string; messages?: ClanChatMessage[] }> {
    const current = capturePlayerSession();
    try {
        const r = await fetch("/api/clan/chat/send", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName: player, clan, text }),
            signal: AbortSignal.timeout(20_000),
        });
        const data = await r.json().catch(() => null) as {
            ok?: unknown; message?: unknown; messages?: unknown; error?: unknown;
        } | null;
        const line = data?.message;
        if (current() && r.ok && data?.ok === true && !data.error && message(line)
            && line.name.toLowerCase() === player.trim().toLowerCase() && transcript(data.messages)
            && data.messages.some(m => m.id === line.id && m.name === line.name && m.ts === line.ts && m.text === line.text)) {
            return { ok: true, messages: data.messages };
        }
        if (current() && r.status >= 400 && r.status < 500 && typeof data?.error === 'string' && data.error.trim()) {
            return { ok: false, error: data.error };
        }
    } catch { /* A missing acknowledgement can still mean the server stored the message. */ }
    return { ok: false, error: CLAN_CHAT_SEND_FAILED };
}
