/**
 * The client half of roster deltas (api/player/_roster-delta.ts). The poll sends
 * the revision it holds; the server answers with the full roster (first poll,
 * after a restart, or a revision too old) or only the changed rows plus the
 * names that left. This keeps the full list the screens read, in the server's
 * order: online first, then by name. A revision is server-made (`[a-z0-9.]`), so
 * it needs no URL encoding.
 *
 * The first reply holds only players online or seen in the last week
 * (`partial`). A screen that lists or ranks every account calls
 * `requestFullRoster()` when it opens; from then on the polls ask for `all=1`.
 */
import type { ServerPlayerSummary } from "../types/character";
import { playerSlug } from "./utils";

type Reply = { rev?: string; delta?: true; partial?: true; players?: ServerPlayerSummary[]; removed?: string[] };

let allWanted = false, kick: (() => void) | null = null;

/** Every account, not just the active ones: asked once, kept for the session. */
export function requestFullRoster(): void {
    if (allWanted) return;
    allWanted = true;
    kick?.();
}

/** Test hook. */
export function __resetRosterDeltaForTests(): void { allWanted = false; kick = null; }

/** `onWantAll` runs when a screen first asks for every account, to poll at once. */
export function createRosterDelta(onWantAll?: () => void) {
    let rows = new Map<string, ServerPlayerSummary>(), rev = "", partial = false;
    // Only a list that is missing accounts needs the extra poll.
    kick = () => { if (partial) onWantAll?.(); };
    return {
        held: () => rev || null,
        /** `to` is a hinted revision: it only keeps the edge cache from answering with a copy made before it. */
        url(to = "") {
            // A reply without a revision (a stub) is never partial: leave its URL alone.
            const all = allWanted && (partial || !!rev);
            // Deltas never bring back unchanged old accounts, so a partial list starts over.
            if (allWanted && partial) rev = "";
            const q = [rev && "since=" + rev, all && "all=1", rev && to && "to=" + to].filter(Boolean).join("&");
            return "/api/player/roster" + (q && "?" + q);
        },
        /** Apply a reply. Returns the rows that arrived and the full list, or null when nothing changed. */
        apply({ rev: next = "", delta, partial: part, players = [], removed = [] }: Reply) {
            // A full roster that came back empty is ignored, as before (and its revision with it).
            if (!delta) { if (!players.length) return null; rows = new Map(); partial = !!part; }
            rev = next;
            if (!players.length && !removed.length) return null;
            for (const slug of removed) rows.delete(slug);
            for (const row of players) rows.set(playerSlug(row.name), row);
            return { changed: players, all: [...rows.values()].sort((a, b) => a.online !== b.online ? (a.online ? -1 : 1) : a.name.localeCompare(b.name)) };
        },
    };
}
