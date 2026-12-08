// Guards for the intro's film shots (docs/intro-cutscene-plan.md): every shot
// the script names has its painted file, the deity's entrance stays on the
// shrine stage, and auto-advancing captions hold long enough to read.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { FOX_ENTRANCE_INDEX, PRE_GIFT_LINES } from "./introCinematicScript";
import { villages } from "../../data/sectors";
import { INTRO_FILM_SHOTS, INTRO_SHOT_FILES, INTRO_TAKEN_SHOT_BY_VILLAGE, introFilmShotFor, introShotPreload, captionHoldMs } from "./introShots";

const publicDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../public");

test("every film shot and overlay ships its painted file", () => {
    for (const src of INTRO_SHOT_FILES) {
        assert.ok(existsSync(resolve(publicDir, `.${src}`)), `missing public file for ${src}`);
    }
});

test("the script plays the approved shot order", () => {
    assert.deepEqual(PRE_GIFT_LINES.map((line) => line.shot ?? (line.villageScene ? "village" : "stage")),
        ["village", "pull", "waking", "stage", "stage", "gate", "taken", "blank", "hold"]);
    for (const line of PRE_GIFT_LINES) {
        if (line.shot) assert.ok(INTRO_FILM_SHOTS[line.shot], `unknown shot ${line.shot}`);
    }
});

// Owner, 2026-12-07: "make sure theres one for each village".
test("every village sees the Gate take from travellers on its own road", () => {
    const seen = new Set<string>();
    for (const village of villages) {
        const src = INTRO_TAKEN_SHOT_BY_VILLAGE[village];
        assert.ok(src, `no taken shot for "${village}"`);
        assert.equal(introFilmShotFor("taken", village).src, src);
        assert.ok(introShotPreload(village).includes(src), "the player's own shot is warmed before it plays");
        for (const other of villages) {
            if (other !== village) assert.ok(!introShotPreload(village).includes(INTRO_TAKEN_SHOT_BY_VILLAGE[other]), "only the player's village is preloaded");
        }
        seen.add(src);
    }
    assert.equal(seen.size, villages.length, "no two villages share a shot");
    assert.equal(introFilmShotFor("gate", villages[0]).src, INTRO_FILM_SHOTS.gate.src, "the other shots are shared");
    assert.ok(introFilmShotFor("taken", "Nowhere Village").src, "an unknown village still gets a shot");
});

test("Shiranui's first words play on the shrine stage, not over a film shot", () => {
    assert.equal(PRE_GIFT_LINES[FOX_ENTRANCE_INDEX].shot, undefined);
    assert.ok(PRE_GIFT_LINES[FOX_ENTRANCE_INDEX].bloodlineFlare);
});

test("captions hold long enough to read and never stall the scene", () => {
    assert.equal(captionHoldMs(""), 2_800);
    assert.equal(captionHoldMs("Sit up slowly."), 2_800, "short lines still get the minimum hold");
    // 7 words: 1.4 s look beat + 7 / 180 min.
    assert.equal(captionHoldMs("Then something pulled you off the road."), 3_733);
    const longest = Math.max(...PRE_GIFT_LINES.map((line) => captionHoldMs(line.text)));
    assert.ok(longest <= 9_000);
    // The longest line (27 words) is 9 s plus the look beat; the cap holds it to 9 s.
    assert.ok(captionHoldMs(PRE_GIFT_LINES[7].text) >= 8_000);
    for (const line of PRE_GIFT_LINES) {
        const words = line.text.split(/\s+/).length;
        assert.ok(captionHoldMs(line.text) >= words * 250, `"${line.text}" flashes past`);
    }
});
