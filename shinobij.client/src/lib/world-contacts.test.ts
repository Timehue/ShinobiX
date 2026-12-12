import test from "node:test";
import assert from "node:assert/strict";
import { storyRoadEvents } from "../data/story-road-events";
import { storyReckonings } from "../data/story-reckonings";
import { storyFieldScenes } from "../data/story-field-scenes";
import { hollowRifts } from "../data/hollow-rifts";
import type { Character } from "../types/character";
import { STORY_FIELD_CONTENT_SCHEMA_VERSION } from "./story-field-content-contract";
import { seedStoryFieldContentForTests } from "./story-field-content-loader";
import { contactBodies, localContacts, nearbyChallenges, worldContacts } from "./world-contacts";
import { QUEST_BOOK } from "./questbook";
import { npcMarkerResolver } from "./npc-marker-resolver";
import { epicActorId, epicPosts, riftPosts, roadPost } from "./world-posts";
import { capSectorWanderers } from "./wanderers";
import { ROAD_CLERK } from "../../../shared/wanderer-quest-offer";
import { rollWanderers } from "../../../shared/wanderer-roster";

seedStoryFieldContentForTests({ schemaVersion: STORY_FIELD_CONTENT_SCHEMA_VERSION, scenes: storyFieldScenes, reckonings: storyReckonings });
const hero = { name: "Linn", level: 80, village: "Ashen Leaf Village", storyVillage: "Ashen Leaf Village",
    storyProgress: 9, storyTraits: [], onboardingStep: "done", pets: [{}], starterCardsClaimed: true } as unknown as Character;
const context = { now: 1800000000000, bucket: 83000, atWar: false, boatWaiting: true, tomoePortrait: "mentor.webp", roadEvents: storyRoadEvents };

test("an active errand always has a local hand-in, with no new offers or extra actor slots", () => {
    const quest = { id: "wq-cull", baseline: 1, target: 3 };
    const done = { ...hero, activeWandererQuest: quest, totalAiKills: 4 };
    const posts = worldContacts(done, context);
    const clerk = posts.find(c => c.w.id === ROAD_CLERK.id)!;
    assert.equal(clerk.sector, 50);
    assert.equal(clerk.w.name, 'Errand Clerk');
    assert.equal(npcMarkerResolver(done)(clerk.w)?.glyph, "?");
    assert.equal(npcMarkerResolver({ ...done, totalAiKills: 3 })(clerk.w), null);
    assert.ok(!worldContacts(hero, context).some(c => c.w.id === clerk.w.id));
    const natural = Array.from({ length: 65 }, (_, i) => rollWanderers(i + 1, context.bucket)).flat().find(w => w.verb === "quest")!;
    assert.ok(natural);
    const here = localContacts([], 50, [], [], [natural]);
    assert.equal(here[0].w.id, natural.id);
    assert.deepEqual(capSectorWanderers([contactBodies(here), [natural]]), [natural]);
});

