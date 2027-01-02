/*
 * Ranked 2v2 — client transport.
 *
 * Pair, queue, fight, rate. The fight itself runs on the shared four-player
 * surfaces (tower-pvp-api.ts), so this file owns only the duo handshake, the
 * queue, and the ladder settle. Nothing here decides an outcome or a rating.
 */
import { isArenaMatchView, type TowerPvpMatch } from "./tower-pvp-api";
import type { Character } from "../types/character";

export type Ranked2v2Member = {
    slug: string;
    displayName: string;
    rating: number;
    accepted: boolean;
};

export type Ranked2v2Duo = {
    id: string;
    members: Ranked2v2Member[];
    status: "forming" | "ready" | "queued" | "matched" | "closed";
    expiresAt: number;
    matchId?: string;
};

export type Ranked2v2Queue =
    | { state: "idle" }
    | { state: "queued"; position: number; waiting: number; rating: number }
    | { state: "matched"; matchId: string };

export type Ranked2v2State = {
    duo: Ranked2v2Duo | null;
    queue: Ranked2v2Queue;
    match: TowerPvpMatch | null;
};

export type Ranked2v2RatingLine = {
    slug: string;
    teamId: "amber" | "violet";
    outcome: "win" | "loss" | "draw";
    delta: number;
    newRating: number;
};

export type Ranked2v2Settlement = {
    settled: true;
    rating: Ranked2v2RatingLine[];
    mine: Ranked2v2RatingLine | null;
    duo: Ranked2v2Duo | null;
    match: TowerPvpMatch | null;
    character?: Character;
    _saveVersion?: number;
};

const unconfirmed = "Could not confirm the Ranked 2v2 response. Check the queue and retry.";

async function post(body: Record<string, unknown>, poll?: AbortSignal): Promise<Record<string, unknown>> {
    const deadline = AbortSignal.timeout(12_000);
    const response = await fetch("/api/pvp/ranked-2v2", {
        signal: poll && typeof AbortSignal.any === "function" ? AbortSignal.any([poll, deadline]) : deadline,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => null) as Record<string, unknown> | null;
    if (!response.ok) throw new Error(String(data?.error ?? "Ranked 2v2 request failed."));
    if (!data || typeof data !== "object") throw new Error(unconfirmed);
    return data;
}

export type Ranked2v2Action = "status" | "invite" | "accept" | "leave" | "queue" | "unqueue" | "ready";

// A damaged status reply must leave the last confirmed duo and queue in place.
function normalize(raw: Record<string, unknown>): Ranked2v2State {
    const { queue, duo, match } = raw as Partial<Ranked2v2State>;
    if (!queue || !["idle", "queued", "matched"].includes(queue.state)
        || (duo != null && (!Array.isArray(duo.members) || duo.members.some(member => typeof member?.slug !== "string")))
        || (match != null && !isArenaMatchView(match))
        || (queue.state === "matched" && (!match || match.matchId !== queue.matchId))) {
        throw new Error(unconfirmed);
    }
    return { queue, duo: duo ?? null, match: match ?? null };
}

export async function ranked2v2(
    action: Ranked2v2Action,
    playerName: string,
    extra: Record<string, unknown> = {},
    poll?: AbortSignal,
): Promise<Ranked2v2State> {
    return normalize(await post({ action, playerName, ...extra }, poll));
}

/**
 * Apply the ladder result. Exactly-once on the server via a durable per-match
 * receipt, so every member may call it and retries are free.
 *
 * Shaped as BattleTowerFight's `settleFn` (runId, playerName) — the runId IS the
 * match id — so the fight screen needs no ranked-specific branch.
 */
export function settleRanked2v2(playerName: string) {
    return async (matchId: string, _caller: string): Promise<Ranked2v2Settlement> => {
        const receipt = await post({ action: "settle", playerName, matchId }) as unknown as Ranked2v2Settlement;
        if (receipt.settled !== true || !Array.isArray(receipt.rating)
            || (receipt.match !== null && receipt.match?.matchId !== matchId)) {
            throw new Error("Could not confirm this ranked result. Retry settlement.");
        }
        return receipt;
    };
}
