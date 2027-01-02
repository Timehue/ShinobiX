import type { StoryReckoning } from "../data/story-reckonings";
import { eventItems } from "../data/event-items";

function proofName(arc: StoryReckoning): string {
    return eventItems.find(item => item.id === arc.task.dropItemId)?.name ?? "the quest item";
}

function handInPlace(arc: StoryReckoning): string {
    return arc.crossVillage ? "any village’s outskirts" : `the ${arc.village} outskirts`;
}

export function storyReckoningRecovered(arc: StoryReckoning, recovering = false): string {
    const item = proofName(arc);
    return `${recovering ? "You already recovered" : "You recovered"} ${item}. Return to ${arc.npcName} at ${handInPlace(arc)}.`;
}

export function storyReckoningActionFailure(
    reason: string | undefined,
    arc: StoryReckoning,
    action: "accept" | "turn-in",
): string {
    const place = handInPlace(arc);
    if (reason === "presence" || reason === "offline") return `Reconnect to the world, then speak with ${arc.npcName} at ${place}.`;
    if (reason === "wrong-place") return `Return to ${place} and speak with ${arc.npcName}.`;
    if (reason === "traveling") return `Finish traveling, then speak with ${arc.npcName} at ${place}.`;
    if (reason === "in-battle") return `Finish the battle, then speak with ${arc.npcName} at ${place}.`;
    if (action === "accept" && reason === "busy") return "Resolve your active quest, rift or reckoning first.";
    if (action === "accept" && reason === "ineligible") return "This reckoning is not available now.";
    if (reason === "incomplete") return `Finish the field route or battle, then return to ${arc.npcName}.`;
    if (reason === "no-item") return `Bring ${proofName(arc)} to ${arc.npcName} at ${place}.`;
    if (reason === "daily-cap") return "You’ve reached today’s reckoning limit. Return after midnight UTC.";
    if (reason === "none") return `This reckoning is no longer active. Speak with ${arc.npcName} at ${place} if it remains unsettled.`;
    return action === "accept" ? "The reckoning could not be sealed. Reconnect and try again."
        : "The reckoning could not be turned in. Reconnect and try again.";
}
