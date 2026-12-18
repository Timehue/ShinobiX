// Guards for the intro-cinematic script data: every real village must have
// dedicated lore lines (a new village silently falling to the generic fallback
// is a content bug, not a crash), placeholders must resolve, and the cinematic
// must always end on the farewell beat the white-out keys off.
import test from "node:test";
import assert from "node:assert/strict";
import { villages } from "../../data/sectors";
import {
    COMPANION_VILLAGE_FLAVOR,
    FOX_ENTRANCE_INDEX,
    FOX_NAME,
    shortVillageName,
    PRE_GIFT_LINES,
    VILLAGE_LORE_LINES,
    buildCompanionIntroLines,
    buildPostGiftLines,
    buildVowResponseLines,
    resolveCinematicLine,
} from "./introCinematicScript";
import { ACADEMY_VOWS } from "../../lib/academy-narrative";

test("every village has a dedicated fox lore line", () => {
    for (const village of villages) {
        const line = VILLAGE_LORE_LINES[village];
        assert.ok(line, `missing VILLAGE_LORE_LINES entry for "${village}"`);
        assert.ok(line.trim().length > 0);
    }
});

// A first-time streamer skipped this scene saying they were "not in the mood
// to read". The cut to 200 words then lost the why (owner, 2026-12-07: "its
// confusing why"), so it holds the story at about 300 words, played as short
// captions over painted shots. Keep every line short.
test("the intro tells its story in short captions", () => {
    for (const vow of ACADEMY_VOWS) {
        const all = [...PRE_GIFT_LINES, ...buildVowResponseLines(vow.id), ...buildPostGiftLines(villages[0], vow.id)];
        const words = all.map((line) => line.text).join(" ").split(/\s+/).length;
        assert.ok(words <= 310, `intro is ${words} words for ${vow.id}`);
        for (const line of all) assert.ok(line.text.split(/\s+/).length <= 30, `line too long: ${line.text}`);
    }
});

// Owner, 2026-12-18: the opening line is "You awoke on a strange road." It no
// longer names the village; the village is named when the veil opens on it.
test("the opening is about the player: a strange road first, then their bloodline", () => {
    assert.ok(PRE_GIFT_LINES[0].villageScene, "the first shot is the road");
    assert.equal(PRE_GIFT_LINES[0].text, "You awoke on a strange road.");
    assert.ok(PRE_GIFT_LINES.some((line) => line.bloodlineFlare && line.text.includes("{bloodline}")));
    assert.equal(PRE_GIFT_LINES[FOX_ENTRANCE_INDEX].speaker, "fox");
    assert.equal(PRE_GIFT_LINES[FOX_ENTRANCE_INDEX].label, "???", "the fox is unnamed until it introduces itself");
    assert.equal(
        resolveCinematicLine("Home to {village}, {name}.", "Testkage", "", { village: "Ashen Leaf Village" }),
        "Home to Ashen Leaf, Testkage.",
    );
    assert.equal(shortVillageName("Frostfang Village"), "Frostfang");
});

test("no lore entry points at a village that no longer exists", () => {
    for (const key of Object.keys(VILLAGE_LORE_LINES)) {
        assert.ok(villages.includes(key), `VILLAGE_LORE_LINES has stale village "${key}"`);
    }
});

test("pre-gift script is non-empty and hands off to the companion choice", () => {
    assert.ok(PRE_GIFT_LINES.length >= 5);
    for (const line of PRE_GIFT_LINES) assert.ok(line.text.trim().length > 0);
    // The fox introduces itself by name somewhere before the gift.
    assert.ok(PRE_GIFT_LINES.some((l) => l.text.includes(FOX_NAME)));
    // The warning beat shows the Hollow Gate vision at least once.
    assert.ok(PRE_GIFT_LINES.some((l) => l.vision));
});

