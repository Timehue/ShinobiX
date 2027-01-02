import type { PvpRewardCredit, PvpWinBaseSummary } from "./progression";
import { pvpCreditNote } from "./pvp-credit-copy";
import type { Character } from "../types/character";
import { playerSlug } from "./utils";

export type PvpRewardRating = { field: string; value: number; delta: number };
export type ClanWarScrollDrop = { awarded: 0 | 1; chancePercent: number };
export type PvpWarPoints = { awarded: number; kind: "clan" | "sector" };
export type PvpWarGroundReward = {
    fresh: boolean;
    bountyCredited: boolean;
    raidProgress: number;
    ryoAwarded: number;
    fateShardsAwarded: number;
};
export type PvpRaidProgression = {
    fetchMissionsCredited: string[];
    missionsCompleted: Array<{ id: string; name: string; xpReward: number }>;
    xpAwarded: number;
    bonusRyo: number;
    bonusSeals: number;
    territoryDamage: number;
    sector: number | null;
    replayed: boolean;
};

export type PvpRewardClaimConfirmed = {
    status: "confirmed";
    alreadyClaimed: boolean;
    /** Durable server receipt says App completion still needs acknowledgement. */
    completionPending: boolean;
    /** Server proof that this was a sanctioned, mutually joined match. */
    rewardAuthorized: boolean;
    /** Stronger server proof that this match may feed generic progression. */
    progressionAuthorized: boolean;
    /** Why a fight with a Cinderhold shinobi paid nothing, when it didn't. */
    npcPay?: string;
    rating?: PvpRewardRating;
    /** Ranked V2: the purse the ranked journal paid this side, why it paid none, and its credit view. */
    rankedPurse?: { ryo: number; reason?: "too-young"; credit?: PvpRewardCredit };
    base?: PvpWinBaseSummary;
    character?: Character;
    _saveVersion?: number;
    raidProgression?: PvpRaidProgression;
    warPoints?: PvpWarPoints;
    warGroundReward?: PvpWarGroundReward;
    /** Present only for the winning player in a settled Clan War shinobi duel. */
    clanWarScrollDrop?: ClanWarScrollDrop;
    /** Today's separate PvP stat-point budget after a win. */
    statBudget?: { day: string; spent: number; cap: number };
};

export type PvpRewardClaimRetry = {
    status: "retry";
    message: string;
};

export type PvpRewardClaimResult = PvpRewardClaimConfirmed | PvpRewardClaimRetry;

export type PvpRewardContinuationContext = {
    signal: AbortSignal;
    /** Re-check account epoch, battle, role, and mount before any local write. */
    isCurrentScope(): boolean;
};

function requireContinuationCurrent(continuation: PvpRewardContinuationContext): void {
    if (continuation.signal.aborted || !continuation.isCurrentScope()) {
        throw new DOMException("PvP completion scope changed.", "AbortError");
    }
}

export async function readPvpOwnerSaveForContinuation(
    playerName: string,
    continuation: PvpRewardContinuationContext,
    fetchFn: typeof fetch = fetch,
): Promise<{ character: Character; version: unknown }> {
    requireContinuationCurrent(continuation);
    const response = await fetchFn(`/api/save/${encodeURIComponent(playerName)}`, {
        cache: "no-cache",
        signal: continuation.signal,
    });
    const body = await response.json().catch(() => ({})) as {
        error?: string;
        character?: Character;
        _saveVersion?: unknown;
    };
    if (!response.ok || !body.character) {
        throw new Error(body.error || "Your save could not be loaded to finish this battle. Retry in a moment.");
    }
    requireContinuationCurrent(continuation);
    if (typeof body.character.name !== "string" || !playerSlug(body.character.name)
        || playerSlug(body.character.name) !== playerSlug(playerName)) {
        throw new Error("The battle result came back with a different account's save. Press Retry.");
    }
    if (!isWholeAmount(body._saveVersion) || body._saveVersion === 0) {
        throw new Error("The battle result is missing a valid save version. Press Retry.");
    }
    return { character: body.character, version: body._saveVersion };
}

type ClaimResponse = {
    ok: boolean;
    status: number;
    json(): Promise<unknown>;
};

