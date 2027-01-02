/*
 * Client side of the server-authoritative mission claim.
 *
 * The client posts only { missionType, missionId } to /api/missions/claim-mission
 * — never reward amounts. The server resolves the reward from its trusted
 * catalog, enforces eligibility (daily cap / pending combat claim / one-time
 * Academy Trial / level), persists under the save lock, and returns the
 * server-computed amounts. We then MIRROR those amounts onto the local character
 * (same reconcile pattern PetYard uses after report-pet-event) so the UI matches
 * and the next autosave carries the credited values.
 *
 * `gainXp` is injected by the caller (it lives in App.tsx) to avoid a lib→App
 * import cycle — every screen that claims already imports it.
 */
import { markDailyAiKillFields } from "../../../shared/daily-reset-stamp";
import { currentDateKey } from "./utils";
import { applyCurrencyRewards } from "./currency";
import { DAILY_MISSION_LIMIT } from "../constants/game";
import { markMissionCompleted, markHuntCompleted, markLifetimeMissionCompleted } from "./character-progress";
import { notifyFieldTrailStateChanged } from "./field-trail-api";
import { missionClaimActionScope, startActionDeadline } from "./action-deadline-store";
import { recordServerConfirmedPlayEvent } from "./google-play-games";
import { setSharedDailyStatBudget } from "./progression-dials-store";
import { addItems } from "./inventory";
import { confirmedEconomySave } from "./economy-request-intent";
import type { Character, CurrencyRewards, VersionedCharacterCommit } from "../types/character";

export type MissionType = "combat" | "field" | "hunt" | "apex" | "academy-trial" | "academy-checklist";

export type ClaimReward = {
    xpBoosted: number;        // retired (character XP removed) — servers send 0
    statPoints?: number;      // hunt / field (shared daily budget) or capstone stat-pool grant
    ryo: number;
    stamina: number;
    territoryScrolls: number; // retired compatibility field; servers send 0
    currency: CurrencyRewards;
    items?: string[];         // literal item ids (hunt material drops)
};

export type ClaimMissionResult =
    | {
        ok: true;
        applied: true;
        reward: ClaimReward;
        combat?: { aiProfileId: string; missionKey: string };
        combatRunId?: string;
        completion: "daily" | "total" | "none" | "hunt";
        /** The shared daily stat-point budget after a hunt / field claim. */
        statBudget?: { day: string; spent: number; cap: number };
        academyTrialClaimed?: boolean;
        academyChecklistClaimed?: boolean;
        character?: Character;
        _saveVersion?: number;
    }
    | {
        ok: true;
        applied: false;
        character?: Character;
        _saveVersion?: number;
        reason: string;
        error?: string;
        requiredLevel?: number;
        requiredRank?: string;
        playerLevel?: number;
        requiredSystem?: string;
        requiredProfession?: string;
        requiredProfessionRank?: number;
        // What the server's progress receipt actually holds — present when a field
        // claim is rejected for incomplete progress. Mirror it onto local progress
        // so an optimistic card that ran ahead of the server becomes doable again.
        serverProgress?: { exploreCount: number; raidCount: number };
    }
    | ClaimMissionHttpFailure
    | null;

export type ClaimMissionHttpFailure = {
    ok: false;
    status: number;
    requiredRank?: string;
    character?: Character;
    _saveVersion?: number;
    reason?: string;
    code?: string;
    retryAfterMs?: number;
    requestId?: string;
    error?: string;
};

type AppliedClaim = Extract<ClaimMissionResult, { applied: true }>;

function validPayout(result: AppliedClaim, missionId: string): boolean {
    const { reward, completion, combat, statBudget } = result;
    const amount = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
    return ["daily", "total", "hunt", "none"].includes(completion)
        && !!reward && amount(reward.ryo) && amount(reward.stamina)
        && (reward.statPoints === undefined || amount(reward.statPoints))
        && !!reward.currency && typeof reward.currency === "object" && !Array.isArray(reward.currency)
        && Object.values(reward.currency).every(amount)
        && (reward.items === undefined || (Array.isArray(reward.items) && reward.items.every(id => typeof id === "string" && !!id)))
        && (result.combatRunId === undefined || (typeof result.combatRunId === "string" && !!result.combatRunId))
        && (combat === undefined || (combat?.missionKey === missionId && typeof combat.aiProfileId === "string" && !!combat.aiProfileId))
        && (statBudget === undefined || (typeof statBudget?.day === "string" && amount(statBudget.spent)
            && amount(statBudget.cap) && statBudget.spent <= statBudget.cap));
}

// A recovered combat claim returns the same successful receipt. Only count
// each run once per session, even if two replies cross in flight.
const countedRuns = new Set<string>();

