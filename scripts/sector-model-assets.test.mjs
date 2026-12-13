import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import sharp from "sharp";
import { standingFigureRevision } from "./world-standing-revision.mjs";
import { worldStandingFigureUrl } from "../shared/world-standing-figure.ts";

const client = new URL("../shinobij.client/", import.meta.url);
const manifests = new URL("src/data/sector-models/", client);
const content = resolve(process.env.SECTOR_MODEL_TEST_CONTENT || fileURLToPath(new URL("../.ci-evidence/sector-models/", client)));
const hash = data => createHash("sha256").update(data).digest("hex");
const residents = JSON.parse(await readFile(new URL("../shared/cinderhold-world-models.json", client)));

test("bundled standing figures match the idle poses in the staged map revisions", { skip: !existsSync(content) }, async () => {
    const generator = fileURLToPath(new URL("./generate-world-standing-figures.mjs", import.meta.url));
    const withResidents = process.env.SECTOR_MODEL_CINDERHOLD_QA === "1" ||
        residents.some(({assetId}) => existsSync(resolve(content, "players", assetId)));
    await promisify(execFile)(process.execPath, ["--import", "tsx", generator, content, "--check", ...(withResidents ? ["--with-cinderhold"] : [])]);
});

test("each pinned actor has a small transparent standing figure for the map", async () => {
    const figures = new URL("public/world-figures/v1/", client);
    const pins = (await readdir(manifests)).filter(name => name.endsWith(".json"));
    const names = [...pins.map(pin => pin.replace(/\.json$/, ".webp")), ...residents.map(row => "cinderhold-" + row.id + ".webp")];
    const revision = await standingFigureRevision(fileURLToPath(figures));
    for (const name of names) {
        const kind = name.slice(0, -".webp".length);
        assert.equal(worldStandingFigureUrl(kind), "/world-figures/v1/" + name + "?v=" + revision);
        const bytes = await readFile(new URL(name, figures));
        const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
        assert.ok(bytes.length < 8192 && info.channels === 4 && info.height > 20, name);
        const alpha = data.filter((_, i) => i % 4 === 3);
        assert.ok(alpha.includes(0) && alpha.includes(255), name);
    }
});

test("every resident stride has a grounded, opaque figure in all 128 samples", async () => {
    const directory = new URL("art/sector-model-strides/", client);
    const versions = JSON.parse(await readFile(new URL("src/data/cinderhold-standing-ids.json", client)));
    assert.deepEqual((await readdir(directory)).sort(), residents.map(({id}) => id + ".webp").sort());
    for (const {id} of residents) {
        const bytes = await readFile(new URL(id + ".webp", directory));
        assert.equal(versions[id], hash(bytes).slice(0, 20), id);
        const {data, info} = await sharp(bytes).raw().toBuffer({resolveWithObject:true});
        const cellHeight = info.height / 16;
        assert.ok(cellHeight === 104 || cellHeight === 128, id);
        assert.deepEqual([info.width, info.channels], [768,4], id);
        for (let row = 0; row < 16; row++) {
            const poses = new Set();
            for (let col = 0; col < 8; col++) {
                const cell = Buffer.alloc(96 * cellHeight);
                for (let y = 0; y < cellHeight; y++)
                    for (let x = 0; x < 96; x++)
                        cell[y * 96 + x] = data[((row * cellHeight + y) * info.width + col * 96 + x) * 4 + 3];
                assert.ok(cell.filter(a => a >= 192).length > 100 && cell.includes(0), id);
                poses.add(hash(cell));
            }
            assert.ok(poses.size >= 4, id + " stride row " + row);
        }
    }
});

