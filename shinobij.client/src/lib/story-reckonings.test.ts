import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Character } from "../types/character.js";
import type { Biome } from "../types/core.js";
import { storyReckoningById, storyReckonings } from "../data/story-reckonings.js";
import { storyReckoningEligible, visibleStoryReckonings, storyReckoningIntroEvent, storyReckoningPayoffEvent, storyReckoningForEventId, storySceneTraits, synthStoryReckoningWanderer } from "./story-reckonings.js";
import { defaultVnPortrait } from "./vn.js";
import { storyFieldScenes } from "../data/story-field-scenes.js";
import { STORY_FIELD_CONTENT_SCHEMA_VERSION, STORY_TOOK_THE_SEAT } from "./story-field-content-contract.js";
import { seedStoryFieldContentForTests } from "./story-field-content-loader.js";

seedStoryFieldContentForTests({ schemaVersion: STORY_FIELD_CONTENT_SCHEMA_VERSION, scenes: storyFieldScenes, reckonings: storyReckonings });

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public");

test("story reckonings expose only the highest-priority actionable NPC at eligible outskirts", () => {
    const character = {
        level: 58,
        storyVillage: "Stormveil Village",
        storyProgress: 5,
        storyTraits: [],
    } as Character;
    const visible = visibleStoryReckonings(character, 1);
    assert.deepEqual(visible.map((w) => w.name), ["Elder Vanta"]);
    assert.equal(visible.find((w) => w.name === "Elder Vanta")?.avatarImage, "/portraits/elder-vanta.webp");
});

