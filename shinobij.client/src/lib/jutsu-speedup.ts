import type { Character } from "../types/character";
import type { ActiveJutsuTraining } from "../types/combat";
import { AMBIGUOUS_ACTION_MESSAGE } from "./ambiguous-action";
import { confirmedEconomySave } from "./economy-request-intent";
import { isJutsuLesson } from "./jutsu-ryo-api";

type Receipt = {
    ok: true;
    character: Character;
    activeJutsuTraining: ActiveJutsuTraining;
    _saveVersion: number;
    sealsSpent: number;
    sealsRequested: number;
    honorSealsRemaining: number;
    minutesReduced: number;
    newEndsAt: number;
    free?: boolean;
    freeResetsAt?: number;
};
type Refusal = { ok: false; status: number; error: string; retryAfterMs?: number };

function confirmed(reply: Receipt | null, player: string, lesson: ActiveJutsuTraining, spend: number | "free"): reply is Receipt {
    if (reply?.ok !== true || !confirmedEconomySave(reply, player)) return false;
    const saved = reply.activeJutsuTraining;
    if (!isJutsuLesson(saved) || saved.jutsuId !== lesson.jutsuId || saved.serverToken !== lesson.serverToken
        || saved.endsAt !== reply.newEndsAt || saved.endsAt >= lesson.endsAt
        || !Number.isSafeInteger(reply.minutesReduced) || reply.minutesReduced <= 0
        || !Number.isSafeInteger(reply.honorSealsRemaining) || reply.honorSealsRemaining < 0
        || (reply.character.honorSeals ?? 0) !== reply.honorSealsRemaining) return false;
    return spend === "free"
        ? reply.free === true && reply.sealsSpent === 0 && Number.isSafeInteger(reply.freeResetsAt) && Number(reply.freeResetsAt) > 0
        : !reply.free && reply.sealsRequested === spend && Number.isSafeInteger(reply.sealsSpent)
            && reply.sealsSpent > 0 && reply.sealsSpent <= spend;
}

/** A second submission against the same deadline cannot shorten the next
 * lesson, even if this response is lost after the spend was recorded. */
export async function requestJutsuSpeedup(playerName: string, lesson: ActiveJutsuTraining, spend: number | "free"): Promise<Receipt | Refusal> {
    const uncertain: Refusal = { ok: false, status: 0, error: AMBIGUOUS_ACTION_MESSAGE };
    try {
        const response = await fetch("/api/jutsu/speedup", {
            method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(20000),
            body: JSON.stringify({
                playerName, serverToken: lesson.serverToken ?? "", jutsuId: lesson.jutsuId, expectedEndsAt: lesson.endsAt,
                ...(spend === "free" ? { free: true } : { seals: spend }),
            }),
        });
        const data = await response.json().catch(() => null);
        if (response.ok) return confirmed(data, playerName, lesson, spend) ? data : uncertain;
        if (response.status >= 500 || response.status === 408) return uncertain;
        return {
            ok: false, status: response.status, retryAfterMs: data?.retryAfterMs,
            error: typeof data?.error === "string" && data.error ? data.error : "The speed-up was refused. Refresh your lesson and try again.",
        };
    } catch { return uncertain; }
}
