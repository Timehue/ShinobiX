// Guards for the intro film (introShots.ts): each starter look has its own
// video and stills, the narrator's lines have a place in it, the deity's first
// words stay on the shrine stage, and captions hold long enough to read.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { FOX_ENTRANCE_INDEX, PRE_GIFT_LINES } from "./introCinematicScript";
import {
    INTRO_FILMS, INTRO_SHOT_FILES, captionHoldMs, introFilmFor, introFilmShotFor, introShotPreload, introStageArt,
    type IntroFilmId,
} from "./introShots";

const publicDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../public");
const FILM_SECONDS = 44;
const filmIds = Object.keys(INTRO_FILMS) as IntroFilmId[];

test("every film, still and overlay ships its file", () => {
    assert.equal(INTRO_SHOT_FILES.length, 2 * (1 + 2 + 2 + 3 + 7) + 3, "two films, each with its stage loops, one-shot clips, stage views and shots, plus the foxfire and the spirit (still and loop)");
    for (const src of INTRO_SHOT_FILES) {
        assert.ok(existsSync(resolve(publicDir, `.${src}`)), `missing public file for ${src}`);
    }
});

// Owner, 2026-12-17: one video "if you choose starter 1 and another if you
// choose starter 2".
test("each starter look opens on its own film", () => {
    assert.equal(introFilmFor("starter-one", undefined).id, "starter-one");
    assert.equal(introFilmFor("starter-two", undefined).id, "starter-two");
    assert.equal(introFilmFor(undefined, "/starter-avatar-two.webp?v=3").id, "starter-two", "a new save is read from its portrait");
    assert.equal(introFilmFor(undefined, "data:image/png;base64,AAAA").id, "starter-one", "a player's own portrait still gets a film");
    assert.notEqual(INTRO_FILMS["starter-one"].src, INTRO_FILMS["starter-two"].src);
    for (const id of filmIds) {
        assert.equal(INTRO_FILMS[id].id, id);
        assert.ok(introShotPreload(id).every((src) => src.includes(`/${id}/`) || src.startsWith("/intro-shots/") || src === "/intro-film/spirit.webp"), "only this player's stills and the shared art are warmed");
        assert.notEqual(introStageArt("close", id), introStageArt("farewell", id));
    }
});

test("the script plays the approved shot order", () => {
    assert.deepEqual(PRE_GIFT_LINES.map((line) => line.shot ?? (line.villageScene ? "village" : "stage")),
        ["village", "pull", "waking", "stage", "stage", "gate", "taken", "blank", "hold"]);
});

test("the narrator's lines are the film's subtitles, in order and inside it", () => {
    for (const id of filmIds) {
        const { captions } = INTRO_FILMS[id];
        assert.equal(captions.length, FOX_ENTRANCE_INDEX, "one subtitle per line before the fox speaks");
        let last = 0;
        captions.forEach(([from, to], i) => {
            assert.equal(PRE_GIFT_LINES[i].speaker, "narrator");
            assert.ok(from >= last && to > from && to <= FILM_SECONDS, `${id} caption ${i} is out of order`);
            const words = PRE_GIFT_LINES[i].text.split(/\s+/).length;
            assert.ok((to - from) * 1000 >= words * 250, `${id} caption ${i} flashes past`);
            last = to;
        });
    }
});

test("every shot Shiranui talks over replays a moment of the film, or has a still", () => {
    for (const id of filmIds) {
        for (const line of PRE_GIFT_LINES.slice(FOX_ENTRANCE_INDEX)) {
            if (!line.shot) continue;
            const clip = (INTRO_FILMS[id].clips as Record<string, readonly [number, number] | undefined>)[line.shot];
            assert.ok(clip, `${id} has no clip for ${line.shot}`);
            assert.ok(clip[0] >= 0 && clip[1] > clip[0] + 0.9 && clip[1] <= FILM_SECONDS, `${id} ${line.shot} clip is out of range`);
            assert.ok(introFilmShotFor(line.shot, id).alt.length > 10);
        }
    }
});

test("Shiranui's first words play on the shrine stage, with him seen whole", () => {
    assert.equal(PRE_GIFT_LINES[FOX_ENTRANCE_INDEX].shot, undefined);
    assert.ok(PRE_GIFT_LINES[FOX_ENTRANCE_INDEX].bloodlineFlare);
    assert.equal(PRE_GIFT_LINES[FOX_ENTRANCE_INDEX].closeUp, undefined, "no close-up of his face on the stage");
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
