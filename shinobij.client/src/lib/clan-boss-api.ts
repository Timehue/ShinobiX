/*
 * Client wrappers for the Weekly Clan Boss Gauntlet (api/clan-boss/*). An assault
 * reuses the Battle-Towers fight screen; only start + settle are clan-boss-specific
 * (the server computes damage and banks it into the clan pool). Auth headers are
 * attached by the global fetch interceptor. Player-facing admission is gated
 * by the public live-capability projection at each mixed-purpose surface.
 */
import type { TowerSession, TowerHostLoadout } from "./towers-api";
import { CLAN_BOSS_PARTY_MAX, type ClanBossPartyEnvelope, type ClanBossPartyView } from "../../../shared/clan-boss-operation";
import { playerSlug } from "./utils";
import { isTowerBoard } from "./tower-board";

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

// Only present a published operation. A partial success can follow an accepted
// reservation, so an invalid board must remain recoverable under the same request.
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function validView(view: ClanBossView | null): view is ClanBossView {
    if (view?.ok !== true || typeof view.active !== "boolean") return false;
    if (!view.active) return true;
    const { myClan: clan, sectorState, boss, standings } = view;
    if (boss && (!text(boss.id) || !text(boss.name) || (boss.flavor != null && typeof boss.flavor !== "string")
        || typeof boss.mechanic !== "string" || !count(boss.sectorId))) return false;
    if (sectorState && (!text(sectorState.sectorName) || typeof sectorState.regionName !== "string"
        || !Number.isFinite(sectorState.pressure))) return false;
    if (standings != null && (!Array.isArray(standings) || !standings.every(row => text(row?.clanName)
        && count(row.rank) && Number.isFinite(row.score) && (row.strengthBonusPct == null || Number.isFinite(row.strengthBonusPct))))) return false;
    if (!view.inClan) return view.inClan === false && !clan;
    return !!clan && text(clan.clanName) && count(clan.pool) && count(clan.poolMax) && clan.poolMax > 0
        && count(clan.damageDealt) && count(clan.participants) && count(clan.myAttemptsLeft)
        && typeof clan.killed === "boolean" && (clan.rank == null || count(clan.rank))
        && (clan.strengthBonusPct == null || Number.isFinite(clan.strengthBonusPct));
}

function validParty(party: ClanBossPartyView | null): party is ClanBossPartyView {
    if (!party || !text(party.id) || !count(party.version) || !party.version
        || !["forming", "queued", "starting", "active", "completed", "disbanded", "expired"].includes(party.status)
        || !["public", "private"].includes(party.visibility)
        || ![party.allReady, party.canStart, party.fallbackAvailable].every(flag => typeof flag === "boolean")
        || !Array.isArray(party.pings) || !party.pings.every(ping => text(ping?.by) && text(ping.kind))
        || !Array.isArray(party.invitedSlugs) || !party.invitedSlugs.every(text)
        || !Array.isArray(party.members) || !party.members.length || party.members.length > CLAN_BOSS_PARTY_MAX) return false;
    const members = new Set<string>();
    for (const member of party.members) {
        if (!text(member?.slug) || members.has(member.slug) || !text(member.displayName)
            || typeof member.ready !== "boolean" || !["online", "stale"].includes(member.connection)) return false;
        members.add(member.slug);
    }
    return members.has(party.leaderSlug);
}

function ownParty(party: ClanBossPartyView | null, player: string): party is ClanBossPartyView {
    return validParty(party) && party.members.some(member => member.slug === playerSlug(player));
}

function validLobby(data: ClanBossPartyEnvelope | null, player: string): data is ClanBossPartyEnvelope {
    return data?.ok === true && count(data.serverNow)
        && (data.party === null || ownParty(data.party, player))
        && count(data.population?.publicParties) && count(data.population?.openSeats)
        && Array.isArray(data.invitations) && data.invitations.every(validParty)
        && Array.isArray(data.publicParties) && data.publicParties.every(validParty);
}

export function isClanBossRun(value: unknown, player: string): value is { runId: string; session: TowerSession } {
    return record(value) && text(value.runId) && value.runId.startsWith("cboss-")
        && isTowerBoard(value.session, value.runId, player);
}

export async function fetchClanBoss(player: string): Promise<ClanBossView | null> {
    try {
        const r = await fetch(`/api/clan-boss/get?player=${encodeURIComponent(player)}`);
        if (!r.ok) return null;
        const data: ClanBossView | null = await r.json();
        return validView(data) ? data : null;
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
        const data: unknown = await r.json().catch(() => null);
        if (!r.ok) return {
            error: record(data) && text(data.error) ? data.error : "The clan boss assault could not start. Try again in a moment.",
            status: r.status,
        };
        if (isClanBossRun(data, hostName) && !("error" in data)) return data;
    } catch { /* A missing response does not cancel a reservation. */ }
    return { error: "The assault could not be confirmed. Rejoin if it appears, or retry the same start." };
}

export async function fetchClanBossParty(playerName: string): Promise<ClanBossPartyEnvelope | null> {
    try {
        const response = await fetch(`/api/clan-boss/party?player=${encodeURIComponent(playerName)}`);
        if (response.status === 404) return { ok: false, errorCode: "parties-disabled", serverNow: Date.now(), party: null, invitations: [], publicParties: [], population: { publicParties: 0, openSeats: 0 } };
        if (!response.ok) return null;
        const data: ClanBossPartyEnvelope | null = await response.json();
        return validLobby(data, playerName) ? data : null;
    } catch { return null; }
}

// A poll can race a newer write. A version belongs to just one party.
// Preserve identity on heartbeat-only updates so a stable roster doesn't redraw.
export function applyClanBossPoll(current: ClanBossPartyEnvelope | null, next: ClanBossPartyEnvelope | null) {
    if (!next) return current;
    if (!current?.ok || !next.ok) return next;
    const oldParty = current.party;
    if (oldParty && next.party?.id === oldParty.id && oldParty.version !== next.party.version) {
        return next.party.version > oldParty.version ? next : current;
    }
    if (next.serverNow < current.serverNow) return current;
    const shown = (reply: ClanBossPartyEnvelope) => JSON.stringify(reply,
        (key, value) => /^(serverNow|lastSeenAt|updatedAt)$/.test(key) ? undefined : value);
    return shown(current) === shown(next) ? current : next;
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
    const unconfirmed: ClanBossPartyEnvelope = {
        ok: false, error: "Your party change could not be confirmed. Check the roster before retrying.", errorCode: "offline",
        serverNow: Date.now(), party: null, invitations: [], publicParties: [], population: { publicParties: 0, openSeats: 0 },
    };
    try {
        const response = await fetch("/api/clan-boss/party", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(input),
        });
        const data: ClanBossPartyEnvelope | null = await response.json();
        if (response.ok && validLobby(data, input.playerName)) return data;
        if (!response.ok && data) return {
            ...unconfirmed, error: text(data.error) ? data.error : unconfirmed.error,
            errorCode: text(data.errorCode) ? data.errorCode : unconfirmed.errorCode,
            party: ownParty(data.party, input.playerName) ? data.party : null,
        };
    } catch { /* Leave the last confirmed roster in place until the next poll. */ }
    return unconfirmed;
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
    const body: unknown = await r.json().catch(() => null);
    if (!record(body)) throw new Error(SETTLE_UNCONFIRMED);
    if (r.status >= 500 || r.status === 429 || r.status === 408 || body.retryable === true
        || (r.ok ? body.ok !== true || !!body.error : !text(body.error))) {
        throw new Error(text(body.error) ? body.error : SETTLE_UNCONFIRMED);
    }
    return body;
}