test("story reckoning character portraits exist for every authored character", () => {
    const vanta = storyReckoningById("story-reckoning-vanta-ninth");
    const mira = storyReckoningById("story-reckoning-mira-marker");
    assert.ok(vanta);
    assert.ok(mira);
    const portraits = [
        "/portraits/elder-vanta.webp",
        "/portraits/mira-volt.webp",
        vanta.task.boss?.portrait,
    ].filter(Boolean);
    for (const portrait of portraits) {
        assert.equal(existsSync(path.join(PUBLIC_DIR, portrait!.replace(/^\//, ""))), true, `${portrait} should exist`);
    }
});

test("story reckoning eligibility retires completed arcs", () => {
    const quest = storyReckoningById("story-reckoning-mira-marker");
    assert.ok(quest);
    assert.equal(storyReckoningEligible({ level: 25, storyVillage: "Stormveil Village", storyProgress: 3, storyTraits: [] } as Character, quest), true);
    assert.equal(storyReckoningEligible({ level: 25, storyVillage: "Stormveil Village", storyProgress: 3, storyTraits: [quest.completionTrait] } as Character, quest), false);
    assert.equal(storyReckoningEligible({ level: 25, storyVillage: "Stormveil Village", storyProgress: 3, storyTraits: [], redeemedStoryReckonings: [{ questId: quest.id }] } as Character, quest), false);
    const receiptOnly = { level: 25, storyVillage: "Stormveil Village", storyProgress: 3, storyTraits: [], redeemedStoryReckonings: [{ questId: quest.id }] } as Character;
    assert.ok(!visibleStoryReckonings(receiptOnly, 1).some((wanderer) => wanderer.id === quest.id), "completed aftermath reviews stay in the journal instead of occupying the sector floor");
});

test("story reckoning VN accept uses the sentinel and return ids map back to the arc", () => {
    const quest = storyReckoningById("story-reckoning-vanta-ninth");
    assert.ok(quest);
    const event = storyReckoningIntroEvent(quest, "coast" as Biome);
    const choices = event.vnPages?.at(-1)?.choices ?? [];
    assert.ok(choices.some((choice) => choice.trait === "__story-reckoning-accept"));
    assert.equal(storyReckoningForEventId("story-reckoning-vanta-ninth-return")?.id, quest.id);
});

test("every reckoning giver and hunt-target portrait file exists", () => {
    for (const quest of storyReckonings) {
        const giver = defaultVnPortrait(quest.npcName);
        assert.ok(giver, `${quest.npcName} should resolve a portrait`);
        assert.equal(existsSync(path.join(PUBLIC_DIR, giver.replace(/^\//, ""))), true, `${quest.npcName} portrait ${giver} should exist`);
        const boss = quest.task.boss?.portrait;
        if (boss) assert.equal(existsSync(path.join(PUBLIC_DIR, boss.replace(/^\//, ""))), true, `${boss} should exist`);
    }
});

test("every story reckoning giver binds their world portrait to a fitted sector model", () => {
    const pins = new URL("../data/sector-models/", import.meta.url);
    const fittedPortraits = new Set(readdirSync(pins).filter(file => file.endsWith(".json"))
        .map(file => JSON.parse(readFileSync(new URL(file, pins), "utf8")).portrait));
    for (const quest of storyReckonings) {
        const { avatarImage } = synthStoryReckoningWanderer(quest, 26);
        assert.ok(avatarImage);
        assert.ok(fittedPortraits.has(`public${avatarImage}`), `${quest.npcName} needs a fitted model for ${avatarImage}`);
    }
});

test("each village exposes its own reckoning NPCs at its outskirts", () => {
    // outskirts sectors (2026-07 numbering): Stormveil 1, Ashen Leaf 9,
    // Frostfang 26, Moonshadow 17 — each village's block starts at its gate.
    const cases: Array<[string, number, number, string[]]> = [
        ["Ashen Leaf Village", 9, 58, ["Elder Mori"]],
        ["Frostfang Village", 26, 58, ["Captain Yura"]],
        ["Moonshadow Village", 17, 58, ["Shade Master Iro"]],
    ];
    for (const [village, sector, level, expected] of cases) {
        const character = { level, storyVillage: village, storyProgress: 5, storyTraits: [] } as Character;
        const visible = visibleStoryReckonings(character, sector).map((w) => w.name).sort();
        assert.deepEqual(visible, expected, `${village} should show ${expected.join(", ")}`);
    }
});

test("cross-village Kite Harrow stands at the player’s gate once own arc is done, and is gated below it", () => {
    const harrow = storyReckoningById("story-reckoning-harrow-unbought");
    assert.ok(harrow?.crossVillage);
    // A transferred player gets the meeting at the new gate.
    const ready = { level: 65, storyVillage: "Frostfang Village", storyProgress: 9, storyTraits: [] } as Character;
    assert.ok(visibleStoryReckonings(ready, 26).some((w) => w.name === "Kite Harrow"), "Harrow should appear cross-village when eligible");
    const transferred = { ...ready, village: "Stormveil Village" };
    assert.deepEqual([1, 9, 17, 26].filter(s => visibleStoryReckonings(transferred, s).some(w => w.name === "Kite Harrow")), [1]);
    // Gated: one progress short.
    const notYet = { level: 65, storyVillage: "Frostfang Village", storyProgress: 8, storyTraits: [] } as Character;
    assert.ok(!visibleStoryReckonings(notYet, 26).some((w) => w.name === "Kite Harrow"), "Harrow should be hidden below the progress gate");
});

test("conditional reckoning callbacks keep each source choice on the player", () => {
    const cases = [
        ["story-reckoning-mori-working-copy", "al58-refused-the-cut", /I refused your lesson/],
        ["story-reckoning-sova-true-roll", "ff42-held-the-doubt", /I told Essen what that plate did/],
        ["story-reckoning-yura-exemption", "ff58-took-the-exemption", /I took the exemption/],
        ["story-reckoning-iro-sealed-shelf", "ms58-took-the-shelf", /I accepted access to those files/],
    ] as const;
    for (const [id, trait, expected] of cases) {
        const quest = storyReckoningById(id);
        assert.ok(quest, id);
        const choice = quest.payoff.flatMap(page => page.choices ?? []).find(candidate => candidate.requireTrait === trait);
        assert.ok(choice, trait);
        assert.match(choice.text, expected, trait);
    }
});

test("companions who refused the seat ending do not play their friendly scene afterward", () => {
    const slugs: Record<string, string> = { "Stormveil Village": "stormveil-village", "Ashen Leaf Village": "ashen-leaf-village", "Frostfang Village": "frostfang-village", "Moonshadow Village": "moonshadow-village" };
    const finished = (village: string, lane: string, storyProgress = 9) => ({ level: 100, storyVillage: village, storyProgress, storyTraits: [], storyChoices: [{ eventId: `story-${slugs[village]}-100-8`, trait: lane, battle: true }] }) as unknown as Character;
    for (const id of ["mira-marker", "toma-cinders", "yura-exemption", "nyx-ledger", "harrow-unbought"]) {
        const quest = storyReckoningById(`story-reckoning-${id}`)!;
        const seat = quest.village === "Moonshadow Village" ? "loyal" : "ambitious";
        const taken = finished(quest.village, seat);
        assert.ok(storySceneTraits(taken).includes(STORY_TOOK_THE_SEAT), id);
        for (const other of [finished(quest.village, "honorable"), finished(quest.village, seat, 8)]) assert.ok(!storySceneTraits(other).includes(STORY_TOOK_THE_SEAT), id);
        const usual = storyReckoningIntroEvent(quest, "central", finished(quest.village, "honorable"));
        const cold = storyReckoningIntroEvent(quest, "central", taken);
        assert.deepEqual(cold.vnPages!.map((page) => page.title), usual.vnPages!.map((page) => page.title), id);
        assert.notDeepEqual(cold.dialogue, usual.dialogue, id);
        assert.deepEqual(usual.dialogue, storyReckoningIntroEvent(quest, "central").dialogue, id);
        assert.equal(synthStoryReckoningWanderer(quest, 1, taken).greeting, cold.dialogue![0], id);
        for (const event of [cold, storyReckoningPayoffEvent(quest, "central", taken)]) {
            const titles = event.vnPages!.map((page) => page.title);
            assert.equal(new Set(titles).size, titles.length, `${id} shows a page twice`);
            assert.ok(event.vnPages!.at(-1)!.choices!.some((choice) => !choice.requireTrait), `${id} can always be finished`);
        }
    }
});

test("reckoning speakers do not introduce themselves with third-person staging", () => {
    for (const quest of storyReckonings) {
        for (const page of [...quest.intro, ...quest.payoff]) {
            const surname = page.speaker.split(/\s+/).at(-1)!;
            assert.ok(!page.dialogue[0]?.startsWith(`${surname} `), `${quest.id}/${page.title} stages ${surname} under their own portrait`);
        }
    }
});
