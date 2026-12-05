/*
 * Client wrappers for the Weekly Clan Boss Gauntlet (api/clan-boss/*). An assault
 * reuses the Battle-Towers fight screen; only start + settle are clan-boss-specific
 * (the server computes damage and banks it into the clan pool). Auth headers are
 * attached by the global fetch interceptor. Player-facing admission is gated
 * by the public live-capability projection at each mixed-purpose surface.
 */
import type { TowerSession, TowerHostLoadout } from "./towers-api";
import type { ClanBossPartyEnvelope } from "../../../shared/clan-boss-operation";

/** strengthBonusPct: the score bonus for a stronger tailed beast (0 otherwise; absent from older servers). */
export type ClanBossStanding = { clanName: string; score: number; killed: boolean; rank: number; strengthBonusPct?: number };
export type ClanBossMyClan = {
    clanName: string; pool: number; poolMax: number; killed: boolean; damageDealt: number;
    participants: number; attemptsPerMember: number; myAttemptsLeft: number; rank: number | null; score: number;
    strengthBonusPct?: number;
    rulesVersion?: 1 | 2;
    attemptPolicy?: 'each-participant' | 'host-only';
};
export type ClanBossView = {
    ok: boolean;
    active: boolean;
    weekId?: string;
    endsAt?: number;
    boss?: { id: string; name: string; icon: string; flavor: string; mechanic: string; sectorId: number } | null;
    sectorState?: { weekId: string; bossId: string; sectorId: number; sectorName: string; regionName: string; pressure: number; version: number; updatedAt: number };
    inClan?: boolean;
    myClan?: ClanBossMyClan | null;
    standings?: ClanBossStanding[];
    lastWeek?: { rank: number; score: number; killed: boolean } | null;
};

export async function fetchClanBoss(player: string): Promise<ClanBossView | null> {
    try {
        const r = await fetch(`/api/clan-boss/get?player=${encodeURIComponent(player)}`);
        if (!r.ok) return null;
        return (await r.json()) as ClanBossView;
    } catch { return null; }
}

export type ClanBossStartResult =
    | { runId: string; session: TowerSession; replayed?: boolean; boss?: { id: string; name: string; icon: string } }
    | { error: string; status?: number };

export async function startClanBossAssault(hostName: string, partyId: string | undefined, expectedVersion: number | undefined, requestId: string, hostLoadout?: TowerHostLoadout): Promise<ClanBossStartResult> {
    try {
        const r = await fetch("/api/clan-boss/assault-start", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ hostName, partyId, expectedVersion, requestId, hostLoadout }),
        });
        const data = await r.json().catch(() => ({})) as Record<string, unknown>;
        if (!r.ok) return { error: (data.error as string) ?? "The clan boss assault could not start. Try again in a moment.", status: r.status };
        return data as ClanBossStartResult;
    } catch (e) { return { error: String((e as Error).message) }; }
}

export async function fetchClanBossParty(playerName: string): Promise<ClanBossPartyEnvelope | null> {
    try {
        const response = await fetch(`/api/clan-boss/party?player=${encodeURIComponent(playerName)}`);
        if (response.status === 404) return { ok: false, errorCode: "parties-disabled", serverNow: Date.now(), party: null, invitations: [], publicParties: [], population: { publicParties: 0, openSeats: 0 } };
        if (!response.ok) return null;
        return await response.json() as ClanBossPartyEnvelope;
    } catch { return null; }
}

export async function mutateClanBossParty(input: {
    playerName: string;
    action: string;
    partyId?: string;
    expectedVersion?: number;
    target?: string;
    visibility?: "public" | "private";
    ping?: string;
    requestId: string;
}): Promise<ClanBossPartyEnvelope> {
    try {
        const response = await fetch("/api/clan-boss/party", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(input),
        });
        const data = await response.json().catch(() => ({})) as ClanBossPartyEnvelope;
        if (!response.ok) return { ...data, ok: false, serverNow: Date.now(), party: data.party ?? null, invitations: data.invitations ?? [], publicParties: data.publicParties ?? [], population: data.population ?? { publicParties: 0, openSeats: 0 } };
        return data;
    } catch {
        return { ok: false, error: "The operation service is offline. Your party state was not changed.", errorCode: "offline", serverNow: Date.now(), party: null, invitations: [], publicParties: [], population: { publicParties: 0, openSeats: 0 } };
    }
}

const SETTLE_UNCONFIRMED = "Your clan boss result could not be confirmed. Try again in a moment.";

/**
 * Bank a finished assault (used as BattleTowerFight's settleFn). Idempotent
 * server-side, so a retry is always safe.
 *
 * A server error, a rate limit or a dropped connection means nothing was
 * confirmed. It throws, so the fight screen offers "Try again" and does
 * not leave as settled with rewards (and any gear drop) it never saw. A refusal
 * that retrying cannot change, such as an expired assault, is still returned.
 */
export async function settleClanBossAssault(runId: string, playerName: string): Promise<unknown> {
    let r: Response;
    try {
        r = await fetch("/api/clan-boss/assault-settle", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ runId, playerName }),
        });
    } catch { throw new Error(SETTLE_UNCONFIRMED); }
    const body = await r.json().catch(() => ({})) as { error?: unknown };
    if (r.status >= 500 || r.status === 429 || r.status === 408) {
        throw new Error(typeof body.error === "string" && body.error ? body.error : SETTLE_UNCONFIRMED);
    }
    return body;
}
