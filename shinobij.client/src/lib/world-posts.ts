import { VILLAGE_OUTSKIRTS } from "../../../shared/sector-geo";
import type { Character } from "../types/character";
import { isWandererOnCooldown, type WandererArchetypeId } from "./wanderers";
import { PET_MENTOR_SECTOR, PET_MENTOR_WANDERER_ID } from "./pet-tutorial-mentor";
import { QUEST_BOOK, type QuestBookEntry } from "./questbook";

/** The map, mission journal and encounter dialog use the same posts. */
export const epicPosts: Record<string, { sector: number; art: WandererArchetypeId; greeting: string }> = {
    "qb-bell": { sector: 57, art: "pilgrim", greeting: "Can you hear the wind in the bell tower? Yesterday the bell was louder. Someone took the clapper." },
    "qb-caravan": { sector: 55, art: "merchant", greeting: "Five carts left this stop. Only the last driver's mule came back, still wearing its harness." },
    "qb-defector": { sector: 35, art: "patrol", greeting: "Keep your voice down. I have the patrol routes. I need safe passage across this bridge." },
    "qb-gauntlet": { sector: PET_MENTOR_SECTOR, art: "tracker", greeting: "We practice in the grove. The petals make it easy to see where a companion put a foot wrong." },
    "qb-debt": { sector: 42, art: "gambler", greeting: "I've been watching this table all morning. Two good games would settle what I owe." },
    "qb-ashes": { sector: 60, art: "sage", greeting: "Every traveler coming off the ash road has the same story. You've met them too, haven't you?" },
};

export const epicActorId = (id: string) => id === "qb-gauntlet" ? PET_MENTOR_WANDERER_ID : "post-" + id;
export const epicAtPost = (actorId: string) => Object.values(QUEST_BOOK).find(q => epicActorId(q.id) === actorId);

export const epicCooldown = (id: string) => "epic-" + id;
export function canOfferEpic(q: QuestBookEntry, character: Pick<Character, "level" | "activeQuestbook" | "activeWandererQuest" | "wandererNemesis" | "wandererCooldowns" | "starterCardsClaimed" | "pets">, atWar: boolean, now: number) {
    return !character.activeQuestbook && !character.activeWandererQuest
        && !isWandererOnCooldown(character.wandererCooldowns, epicCooldown(q.id), now)
        && (q.id !== "qb-debt" || !!character.starterCardsClaimed)
        && (q.id !== "qb-gauntlet" || !!character.pets?.length)
        && character.level >= q.bandMin && character.level <= q.bandMax
        && (!q.requiresWar || atWar) && (!q.requiresRivalry || !!character.wandererNemesis);
}

const roadPosts: Record<string, number> = {
    "border-smoke": 14, "second-teacher": 36, "three-footprints": 44, "withheld-cache": 53,
    "shrine-of-two-flags": 31, "legacy-without-a-name": 45, "unsworn-ledger": 38, "black-bridge": 39,
    "rival-who-keeps-losing": 59, "alliance-drill": 40, "fifth-anchor": 51, "four-seals-one-gate": 44,
    "emergency-powers": 36, "last-road": 46,
};
export const roadPost = (slug: string, village: string) => roadPosts[slug] ?? VILLAGE_OUTSKIRTS[village] ?? 1;
export const riftPosts: Record<string, number> = {
    "rift-legacy-echo": 62, "rift-hollow-stalker": 44, "rift-beast-warren": 16,
    "rift-engine-echo": 50, "rift-hollow-name": 56, "rift-mirror-shard": 24, "rift-gate-heir": 38,
};
