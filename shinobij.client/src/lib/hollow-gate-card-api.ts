import { hasPlayerSave } from "./save-version";
import type { Character } from "../types/character";

/** `loanerDeck`: the player had no legal deck of their own (the Card Hall opens
 * at 17), so the server lent its starter deck for this one match. */
type CardStartResult = { ok: boolean; matchId?: string; resolved?: boolean; ended?: boolean; character?: Character; _saveVersion?: number; loanerDeck?: boolean; error?: string };
/** `reward.chroniclePoints`: absent on results settled before card ambushes paid them. */
type CardSettleResult = { ok: boolean; won?: boolean; ended?: boolean; alreadyReported?: boolean; reward?: { ryo: number; auraDust: number; chroniclePoints?: number }; character?: Character; _saveVersion?: number; error?: string };

/** The run-log line for a card ambush that has just opened. */
export function hollowGateCardAmbushLogLine(started: Pick<CardStartResult, "loanerDeck">): string {
    return started.loanerDeck
        ? "A Chronicle Keeper blocks the corridor and lends you a traveler's starter deck for the showdown. Win or withstand it to break the ambush seal."
        : "A Chronicle Keeper blocks the corridor. Win or withstand the card showdown to break the ambush seal.";
}

export async function startHollowGateCardAmbush(playerName: string, token: string, nodeId: string, signal?: AbortSignal): Promise<CardStartResult> {
    try {
        const timeout = AbortSignal.timeout(20_000);
        const response = await fetch("/api/hollow-gate/card-start", {
            method: "POST", headers: { "Content-Type": "application/json" }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
            body: JSON.stringify({ playerName, token, nodeId }),
        });
        const data = await response.json().catch(() => ({})) as CardStartResult;
        if (response.ok && data?.ok === true) {
            if (data.resolved) {
                const savedToken = data.character?.hollowGateRun?.runToken ?? data.character?.lastHollowGateStart?.token;
                if (data.resolved === true && hasPlayerSave(data, playerName) && (!savedToken || savedToken === token)) return data;
            } else if (typeof data.matchId === "string" && data.matchId.trim()) return data;
        }
        return { ok: false, error: typeof data?.error === "string" ? data.error : "The rift card ambush could not start." };
    } catch {
        return { ok: false, error: "The rift card service is unreachable." };
    }
}

export async function settleHollowGateCardAmbush(playerName: string, token: string, matchId: string): Promise<CardSettleResult> {
    try {
        const response = await fetch("/api/hollow-gate/card-settle", {
            method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(20_000),
            body: JSON.stringify({ playerName, token, matchId }),
        });
        const data = await response.json().catch(() => ({})) as CardSettleResult;
        return response.ok && data?.ok === true && typeof data.won === "boolean" && hasPlayerSave(data, playerName)
            ? data : { ok: false, error: data?.error ?? "Your rift card result could not be saved. Press Continue again to retry." };
    } catch {
        return { ok: false, error: "The rift card service is unreachable." };
    }
}
