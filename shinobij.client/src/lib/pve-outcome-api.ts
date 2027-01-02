import { capturePlayerSession } from "../authFetch";
import { hasPlayerSave } from "./save-version";
import type { Character } from "../types/character";

/*
 * The physical cost of a server-resolved PvE fight, reported once the run ends.
 *
 * Separate from every mode's reward settle on purpose. The reward settles
 * (api/story/settle, queue-combat-claim, report-ai-fight) refuse a losing run by
 * design, so physical consequences use this separate server report. The sealed
 * session persists surviving HP and applies `{hp: 0, hospitalized: true}` when
 * the player falls, preventing a defeat from becoming a free retry.
 *
 * The SERVER decides from the sealed session; this only asks. It pays nothing,
 * so it is safe to call on any resolution, including a win (where it writes back
 * the HP the fight actually cost).
 */

export type PveFightOutcome = "win" | "loss" | "draw" | "forfeit" | "unknown";

export type PveFightOutcomeResult = {
    ok: boolean;
    outcome: PveFightOutcome;
    /** False when the run was already reported, or the session had lapsed. */
    applied: boolean;
    replayed?: boolean;
    character?: Character | null;
    _saveVersion?: number;
};

// A replay or a mode with its own settlement can omit the save. A newly
// applied physical result must include the player's versioned character.
function confirmedOutcome(result: PveFightOutcomeResult, playerName: string): boolean {
    if (!["win", "loss", "draw", "forfeit", "unknown"].includes(result.outcome)
        || typeof result.applied !== "boolean"
        || (result.replayed !== undefined && typeof result.replayed !== "boolean")
        || (result.applied && result.replayed)) return false;
    if (result.character == null) return !result.applied && result._saveVersion === undefined;
    return hasPlayerSave(result, playerName);
}

/**
 * Report one finished (or abandoned) server PvE run.
 *
 * Retries and throws when the server cannot confirm the durable receipt. The
 * action/state routes already reconcile terminal mission/story sessions before
 * returning them, so this call normally replays that receipt and refreshes the
 * local character. Throwing keeps the explicit forfeit path fail-closed too.
 */
export async function reportPveFightOutcome(runId: string, playerName: string): Promise<PveFightOutcomeResult> {
    if (!runId || !playerName) throw new Error("Missing fight outcome identity.");
    const current = capturePlayerSession();
    const fallback = "Your battle result could not be confirmed. Retry to check it.";
    const changed = "The player changed. Reopen the fight.";
    for (let attempt = 0; ; attempt += 1) {
        if (!current()) throw new Error(changed);
        let refused = false;
        try {
            const response = await fetch("/api/pve/fight-outcome", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ runId, playerName }),
                signal: AbortSignal.timeout(12_000),
            });
            const data = await response.json().catch(() => null) as (PveFightOutcomeResult & { error?: string; retryable?: boolean }) | null;
            if (!current()) throw new Error(changed);
            refused = response.status >= 400 && response.status < 500
                && !(response.status === 409 && data?.retryable === true);
            if (!response.ok || data?.ok !== true || data.error || !confirmedOutcome(data, playerName)) {
                throw new Error(typeof data?.error === "string" && data.error || fallback);
            }
            return data;
        } catch (error) {
            if (!current()) throw new Error(changed, { cause: error });
            if (refused || attempt >= 3) throw error instanceof Error ? error : new Error(fallback, { cause: error });
            await new Promise(resolve => setTimeout(resolve, 400 * 2 ** attempt));
        }
    }
}
