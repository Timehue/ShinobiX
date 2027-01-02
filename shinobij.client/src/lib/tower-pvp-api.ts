import { TOWER_PVP_REQUEST_ID } from "../../../shared/tower-pvp";
import type {
    TowerPvpActionResponse,
    TowerPvpMatchView,
    TowerPvpSettleResponse,
} from "../../../shared/tower-pvp";
import {
    createTowerMoveToken,
    replayTowerTransportOnce as replayTransportOnce,
    towerPlayerSlug,
    TowerTransportError,
    type TowerActionInput,
    type TowerActionResponse,
    type TowerSession,
} from "./towers-api";

export type TowerPvpMatch = TowerPvpMatchView<TowerSession>;
export type TowerPvpPresence =
    | { state: "idle"; match: null; queuePosition: null }
    | { state: "queued"; match: null; queuePosition: number; queuedAt: number; queueRequestId?: string }
    | { state: "matched"; match: TowerPvpMatch; queuePosition: null };

type TowerPvpErrorBody = {
    error?: string;
    errorCode?: string;
    reason?: string;
    currentVersion?: number;
    match?: TowerPvpMatch;
};

export class TowerPvpApiError extends Error {
    override readonly name = "TowerPvpApiError";
    readonly status: number;
    readonly errorCode: string | undefined;
    readonly reason: string | undefined;
    readonly currentVersion: number | undefined;
    readonly match: TowerPvpMatch | undefined;
    constructor(
        message: string,
        status: number,
        errorCode?: string,
        match?: TowerPvpMatch,
        reason?: string,
        currentVersion?: number,
    ) {
        super(message);
        this.status = status;
        this.errorCode = errorCode;
        this.match = match;
        this.reason = reason;
        this.currentVersion = currentVersion;
    }
}

const TOWER_PVP_TIMEOUT_MS = 12_000;

function clientRequestId(prefix: "queue" | "ready" | "leave"): string {
    const random = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
    return `tpvp_${prefix}_${random}`.slice(0, 80);
}

async function pvpJson<T>(url: string, playerName: string, init?: RequestInit): Promise<T> {
    const controller = new AbortController();
    const external = init?.signal;
    const abortFromExternal = () => controller.abort(external?.reason);
    if (external?.aborted) abortFromExternal();
    else external?.addEventListener("abort", abortFromExternal, { once: true });
    const timeout = globalThis.setTimeout(() => controller.abort(new DOMException("Team Arena timed out.", "TimeoutError")), TOWER_PVP_TIMEOUT_MS);
    try {
        const response = await fetch(url, { ...init, signal: controller.signal });
        const body = await response.json().catch(() => null) as (T & TowerPvpErrorBody) | null;
        if (!response.ok) {
            throw new TowerPvpApiError(
                body?.error || body?.reason || "The Team Arena request could not be confirmed. Reopen the lobby to check your match.",
                response.status,
                body?.errorCode,
                response.status !== 401 && response.status !== 403 && isArenaMatchView(body?.match, playerName) ? body?.match : undefined,
                body?.reason,
                body?.currentVersion,
            );
        }
        if (!body || typeof body !== "object") throw new TowerTransportError("Could not confirm the Team Arena response.");
        return body;
    } catch (error) {
        if (error instanceof TowerPvpApiError) throw error;
        if (controller.signal.aborted || error instanceof TypeError) {
            throw new TowerTransportError(external?.aborted ? "Team Arena request cancelled." : "Team Arena connection was interrupted.");
        }
        throw error;
    } finally {
        globalThis.clearTimeout(timeout);
        external?.removeEventListener("abort", abortFromExternal);
    }
}

