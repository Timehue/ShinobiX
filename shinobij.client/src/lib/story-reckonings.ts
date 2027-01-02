import type { Character } from "../types/character";
import type { Biome } from "../types/core";
import type { CreatorEvent } from "../types/vn";
import type { Wanderer } from "./wanderers";
import { VILLAGE_OUTSKIRTS } from "../../../shared/sector-geo";
import { villageForOutskirtsSector } from "../data/sectors";
import { defaultVnPortrait } from "./vn";
import type { StoryReckoning, StoryReckoningPage } from "../data/story-reckonings";
import { hasPlayerSave } from "./save-version";
import { STORY_TOOK_THE_SEAT } from "./story-field-content-contract";
import { storyFieldAftermathEvent, storyFieldBackdrop, storyFieldPages, storyFieldReckoningRedeemed } from "./story-field-work";
import { readStoryFieldContent } from "./story-field-content-loader";
import { sectorWandererHomeTile } from "./wanderer-placement";

export const STORY_RECKONING_ACCEPT_TRAIT = "__story-reckoning-accept";
export const STORY_RECKONING_ABANDON_TRAIT = "__story-reckoning-abandon";
export const STORY_RECKONING_RETURN_SUFFIX = "-return";

export function isStoryReckoningId(id: string): boolean {
    return id.startsWith("story-reckoning-");
}

export function isStoryReckoningReturnEventId(id: string): boolean {
    return isStoryReckoningId(id) && id.endsWith(STORY_RECKONING_RETURN_SUFFIX);
}

export function storyReckoningForEventId(id: string): StoryReckoning | null {
    const base = isStoryReckoningReturnEventId(id) ? id.slice(0, -STORY_RECKONING_RETURN_SUFFIX.length) : id;
    return readStoryFieldContent().reckonings.find((entry) => entry.id === base) ?? null;
}

export function storyReckoningEligible(character: Character, quest: StoryReckoning): boolean {
    const traits = character.storyTraits ?? [];
    if (traits.includes(quest.completionTrait)) return false;
    if (storyFieldReckoningRedeemed(character, quest.id)) return false;
    if ((character.level ?? 0) < quest.levelReq) return false;
    if ((character.storyProgress ?? 0) < quest.ownProgress) return false;
    // Harrow works with any village once
    // the player has reached the required progress; own-village arcs additionally
    // require the player to be on that village's story.
    return quest.crossVillage === true || character.storyVillage === quest.village;
}

/** The player's traits, plus the page gate for having won the finale by taking
 * the Kage's place. The four companions refuse that ending, so their side scenes
 * need another version. Progress 9 is the sealed win proof, as in story-history. */
export function storySceneTraits(character?: Character): string[] {
    const traits = character?.storyTraits ?? [];
    if (!character || (Number(character.storyProgress) || 0) < 9) return traits;
    const village = character.storyVillage || character.village || "";
    const finale = `story-${village.toLowerCase().replace(/\W+/g, "-")}-100-8`;
    const lane = character.storyEpilogues?.find((row) => row.chapterEventId === finale)?.lane
        ?? [...(character.storyChoices ?? [])].reverse().find((row) => row.eventId === finale && row.battle)?.trait;
    return lane === (village === "Moonshadow Village" ? "loyal" : "ambitious") ? [...traits, STORY_TOOK_THE_SEAT] : traits;
}

export function visibleStoryReckonings(character: Character, sector: number): Wanderer[] {
    const village = villageForOutskirtsSector(sector);
    if (!village) return [];
    const activeId = character.activeStoryReckoning?.id;
    const home = VILLAGE_OUTSKIRTS[character.village] ?? VILLAGE_OUTSKIRTS[character.storyVillage ?? ""] ?? 1;
    return readStoryFieldContent().reckonings
        .filter((quest) => (quest.crossVillage ? sector === home : quest.village === village)
            && storyReckoningEligible(character, quest))
        .sort((a, b) => (Number(b.id === activeId) - Number(a.id === activeId))
            || (b.levelReq - a.levelReq)
            || a.id.localeCompare(b.id))
        .slice(0, 1)
        .map((quest) => synthStoryReckoningWanderer(quest, sector, character));
}

export function synthStoryReckoningWanderer(quest: StoryReckoning, sector: number, character?: Character): Wanderer {
    const home = sectorWandererHomeTile(quest.id, sector);
    const aftermath = character ? storyFieldAftermathEvent(quest.id, character, "central") : null;
    const greeting = aftermath?.vnPages?.find((page) => page.speaker === quest.npcName)?.dialogue[0]
        ?? storyFieldPages(quest.intro, storySceneTraits(character)).find((page) => page.speaker === quest.npcName)?.dialogue[0]
        ?? quest.title;
    return {
        id: quest.id,
        name: quest.npcName,
        archetype: quest.npcName.includes("Mira") ? "pilgrim" : "sage",
        verb: "quest",
        level: quest.levelReq,
        homeTile: home,
        waypoints: [home],
        movement: "stationary",
        greeting,
        tellTint: "#c084fc",
        avatarKey: quest.npcName.includes("Mira") ? "pilgrim" : "sage",
        avatarImage: defaultVnPortrait(quest.npcName) || undefined,
    };
}

