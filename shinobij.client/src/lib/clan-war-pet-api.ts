/*
 * Clan-war PET battle — client API.
 *
 * Clan-war pet results are SERVER-AUTHORITATIVE: both sides field a pet through
 * /api/clan/war/pet, the server resolves the duel on the Showdown engine and
 * finalizes the challenge itself, and /api/clan/war/report refuses a
 * client-reported pet result. The client never re-runs anything — a decided
 * fight is WATCHED via the `watch` action, which returns the server's own
 * re-derived script. (The pinned mirror parameters that used to live here died
 * with the client mirror: there is no second engine left to keep in sync.)
 */

import type { Character } from "../types/character";
import type { Pet } from "../types/pet";
import type { ShowdownReplayScript } from "../../../shared/pet-showdown-contract";
import { clanWarPlayerKey } from "../../../shared/clan-war-campaign";

export type ClanWarPetMode = "pet1v1" | "pet2v2";
export type ClanWarPetOutcome = "from-wins" | "to-wins" | "draw";
export type ClanWarPetFighter = { name: string; pet: Pet };

export type ClanWarPetSession = {
    warId: string;
    challengeId: string;
    mode: ClanWarPetMode;
    seed: number;
    /** The opposing side reads as [] until the duel resolves (no scouting). */
    from: ClanWarPetFighter[];
    to: ClanWarPetFighter[];
    status: "awaiting-pets" | "done";
    winner?: ClanWarPetOutcome;
    /** Stamped 'showdown' on every duel decided after the engine cutover; a
     *  session without it predates the cutover and cannot be replayed. */
    engine?: "showdown";
    createdAt: number;
    updatedAt: number;
};

type PetResponse = {
    session?: ClanWarPetSession; error?: string; warEnded?: boolean;
    character?: Character; _saveVersion?: number;
};

function confirmedPetSession(session: ClanWarPetSession | undefined, order: Record<string, unknown>) {
    if (!session || session.warId !== order.warId || session.challengeId !== order.challengeId
        || !Number.isSafeInteger(session.seed) || (session.mode !== "pet1v1" && session.mode !== "pet2v2")) return false;
    const capacity = session.mode === "pet2v2" ? 2 : 1;
    const team = (side: ClanWarPetFighter[]) => Array.isArray(side) && side.length <= capacity
        && side.every(fighter => typeof fighter?.name === "string" && fighter.name.trim() && typeof fighter.pet?.name === "string");
    if (!team(session.from) || !team(session.to)) return false;
    if (session.status === "awaiting-pets") return true; // the rival roster is hidden
    return session.status === "done" && session.from.length === capacity && session.to.length === capacity
        && (session.winner === "draw" || session.winner === "from-wins" || session.winner === "to-wins");
}

async function post(body: Record<string, unknown>): Promise<PetResponse> {
    const r = await fetch("/api/clan/war/pet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(12_000),
    });
    const data = await r.json().catch(() => ({})) as PetResponse;
    if (!r.ok) {
        if (body.action === "state" && r.status === 404) return {};
        throw new Error(data?.error ?? "Your clan war pet duel could not be confirmed. Please retry.");
    }
    if (!confirmedPetSession(data?.session, body)) {
        throw new Error("This clan pet duel could not be confirmed. Reopen the battle to check your team.");
    }
    return data;
}

/** Field a pet. Idempotent — a retry by the same player re-reads the session. */
export function submitClanWarPet(warId: string, challengeId: string, petId: string): Promise<PetResponse> {
    return post({ action: "submit", warId, challengeId, petId });
}

/** Read the session (drives the waiting state + the replay). */
export function clanWarPetState(warId: string, challengeId: string): Promise<PetResponse> {
    return post({ action: "state", warId, challengeId });
}

/** Fetch the watchable script for a decided duel (null = not watchable). */
export async function clanWarPetWatch(warId: string, challengeId: string): Promise<ShowdownReplayScript | null> {
    const r = await fetch("/api/clan/war/pet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "watch", warId, challengeId }),
        signal: AbortSignal.timeout(12_000),
    });
    const data = await r.json() as { script?: ShowdownReplayScript; error?: string };
    if (r.status === 409 && data.error === "This battle predates the new arena and cannot be replayed.") return null;
    if (!r.ok || !data.script) throw new Error(data.error ?? "The pet battle replay could not be loaded. Please retry.");
    return data.script;
}

/** Which side of the challenge a player is on, for banner wording. */
export function clanWarPetSideOf(
    playerName: string,
    ch: { fromPlayer?: string; fromPlayer2?: string | null; acceptedPlayer?: string | null; acceptedPlayer2?: string | null },
): "from" | "to" | null {
    const n = clanWarPlayerKey(playerName);
    if (!n) return null;
    const eq = (v?: string | null) => clanWarPlayerKey(v ?? "") === n;
    if (eq(ch.fromPlayer) || eq(ch.fromPlayer2)) return "from";
    if (eq(ch.acceptedPlayer) || eq(ch.acceptedPlayer2)) return "to";
    return null;
}
