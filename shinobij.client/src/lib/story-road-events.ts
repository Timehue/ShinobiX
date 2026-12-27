/*
 * story-road-events (lib) — delivery layer for the wandering story events in
 * data/story-road-events.ts. The next eligible event's NPC walks the player's
 * current sector (synthetic wanderer, weight-0 style like the Sage/emissaries);
 * talking to them opens the event as a multi-page VN through WorldMap's
 * selectedCreatorEvent path. The chosen trait is granted locally at choice time
 * AND reported to the server story record (api/story/road-event) — battles that
 * follow a choice resolve flavor, never the record, so a battle loss cannot
 * lose the story beat.
 *
 * Completion is trait-presence: an event whose choice trait is already on
 * character.storyTraits never spawns again. One road NPC at a time, lowest
 * eligible level first.
 */

import type { Character, StoryChoiceReceipt } from "../types/character";
import type { Biome } from "../types/core";
import type { CreatorEvent } from "../types/vn";
import type { Wanderer, WandererArchetypeId } from "./wanderers";
import type { StoryRoadEvent, StoryRoadNpcArchetype } from "../data/story-road-events";
import { applyStoryChoiceReceipt } from "./story-choice-mutations";
import { queueStoryReport } from "./story-history-mutations";
import { sectorWandererHomeTile } from "./wanderer-placement";
import { storyRoadFightProfile } from "../../../shared/story-road-fights";

export const ROAD_WANDERER_PREFIX = "story-road-";

/** Which existing NPC face each road archetype wears until the art pass lands. */
const ROAD_ART: Record<StoryRoadNpcArchetype, WandererArchetypeId> = {
    courier: "courier",
    tracker: "tracker",
    trainer: "sage",
    pilgrim: "pilgrim",
    emissary: "pilgrim",
    broker: "merchant",
    official: "patrol",
    soldier: "patrol",
    rival: "bountyHunter",
};

export function roadEventChoiceTraits(event: StoryRoadEvent): string[] {
    const lastPage = event.pages[event.pages.length - 1];
    return (lastPage?.choices ?? []).map((choice) => choice.trait).filter(Boolean);
}

export function roadEventCompleted(event: StoryRoadEvent, storyTraits: string[]): boolean {
    return roadEventChoiceTraits(event).some((trait) => storyTraits.includes(trait));
}

/** The next road event that should find this player, or null. */
export function nextRoadEvent(character: Character, events: readonly StoryRoadEvent[]): StoryRoadEvent | null {
    const traits = character.storyTraits ?? [];
    for (const event of events) {
        if (character.level < event.levelReq) continue;
        if ((character.storyProgress ?? 0) < event.minProgress) continue;
        if (roadEventCompleted(event, traits)) continue;
        return event;
    }
    return null;
}

export function roadEventBySynthId(id: string, events: readonly StoryRoadEvent[]): StoryRoadEvent | null {
    return events.find((event) => event.id === id) ?? null;
}

/** The event's NPC as a sector wanderer — never hostile, never cooled, placed
 *  deterministically per (event, sector) so it doesn't jump between polls. */
export function synthRoadWanderer(event: StoryRoadEvent, sector: number): Wanderer {
    const home = sectorWandererHomeTile(event.id, sector);
    return {
        id: event.id,
        name: event.npcName,
        archetype: ROAD_ART[event.npcArchetype],
        verb: "quest",
        level: event.levelReq,
        homeTile: home,
        waypoints: [home],
        movement: "stationary",
        greeting: `${event.npcName} stops when they see you and asks for a moment to talk.`,
        tellTint: "#e6c477",
        avatarKey: ROAD_ART[event.npcArchetype],
    };
}

