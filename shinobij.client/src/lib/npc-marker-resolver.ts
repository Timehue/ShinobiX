import type { Character } from "../types/character";
import { lockedQuestMetrics, questMetricForId, type Wanderer } from "./wanderers";
import { emissaryQuestById, EMISSARY_BY_SLUG, type EmissarySlug } from "./legacy-emissaries";
import { questbookStage, questbookStageProgress } from "./questbook";
import { epicAtPost, canOfferEpic } from "./world-posts";
import { fieldLessonFor, PET_MENTOR_WANDERER_ID } from "./pet-tutorial-mentor";
import { npcMarker, offeredMarker, type NpcMarker } from "./npc-quest-marker";

/** Each marker follows its own counter, even when a save holds both kinds of work. */
function errandReady(character: Character) {
    const held = character.activeWandererQuest;
    if (!held) return false;
    const metric = (emissaryQuestById(held.id)?.metric ?? questMetricForId(held.id)) as keyof Character;
    return Math.max(0, ((character[metric] as number | undefined) ?? 0) - held.baseline) >= held.target;
}

function epicReady(character: Character) {
    const epic = character.activeQuestbook;
    const stage = epic ? questbookStage(epic.id, epic.stage) : null;
    return !!(epic && stage && !stage.choice && questbookStageProgress(character, epic, stage) >= stage.count);
}

/** The "!" / "?" each sector NPC wears for this player (lib/npc-quest-marker). */
export function npcMarkerResolver(character: Character, atWar = false, now = Date.now()): (w: Wanderer) => NpcMarker | null {
    const busy = !!(character.activeWandererQuest || character.activeQuestbook);
    const ready = errandReady(character);
    const stageReady = epicReady(character);
    const locked = lockedQuestMetrics(character);
    return w => {
        const post = epicAtPost(w.id);
        if (post) {
            if (character.activeQuestbook?.id === post.id && stageReady) return npcMarker('?', 'side');
            if (w.id === PET_MENTOR_WANDERER_ID && fieldLessonFor(character)) return npcMarker('!', 'event');
            return canOfferEpic(post, character, atWar, now) ? npcMarker('!', 'side') : null;
        }
        return offeredMarker(w, {
            busy, ready, locked,
            emissaryMetrics: w.verb === "legacyQuest" ? EMISSARY_BY_SLUG.get(w.archetype as EmissarySlug)?.quests.map(q => q.metric) : undefined,
        });
    };
}