export async function postClaimMission(
    playerName: string,
    missionType: MissionType,
    missionId: string,
): Promise<ClaimMissionResult> {
    try {
        const r = await fetch("/api/missions/claim-mission", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, missionType, missionId }),
            signal: AbortSignal.timeout(20_000),
        });
        const payload = await r.json().catch(() => null) as Record<string, unknown> | null;
        if (!r.ok) {
            const pending = payload as ClaimMissionHttpFailure | null;
            const retryAfterMs = Number.isFinite(payload?.retryAfterMs) && Number(payload?.retryAfterMs) > 0
                ? Math.ceil(Number(payload?.retryAfterMs))
                : undefined;
            if (retryAfterMs) startActionDeadline(missionClaimActionScope(playerName), retryAfterMs);
            return {
                ok: false,
                status: r.status,
                ...(r.status === 503 && pending?.code === "legacy-delivery-pending" && confirmedEconomySave(pending, playerName)
                    ? { character: pending.character, _saveVersion: pending._saveVersion } : {}),
                ...(typeof payload?.reason === "string" ? { reason: payload.reason } : {}),
                ...(typeof payload?.requiredRank === "string" ? { requiredRank: payload.requiredRank } : {}),
                ...(typeof payload?.code === "string" || typeof payload?.errorCode === "string"
                    ? { code: typeof payload?.code === "string" ? payload.code : payload.errorCode as string }
                    : {}),
                ...(retryAfterMs ? { retryAfterMs } : {}),
                ...(typeof payload?.requestId === "string" ? { requestId: payload.requestId } : {}),
                ...(typeof payload?.error === "string" ? { error: payload.error } : {}),
            };
        }
        const result = payload as unknown as Extract<ClaimMissionResult, { ok: true }>;
        if (result?.ok !== true || (result.applied === false
            ? typeof result.reason !== "string" || !result.reason
                || (result.serverProgress !== undefined && (!result.serverProgress
                    || ![result.serverProgress.exploreCount, result.serverProgress.raidCount].every(value => Number.isSafeInteger(value) && value >= 0)))
            : result.applied !== true || !validPayout(result, missionId))
            || (result.character !== undefined && (result.applied || result.character !== null) && !confirmedEconomySave(result, playerName))) {
            return { ok: false, status: r.status, reason: "malformed-response", error: "Could not confirm the mission reward. Retry to check the claim." };
        }
        if (!result.applied) return result;
        const run = result.combatRunId && JSON.stringify([playerName.trim().toLowerCase(), result.combatRunId]);
        if (result.completion !== "none" && (!run || !countedRuns.has(run))) {
            void recordServerConfirmedPlayEvent("mission_completed", { completion: result.completion });
            if (run) {
                countedRuns.add(run);
                if (countedRuns.size > 128) countedRuns.delete(countedRuns.values().next().value ?? "");
            }
        }
        if (missionType === "field") notifyFieldTrailStateChanged(playerName, missionId);
        if (result.statBudget) setSharedDailyStatBudget(playerName, result.statBudget);
        return result;
    } catch {
        return null;
    }
}

/** A lost acknowledgement or interrupted ledger sync can leave the reward
 * paid even though this request grants nothing. Never add a reward locally. */
export function recoverMissionClaim(result: NonNullable<ClaimMissionResult>, commit: VersionedCharacterCommit): void {
    if (result.ok && (result.applied || !["already-claimed", "already-claimed-today", "not-queued", "daily-cap",
        "server_authoritative_combat_required"].includes(result.reason))) return;
    if (result.character) commit(result.character, result._saveVersion);
}

function rankRequirement(rank?: string): string {
    return rank ? `Requires the rank of ${rank} or higher.` : "You don't meet this mission's rank requirement.";
}

export function claimHttpFailureMessage(failure: ClaimMissionHttpFailure): string {
    if (failure.status === 429 || failure.code === "RATE_LIMITED") {
        const seconds = Math.max(1, Math.ceil((failure.retryAfterMs ?? 1_000) / 1000));
        return `Mission claims are cooling down. Try again in ${seconds}s.`;
    }
    if (failure.reason === "rank-too-low") return rankRequirement(failure.requiredRank);
    return failure.error ?? "The Mission Hall could not verify that claim.";
}

