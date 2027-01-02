import type { Character } from "../types/character";
import { capturePlayerSession } from "../authFetch";
import { isWorldAiFightKind } from "../../../shared/world-ai-fight";
import { readableBattle, type SoloPveSession } from "./solo-pve-api";
import type { OrdinaryPveEncounter } from '../../../shared/ordinary-pve-encounter';
import { setSharedDailyStatBudget } from "./progression-dials-store";
import { combatInvite } from './trail-invite';
import { hasPlayerSave } from './save-version';
import { runSingleFlight } from './single-flight';
import { ambushRewardFailureMessage } from './ambush-reward-feedback';
import type {
    WorldAiFightContext,
    WorldAiFightPendingChain,
    WorldAiFightPendingOutcome,
    WorldAiFightRequest,
} from "../../../shared/world-ai-fight";

export type AiFightBattleKind = "practice" | "mission" | "raidAi" | "defense" | "explore" | "endless" | "world" | "dungeon";

export type AiFightStart = {
    token: string;
    sessionId: string;
    session: SoloPveSession;
    worldContext?: WorldAiFightContext;
    resumed?: boolean;
    /** Sealed generic-fight identity, returned on both start and resume. */
    opponentId?: string;
    opponentName?: string;
    battleKind?: AiFightBattleKind;
    sector?: number;
    worldExploreRequestId?: string;
    raidToken?: string;
    dungeonRunToken?: string;
    encounter?: OrdinaryPveEncounter;
};
export type AiFightPendingWorldChain = { resumed: true; pendingWorldChain: WorldAiFightPendingChain };
export type AiFightPendingWorldOutcome = {
    resumed: true;
    pendingWorldOutcome: WorldAiFightPendingOutcome & {
        action: "claim";
        endpoint: "/api/sector/wanderer-ambush";
    };
};
export type AiFightWorldResume = AiFightStart | AiFightPendingWorldChain | AiFightPendingWorldOutcome;

export type RecoveredWorldOutcome = {
    ok: true;
    claimId: string;
    replayed?: boolean;
    reward: { ryo: number; fateShards: number; boneCharms: number };
    character: Character;
    _saveVersion: number;
};

type FightReply = Partial<AiFightStart> & {
    ok?: boolean; error?: string; mode?: string; resumable?: boolean;
    pendingWorldChain?: WorldAiFightPendingChain;
    pendingWorldOutcome?: AiFightPendingWorldOutcome["pendingWorldOutcome"];
};

const named = (value: unknown): value is string => typeof value === "string" && !!value.trim();

/** The active fight can differ from the one just clicked. Check the server's
 * own session and context together before the arena reads either fighter. */
function confirmedFight(data: FightReply, player: string, resume?: "world" | "generic"): AiFightStart {
    const { token, sessionId, session, worldContext: world, opponentId, opponentName, battleKind } = data;
    if ((data.ok !== undefined && data.ok !== true) || data.error || !named(token) || !named(sessionId)
        || !readableBattle(session, sessionId, player, !!session?.huntCombat)
        || !session.enemy?.character || !session.player?.character || !named(session.encounter?.kind)) {
        throw new Error("The battle could not be confirmed. Reopen the encounter to try again.");
    }
    const encounter = session.encounter;
    if (world) {
        if (resume === "generic" || !isWorldAiFightKind(world.kind) || !named(world.sourceId) || !named(world.displayName)
            || !Number.isSafeInteger(world.sector) || !Number.isSafeInteger(world.stage) || world.stage < 0
            || encounter.kind !== "world-ai" || encounter.id !== world.kind || encounter.sourceId !== world.sourceId
            || encounter.metadata?.sector !== world.sector || encounter.metadata?.stage !== world.stage
            || encounter.bindingId !== (world.chainId ?? world.decisionId)) {
            throw new Error("The encounter does not match this battle. Reopen the map to retry.");
        }
    } else if (resume === "world" || encounter.kind === "world-ai" || !named(opponentId) || !named(opponentName)
        || !battleKind || !["practice", "mission", "raidAi", "defense", "explore", "endless", "dungeon"].includes(battleKind)) {
        throw new Error("The combat server did not seal the AI encounter identity.");
    }
    return {
        token, sessionId, session,
        ...(world ? { worldContext: world } : { opponentId, opponentName, battleKind }),
        ...(resume || data.resumed === true ? { resumed: true } : {}),
        ...(typeof data.sector === "number" ? { sector: data.sector } : {}),
        ...(data.worldExploreRequestId ? { worldExploreRequestId: data.worldExploreRequestId } : {}),
        ...(data.raidToken ? { raidToken: data.raidToken } : {}),
        ...(data.dungeonRunToken ? { dungeonRunToken: data.dungeonRunToken } : {}),
        ...(data.encounter ? { encounter: data.encounter } : {}),
    };
}