async function verifyPackedNpc(model, slug, styles, width) {
    assert.equal(model.heightFraction, .068);
    assert.deepEqual(model.directions, ["s","se","e","ne","n","nw","w","sw"]);
    assert.deepEqual(Object.keys(styles).sort(), ["A","B","C"]);
    const starter = slug === "starter-one" || slug === "starter-two";
    if (starter) {
        // The painted starters bind one authored stride to all three style slots in each tier.
        assert.deepEqual(styles.B, styles.A, slug);
        assert.deepEqual(styles.C, styles.A, slug);
        assert.equal(new Set(styles.A).size, 8, slug + " has eight distinct facings");
    }
    const pages = new Set();
    for (const indexes of Object.values(styles)) {
        assert.equal(indexes.length, 8);
        for (const name of indexes) {
            assert.match(name,/^[a-f0-9]{64}\.gz$/);
            const data = await readFile(resolve(content,slug,name));
            assert.equal(hash(data)+".gz",name);
            const bank = JSON.parse(gunzipSync(data));
            // The five creature/spirit packages have an authored breathing or
            // hovering idle; humanoids retain the single planted idle pose.
            const roadCycles = model.mapWidth === 1620 && !starter;
            const beast = ["bell-wraith", "ember-fox", "hollow-hound", "raiju-storm-hound", "riftspawn"].includes(slug);
            const idleFrames = beast ? (roadCycles ? 24 : 48) : 1;
            // Ember Fox keeps its approved original cycles. The revised hounds
            // have a 48-frame run, and the two other revised creatures use 64.
            const originalFox = slug === "ember-fox";
            const hound = slug === "hollow-hound" || slug === "raiju-storm-hound";
            const walkFrames = roadCycles ? (originalFox ? 28 : 56) : 64;
            const runFrames = roadCycles ? (originalFox ? 16 : hound ? 48 : beast ? 64 : 32) : 36;
            const gaits = [["idle",idleFrames,0],["walk",walkFrames,31],["run",runFrames,120]];
            if (roadCycles) {
                const aliased = bank.clips["player-walk"].file === bank.clips.walk.file &&
                    bank.clips["player-walk"].firstCell === bank.clips.walk.firstCell;
                assert.equal(aliased, !originalFox, slug);
                if (aliased) {
                    assert.deepEqual(styles.B, styles.A);
                    assert.deepEqual(styles.C, styles.A);
                    for (const gait of ["walk", "run"]) {
                        const original = bank.clips[gait], player = bank.clips["player-" + gait];
                        assert.deepEqual(player, {
                            ...original, speed: player.speed,
                            period: original.period / (player.speed / original.speed),
                        });
                        gaits.push(["player-" + gait, original.count, gait === "walk" ? 186 : 450]);
                    }
                } else {
                    gaits.push(["player-walk",18,186],["player-run",14,450]);
                }
            }
            for (const [gait,frames,speed] of gaits) {
                assert.equal(bank.clips[gait].count,frames);
                assert.equal(bank.clips[gait].speed,speed*width/1080);
            }
            for (const clip of Object.values(bank.clips)) {
                const page=bank.pages[clip.file];
                assert.ok(page && (clip.firstCell ?? 0)+clip.count<=page.frames);
                assert.equal(clip.origins.length,clip.count);
                assert.match(page.file,/^[a-f0-9]{64}\.264$/);
                pages.add(page.file);
            }
        }
    }
    for (const name of pages)
        assert.equal(hash(await readFile(resolve(content,slug,name)))+".264",name);
}