type ClaimFetch = (input: string, init: RequestInit) => Promise<ClaimResponse>;
export type PvpRewardOutcome = "win" | "loss" | "draw";

/**
 * The claim and its completion ACK are exactly-once on the server (NX
 * receipts), so a reply that only says "not yet" is safe to resend unchanged:
 * a 503 while the finishing move and the other fighter's claim hold this
 * battle's settlement locks, a 502/504 from the edge, or a dropped connection.
 * Two quick automatic resends turn that routine contention into a short wait
 * instead of a manual Retry. Every other answer returns at once, and the
 * caller's AbortSignal still bounds the whole exchange.
 */
export const PVP_CLAIM_TRANSIENT_RETRY_DELAYS_MS: readonly number[] = [300, 900];

function isTransientClaimStatus(status: number): boolean {
    return status === 502 || status === 503 || status === 504;
}

function claimRetryPause(ms: number, signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
        const onAbort = () => { clearTimeout(timer); resolve(false); };
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve(true);
        }, ms);
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}

async function sendClaimRequest(
    fetchClaim: ClaimFetch,
    init: RequestInit,
    retryDelaysMs: readonly number[],
): Promise<ClaimResponse> {
    const signal = init.signal ?? undefined;
    for (let attempt = 0; ; attempt += 1) {
        signal?.throwIfAborted();
        const lastAttempt = attempt >= retryDelaysMs.length;
        try {
            const response = await fetchClaim("/api/pvp/claim-rewards", init);
            if (lastAttempt || !isTransientClaimStatus(response.status)) return response;
        } catch (error) {
            if (lastAttempt || signal?.aborted) throw error;
        }
        if (!(await claimRetryPause(retryDelaysMs[attempt], signal))) {
            throw new DOMException("PvP reward claim aborted.", "AbortError");
        }
    }
}

export type PvpRewardCompletionStorage = {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
};

type PvpRewardCompletionMarker = {
    version: 1;
    state: "pending" | "completed";
    playerName: string;
    battleId: string;
    outcome: PvpRewardOutcome;
    startedAt: number;
    completedAt: number | null;
};

const PVP_REWARD_COMPLETION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function completionPlayer(playerName: string): string {
    return playerName.trim().toLowerCase();
}

function completionKey(playerName: string, battleId: string, outcome: PvpRewardOutcome): string {
    return `pvp:reward-completion:v1:${encodeURIComponent(completionPlayer(playerName))}:${encodeURIComponent(battleId)}:${outcome}`;
}

function completionMarker(
    storage: PvpRewardCompletionStorage | null,
    request: { playerName: string; battleId: string; outcome: PvpRewardOutcome },
    now = Date.now(),
): PvpRewardCompletionMarker | null {
    if (!storage) return null;
    const key = completionKey(request.playerName, request.battleId, request.outcome);
    try {
        const raw = storage.getItem(key);
        if (!raw) return null;
        const marker = JSON.parse(raw) as Partial<PvpRewardCompletionMarker>;
        const matches = marker.version === 1
            && marker.playerName === completionPlayer(request.playerName)
            && marker.battleId === request.battleId
            && marker.outcome === request.outcome
            && isWholeAmount(marker.startedAt)
            && marker.startedAt <= now
            && now - marker.startedAt <= PVP_REWARD_COMPLETION_MAX_AGE_MS
            && ((marker.state === "pending" && marker.completedAt === null)
                || (marker.state === "completed" && isWholeAmount(marker.completedAt)
                    && marker.completedAt >= marker.startedAt && marker.completedAt <= now));
        if (matches) return marker as PvpRewardCompletionMarker;
        storage.removeItem(key);
    } catch { /* advisory browser durability only */ }
    return null;
}