/** Start a mandatory server-owned generic AI encounter. */
export async function startAiFight(params: {
    playerName: string;
    opponentId: string;
    opponentLevel: number;
    practiceLevel?: number;
    battleKind: AiFightBattleKind;
    sector?: number;
    worldExploreRequestId?: string;
    raidToken?: string;
    dungeonRunToken?: string;
    worldEncounter?: WorldAiFightRequest;
    encounterId?: string;
}): Promise<AiFightWorldResume> {
    const currentSession = capturePlayerSession();
    let response: Response;
    try {
        response = await fetch("/api/missions/ai-fight-start", {
            method: "POST", signal: AbortSignal.timeout(25_000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                playerName: params.playerName,
                battleKind: params.battleKind,
                ...(params.battleKind !== "dungeon" ? {
                    opponentId: params.opponentId,
                    opponentLevel: params.opponentLevel,
                } : {}),
                ...(params.battleKind === "practice" && params.practiceLevel !== undefined ? { practiceLevel: params.practiceLevel } : {}),
                ...(typeof params.sector === "number" ? { sector: params.sector } : {}),
                ...(params.worldExploreRequestId ? { worldExploreRequestId: params.worldExploreRequestId } : {}),
                ...(params.raidToken ? { raidToken: params.raidToken } : {}),
                ...(params.dungeonRunToken ? { dungeonRunToken: params.dungeonRunToken } : {}),
                ...(params.battleKind === 'dungeon' ? { relayCode: combatInvite('dungeon', params.dungeonRunToken) } : {}),
                ...(params.worldEncounter ? { worldEncounter: params.worldEncounter } : {}),
                ...(params.encounterId ? { encounterId: params.encounterId } : {}),
            }),
        });
    } catch (error) {
        if (!currentSession()) throw error;
        if (params.worldEncounter) {
            try {
                const resumed = await resumeWorldAiFight(params.playerName);
                if (resumed) return resumed;
                if (resumed === null && currentSession()) {
                    const generic = await resumeGenericAiFight(params.playerName).catch(() => null);
                    if (generic) return generic;
                }
            } catch { /* preserve the original start failure below */ }
        } else {
            const resumed = await resumeGenericAiFight(params.playerName).catch(() => null);
            if (resumed) return resumed;
        }
        if (error instanceof Error && error.name === "TimeoutError") throw new Error("The battle took too long to open. Retry to check your encounter.", { cause: error });
        throw error;
    }
    const data = (await response.json().catch(() => null) ?? {}) as FightReply;
    if (!currentSession()) throw new Error("The player session changed.");
    if (!response.ok && (response.status === 409 || response.status === 503) && data.resumable === true) {
        if (data.mode === "generic") {
            const resumed = await resumeGenericAiFight(params.playerName).catch(() => null);
            if (resumed) return resumed;
        } else if (params.worldEncounter || data.mode === "world") {
            const resumed = await resumeWorldAiFight(params.playerName).catch(() => null);
            if (resumed) return resumed;
        } else {
            const resumed = await resumeGenericAiFight(params.playerName).catch(() => null);
            if (resumed) return resumed;
        }
    }
    if (!response.ok) throw new Error(data.error ?? `The fight could not be started. Reopen the encounter to check for an active fight.`);
    return confirmedFight(data, params.playerName);
}

