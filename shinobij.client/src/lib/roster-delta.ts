/**
 * The client half of roster deltas (api/player/_roster-delta.ts). The poll sends
 * the revision it holds; the server answers with the full roster (first poll,
 * after a restart, or a revision too old) or only the changed rows plus the
 * names that left. This keeps the full list the screens read, in the server's
 * order: online first, then by name. A revision is server-made (`[a-z0-9.]`), so
 * it needs no URL encoding.
 */
import type { ServerPlayerSummary } from "../types/character";
import { playerSlug } from "./utils";

type Reply = { rev?: string; delta?: true; players?: ServerPlayerSummary[]; removed?: string[] };

export function createRosterDelta() {
    let rows = new Map<string, ServerPlayerSummary>(), rev = "";
    return {
        url: () => "/api/player/roster" + (rev && "?since=" + rev),
        /** Apply a reply. Returns the rows that arrived and the full list, or null when nothing changed. */
        apply({ rev: next = "", delta, players = [], removed = [] }: Reply) {
            // A full roster that came back empty is ignored, as before (and its revision with it).
            if (!delta) { if (!players.length) return null; rows = new Map(); }
            rev = next;
            if (!players.length && !removed.length) return null;
            for (const slug of removed) rows.delete(slug);
            for (const row of players) rows.set(playerSlug(row.name), row);
            return { changed: players, all: [...rows.values()].sort((a, b) => a.online !== b.online ? (a.online ? -1 : 1) : a.name.localeCompare(b.name)) };
        },
    };
}
