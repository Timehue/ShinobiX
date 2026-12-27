/*
 * Asset-side guards for compressed audio delivery. The picker's LOGIC is tested
 * behaviourally in audio-delivery.test.ts; what is left to protect here is that
 * the files it points at actually exist, and that game-audio.ts keeps its
 * fallback to the shipped master. Both fail silently in production — a missing
 * sibling is a 404 the player experiences as no sound, or as a 12x download.
 */
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = path.dirname(fileURLToPath(import.meta.url));
const engineSource = readFileSync(path.join(here, "game-audio.ts"), "utf8");
const publicDir = path.resolve(here, "..", "..", "public");
const productionDir = path.join(publicDir, "sfx", "production");
const musicDir = path.join(publicDir, "music");
const requiredOggMusicTracks = [
    "vn/ashen-future-in-fire.ogg",
    "vn/frostfang-warmth-we-keep.ogg",
    "vn/hollow-gate-four-debts.ogg",
    "vn/moonshadow-name-under-glass.ogg",
    "vn/stormveil-reasons-in-rain.ogg",
];

test("the WAV master remains the last resort, so a missing sibling is never silence", () => {
    assert.match(
        engineSource,
        /if \(!buffer && delivery !== path\)/,
        "loadBuffer must retry the master when the compressed sibling fails to fetch or decode",
    );
});

test("every sfx cue the engine names has both delivery siblings on disk", () => {
    const referenced = [...engineSource.matchAll(/"\/sfx\/production\/([^"]+)\.wav"/g)].map((m) => m[1]);
    assert.ok(referenced.length >= 25, `expected the full cue manifest, found ${referenced.length}`);

    const missing: string[] = [];
    const notSmaller: string[] = [];
    for (const cue of referenced) {
        const master = path.join(productionDir, `${cue}.wav`);
        for (const ext of [".ogg", ".m4a"]) {
            const sibling = path.join(productionDir, `${cue}${ext}`);
            if (!existsSync(sibling)) { missing.push(`${cue}${ext}`); continue; }
            if (statSync(sibling).size >= statSync(master).size) notSmaller.push(`${cue}${ext}`);
        }
    }
    assert.deepEqual(missing, [], "run `node scripts/encode-audio.mjs` to regenerate delivery audio");
    assert.deepEqual(notSmaller, [], "a delivery file larger than its master defeats the point");
});

test("every .ogg music track has an .m4a sibling, or it is silent on iOS", () => {
    const oggs: string[] = [];
    const walk = (dir: string) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(p);
            else if (entry.name.endsWith(".ogg")) oggs.push(p);
        }
    };
    walk(musicDir);
    assert.deepEqual(
        oggs.map((ogg) => path.relative(musicDir, ogg).replaceAll("\\", "/")).sort(),
        requiredOggMusicTracks,
        "the published Ogg music manifest changed; update the iOS delivery contract deliberately",
    );

    const missing = oggs
        .map((o) => o.replace(/\.ogg$/, ".m4a"))
        .filter((m) => !existsSync(m))
        .map((m) => path.relative(publicDir, m));
    assert.deepEqual(
        missing,
        [],
        "WebKit decodes no Ogg container, so an .ogg without an .m4a sibling plays nothing "
        + "on Safari/iOS. Run `node scripts/encode-audio.mjs`.",
    );
});

test("story AAC tracks retain their openings and a continuous sample clock", () => {
    // Read boxes by size so a four-letter sequence inside the audio payload
    // can never pass as timing metadata.
    const box = (data: Buffer, name: string): Buffer => {
        for (let i = 0; i + 8 <= data.length;) {
            const size = data.readUInt32BE(i);
            assert.ok(size >= 8 && i + size <= data.length, "invalid music container");
            if (data.toString("ascii", i + 4, i + 8) === name) return data.subarray(i + 8, i + size);
            i += size;
        }
        throw new Error(`Missing audio box ${name}`);
    };

    for (const source of requiredOggMusicTracks) {
        const file = readFileSync(path.join(musicDir, source.replace(/\.ogg$/, ".m4a")));
        const track = box(box(file, "moov"), "trak");
        const edits = box(box(track, "edts"), "elst");
        assert.equal(edits[0], 0);
        assert.equal(edits.readUInt32BE(4), 1);
        assert.equal(edits.readInt32BE(12), 1024, `${source} must trim only the AAC priming frame`);

        const table = box(box(box(track, "mdia"), "minf"), "stbl");
        const timing = box(table, "stts");
        const runs = timing.readUInt32BE(4);
        let frames = 0;
        for (let i = 0; i < runs; i++) {
            const count = timing.readUInt32BE(8 + 8 * i);
            const samples = timing.readUInt32BE(12 + 8 * i);
            const lastFrame = i === runs - 1 && count === 1;
            assert.ok(samples === 1024 || (lastFrame && samples > 0 && samples < 1024), source);
            frames += count;
        }
        assert.ok(frames > 1);
        assert.equal(frames, box(table, "stsz").readUInt32BE(8), source);
    }
});

test("both music players route through the delivery picker", () => {
    for (const file of ["pet-music.ts", "vn-cinematic-score.ts"]) {
        const source = readFileSync(path.join(here, file), "utf8");
        const assignments = [...source.matchAll(/\.src = ([^;]+);/g)].map((m) => m[1].trim());
        assert.ok(assignments.length > 0, `${file} should assign an audio src`);
        for (const value of assignments) {
            assert.match(
                value,
                /musicDeliverySrc\(/,
                `${file} assigns \`${value}\` directly; route it through musicDeliverySrc so `
                + "Safari/iOS gets the .m4a sibling instead of an Ogg it cannot decode",
            );
        }
    }
});