function callbackForRoad(event: StoryRoadEvent, pageTitle: string, traits: readonly string[]): string | null {
    if (event.id === "story-road-four-seals-one-gate" && pageTitle === "One Lattice") {
        if (traits.includes("rd66-dropped-the-shaft")) return "Corvo Latch told me about his shaft. You were right to drop it, or he'd be charging a toll down there by now. I'd still like to have seen those carved faces.";
        if (traits.includes("rd66-carried-the-map")) return "I laid the gallery map you brought me next to these. The sleeping faces were cut by the same people. Your street under Central and these four stones are all one piece of work.";
        if (traits.includes("rd66-priced-the-routes")) return "I've seen the route copies you sold, with your seal on them. I even used one to check these sockets. Who else bought one is your worry, and I would worry.";
    }
    if (event.id === "story-road-last-road" && pageTitle === "The Last Mile") {
        if (traits.includes("rd74-broke-the-anchor-keys")) return "A carter at the waystation says the broken keys are still lying on the shrine stone at the crossroads. Nobody wanted to be the one to pick them up.";
        if (traits.includes("rd74-bound-the-lattice")) return "A courier has a note for you from the Sage. He still has the seal under his coat, and he'd like you to know that it's heavy.";
        if (traits.includes("rd74-palmed-a-key")) return "The fourth key shifts in your pack as the horses change. You haven't told anyone on the road that it's there.";
    }
    return null;
}

export function roadEventToCreatorEvent(event: StoryRoadEvent, biome: Biome, character?: Pick<Character, "storyTraits">): CreatorEvent {
    const traits = character?.storyTraits ?? [];
    const sourcePages = event.pages.map((page) => {
        const callback = callbackForRoad(event, page.title, traits);
        return callback ? { ...page, dialogue: [...page.dialogue, callback] } : page;
    });
    const pages: NonNullable<CreatorEvent["vnPages"]> = sourcePages.map((page) => ({
        title: page.title,
        scene: page.scene,
        speaker: page.speaker,
        dialogue: page.dialogue,
        choices: page.choices?.map((choice) => ({
            text: choice.text,
            nextPage: choice.nextPage,
            conclusion: choice.conclusion,
            trait: choice.trait,
            ...(choice.battle ? { battle: { encounterType: "ai" as const, bossName: choice.battle.bossName, bossIcon: choice.battle.bossIcon,
                aiProfileId: storyRoadFightProfile(event.id, choice.battle.bossName)?.id } } : {}),
        })),
    }));
    return {
        id: event.id,
        name: event.title,
        biome,
        icon: "map",
        eventKind: "visualNovel",
        trigger: "manual",
        vnTitle: event.title,
        vnScene: event.pages[0]?.scene ?? "",
        vnSpeaker: event.pages[0]?.speaker ?? "Narrator",
        // Generated backdrop (scripts/gen-story-art.mjs); missing file = biome gradient.
        image: `/scenes/story/${event.id}.webp`,
        vnPages: pages,
        levelReq: event.levelReq,
        xpReward: 0,
        ryoReward: 0,
        staminaReward: 0,
        // The complete script already lives in vnPages. Keeping a flattened
        // second copy materially inflated the emitted road-event chunk.
        dialogue: [],
    };
}

/** Persist the exact road choice and its retryable report as one local update. */
export function applyRoadEventChoice(
    character: Character,
    eventId: string,
    trait: string,
    receipt: StoryChoiceReceipt,
): Character {
    return queueStoryReport(applyStoryChoiceReceipt(character, receipt), { kind: "road", eventId, trait });
}

/** Report the recorded choice to the server story record. Fire-and-forget:
 *  road events pay no rewards, so a lost report costs bookkeeping, never loot.
 *  authFetch's global interceptor attaches the auth headers. */
export async function reportStoryRoadEvent(playerName: string, eventId: string, trait: string): Promise<{ ok: boolean; trait?: string; reason?: string; recordedTrait?: string }> {
    try {
        const response = await fetch("/api/story/road-event", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "complete", playerName, eventId, trait }),
        });
        const body = await response.json().catch(() => null) as { ok?: boolean; trait?: string; reason?: string; recordedTrait?: string } | null;
        if (response.ok && body?.ok === true) return { ok: true, trait: body.trait ?? trait };
        return { ok: false, reason: body?.reason ?? `http-${response.status}`, recordedTrait: body?.recordedTrait };
    } catch {
        return { ok: false, reason: "network" };
    }
}