/** Write-before-request intent used to repair a claim response lost to abort. */
export function beginPvpRewardCompletion(
    storage: PvpRewardCompletionStorage | null,
    request: { playerName: string; battleId: string; outcome: PvpRewardOutcome },
    now = Date.now(),
): void {
    if (!storage) return;
    // A remount after callbacks completed must retain the completed fence. If
    // this were overwritten with pending, every ordinary alreadyClaimed read
    // would replay App settlement callbacks forever.
    if (completionMarker(storage, request, now)) return;
    const marker: PvpRewardCompletionMarker = {
        version: 1,
        state: "pending",
        playerName: completionPlayer(request.playerName),
        battleId: request.battleId,
        outcome: request.outcome,
        startedAt: now,
        completedAt: null,
    };
    try {
        storage.setItem(completionKey(request.playerName, request.battleId, request.outcome), JSON.stringify(marker));
    } catch { /* storage denial must not block the server claim */ }
}

/**
 * Server completion state is authoritative. Browser storage is only an
 * optimization that avoids re-enqueueing callbacks after they ran but before
 * their completion ACK reached the server; lack of storage must never suppress
 * repair of a server-pending continuation.
 */
export function shouldRunPvpRewardCompletion(
    storage: PvpRewardCompletionStorage | null,
    request: { playerName: string; battleId: string; outcome: PvpRewardOutcome },
    completionPending: boolean,
    now = Date.now(),
): boolean {
    if (!completionPending) return false;
    return completionMarker(storage, request, now)?.state !== "completed";
}

/** Fence the exact account+battle+outcome marker after callbacks run. */
export function completePvpRewardCompletion(
    storage: PvpRewardCompletionStorage | null,
    request: { playerName: string; battleId: string; outcome: PvpRewardOutcome },
    now = Date.now(),
): void {
    const marker = completionMarker(storage, request, now);
    if (!storage || !marker) return;
    const completed: PvpRewardCompletionMarker = {
        ...marker,
        state: "completed",
        completedAt: now,
    };
    try {
        storage.setItem(completionKey(request.playerName, request.battleId, request.outcome), JSON.stringify(completed));
    } catch { /* pending marker intentionally survives for retry */ }
}

function cleanRating(raw: unknown): PvpRewardRating | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const value = raw as Record<string, unknown>;
    if (typeof value.field !== "string" || !value.field.trim()
        || !Number.isFinite(value.value) || !Number.isFinite(value.delta)) return undefined;
    return { field: value.field, value: Number(value.value), delta: Number(value.delta) };
}

function cleanClanWarScrollDrop(raw: unknown): ClanWarScrollDrop | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const value = raw as Record<string, unknown>;
    const { awarded, chancePercent } = value;
    if ((awarded !== 0 && awarded !== 1)
        || typeof chancePercent !== "number" || !Number.isFinite(chancePercent)
        || chancePercent <= 0
        || chancePercent > 100) return undefined;
    return { awarded, chancePercent: Math.round(chancePercent) };
}

function cleanWarPoints(raw: unknown): PvpWarPoints | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const value = raw as Record<string, unknown>;
    const awarded = Number(value.awarded);
    if (!Number.isSafeInteger(awarded) || awarded <= 0 || (value.kind !== "clan" && value.kind !== "sector")) return undefined;
    return { awarded, kind: value.kind };
}

function cleanWarGroundReward(raw: unknown): PvpWarGroundReward | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const value = raw as Record<string, unknown>;
    const raidProgress = Number(value.raidProgress);
    const ryoAwarded = Number(value.ryoAwarded);
    const fateShardsAwarded = Number(value.fateShardsAwarded);
    if (typeof value.fresh !== "boolean"
        || typeof value.bountyCredited !== "boolean"
        || !Number.isSafeInteger(raidProgress) || raidProgress < 0
        || !Number.isSafeInteger(ryoAwarded) || ryoAwarded < 0
        || !Number.isSafeInteger(fateShardsAwarded) || fateShardsAwarded < 0) return undefined;
    return { fresh: value.fresh, bountyCredited: value.bountyCredited, raidProgress, ryoAwarded, fateShardsAwarded };
}

