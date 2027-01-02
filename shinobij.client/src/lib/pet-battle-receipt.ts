import { hasPlayerSave } from "./save-version";

export class PetSettlementRetryError extends Error {
    readonly retryAfterMs: number;
    constructor(message: string, retryAfterMs: number) {
        super(message);
        this.name = "PetSettlementRetryError";
        this.retryAfterMs = retryAfterMs;
    }
}

type Receipt = {
    ok?: boolean;
    error?: string;
    retryAfterMs?: number;
    _saveVersion?: number;
    character?: { name?: string; pets?: unknown };
    outcome?: string;
    reward?: number;
    replayed?: boolean;
    reason?: string;
};

/** Retrying must send the identical sealed token and command transcript. A
 * stalled connection is bounded so the result UI can always offer that retry. */
export async function postPetBattleReceipt<T extends Receipt>(
    body: Record<string, unknown>,
    timeoutMs = 15_000,
): Promise<T> {
    const response = await fetch("/api/pet/battle-result", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await response.json().catch(() => null) as T | null;
    const retryAfterMs = Number(data?.retryAfterMs);
    // 425: the sealed settle clock has not been reached. 429 with a wait: the
    // per-player settlement pace (one burst per 5s) refused an early resend. Both
    // are "send this identical receipt again later", never a failed battle, so
    // the arena waits and resends instead of stranding the player on a manual
    // Retry behind a locked Leave button.
    if ((response.status === 425 || response.status === 429) && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
        throw new PetSettlementRetryError(data?.error || "Beastbound Warfront is still in progress.", retryAfterMs);
    }
    if (!response.ok) throw new Error(data?.error || "The arena could not record this pet battle.");
    if (!data) throw new Error("The arena returned an unreadable pet battle result. Press Try again.");
    // Validate before a shared Warfront request can remember the reply.
    // A name alone cannot restore a roster or acknowledge a save version.
    const pets = data.character?.pets;
    if (typeof body.playerName !== "string" || !hasPlayerSave(data, body.playerName)
        || !Array.isArray(pets) || !pets.every(pet => typeof pet?.id === "string" && pet.id)) {
        throw new Error("The arena did not return this player's recorded roster. Press Try again.");
    }
    // Recovered and expired tokens can return the current roster without a
    // fresh verdict. A sealed duel already showed the player its outcome.
    const recovered = data.reason === "already-recorded" || data.reason === "invalid-or-spent-pet-battle-token";
    if (data.ok !== true || data.error !== undefined
        || (data.replayed !== undefined && typeof data.replayed !== "boolean")
        || (data.reward !== undefined && (!Number.isSafeInteger(data.reward) || data.reward < 0))
        || (data.outcome !== undefined && !["win", "loss", "draw"].includes(data.outcome))
        || (!body.warfrontPlan && body.outcome !== undefined && data.outcome !== body.outcome
            && !(recovered && data.outcome === undefined))) {
        throw new Error("The arena could not confirm this result. Press Try again.");
    }
    return data;
}