test("every epic, rift and road story has a destination, even for a well-traveled player", () => {
    assert.deepEqual(Object.keys(epicPosts).sort(), Object.keys(QUEST_BOOK).sort());
    assert.deepEqual(Object.keys(riftPosts).sort(), hollowRifts.map(r => r.id).sort());
    assert.deepEqual(storyRoadEvents.map(e => roadPost(e.slug, hero.village)), [14,36,44,53,31,45,38,39,59,40,51,44,36,46,9]);
    for (const q of Object.values(QUEST_BOOK)) {
        const held = { id: q.id, stage: 0, baseline: 0, target: q.stages[0].count };
        const contacts = worldContacts({ ...hero, activeQuestbook: held }, context);
        const matching = contacts.filter(c => c.w.id === epicActorId(q.id));
        assert.equal(matching.length, 1);
        assert.equal(matching[0].sector, epicPosts[q.id].sector);
        assert.equal(matching[0].w.name, q.giver);
    }
});
test("one Tomoe at the grove handles lessons and a ready gauntlet, with no lesson hints in the Academy", () => {
    const active = { ...hero, totalPetWins: 4, activeQuestbook: { id: "qb-gauntlet", stage: 1, baseline: 3, target: 1 } };
    const matches = worldContacts(active, context).filter(c => c.w.name === "Tamer Tomoe");
    assert.equal(matches.length, 1);
    assert.equal(matches[0].sector, 11);
    assert.equal(matches[0].w.avatarImage, context.tomoePortrait);
    const marker = npcMarkerResolver(active);
    assert.equal(marker(matches[0].w)?.glyph, "?");
    assert.equal(marker({ ...matches[0].w, id: "errand", archetype: "sage" }), null);
    for (const c of [{ ...hero, pets: [] }, { ...hero, onboardingStep: "start" } as unknown as Character]) {
        assert.ok(!worldContacts(c, context).some(p => p.w.name === "Tamer Tomoe"));
    }
    const sealed = worldContacts({ ...hero, starterCardsClaimed: false }, context);
    assert.ok(!sealed.some(c => c.w.name === "Saji Two-Coins"));
    assert.equal(sealed.find(c => c.w.name === "Scribe Ihara")?.sector, 50);
});
test("two challenges with the same wild model keep both opponents without painting twins", () => {
    const source = rollWanderers(45, 80084).filter(w => w.verb === "petDuel");
    assert.equal(source.length, 2);
    const pack = source.map(w => ({ ...w, roadBeastArt: { speciesId: "ibis", atlas: null, pose: "ibis.webp" } }));
    const visible = capSectorWanderers([pack]);
    assert.deepEqual(visible, [pack[0]]);
    assert.deepEqual(nearbyChallenges(45, pack, visible).map(c => c.w), [pack[1]]);
    assert.deepEqual(capSectorWanderers([pack.slice(1)]), [pack[1]]);
});

test("an errand and an epic can be ready independently at their own posts", () => {
    const both = { ...hero, totalPetWins: 4, totalAiKills: 2,
        activeQuestbook: { id: "qb-gauntlet", stage: 1, baseline: 3, target: 1 },
        activeWandererQuest: { id: "wq-cull", baseline: 1, target: 3 } };
    const posts = worldContacts(both, context);
    const clerk = posts.find(c => c.w.id === ROAD_CLERK.id)!.w;
    const mentor = posts.find(c => c.w.id === epicActorId("qb-gauntlet"))!.w;
    assert.equal(npcMarkerResolver(both)(clerk), null);
    assert.equal(npcMarkerResolver(both)(mentor)?.glyph, "?");
    const done = npcMarkerResolver({ ...both, totalPetWins: 3, totalAiKills: 4 });
    assert.equal(done(clerk)?.glyph, "?");
    assert.notEqual(done(mentor)?.glyph, "?");
});

test("Sage and Kite each have one body, all eligible topics and a single post", () => {
    for (const appointment of [undefined, 13]) {
        const contacts = worldContacts(hero, { ...context, appointment, roadEvents: storyRoadEvents.filter(e => e.slug === "four-seals-one-gate") });
        const sage = contacts.filter(c => c.w.name === "Wandering Sage");
        assert.equal(sage.length, 2);
        assert.ok(sage.every(c => c.sector === (appointment ?? 7)));
        assert.equal(contactBodies(sage).length, 1);
        assert.match(sage[0].topic, /Shuttered Boat/);
        const declined = worldContacts({ ...hero, wandererCooldowns: { [sage[1].w.id]: context.now + 1 } }, { ...context, appointment, roadEvents: storyRoadEvents.filter(e => e.slug === "four-seals-one-gate") });
        assert.deepEqual(declined.filter(c => c.w.name === "Wandering Sage"), [sage[0]]);
    }
    const contacts = worldContacts(hero, { ...context, appointment: 9, roadEvents: storyRoadEvents.filter(e => e.slug === "unsworn-ledger") });
    const harrow = contacts.filter(c => c.w.name === "Kite Harrow");
    assert.ok(harrow.length >= 2 && harrow.every(c => c.sector === 9));
    const here = localContacts(contacts, 9, [], []);
    const danger = contactBodies(here).map(w => ({ ...w, id: "danger-" + w.id }));
    assert.ok(capSectorWanderers([danger, contactBodies(here)], 1).length <= 2);
    assert.deepEqual(here.filter(c => c.w.name === "Kite Harrow"), harrow);
});