function isWholeAmount(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function cleanBaseReward(raw: unknown): PvpWinBaseSummary["reward"] {
    if (!raw || typeof raw !== "object") return undefined;
    const value = raw as Record<string, unknown>;
    const { ryo, combatGrowth, auraDust, jutsuXp } = value;
    if (!isWholeAmount(ryo) || !isWholeAmount(combatGrowth) || !isWholeAmount(auraDust)) return undefined;
    // How the server credited the fight (pair weight, short fight, age, level gap).
    const credit = value.credit && typeof value.credit === "object" ? value.credit as PvpRewardCredit : undefined;
    return { ryo, combatGrowth, auraDust, ...(isWholeAmount(jutsuXp) ? { jutsuXp } : {}), ...(credit ? { credit } : {}) };
}

/** Player-facing copy for the exact authoritative terminal settlement. */
export function pvpRewardSettlementNotice(
    result: PvpRewardClaimConfirmed,
    options: { draw: boolean; spar: boolean; role?: "win" | "loss"; noShow?: boolean },
): string {
    if (options.noShow) {
        return options.role === "loss"
            ? "You did not join in time, so the duel counted as a loss."
            : "Your opponent never joined, so the duel is yours. A forfeit like this pays no rewards.";
    }
    if (options.draw) return "Draw confirmed. Your battle result and any HP or item changes have been saved.";
    if (options.spar) return "Spar complete. No progression rewards.";
    const base = result.base?.reward;
    // Owner ruling A9: say why a fight paid less than the full purse. A
    // full-credit fight has no note, so the usual line is unchanged.
    const role = options.role ?? (result.rating?.delta !== undefined && result.rating.delta < 0 ? "loss" : "win");
    // A ranked purse words its reductions exactly like the casual purse.
    const rankedNote = result.rankedPurse?.credit
        ? pvpCreditNote(result.rankedPurse.credit, role)
        : result.rankedPurse?.reason === "too-young"
            ? "No ranked purse: an account under 72 hours old and below level 20 was in this match."
            : null;
    const budget = role === "win" && result.statBudget
        ? `PvP stat points today: ${Math.min(result.statBudget.spent, result.statBudget.cap)} / ${result.statBudget.cap}.`
        : null;
    const notes = [pvpCreditNote(base?.credit, role), rankedNote, budget].filter(Boolean);
    const withNote = (text: string) => notes.length ? `${text} ${notes.join(" ")}` : text;
    const raid = result.raidProgression;
    const ryo = (base?.ryo ?? 0) + (result.rankedPurse?.ryo ?? 0) + (result.warGroundReward?.ryoAwarded ?? 0) + (raid?.bonusRyo ?? 0);
    const rewards = [
        ryo && `+${ryo.toLocaleString()} Ryo`,
        base?.combatGrowth && `+${base.combatGrowth} Combat Growth`,
        base?.jutsuXp && `+${base.jutsuXp} Jutsu XP`,
        raid?.xpAwarded && `+${raid.xpAwarded} Vanguard XP`,
        result.warPoints?.awarded && `+${result.warPoints.awarded} ${result.warPoints.kind === "sector" ? "War Score" : "Clan War Points"}`,
        base?.auraDust && `+${base.auraDust} Aura Dust`,
        result.warGroundReward?.fateShardsAwarded && `+${result.warGroundReward.fateShardsAwarded} Fate Shards`,
        raid?.bonusSeals && `+${raid.bonusSeals} Honor Seals`,
        result.clanWarScrollDrop?.awarded && "+1 Territory Scroll",
        result.rating?.delta && `${result.rating.delta > 0 ? "+" : ""}${result.rating.delta} Rating`,
    ].filter(Boolean);
    if (rewards.length) return withNote(`${result.rating?.delta !== undefined && result.rating.delta < 0 ? "Result recorded" : "Rewards secured"}: ${rewards.join(" · ")}.`);
    if (result.clanWarScrollDrop) return withNote(`No Territory Control Scroll this time (${result.clanWarScrollDrop.chancePercent}% chance per win).`);
    return withNote("Official result verified; no personal payout for this result.");
}

/** Result copy from the confirmed raid receipt; no client-side settlement math. */
export function pvpRewardImpactLines(result: PvpRewardClaimConfirmed): string[] {
    const raid = result.raidProgression;
    if (!raid) return [];
    const lines: string[] = [];
    if (Number.isSafeInteger(raid.territoryDamage) && raid.territoryDamage > 0
        && Number.isSafeInteger(raid.sector) && raid.sector! > 0) {
        lines.push(`Sector ${raid.sector}: ${raid.territoryDamage} territory damage recorded`);
    }
    if (raid.missionsCompleted.length === 1) {
        lines.push(`Vanguard mission complete: ${raid.missionsCompleted[0].name}`);
    } else if (raid.missionsCompleted.length > 1) {
        lines.push(`${raid.missionsCompleted.length} Vanguard missions completed`);
    }
    return lines;
}

function cleanRankedPurse(raw: unknown): PvpRewardClaimConfirmed["rankedPurse"] {
    if (!raw || typeof raw !== "object") return undefined;
    const value = raw as Record<string, unknown>;
    const ryo = Number(value.ryo);
    if (!Number.isSafeInteger(ryo) || ryo < 0) return undefined;
    const credit = value.credit && typeof value.credit === "object" ? value.credit as PvpRewardCredit : undefined;
    return { ryo, ...(value.reason === "too-young" ? { reason: "too-young" as const } : {}), ...(credit ? { credit } : {}) };
}

function cleanStatBudget(raw: unknown): PvpRewardClaimConfirmed["statBudget"] {
    if (!raw || typeof raw !== "object") return undefined;
    const value = raw as Record<string, unknown>;
    const spent = Number(value.spent), cap = Number(value.cap);
    if (typeof value.day !== "string" || !Number.isInteger(spent) || !Number.isInteger(cap) || spent < 0 || cap < 0) return undefined;
    return { day: value.day, spent, cap };
}

function cleanRaidProgression(raw: unknown): PvpRaidProgression | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const value = raw as Record<string, unknown>;
    const fetchMissionsCredited = Array.isArray(value.fetchMissionsCredited)
        ? Array.from(new Set(value.fetchMissionsCredited.filter((id): id is string => typeof id === "string").map((id) => id.trim()).filter(Boolean)))
        : [];
    const missionsCompleted = Array.isArray(value.missionsCompleted)
        ? value.missionsCompleted.filter((mission): mission is { id: string; name: string; xpReward: number } => !!mission
            && typeof mission === "object"
            && typeof (mission as Record<string, unknown>).id === "string"
            && typeof (mission as Record<string, unknown>).name === "string"
            && isWholeAmount((mission as Record<string, unknown>).xpReward))
        : [];
    return {
        fetchMissionsCredited,
        missionsCompleted,
        xpAwarded: isWholeAmount(value.xpAwarded) ? value.xpAwarded : 0,
        bonusRyo: isWholeAmount(value.bonusRyo) ? value.bonusRyo : 0,
        bonusSeals: isWholeAmount(value.bonusSeals) ? value.bonusSeals : 0,
        territoryDamage: isWholeAmount(value.territoryDamage) ? value.territoryDamage : 0,
        sector: isWholeAmount(value.sector) ? value.sector : null,
        replayed: value.replayed === true,
    };
}