/** Resume the server's single active World Map encounter after refresh. */
export async function resumeWorldAiFight(playerName: string): Promise<AiFightWorldResume | null> {
    const response = await fetch("/api/missions/ai-fight-start", {
        method: "POST", signal: AbortSignal.timeout(12_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerName, resumeWorldFight: true, recoveryProbeVersion: 2 }),
    });
    // 204 is the current probe contract. Keep 404 for compatibility while an
    // older function deployment and a newer client bundle overlap.
    if (response.status === 204 || response.status === 404) return null;
    const data = (await response.json().catch(() => null) ?? {}) as FightReply;
    // The server uses an explicit 409 handoff when the single active pointer is
    // generic. Treat it like "no World fight" so the host probes resumeAiFight.
    if (response.status === 409 && data.mode === "generic") return null;
    if (!response.ok) throw new Error(data.error ?? `Your World Map fight could not be recovered. Reopen the map to retry.`);
    const chain = data.pendingWorldChain, outcome = data.pendingWorldOutcome;
    if ((chain || outcome) && data.resumed === true && !data.error && (data.ok === undefined || data.ok === true)) {
        const request = chain?.request;
        if (chain && request && !outcome && named(chain.displayName) && named(request.sourceId) && named(request.chainId)
            && (request.kind === "wanderer-ambush" || (request.kind === "hunt-pack" && named(request.decisionId)))
            && Number.isSafeInteger(request.stage) && request.stage > 0 && Number.isSafeInteger(request.sector) && request.sector > 0) {
            return { resumed: true, pendingWorldChain: chain };
        }
        if (outcome && !chain && isAmbushClaim(outcome)) return { resumed: true, pendingWorldOutcome: outcome };
        throw new Error("The next encounter could not be confirmed. Reopen the map to retry.");
    }
    return confirmedFight(data, playerName, "world");
}

/** Resume a non-World sealed AI encounter (raid, explore, or practice). */
export async function resumeGenericAiFight(playerName: string): Promise<AiFightStart | null> {
    const response = await fetch("/api/missions/ai-fight-start", {
        method: "POST", signal: AbortSignal.timeout(12_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerName, resumeAiFight: true, recoveryProbeVersion: 2 }),
    });
    // 204 is the current probe contract. Keep 404 for compatibility while an
    // older function deployment and a newer client bundle overlap.
    if (response.status === 204 || response.status === 404) return null;
    const data = (await response.json().catch(() => null) ?? {}) as FightReply;
    if (!response.ok) throw new Error(data.error ?? `Your fight could not be recovered. Reopen the encounter to retry.`);
    return confirmedFight(data, playerName, "generic");
}

export class DeferredAmbushReward extends Error {
    readonly retryAfterMs: number;

    constructor(retryAfterMs: number) {
        super(ambushRewardFailureMessage({ reason: "daily-cap" }));
        this.retryAfterMs = retryAfterMs;
    }
}

const pendingRewards = new Map<string, Promise<RecoveredWorldOutcome>>();
const presented = new WeakSet<RecoveredWorldOutcome>();
let lastAmbush: { player: string; claimId: string } | undefined;

/** Watch for an answer while a resume probe or a map callback is queued.
 * The server has one pending handoff per player. A later recovery gets a
 * fresh starting point and can still refresh its save from the server. */
export function watchAmbushRecovery(playerName: string) {
    const before = lastAmbush;
    return ({ sector, chainId }: { sector?: number; chainId?: string }) =>
        lastAmbush !== before && lastAmbush?.player === playerName.trim().toLowerCase()
        && lastAmbush.claimId === `ambush:${chainId}:${sector}`;
}

/** A shared reply needs a single owner for the wallet and the notice.
 * Only a still-mounted screen for the initiating player can take it. */
export function takeAmbushResult(result: RecoveredWorldOutcome): boolean {
    if (presented.has(result)) return false;
    presented.add(result);
    lastAmbush = { player: result.character.name.trim().toLowerCase(), claimId: result.claimId };
    return true;
}

/** Both the map and the combat host can discover the same payout on reload. */
export async function collectAmbushReward(
    playerName: string,
    { chainId, sector }: { chainId?: string; sector: number },
): Promise<RecoveredWorldOutcome> {
    if (typeof chainId !== "string" || !/^[A-Za-z0-9_-]{8,96}$/.test(chainId)
        || !Number.isSafeInteger(sector) || sector < 1 || !playerName.trim()) {
        throw new Error(ambushRewardFailureMessage());
    }
    const claimId = `ambush:${chainId}:${sector}`;
    return runSingleFlight(pendingRewards, `${playerName}:${claimId}`, async () => {
        const response = await fetch("/api/sector/wanderer-ambush", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "claim", playerName, claimId }),
            signal: AbortSignal.timeout(30_000),
        });
        const data = await response.json().catch(() => null) as (Partial<Omit<RecoveredWorldOutcome, 'ok'>> & {
            ok?: boolean; error?: string; reason?: string; retryAfterMs?: number;
        }) | null;
        if (response.ok && data?.ok === false && data.reason === "daily-cap") {
            const ms = data.retryAfterMs;
            throw new DeferredAmbushReward(ms && Number.isSafeInteger(ms) && ms > 0 && ms <= 86_400_000
                ? ms : 86_400_000 - Date.now() % 86_400_000);
        }
        const reward = data?.reward;
        if (!response.ok || data?.ok !== true || data.claimId !== claimId
            || !hasPlayerSave(data, playerName) || data._saveVersion < 1
            || (data.replayed !== undefined && typeof data.replayed !== "boolean")
            || !reward || ![reward.ryo, reward.fateShards, reward.boneCharms].every(n => Number.isSafeInteger(n) && n >= 0)) {
            throw new Error(ambushRewardFailureMessage(data, response.status));
        }
        return {
            ok: true as const,
            claimId,
            ...(data.replayed ? { replayed: true } : {}),
            reward,
            character: data.character,
            _saveVersion: data._saveVersion,
        };
    });
}

