import type { DuelChallenge } from "../types/duel-challenge";
import { serverNow } from "./server-clock";
import { makeId } from "./utils";

type Selection = Pick<DuelChallenge,
    "fromName" | "toName" | "mode" | "challengerPetId" | "challengerPetIds" | "petParty" |
    "petRankedToken" | "petBattleSeed" | "rankedMatchId" | "rankedSeasonId" | "rankedSeasonEpoch"
>;

/** A fresh sender belongs to one profile or lobby. Retry an uncertain send
 * with the same invitation, including the original pet seed. The server
 * looks up the roster, loadout and clan points from the saved players. */
export function createDuelSender() {
    let pending: { key: string; id: string; petBattleSeed?: number } | null = null;
    return async (selection: Selection, timeout = 15_000) => {
        const {
            fromName, toName, mode = "standard", challengerPetId, challengerPetIds,
            petParty, petRankedToken, rankedMatchId, rankedSeasonId, rankedSeasonEpoch,
        } = selection;
        const details = {
            fromName, toName, mode, challengerPetId, challengerPetIds,
            petParty, petRankedToken, rankedMatchId, rankedSeasonId, rankedSeasonEpoch,
        };
        const key = JSON.stringify(details);
        if (pending?.key !== key) pending = { key, id: makeId(), petBattleSeed: selection.petBattleSeed };
        const order = pending;
        const challenge = { ...details, id: order.id, petBattleSeed: order.petBattleSeed };
        try {
            const response = await fetch("/api/player/challenge", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ targetName: toName, challenge }),
                signal: AbortSignal.timeout?.(timeout),
            });
            const data = await response.json().catch(() => null);
            if (response.ok && data?.ok === true && !data.error && data.challengeId === order.id) {
                if (pending === order) pending = null;
                const createdAt = Number.isFinite(data.createdAt) && data.createdAt > 0 ? Number(data.createdAt) : serverNow();
                return { outcome: "sent" as const, challenge, createdAt };
            }
            if (response.status >= 400 && response.status < 500 && response.status !== 408
                && typeof data?.error === "string" && data.error.trim()) {
                if (pending === order) pending = null;
                return { outcome: "rejected" as const, challenge, error: String(data.error) };
            }
        } catch {
            // Delivery may have reached the other player before the reply was lost.
        }
        return {
            outcome: "unknown" as const, challenge,
            error: "The challenge may still arrive. Retry here to check the same invitation.",
        };
    };
}
