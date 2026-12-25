import { test } from "node:test";
import assert from "node:assert/strict";
import type { Character } from "../types/character";
import type { CreatorEvent } from "../types/vn";
import { STORY_CONTENT_VILLAGES } from "../lib/story-content-contract";
import { deriveStoryTraits } from "../lib/story-derive";
import { interludeToCreatorEvent, storyToCreatorEvent } from "../lib/story-trigger";
import { makeStoryChoiceReceipt } from "../lib/story-choice-history";
import { applyStoryChoiceReceipt } from "../lib/story-choice-mutations";
import { isChoiceAvailable } from "../lib/vn";
import { storylines } from "./storylines";
import { storyInterludesByVillage } from "./story-interludes";
import { storyRoadEvents } from "./story-road-events";

// Owner rule (2026-12): a story scene shows the player at most three choices.
// The starter companion pick is the one standing exception and is not a story page.
const MAX_VISIBLE_CHOICES = 3;
const RUNS_PER_VILLAGE = 400;

/** Deterministic PRNG, so a failure names a run that can be replayed. */
function seeded(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

for (const village of STORY_CONTENT_VILLAGES) {
    test(`${village}: no playthrough ever sees more than ${MAX_VISIBLE_CHOICES} choices, and every finale page is reachable`, () => {
        const events: { level: number; event: CreatorEvent }[] = [
            ...storylines[village].map((chapter, index) => ({ level: chapter.levelReq, event: storyToCreatorEvent(chapter, village, index) })),
            ...storyInterludesByVillage[village].map((interlude) => ({ level: interlude.levelReq, event: interludeToCreatorEvent(interlude) })),
        ].sort((a, b) => a.level - b.level);
        const choices = events.flatMap(({ event }) => event.vnPages!.flatMap((page) => page.choices ?? []));
        const grantedHere = new Set(choices.flatMap((choice) => (choice.trait ? [choice.trait] : [])));
        const derivedHere = new Set(deriveStoryTraits([...grantedHere]));
        // Road and field scenes sit outside these events; give each run a random share of their traits.
        const outside = [...new Set(choices.flatMap((choice) => (choice.requireTrait ? [choice.requireTrait] : [])))]
            .filter((trait) => !derivedHere.has(trait));
        const finale = events[events.length - 1].event;
        const finaleSeen = new Set<number>();

        for (let run = 0; run < RUNS_PER_VILLAGE; run += 1) {
            const random = seeded(run + 1);
            let character = {
                name: "Menu audit", village, storyVillage: village, level: 100, storyProgress: 0,
                storyTraits: outside.filter(() => random() < 0.5), storyChoices: [],
            } as unknown as Character;
            for (const { event } of events) {
                // Interludes can be missed, so a run skips one now and then.
                if (event !== finale && random() < 0.05) continue;
                let index = 0;
                for (let step = 0; ; step += 1) {
                    assert.ok(step < 64, `${event.id}: run ${run} never ends`);
                    const page = event.vnPages![index];
                    if (!page) break;
                    if (event === finale) finaleSeen.add(index);
                    const visible = (page.choices ?? []).map((choice, choiceIndex) => ({ choice, choiceIndex }))
                        .filter(({ choice }) => isChoiceAvailable(choice, character.storyTraits ?? []));
                    assert.ok(visible.length <= MAX_VISIBLE_CHOICES,
                        `${event.id} "${page.title}" shows ${visible.length} choices in run ${run}: ${visible.map(({ choice }) => choice.text).join(" | ")}`);
                    if (!visible.length) { index += 1; continue; }
                    const pick = visible[Math.floor(random() * visible.length)];
                    character = applyStoryChoiceReceipt(character, makeStoryChoiceReceipt(event, index, pick.choiceIndex, pick.choice));
                    if (pick.choice.battle || pick.choice.nextPage === index) break;
                    index = pick.choice.nextPage;
                }
            }
        }
        const unreached = finale.vnPages!.flatMap((page, index) => (finaleSeen.has(index) ? [] : [`${index} ${page.title}`]));
        assert.deepEqual(unreached, [], "finale pages no playthrough reached");
    });
}

test("road stories offer at most three choices on any page", () => {
    for (const road of storyRoadEvents) {
        for (const page of road.pages) {
            assert.ok((page.choices ?? []).length <= MAX_VISIBLE_CHOICES, `${road.id} "${page.title}"`);
        }
    }
});