function isAmbushClaim(pending: AiFightPendingWorldOutcome["pendingWorldOutcome"]): boolean {
    return pending.kind === "wanderer-ambush-reward" && pending.action === "claim"
        && pending.sourceId === "wanderer-ambush" && named(pending.chainId)
        && Number.isSafeInteger(pending.sector) && pending.sector > 0
        && pending.claimId === `ambush:${pending.chainId}:${pending.sector}`
        && pending.endpoint === "/api/sector/wanderer-ambush";
}

/** Consume the only currently supported durable post-World-combat handoff. */
export async function recoverPendingWorldOutcome(
    playerName: string,
    pending: AiFightPendingWorldOutcome["pendingWorldOutcome"],
): Promise<RecoveredWorldOutcome> {
    if (!isAmbushClaim(pending)) {
        throw new Error("Unsupported World encounter recovery handoff.");
    }
    return collectAmbushReward(playerName, pending);
}

export type AiFightReportResult = {
    ok: boolean;
    outcome?: "win" | "loss" | "draw" | "forfeit";
    terminalReason?: import("../../../shared/solo-pve-terminal").SoloPveTerminalReason;
    xp: number;
    ryo: number;
    statPoints: number;
    /** Today's shared stat-point budget after this win (api/_daily-stat-budget.ts). */
    statBudget?: { day: string; spent: number; cap: number };
    capped?: boolean;
    replayed?: boolean;
    character?: Partial<Character>;
    _saveVersion?: number;
    worldContext?: WorldAiFightContext;
    encounter?: OrdinaryPveEncounter;
    /** Exact field-mission runs stamped by this sealed raid settlement. */
    fetchMissionsCredited?: string[];
    /** The upgrade gear piece this settle granted (fresh settles only). */
    gearDrop?: { itemId: string };
    raidProgression?: {
        fetchMissionsCredited?: string[];
        missionsCompleted?: Array<{ id: string; name: string; xpReward: number }>;
        xpAwarded?: number;
        bonusRyo?: number;
        bonusSeals?: number;
        territoryDamage?: number;
        sector?: number;
        replayed?: boolean;
    };
};

/** Redeem a token whose outcome and costs come only from its sealed session. */
export async function reportAiFightWin(playerName: string, token: string): Promise<AiFightReportResult | null> {
    if (!named(token)) return null;
    const currentSession = capturePlayerSession();
    try {
        const response = await fetch("/api/missions/report-ai-fight", {
            method: "POST", signal: AbortSignal.timeout(30_000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, aiFightToken: token }),
        });
        if (!response.ok) return null;
        const data = await response.json().catch(() => null) as AiFightReportResult | null;
        // A partial reply must leave the arena's existing settlement retry available.
        if (!currentSession() || data?.ok !== true || ("error" in data && data.error)
            || !hasPlayerSave(data, playerName) || data._saveVersion < 1
            || !data.outcome || !["win", "loss", "draw", "forfeit"].includes(data.outcome)
            || ![data.xp, data.ryo, data.statPoints].every(n => Number.isSafeInteger(n) && n >= 0)
            || (data.replayed !== undefined && typeof data.replayed !== "boolean")
            || !Array.isArray(data.raidProgression?.fetchMissionsCredited ?? data.fetchMissionsCredited ?? [])) return null;
        setSharedDailyStatBudget(playerName, data.statBudget);
        return data;
    } catch {
        return null;
    }
}