function mapPages(pages: StoryReckoningPage[], acceptTrait: string): NonNullable<CreatorEvent["vnPages"]> {
    const last = pages.length - 1;
    return pages.map((page, index) => ({
        title: page.title,
        scene: page.scene,
        speaker: page.speaker,
        dialogue: page.dialogue,
        choices: index === last
            ? page.choices?.map((choice) => ({
                text: choice.text,
                nextPage: last,
                conclusion: choice.conclusion,
                trait: choice.accept ? acceptTrait : choice.trait,
                requireTrait: choice.requireTrait,
                forbidTrait: choice.forbidTrait,
            }))
            : undefined,
    }));
}

export function storyReckoningIntroEvent(quest: StoryReckoning, biome: Biome, character?: Character): CreatorEvent {
    const pages = storyFieldPages(quest.intro, storySceneTraits(character));
    return {
        id: quest.id,
        name: quest.title,
        biome,
        icon: "scroll",
        eventKind: "visualNovel",
        trigger: "manual",
        vnTitle: quest.title,
        vnScene: pages[0]?.scene ?? "",
        vnSpeaker: quest.npcName,
        avatarImage: defaultVnPortrait(quest.npcName) || undefined,
        image: storyFieldBackdrop(quest.id) ?? `/scenes/story/${quest.id}.webp`,
        vnPages: mapPages(pages, STORY_RECKONING_ACCEPT_TRAIT),
        levelReq: quest.levelReq,
        xpReward: 0,
        ryoReward: 0,
        staminaReward: 0,
        dialogue: pages.flatMap((page) => page.dialogue),
    };
}

export function storyReckoningPayoffEvent(quest: StoryReckoning, biome: Biome, character?: Character): CreatorEvent {
    const pages = storyFieldPages(quest.payoff, storySceneTraits(character));
    return {
        id: `${quest.id}${STORY_RECKONING_RETURN_SUFFIX}`,
        name: `${quest.title} Reckoning`,
        biome,
        icon: "scroll",
        eventKind: "visualNovel",
        trigger: "manual",
        vnTitle: quest.title,
        vnScene: pages[0]?.scene ?? "",
        vnSpeaker: quest.npcName,
        avatarImage: defaultVnPortrait(quest.npcName) || undefined,
        image: storyFieldBackdrop(quest.id) ?? `/scenes/story/${quest.id}${STORY_RECKONING_RETURN_SUFFIX}.webp`,
        vnPages: mapPages(pages, STORY_RECKONING_ABANDON_TRAIT),
        levelReq: quest.levelReq,
        xpReward: 0,
        ryoReward: 0,
        staminaReward: 0,
        dialogue: pages.flatMap((page) => page.dialogue),
    };
}

type StoryReckoningResponse = {
    ok?: boolean;
    reason?: string;
    activeStoryReckoning?: Character["activeStoryReckoning"];
    dropItemId?: string;
    ryo?: number;
    totalRyo?: number;
    fateShards?: number;
    totalFateShards?: number;
    title?: string;
    questTitles?: string[];
    completionTrait?: string;
    progress?: number;
    target?: number;
    character?: Character;
    _saveVersion?: number;
};

type StoryRequest = {
    action: "accept" | "report" | "turn-in" | "abandon";
    playerName: string;
    questId: string;
    stage?: "task" | "return";
    baseline?: number;
};

type StoryReply = StoryReckoningResponse & (
    | { ok: true; character: Character; _saveVersion: number }
    | { ok: false }
);

function matchesStoryRequest(body: StoryRequest, reply: StoryReckoningResponse, saved: Character): boolean {
    const active = saved.activeStoryReckoning;
    switch (body.action) {
        case "abandon": return active === null;
        case "accept": return active?.id === body.questId && active.stage === "task";
        case "report": return active?.id === body.questId && active.stage === "return";
        case "turn-in":
            // A replay can carry a different quest started after the original payment.
            return active?.id !== body.questId && storyFieldReckoningRedeemed(saved, body.questId)
                && [reply.ryo, reply.fateShards, reply.totalRyo, reply.totalFateShards]
                    .every(n => typeof n === "number" && Number.isSafeInteger(n) && n >= 0)
                && reply.totalRyo === (saved.ryo ?? 0) && reply.totalFateShards === (saved.fateShards ?? 0)
                && !!reply.completionTrait && !!saved.storyTraits?.includes(reply.completionTrait);
    }
}

async function postStoryReckoning(body: StoryRequest): Promise<StoryReply> {
    try {
        const res = await fetch("/api/sector/story-reckoning", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        const reply = await res.json() as StoryReckoningResponse | null;
        const unconfirmed = { ok: false, reason: "unconfirmed" } as const;
        if (!res.ok || typeof reply?.ok !== "boolean") return unconfirmed;
        if (!reply.ok) {
            if (reply.character !== undefined && !hasPlayerSave(reply, body.playerName)) return unconfirmed;
            return { ...reply, ok: false };
        }
        if (!hasPlayerSave(reply, body.playerName) || !matchesStoryRequest(body, reply, reply.character)) return unconfirmed;
        return { ...reply, ok: true };
    } catch {
        return { ok: false, reason: "offline" };
    }
}

export function acceptStoryReckoning(playerName: string, questId: string) {
    return postStoryReckoning({ action: "accept", playerName, questId });
}

export function reportStoryReckoning(playerName: string, questId: string) {
    return postStoryReckoning({ action: "report", playerName, questId });
}

export function turnInStoryReckoning(playerName: string, questId: string) {
    return postStoryReckoning({ action: "turn-in", playerName, questId });
}

export function abandonStoryReckoning(playerName: string, task: NonNullable<Character["activeStoryReckoning"]>) {
    return postStoryReckoning({ action: "abandon", playerName, questId: task.id, stage: task.stage, baseline: task.baseline });
}