// A matched queue immediately dereferences the roster and viewer. Once the
// fight starts it hands the same reply to the board without another read.
export function isArenaMatchView(value: unknown, playerName?: string): value is TowerPvpMatch {
    const match = value as Partial<TowerPvpMatch> | null | undefined;
    if (!match?.status || typeof match.matchId !== "string" || !match.matchId || !Number.isSafeInteger(match.version)
        || !["ready", "active", "done", "cancelled"].includes(match.status)
        || !Array.isArray(match.roster) || !match.viewer
        || !match.roster.every(member => typeof member?.slug === "string" && typeof member.actorId === "string"
            && typeof member.displayName === "string" && ["amber", "violet"].includes(member.teamId))
        || !match.roster.some(member => member.actorId === match.viewer?.actorId && member.teamId === match.viewer?.teamId)) {
        return false;
    }
    const seats = match.roster;
    // A completed tournament projection may omit lobby-only ready flags.
    const tournamentResult = match.status === "done" && match.binding?.kind === "tournament";
    const size = match.rules?.teamSize ?? seats.length / 2;
    if ((size !== 1 && size !== 2) || seats.length !== size * 2
        || seats.filter(member => member.teamId === "amber").length !== size
        || new Set(seats.map(member => member.actorId)).size !== seats.length
        || new Set(seats.map(member => member.slug)).size !== seats.length
        || seats.some(member => !member.slug || !member.actorId
            || (typeof member.ready !== "boolean" && !(tournamentResult && member.ready === undefined)))) return false;
    if (playerName !== undefined && !seats.some(member => member.actorId === match.viewer?.actorId
        && member.slug === towerPlayerSlug(playerName))) return false;
    if (match.status === "ready") return Number.isFinite(match.readyDeadlineAt);
    if (match.status === "cancelled") return match.cancellationReason == null || typeof match.cancellationReason === "string";
    const board = match.combat;
    return board?.runId === match.matchId && board.status === match.status && !!board.map && !!board.objectiveState
        && Array.isArray(board.log) && Array.isArray(board.turnQueue) && Array.isArray(board.actors)
        && board.actors.some(actor => actor?.id === match.viewer?.actorId);
}

type QueueReceipt = { replayed: boolean; presence: TowerPvpPresence };
type LeaveReceipt = QueueReceipt & { match: TowerPvpMatch | null };
type ReadyReceipt = { replayed: boolean; match: TowerPvpMatch };

