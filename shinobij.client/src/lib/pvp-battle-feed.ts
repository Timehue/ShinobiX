/** The server appends a moderated message under the battle lock and returns
 * the whole feed. A successful POST must end with a fresh line by the sender.
 * The delivered text can differ from the draft after redaction. */
export type BattleChatMsg = { author: string; text: string; ts: number; role: "fighter" | "spectator" };
export type SpectatorEntry = { name: string; joinedAt: number };

export function readBattleChat(value: unknown, sentBy?: string, previous?: BattleChatMsg): BattleChatMsg[] | null {
    if (!Array.isArray(value) || !value.every(row => row
        && typeof row.author === "string" && row.author.trim()
        && typeof row.text === "string" && row.text.trim()
        && Number.isSafeInteger(row.ts) && row.ts > 0
        && (row.role === "fighter" || row.role === "spectator"))) return null;
    if (sentBy !== undefined) {
        const last = value.at(-1);
        if (!last || last.author !== sentBy
            || (previous && last.ts === previous.ts && last.author === previous.author && last.text === previous.text)) return null;
    }
    return value;
}

export function readBattleSpectators(value: unknown): SpectatorEntry[] | null {
    return Array.isArray(value) && value.every(row => row && typeof row.name === "string" && row.name.trim()
        && Number.isSafeInteger(row.joinedAt) && row.joinedAt > 0) ? value : null;
}