/** Mirror an older server's reward only after the caller has accepted its save version. */
export function applyServerMissionReward(
    character: Character,
    result: Extract<ClaimMissionResult, { applied: true }>,
    gainXp: (c: Character, amount: number) => Character,
): Character {
    // Current servers return the final character committed under the save lock.
    // Keep the reward-mirroring branch only for a rolling deploy against an
    // older backend; once every server is upgraded this fallback can be removed.
    if (result.character) return { ...character, ...result.character };
    // Rolling-deploy fallback: mirror the pool grant locally, then run the
    // derived-level recompute (XP is retired — xpBoosted is always 0).
    let next = result.reward.statPoints
        ? { ...character, unspentStats: Math.max(0, Math.floor(character.unspentStats ?? 0)) + Math.max(0, Math.floor(result.reward.statPoints)) }
        : character;
    next = gainXp(next, 0);
    next = { ...next, ryo: next.ryo + result.reward.ryo };
    if (result.reward.stamina > 0) {
        next = { ...next, stamina: Math.min(next.maxStamina, next.stamina + result.reward.stamina) };
    }
    if (result.reward.items && result.reward.items.length > 0) {
        // Same stores the server used: hunt materials join itemStacks (A12).
        next = addItems(next, result.reward.items);
    }
    next = applyCurrencyRewards(next, result.reward.currency);
    const day = currentDateKey();
    if (result.combat) {
        const aiId = result.combat.aiProfileId;
        const missionKey = result.combat.missionKey;
        next = {
            ...next,
            totalAiKills: (next.totalAiKills ?? 0) + 1,
            ...markDailyAiKillFields(next, day),
            defeatedAiIds: (next.defeatedAiIds ?? []).includes(aiId) ? (next.defeatedAiIds ?? []) : [...(next.defeatedAiIds ?? []), aiId],
            aiKills: { ...(next.aiKills ?? {}), [aiId]: ((next.aiKills ?? {})[aiId] ?? 0) + 1 },
            pendingCombatMissionClaims: (next.pendingCombatMissionClaims ?? []).filter((key) => key !== missionKey),
        };
    }
    if (result.completion === "daily") {
        next = markMissionCompleted(next, day);
    } else if (result.completion === "hunt") {
        // Hunter Guild contract — bumps the independent daily-hunt counter.
        next = markHuntCompleted(next);
    } else if (result.completion === "total") {
        // Counts toward lifetime/clan totals (e.g. the Academy checklist's "first
        // mission" goal) but NOT the daily cap.
        next = markLifetimeMissionCompleted(next);
    }
    if (result.academyTrialClaimed) next = { ...next, academyTrialClaimed: true };
    if (result.academyChecklistClaimed) next = { ...next, academyChecklistClaimed: true };
    return next;
}

export function claimReasonMessage(reason: string, result?: Extract<ClaimMissionResult, { applied: false }>, huntLimit?: number): string {
    switch (reason) {
        case "daily-cap": return huntLimit !== undefined
            ? `Daily hunt limit reached (${huntLimit}/${huntLimit}). Resets at midnight UTC.`
            : `Daily mission limit reached (${DAILY_MISSION_LIMIT}/${DAILY_MISSION_LIMIT}). Resets at midnight UTC.`;
        case "not-accepted": return "This contract is no longer active. Check the board and accept it again if available.";
        case "field-run-required": return "The Mission Hall refreshed this field assignment. Check its recorded progress before claiming.";
        case "not-queued": return "Win this mission's battle first.";
        case "missing-progress-receipt":
        case "incomplete-progress-receipt": return "Finish this mission's required field progress first.";
        // Both are recoverable: HunterBoard rolls tracking back to required-1 when
        // these fire, so the trail relights and the beast can be re-fought.
        case "missing-hunt-kill-receipt": return "The server never recorded this kill. The trail is hot again. Hunt the beast once more to re-earn the contract.";
        case "missing-server-evidence": return "Some of this hunt's tracking wasn't recorded by the server. The trail is hot again. Track and kill the beast once more.";
        case "level": return "You don't meet the level requirement.";
        case "level-too-low": return result?.requiredLevel ? `Unlocks at Level ${result.requiredLevel}.` : "You don't meet this mission's level requirement.";
        case "rank-too-low": return rankRequirement(result?.requiredRank);
        case "profession-mismatch": return result?.requiredProfession ? `Requires ${result.requiredProfession} profession.` : "This mission requires a different profession.";
        case "profession-rank-too-low": return result?.requiredProfessionRank ? `Requires profession rank ${result.requiredProfessionRank}.` : "Your profession rank is too low for this mission.";
        case "system-locked": return systemLockedMessage(result?.requiredSystem);
        case "missing-clan": return "Requires joining a clan.";
        case "missing-village": return "Requires joining a village.";
        case "missing-pet": return "Requires a pet.";
        case "feature-disabled": return "This mission's feature is not enabled right now.";
        case "not-yet-unlocked": return "This mission is not unlocked for your character yet.";
        case "unknown-mission": return "The server does not recognize this mission, so it cannot pay a reward.";
        case "already-claimed": return "You've already claimed this.";
        case "already-claimed-today": return "You've already claimed this today. Resets at midnight UTC.";
        case "no-save": return "Could not load your save. Try again.";
        // Server self-heals the stale durable claim flag when this fires (the
        // mission's single-use authority token expired or predates the token gate);
        // the card flips back to "Begin Mission" so you can re-fight to re-earn it.
        // Mirror the exact string from api/_release-flags.ts.
        case "server_authoritative_combat_required": return "This mission's claim window has passed. Win the battle again to re-earn the reward.";
        default: return "Could not claim this mission right now. Try again.";
    }
}

function systemLockedMessage(system?: string): string {
    switch (system) {
        case "hollowGate": return "Requires Hollow Gate access.";
        case "ranked": return "Requires ranked PvP.";
        case "pvp": return "Requires PvP access.";
        case "clanBoss": return "Requires clan boss access.";
        case "villageWar": return "Requires an active village war.";
        case "legacy": return "Requires Legacy access.";
        case "pet":
        case "expedition": return "Requires a pet.";
        case "cardClash": return "Requires Chronicle Showdown access.";
        default: return "This mission requires a system your character has not unlocked yet.";
    }
}
