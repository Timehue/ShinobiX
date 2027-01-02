import { ECHOES_OPPONENTS } from "../data/echoes-of-war";

const KEY = "echoesAiMatch.v1";
type ResumeStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Links = Record<string, string>;

function key(player: string, encounterId: string): string {
    return `${KEY}:${player.trim().toLowerCase()}:${encounterId}`;
}

function legacy(store: ResumeStorage): { encounterId: string; matchId: string } | null {
    try {
        const entry = JSON.parse(store.getItem(KEY) ?? "null");
        if (typeof entry?.matchId === "string" && entry.matchId.trim()
            && ECHOES_OPPONENTS.some(opponent => opponent.id === entry.encounterId)) return entry;
    } catch { /* A malformed legacy pointer must not hide a live table. */ }
    return null;
}

/** One live match per memory and player in this tab. Old builds stored just
 *  one unscoped pointer. Keep it readable until that floor is reopened or
 *  replaced. Only the server can confirm ownership and match state. */
export function readEchoesLinks(player: string, storage?: ResumeStorage): Links {
    const links: Links = {};
    try {
        const store = storage ?? sessionStorage;
        const prior = legacy(store);
        if (prior) links[prior.encounterId] = prior.matchId;
        for (const { id } of ECHOES_OPPONENTS) {
            const matchId = store.getItem(key(player, id));
            if (matchId?.trim()) links[id] = matchId;
        }
    } catch { /* Private browsing can block session storage. */ }
    return links;
}

/** Call after a successful deal, resume or result. A failed replacement
 *  leaves the previous match available. */
export function updateEchoesLinks(
    player: string, links: Links, id: string, matchId: string | null, storage?: ResumeStorage,
): Links {
    if (!ECHOES_OPPONENTS.some(opponent => opponent.id === id) || (matchId !== null && !matchId.trim())) return links;
    const next = { ...links };
    if (matchId) next[id] = matchId;
    else delete next[id];
    try {
        const store = storage ?? sessionStorage;
        const slot = key(player, id);
        if (matchId) store.setItem(slot, matchId);
        else store.removeItem(slot);
        const prior = legacy(store);
        if (prior?.encounterId === id && prior.matchId === links[id]) store.removeItem(KEY);
    } catch { /* The current visit keeps its in-memory links. */ }
    return next;
}
