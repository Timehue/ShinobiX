/**
 * A run's battle that was walked away from still counts.
 *
 * Orin's Exhibition, an Unbroken attempt and the Standing Court all turn on the
 * first loss (the Court sends the player back to its first sitting). A player who
 * closed the tab on a losing fight and started the round again would dodge
 * that, so each run battle leaves a pointer here when it starts. The next run
 * action (another start, a fresh draft, a new or withdrawn attempt) settles the
 * pointed-at battle first: by its own result if it finished, and as a loss if
 * it did not. Settlement is idempotent by proof, so a battle that was already
 * claimed the normal way settles to nothing.
 */
import { kv } from "../_storage.js";
import type { Pet } from "../_pet-sim/pet-types.js";
import { firstPactExhibitionRound, firstPactMainEncounter, firstPactStandingCourtRound, firstPactWritEncounter, type FirstPactReplaySettings, type FirstPactTournamentEncounterId } from "../../shared/first-pact-contract.js";
import { settleExhibitionBattle } from "./_exhibition.js";
import { settleFirstPactMainBattle, settleFirstPactReplayBattle, settleFirstPactStandingCourtBattle, settleFirstPactTournamentBattle, settleFirstPactWritBattle } from "./_state.js";

/** Outlives the 45-minute showdown session, so an expired fight still settles. */
const PENDING_RUN_BATTLE_TTL_SECONDS = 30 * 24 * 60 * 60;

export type PendingRunBattle = {
    sessionId: string;
    encounterId: string;
    exhibitionRunId?: string;
    exhibitionOpponents?: Pet[];
    replay?: FirstPactReplaySettings;
};

export const pendingRunBattleKey = (playerName: string) => `first-pact-run-battle:${playerName}`;
const showdownSessionKey = (playerName: string, sessionId: string) => `pet:showdown:${playerName}:${sessionId}`;

/** Only Exhibition rounds, Unbroken attempts and Standing Court sittings are runs a loss can end. */
export function isRunBattle(battle: Omit<PendingRunBattle, "sessionId">): boolean {
    return (!!battle.exhibitionRunId && !!firstPactExhibitionRound(battle.encounterId))
        || battle.replay?.unbroken === true
        || (!battle.replay && !!firstPactStandingCourtRound(battle.encounterId));
}

export async function recordPendingRunBattle(playerName: string, battle: PendingRunBattle): Promise<void> {
    await kv.set(pendingRunBattleKey(playerName), battle, { ex: PENDING_RUN_BATTLE_TTL_SECONDS });
}

/** Drop the pointer once its battle settled the normal way. */
export async function clearPendingRunBattle(playerName: string, sessionId: string): Promise<void> {
    const pending = await kv.get<PendingRunBattle>(pendingRunBattleKey(playerName));
    if (pending?.sessionId === sessionId) {
        await kv.delIfEqual(pendingRunBattleKey(playerName),pending);
    }
}

/** The same sealed proof pays a finishing turn and a terminal fight found during migration. */
export async function settleBoundCourtOutcome(playerName: string, battle: PendingRunBattle, outcome: 'win' | 'loss', companionIds: readonly string[] = []) {
    const proof = 'showdown:' + battle.sessionId;
    const exhibition = firstPactExhibitionRound(battle.encounterId);
    if (exhibition && battle.exhibitionRunId) {
        return settleExhibitionBattle(playerName, battle.exhibitionRunId, exhibition.id, outcome, proof, battle.exhibitionOpponents ?? []);
    }
    if (battle.replay) return settleFirstPactReplayBattle(playerName, battle.encounterId, battle.replay, outcome, proof);
    const sitting = firstPactStandingCourtRound(battle.encounterId);
    if (sitting) return settleFirstPactStandingCourtBattle(playerName, sitting.id, outcome, proof);
    const writ = firstPactWritEncounter(battle.encounterId);
    if (writ) return settleFirstPactWritBattle(playerName, writ.id, outcome, proof);
    const story = firstPactMainEncounter(battle.encounterId);
    if (story) return settleFirstPactMainBattle(playerName, story.id, outcome, proof, companionIds);
    return settleFirstPactTournamentBattle(playerName, battle.encounterId as FirstPactTournamentEncounterId, outcome, proof);
}

/** Said when a refusal follows from a run fight that was just settled as a loss. */
export const PENDING_RUN_LOSS_NOTE = "Your last run fight was left unfinished, so it counted as a loss.";

/**
 * Settle the run battle left behind, if any. Safe to call before every run
 * action. Returns the outcome it settled, or null when nothing was pending.
 */
export async function settlePendingRunBattle(playerName: string, expectedSessionId?: string, expectedExhibitionId?: unknown): Promise<"win" | "loss" | null> {
    const pending = await kv.get<PendingRunBattle>(pendingRunBattleKey(playerName));
    if (!pending || typeof pending.sessionId !== "string" || typeof pending.encounterId !== "string") return null;
    if (expectedSessionId && pending.sessionId !== expectedSessionId) return null;
    // A stale Exhibition withdrawal must not concede a newer fight.
    if (expectedExhibitionId !== undefined && pending.exhibitionRunId !== expectedExhibitionId) return null;
    const sessionKey = showdownSessionKey(playerName, pending.sessionId);
    const session = await kv.get<{ finished?: boolean; outcome?: "win" | "loss" }>(sessionKey);
    const outcome = session?.finished && session.outcome ? session.outcome : "loss";
    const proof = `showdown:${pending.sessionId}`;
    const round = firstPactExhibitionRound(pending.encounterId);
    if (round && pending.exhibitionRunId) {
        await settleExhibitionBattle(playerName, pending.exhibitionRunId, round.id, outcome, proof, pending.exhibitionOpponents ?? []);
    } else if (pending.replay?.unbroken) {
        await settleFirstPactReplayBattle(playerName, pending.encounterId, pending.replay, outcome, proof);
    } else if (!pending.replay) {
        const sitting = firstPactStandingCourtRound(pending.encounterId);
        if (sitting) await settleFirstPactStandingCourtBattle(playerName, sitting.id, outcome, proof);
    }
    // Decided now, so an unfinished fight can no longer be played on and claimed.
    if (session && !session.finished) await kv.del(sessionKey);
    await clearPendingRunBattle(playerName, pending.sessionId);
    return outcome;
}