test("the client pins each fitted model to the original portrait and published revision", async () => {
    const files = (await readdir(manifests)).filter(name => name.endsWith(".json"));
    for (const required of ["patrol.json", "medic.json", "tsukika.json", "starter-one.json", "starter-two.json"]) {
        assert.ok(files.includes(required), `Missing model pin ${required}`);
    }
    for (const file of files) {
        const model = JSON.parse(await readFile(new URL(file, manifests), "utf8"));
        assert.match(model.portrait, /^(src\/assets|public)\/[\w./-]+\.webp$/);
        assert.ok(!model.portrait.split("/").includes(".."));
        if (model.fitSource !== undefined) {
            assert.equal(model.fitSource, "src/assets/sector-model-sources/" + file.slice(0, -5) + ".webp");
            assert.equal(hash(await readFile(new URL(model.portrait, client))), model.displaySha256);
        }
        assert.equal(hash(await readFile(new URL(model.fitSource ?? model.portrait, client))), model.portraitSha256);
        if (file.startsWith("starter-")) {
            // The starters' pinned source is the portrait their models were fitted from. It is kept
            // apart from the public avatar, which was repainted in the ink style (2026-12-11).
            assert.equal(model.portrait, "src/assets/sector-model-sources/" + file.slice(0, -5) + ".webp");
        }
        if (file === "tsukika.json") {
            // The public bust can change. The fitting source must stay byte-identical.
            assert.equal(model.portrait, "public/portraits/pve/tsukika.webp");
            assert.equal(model.fitSource, "src/assets/sector-model-sources/tsukika.webp");
            assert.equal(model.portraitSha256, "7a93c64f93cf84711bd57a83fa160e6584607858fd6d3f31d094ba22f0977576");
        }
        assert.match(model.manifestSha256, /^[a-f0-9]{64}$/);
    }
});

test("the separately staged models have complete, immutable gait pages", { skip: !existsSync(content) }, async () => {
    for (const file of (await readdir(manifests)).filter(name => name.endsWith(".json"))) {
        const slug = file.slice(0, -5);
        const pin = JSON.parse(await readFile(new URL(file, manifests), "utf8"));
        const bytes = await readFile(resolve(content, slug, pin.manifestSha256 + ".json"));
        assert.equal(hash(bytes), pin.manifestSha256);
        const model = JSON.parse(bytes.toString("utf8"));
        assert.equal(model.portraitSha256, pin.portraitSha256);
        assert.ok(model.mapWidth===1080 || model.mapWidth===1620);
        if (slug === "starter-one" || slug === "starter-two") {
            assert.equal(model.mapWidth,1620);
            assert.equal(model.format,"sector-motion-v2");
            assert.ok(model.styles1x, slug + " has a standard-resolution tier");
            assert.notDeepEqual(model.styles1x.A, model.styles.A, slug + " has separate resolution tiers");
            assert.match(model.battleSprite, /^[a-f0-9]{64}\.webp$/);
            const sprite = await readFile(resolve(content, slug, model.battleSprite));
            assert.equal(hash(sprite) + ".webp", model.battleSprite);
            assert.equal((await sharp(sprite).metadata()).format, "webp");
        }
        if (model.format === "sector-motion-v2") {
            await verifyPackedNpc(model,slug,model.styles,model.mapWidth);
            if (model.mapWidth===1620) await verifyPackedNpc(model,slug,model.styles1x,1080);
            continue;
        }
        assert.equal(model.banks.length, 8);
        const pages = new Set();
        for (const view of model.banks) {
            for (const [gait, frames, speed] of [["idle", 1, 0], ["walk", 64, 31], ["run", 36, 120]]) {
                const clip = view[gait];
                assert.equal(clip.origins.length, frames);
                assert.ok(clip.origins.every(pair => pair.length === 2 && pair.every(Number.isFinite)));
                assert.ok(clip.cell.length === 2 && clip.cell.every(n => Number.isInteger(n) && n > 0));
                assert.ok(Number.isInteger(clip.cols) && clip.cols >= 1 && clip.cols <= frames);
                assert.equal(clip.speed, speed);
                assert.ok(Number.isFinite(clip.period) && clip.period > 0);
                const name = clip.url.split("/").at(-1);
                assert.match(name, /^[a-f0-9]{64}\.webp$/);
                assert.equal(clip.url, `/sector-models/${slug}/${name}`);
                if (pages.has(name)) continue;
                const data = await readFile(resolve(content, slug, name));
                assert.equal(hash(data) + ".webp", name);
                pages.add(name);
            }
        }
    }
});
