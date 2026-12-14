import type { Character } from "../types/character";
import { normalizeOnboardingStep } from "./onboarding-step";
import { SAVE_MAX_PACING_WAIT_MS, SaveRateLimitError } from "./save-persistence";

type SparPlayer = Pick<Character, "onboardingStep" | "hp" | "hospitalized">;

/**
 * A reload after the starter grant loses the client's save slot. If the first
 * tap lands in that same window, persistRequired records the server's hint and
 * paces the next write. Re-enter that queue once with the current character.
 * A conflict or an uncertain write must never be replayed here.
 */
export async function saveAcademySparStep<T extends SparPlayer>(
    readPlayer: () => T | null,
    save: (player: T) => Promise<void>,
): Promise<"ready" | "cancelled" | "failed"> {
    const eligible = () => {
        const player = readPlayer();
        return player && normalizeOnboardingStep(player.onboardingStep) === "academySpar"
            && player.hp > 0 && !player.hospitalized ? player : null;
    };
    for (let attempt = 0; attempt < 2; attempt++) {
        const current = eligible();
        if (!current) return "cancelled";
        try {
            await save(current);
            return eligible() ? "ready" : "cancelled";
        } catch (error) {
            if (!(error instanceof SaveRateLimitError) || error.retryAfterMs === null
                || error.retryAfterMs > SAVE_MAX_PACING_WAIT_MS) break;
        }
    }
    return eligible() ? "failed" : "cancelled";
}