test("intro limits Shiranui to the machine and rescue he directly witnessed", () => {
    const copy = [...PRE_GIFT_LINES, ...buildPostGiftLines(villages[0])].map((line) => line.text).join(" ");
    assert.match(copy, /a machine called the Hollow Gate\. The Sunken Court built it long ago/i);
    // What it does, as he has seen it: it reads people and quietly takes one
    // of three things, the same three the player then chooses between.
    assert.match(copy, /It reads the people who pass over it/i);
    assert.match(copy, /I have watched what it takes\. One man forgot his own name\. One woman gave up her dream\. One father walked past his children/i);
    // Why the player matters, and why he asks the question.
    assert.match(copy, /its record went blank.*could not name you\. I used that delay to pull you free/i);
    assert.match(copy, /It will try again, and it takes quietly\. Your memories, your dream, or your people\. Tell me which one you will not let it have/i);
    assert.doesNotMatch(copy, /Four intakes beneath the villages|takes a human choice and turns it into something useful/i);
    assert.doesNotMatch(copy, /before your kind first drew breath|it hungers|held the seal/i);
    assert.doesNotMatch(copy, /\bchosen\b|\bdestiny\b/i);
});

test("post-gift script ends on a personal fading farewell", () => {
    for (const village of [...villages, "Unknown Test Village"]) {
        const lines = buildPostGiftLines(village);
        assert.ok(lines.length >= 3, `post-gift script too short for "${village}"`);
        const last = lines[lines.length - 1];
        assert.ok(last.fading, "final line must dim the fox");
        assert.match(last.text, /wish I could walk the rest of this road with you/i);
        assert.match(last.text, /do not let the Gate take from you/i);
    }
});

test("every identity vow receives an immediate and later callback", () => {
    for (const vow of ACADEMY_VOWS) {
        const response = buildVowResponseLines(vow.id).map((line) => line.text).join(" ");
        const farewell = buildPostGiftLines(villages[0], vow.id).map((line) => line.text).join(" ");
        const companion = buildCompanionIntroLines(villages[0], "Cinder Cub", vow.id).map((line) => line.text).join(" ");
        assert.match(response, new RegExp(vow.shiranuiResponse.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
        assert.ok(farewell.includes(vow.quote), `farewell does not recall ${vow.id}`);
        assert.ok(companion.includes(vow.companionCallback), `companion does not recall ${vow.id}`);
    }
});

test("every village has companion-intro flavor and points at gear and the first fight", () => {
    for (const village of villages) {
        assert.ok(COMPANION_VILLAGE_FLAVOR[village], `missing COMPANION_VILLAGE_FLAVOR for "${village}"`);
        const lines = buildCompanionIntroLines(village, "Cinder Cub");
        assert.ok(lines.length >= 2);
        for (const line of lines) {
            assert.ok(line.text.trim().length > 0);
            assert.equal(line.label, "Cinder Cub");
        }
        assert.match(lines[lines.length - 1].text, /Grab your gear/i);
        assert.match(lines[lines.length - 1].text, /first fight is waiting/i);
    }
    // Unknown villages fall back gracefully instead of crashing the beat.
    assert.ok(buildCompanionIntroLines("Nowhere Village", "Pup").length >= 2);
});

test("placeholders resolve with no braces left behind", () => {
    const all = [...PRE_GIFT_LINES, ...buildVowResponseLines("seeker"), ...buildPostGiftLines(villages[0], "seeker"), ...buildCompanionIntroLines(villages[0], "Cinder Cub", "seeker")];
    for (const line of all) {
        const resolved = resolveCinematicLine(line.text, "Testkage", "Cinder Cub", { village: villages[0], bloodline: "Shadow Lotus" });
        assert.ok(!resolved.includes("{"), `unresolved placeholder in: ${resolved}`);
        assert.ok(!resolved.includes("}"), `unresolved placeholder in: ${resolved}`);
    }
    assert.equal(resolveCinematicLine("{name} and {pet} and {name}", "A", "B"), "A and B and A");
});

test("player-facing intro dialogue uses clean punctuation and reveals the chosen world", () => {
    const allLines = [
        ...PRE_GIFT_LINES,
        ...buildPostGiftLines(villages[0]),
        ...buildCompanionIntroLines(villages[0], "Cinder Cub"),
    ];
    for (const line of allLines) {
        assert.ok(!line.text.includes("—"), `em dash remains in player-facing line: ${line.text}`);
    }
    const postGift = buildPostGiftLines(villages[0]);
    assert.ok(postGift.some((line) => line.worldReveal), "post-gift sequence must reveal the player's village");
    assert.ok(postGift.at(-1)?.worldReveal, "the world reveal must remain visible through the farewell");
    const spokenCopy = allLines.map((line) => line.text).join(" ");
    assert.doesNotMatch(spokenCopy, /save this land|stronger than any blade|grow stronger together/i);
});