/**
 * Submit the authoritative reward claim. Only an explicit HTTP success carrying
 * `{ ok: true }` is permission to apply local outcome callbacks. Every ambiguous
 * result remains retryable and must leave the replay latch untouched.
 */
export async function postPvpRewardClaim(
    fetchClaim: ClaimFetch,
    request: { playerName: string; battleId: string; outcome: PvpRewardOutcome },
    options: { signal?: AbortSignal; transientRetryDelaysMs?: readonly number[] } = {},
): Promise<PvpRewardClaimResult> {
    try {
        const response = await sendClaimRequest(fetchClaim, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...request, completionVersion: 1 }),
            ...(options.signal ? { signal: options.signal } : {}),
        }, options.transientRetryDelaysMs ?? PVP_CLAIM_TRANSIENT_RETRY_DELAYS_MS);
        const body = await response.json().catch(() => null);
        options.signal?.throwIfAborted();
        const payload = body && typeof body === "object" ? body as Record<string, unknown> : null;
        if (!response.ok || payload?.ok !== true) {
            const serverError = typeof payload?.error === "string" ? payload.error.trim() : "";
            return {
                status: "retry",
                message: serverError || "Your battle rewards could not be verified yet. Your result is safe; retry to apply them.",
            };
        }
        const rating = cleanRating(payload.rating);
        const raw = payload.base && typeof payload.base === "object" && !Array.isArray(payload.base)
            ? payload.base as PvpWinBaseSummary : undefined;
        const reward = payload.rewardAuthorized === false ? undefined : cleanBaseReward(raw?.reward);
        const hasTotals = raw && isWholeAmount(raw.ryo) && isWholeAmount(raw.xp)
            && isWholeAmount(raw.level) && raw.level > 0;
        const base = raw && (hasTotals || reward) ? { ...raw, reward } : undefined;
        const character = payload.character as Character | undefined;
        const saveVersion = payload._saveVersion;
        if (character != null && (typeof character.name !== "string" || !playerSlug(character.name)
            || playerSlug(character.name) !== playerSlug(request.playerName) || !isWholeAmount(saveVersion) || saveVersion === 0)) {
            return { status: "retry", message: "Your battle result is safe. Retry to load the correct save." };
        }
        // Only older replies without a decision can rely on a settlement as proof.
        const legacyProof = !!rating || !!base;
        const rewardAuthorized = payload.rewardAuthorized === true
            || (payload.rewardAuthorized === undefined && legacyProof);
        const raidProgression = cleanRaidProgression(payload.raidProgression);
        const clanWarScrollDrop = cleanClanWarScrollDrop(payload.clanWarScrollDrop);
        const warPoints = cleanWarPoints(payload.warPoints);
        const warGroundReward = cleanWarGroundReward(payload.warGroundReward);
        const rankedPurse = cleanRankedPurse(payload.rankedPurse);
        const statBudget = cleanStatBudget(payload.statBudget);
        if (typeof payload.completionPending !== "boolean") {
            return {
                status: "retry",
                message: "Your battle rewards could not be fully confirmed yet. Your result is safe; retry to apply them.",
            };
        }
        return {
            status: "confirmed",
            alreadyClaimed: payload.alreadyClaimed === true,
            completionPending: payload.completionPending,
            rewardAuthorized,
            progressionAuthorized: rewardAuthorized && (payload.progressionAuthorized === true
                || (payload.progressionAuthorized === undefined && legacyProof)),
            ...(rating ? { rating } : {}),
            ...(rankedPurse ? { rankedPurse } : {}),
            ...(statBudget ? { statBudget } : {}),
            ...(base ? { base } : {}),
            ...(character ? { character } : {}),
            ...(isWholeAmount(saveVersion) ? { _saveVersion: saveVersion } : {}),
            ...(raidProgression ? { raidProgression } : {}),
            ...(warPoints ? { warPoints } : {}),
            ...(warGroundReward ? { warGroundReward } : {}),
            ...(clanWarScrollDrop ? { clanWarScrollDrop } : {}),
            ...(typeof payload.npcPay === "string" ? { npcPay: payload.npcPay } : {}),
        };
    } catch {
        return {
            status: "retry",
            message: "Could not reach the reward service. Your battle result is safe; retry to apply rewards.",
        };
    }
}

