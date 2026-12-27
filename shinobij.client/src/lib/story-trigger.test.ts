import { test } from "node:test";
import assert from "node:assert/strict";
import type { Character } from "../types/character";
import { mayHaveStoryBeat, nextStoryTrigger, nextStoryTriggerFromContent, interludeToCreatorEvent } from "./story-trigger";
import { storyInterludesByVillage } from "../data/story-interludes";
import { storylines } from "../data/storylines";
import { STORY_CONTENT_SCHEMA_VERSION, type StoryContentPayload, type StoryContentVillage } from "./story-content-contract";

// Minimal character stub — nextStoryTrigger only reads these fields.
function char(level: number, storyProgress: number, village = "Stormveil Village", storyTraits: string[] = []): Character {
    return {
        name: "Tester",
        village,
        storyVillage: village,
        level,
        storyProgress,
        storyTraits,
    } as unknown as Character;
}

function next(character: Character, triggeredEvents: string[], dismissed: readonly string[] = []) {
    const village = (character.storyVillage || character.village) as StoryContentVillage;
    const content: StoryContentPayload = { schemaVersion: STORY_CONTENT_SCHEMA_VERSION, village, chapters: storylines[village], interludes: storyInterludesByVillage[village] };
    return nextStoryTriggerFromContent(character, content, triggeredEvents, dismissed);
}

test("interlude completion semantics: owned choice trait blocks re-fire; session dismissal is honored", () => {
    // Refresh-after-choosing: the trait alone (triggeredEvents lost the id)
    // must block a re-offer, or the player could double-pick a lane.
    const chosen = next(char(20, 2, "Stormveil Village", ["sv20-asked-the-price"]), []);
    assert.notEqual(chosen?.eventId, "story-interlude-stormveil-village-20");
    // Skipped this session: the dismissed list suppresses the immediate
    // re-offer without consuming the beat.
    const dismissed = next(char(20, 2), [], ["story-interlude-stormveil-village-20"]);
    assert.notEqual(dismissed?.eventId, "story-interlude-stormveil-village-20");
    // Fresh session (no trait, nothing dismissed): the beat is offered again.
    const fresh = next(char(20, 2), []);
    assert.equal(fresh?.eventId, "story-interlude-stormveil-village-20");
});

test("fresh character gets the level-4 milestone, not an interlude", () => {
    const candidate = next(char(4, 0), []);
    assert.ok(candidate);
    assert.equal(candidate.returnScreen, "storyHall");
    assert.equal(candidate.eventId, "story-stormveil-village-4-0");
});

test("interlude gates on minProgress while an unfinished milestone remains eligible", () => {
    // storyProgress 1 = only the level-4 chapter beaten; the level-15 milestone
    // is the pending beat, and at level 20 it should fire (levelReq 15 <= 20).
    const candidate = next(char(20, 1), []);
    assert.ok(candidate);
    assert.equal(candidate.eventId, "story-stormveil-village-15-1");
    // With the 15-chapter also already triggered (VN seen, boss unbeaten),
    // nothing fires — the interlude still needs storyProgress >= 2.
    // Merely seeing the chapter never consumes it. Only storyProgress does.
    assert.equal(next(char(20, 1), ["story-stormveil-village-15-1"])?.eventId, "story-stormveil-village-15-1");
    // A session dismissal prevents an immediate reopen without corrupting save progress.
    assert.equal(next(char(20, 1), [], ["story-stormveil-village-15-1"]), null);
});

test("level-20 interlude fires once both gates pass, and only once", () => {
    const first = next(char(20, 2), []);
    assert.ok(first);
    assert.equal(first.eventId, "story-interlude-stormveil-village-20");
    assert.equal(first.returnScreen, "current");
    assert.equal(first.base.xpReward, 0);
    assert.equal(first.base.ryoReward, 0);
    const after = next(char(20, 2), [first.eventId]);
    assert.equal(after, null);
});

test("lower level fires first when a milestone and an interlude are both pending", () => {
    // Level 30, two chapters beaten: the 25-milestone (levelReq 25) and the
    // 20-interlude (minProgress 2) are both eligible — the interlude is lower.
    const candidate = next(char(30, 2), []);
    assert.ok(candidate);
    assert.equal(candidate.eventId, "story-interlude-stormveil-village-20");
    // Once it has fired, the milestone is next.
    const then = next(char(30, 2), ["story-interlude-stormveil-village-20"]);
    assert.ok(then);
    assert.equal(then.eventId, "story-stormveil-village-25-2");
});

test("interludes fire in level order within a village", () => {
    const fired: string[] = [];
    // Max-progress, max-level character: every interlude is eligible; they
    // should arrive strictly in catalog (level) order (8 per village since
    // the L88 proof trials).
    for (let i = 0; i < storyInterludesByVillage["Moonshadow Village"].length; i++) {
        const candidate = next(char(100, 9, "Moonshadow Village"), fired);
        assert.ok(candidate, `interlude ${i} missing`);
        fired.push(candidate.eventId);
    }
    assert.deepEqual(fired, storyInterludesByVillage["Moonshadow Village"].map((e) => e.id));
    assert.equal(next(char(100, 9, "Moonshadow Village"), fired), null);
});

test("interludeToCreatorEvent builds a VN-only event: no battle on any choice", () => {
    for (const village of Object.keys(storyInterludesByVillage)) {
        for (const entry of storyInterludesByVillage[village]) {
            const event = interludeToCreatorEvent(entry);
            assert.equal(event.id, entry.id);
            assert.equal(event.eventKind, "visualNovel");
            assert.equal(event.xpReward, 0);
            assert.equal(event.ryoReward, 0);
            for (const page of event.vnPages ?? []) {
                for (const choice of page.choices ?? []) {
                    assert.equal(choice.battle, undefined, `${entry.id} has a battle choice`);
                }
            }
        }
    }
});

test("the small entry schedule agrees with the full story for every village, level and chapter", () => {
    for (const [village, interludes] of Object.entries(storyInterludesByVillage)) {
        const ids = interludes.map(beat => beat.id);
        for (let level = 1; level <= 100; level++) {
            for (let progress = 0; progress <= 9; progress++) {
                const character = char(level, progress, village);
                for (const done of [[], ids, ids.slice(0, progress - 1)]) {
                    assert.equal(mayHaveStoryBeat(character, done), !!next(character, done),
                        `${village}, level ${level}, chapter ${progress}, interludes ${done.length}`);
                }
            }
        }
    }
});

test("a quiet login and session-only dismissal need no village script", async t => {
    const request = t.mock.method(globalThis, "fetch", () => { throw new Error("unexpected script request"); });
    const id = "story-interlude-stormveil-village-20";
    assert.equal(await nextStoryTrigger(char(3, 0), []), null);
    assert.equal(await nextStoryTrigger(char(20, 2), [], [id]), null);
    assert.equal(await nextStoryTrigger(char(20, 2), [id]), null);
    assert.equal(request.mock.callCount(), 0);
    // A refresh without the dismissal offers the same scene.
    assert.equal(mayHaveStoryBeat(char(20, 2), []), true);
});
