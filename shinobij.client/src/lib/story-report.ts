/** Story choices are saved locally before delivery. A missing reply keeps
 * the report queued, including after an interrupted first write. */
export type StoryReportResult = { ok: boolean; trait?: string; reason?: string; recordedTrait?: string };

async function postStoryReport(
    url: "/api/story/interlude" | "/api/story/road-event",
    playerName: string,
    event: { interludeId: string } | { eventId: string },
    trait: string,
    owner?: AbortSignal,
): Promise<StoryReportResult> {
    if (owner?.aborted) return { ok: false, reason: "cancelled" };
    try {
        const deadline = AbortSignal.timeout(12_000);
        const signal = owner ? AbortSignal.any([owner, deadline]) : deadline;
        const response = await fetch(url, {
            method: "POST", headers: { "Content-Type": "application/json" }, signal,
            body: JSON.stringify({ action: "complete", playerName, ...event, trait }),
        });
        if (!response.ok) return { ok: false, reason: "http" };
        const data = await response.json();
        if (signal.aborted) return { ok: false, reason: "cancelled" };
        if (data?.ok === true && data.trait === trait) return { ok: true, trait };
        if (data?.ok === false && typeof data.reason === "string") {
            if (data.reason !== "conflict") return { ok: false, reason: data.reason };
            const saved = data.recordedTrait;
            if (typeof saved === "string" && saved.trim() && saved !== trait) {
                return { ok: false, reason: "conflict", recordedTrait: saved };
            }
        }
        return { ok: false, reason: "unconfirmed" };
    } catch {
        return { ok: false, reason: "network" };
    }
}

export function reportStoryRoadEvent(playerName: string, eventId: string, trait: string, owner?: AbortSignal) {
    return postStoryReport("/api/story/road-event", playerName, { eventId }, trait, owner);
}

/** Chapter progress or level may still be saving immediately after a win. */
export async function reportChosenInterlude(player: string, interludeId: string, trait: string, owner?: AbortSignal) {
    const post = () => postStoryReport("/api/story/interlude", player, { interludeId }, trait, owner);
    const result = await post();
    if (result.reason !== "level" && result.reason !== "progress") return result;
    await new Promise(resolve => setTimeout(resolve, 6000));
    return post();
}