/** ACK the durable server obligation only after every awaited App callback finishes. */
export async function postPvpRewardCompletionAck(
    fetchClaim: ClaimFetch,
    request: { playerName: string; battleId: string; outcome: PvpRewardOutcome },
    options: { signal?: AbortSignal; transientRetryDelaysMs?: readonly number[] } = {},
): Promise<{ status: "confirmed" } | PvpRewardClaimRetry> {
    try {
        const response = await sendClaimRequest(fetchClaim, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...request, completionVersion: 1, completionAck: true }),
            ...(options.signal ? { signal: options.signal } : {}),
        }, options.transientRetryDelaysMs ?? PVP_CLAIM_TRANSIENT_RETRY_DELAYS_MS);
        const body = await response.json().catch(() => null);
        options.signal?.throwIfAborted();
        const payload = body && typeof body === "object" ? body as Record<string, unknown> : null;
        if (!response.ok || payload?.ok !== true || payload.completionPending !== false) {
            const serverError = typeof payload?.error === "string" ? payload.error.trim() : "";
            return {
                status: "retry",
                message: serverError || "Battle completion could not be confirmed yet. Your result is safe; please retry.",
            };
        }
        return { status: "confirmed" };
    } catch {
        return {
            status: "retry",
            message: "Could not acknowledge battle completion. Your result is safe; please retry.",
        };
    }
}