function queueCommand<T>(body: { playerName: string }): Promise<T> {
    return pvpJson<T>("/api/towers/pvp-queue", body.playerName, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
}

function withPresence<T extends { presence: TowerPvpPresence }>(data: T, playerName: string): T {
    const presence = data.presence;
    if (!presence || !["idle", "queued", "matched"].includes(presence.state)
        || (presence.state === "matched" && !isArenaMatchView(presence.match, playerName))
        || (presence.state === "queued" && (!Number.isSafeInteger(presence.queuePosition) || presence.queuePosition < 1
            || (presence.queueRequestId !== undefined && (typeof presence.queueRequestId !== "string"
                || !TOWER_PVP_REQUEST_ID.test(presence.queueRequestId)))))) {
        throw new TowerTransportError("Could not confirm Team Arena queue status.");
    }
    return data;
}

export async function fetchTowerPvpPresence(playerName: string, signal?: AbortSignal): Promise<TowerPvpPresence> {
    const data = await pvpJson<{ presence: TowerPvpPresence }>(
        `/api/towers/pvp-queue?playerName=${encodeURIComponent(playerName)}`,
        playerName,
        { signal },
    );
    return withPresence(data, playerName).presence;
}

export function joinTowerPvpQueue(playerName: string): Promise<QueueReceipt> {
    const body = { action: "join", playerName, requestId: clientRequestId("queue") } as const;
    return replayTransportOnce(() => queueCommand<QueueReceipt>(body).then(result => withPresence(result, playerName)));
}

export function setTowerPvpReady(
    playerName: string,
    match: TowerPvpMatch,
    ready: boolean,
): Promise<ReadyReceipt> {
    const body = {
        action: "ready",
        playerName,
        matchId: match.matchId,
        ready,
        requestId: clientRequestId("ready"),
        expectedVersion: match.version,
    } as const;
    return replayTransportOnce(async () => {
        const result = await queueCommand<ReadyReceipt>(body);
        if (!isArenaMatchView(result.match, playerName) || result.match.matchId !== match.matchId || result.match.version < match.version) {
            throw new TowerTransportError("Could not confirm the ready check for this match.");
        }
        return result;
    });
}

export function leaveTowerPvp(
    playerName: string,
    match?: TowerPvpMatch | null,
    queueRequestId?: string,
): Promise<LeaveReceipt> {
    const body = {
        action: "leave",
        playerName,
        requestId: clientRequestId("leave"),
        ...(match ? { matchId: match.matchId, expectedVersion: match.version } : { queueRequestId }),
    } as const;
    return replayTransportOnce(() => queueCommand<LeaveReceipt>(body).then(result => withPresence(result, playerName)));
}

export async function fetchTowerPvpMatch(matchId: string, playerName: string, signal?: AbortSignal): Promise<TowerPvpMatch> {
    const data = await pvpJson<{ match: TowerPvpMatch }>(
        `/api/towers/pvp-state?matchId=${encodeURIComponent(matchId)}&playerName=${encodeURIComponent(playerName)}`,
        playerName,
        { signal },
    );
    if (!isArenaMatchView(data.match, playerName) || data.match.matchId !== matchId || data.match.combat?.runId !== matchId) {
        throw new TowerTransportError("Could not confirm the current match.");
    }
    return data.match;
}

// Items are allowed through: the server only accepts them in a match that sealed a
// consumable kit (ranked 2v2, Clan War 2v2) and refuses them in the open Team Arena.
function pvpActionBody(action: TowerActionInput): Record<string, unknown> {
    if (action.type === "summon") {
        throw new Error("Summons are disabled in the Team Arena.");
    }
    return action;
}

export async function submitTowerPvpActionWithLostResponseRetry(
    matchId: string,
    playerName: string,
    action: TowerActionInput,
    expectedVersion?: number,
): Promise<TowerActionResponse> {
    if (!Number.isSafeInteger(expectedVersion)) throw new Error("The match revision is missing. Reconnect before acting.");
    const body = {
        playerName,
        matchId,
        ...pvpActionBody(action),
        moveToken: createTowerMoveToken(),
        expectedVersion,
    };
    const request = async () => {
        const reply = await pvpJson<TowerPvpActionResponse<TowerSession>>("/api/towers/pvp-action", playerName, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        if (typeof reply.applied !== "boolean" || typeof reply.replayed !== "boolean" || !Number.isSafeInteger(reply.currentVersion)
            || !isArenaMatchView(reply.match, playerName) || reply.match.matchId !== matchId || reply.match.combat?.runId !== matchId
            || reply.currentVersion !== (reply.match.combat.actionVersion ?? reply.match.version)) {
            throw new TowerTransportError("Could not confirm the move for this match.");
        }
        return reply;
    };
    let response: TowerPvpActionResponse<TowerSession>;
    try {
        response = await replayTransportOnce(request);
    } catch (error) {
        // Optimistic conflicts are authoritative state responses, not transport
        // failures. Mirror the regular Tower action contract so the board adopts
        // the projected match immediately instead of waiting for another push/poll.
        if (error instanceof TowerPvpApiError && error.match?.matchId === matchId && error.match.combat?.runId === matchId) {
            const currentVersion = error.match.combat.actionVersion ?? error.match.version;
            if (error.currentVersion != null && error.currentVersion !== currentVersion) throw error;
            return {
                applied: false,
                replayed: false,
                reason: error.reason ?? error.errorCode,
                session: error.match.combat,
                currentVersion,
            };
        }
        throw error;
    }
    return {
        applied: response.applied,
        replayed: response.replayed,
        reason: response.reason,
        session: response.match.combat,
        currentVersion: response.currentVersion,
    };
}

/** BattleTowerFight-compatible authoritative state transport. */
export async function fetchTowerPvpSession(matchId: string, playerName: string, signal?: AbortSignal): Promise<TowerSession> {
    return (await fetchTowerPvpMatch(matchId, playerName, signal)).combat;
}

export function settleTowerPvp(
    matchId: string,
    playerName: string,
): Promise<TowerPvpSettleResponse<TowerSession>> {
    return replayTransportOnce(() => pvpJson("/api/towers/pvp-settle", playerName, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matchId, playerName }),
    }));
}

/** Acknowledge the result (the server pays a winner's Team Arena purse), then clear this player's terminal match pointer. */
export async function settleAndLeaveTowerPvp(matchId: string, playerName: string): Promise<TowerPvpSettleResponse<TowerSession>> {
    const settled = await settleTowerPvp(matchId, playerName);
    if (settled.settled !== true || !isArenaMatchView(settled.match, playerName)
        || settled.match.matchId !== matchId || settled.match.status !== "done") {
        throw new Error("Could not confirm this Team Arena result. Retry settlement.");
    }
    await leaveTowerPvp(playerName, settled.match);
    return settled;
}
