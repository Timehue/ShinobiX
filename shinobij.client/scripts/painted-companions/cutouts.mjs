import assert from "node:assert/strict";
import { COLISEUM_MODEL_ALIASES } from "../../src/lib/pet-3d-roster.ts";
import sharp from "sharp";
import { PET_SUMMON_KINDS, LEFT_FACING_PETS } from "../../src/lib/pet-summon-index.ts";
import { RALLY_ECONOMY_CONTACT_ANCHOR } from "../../src/features/sunscar/rally-economy-pose.ts";

// Keep these legacy save and encounter addresses working without retaining
// separate art direction for the very same form.
const legacyIdle = {
    "starter-earth": "pet-portraits/pebble-tortoise-chibi-v2-cutout.webp",
    "standard-3": "pet-poses/standard-3-windup.webp",
    "standard-30": "pet-poses/standard-30-recover.webp",
    "standard-40": "pet-poses/standard-40-recover.webp",
    "rare-2": "pet-poses/rare-2-recover.webp",
    "rare-40": "pet-poses/rare-40-run-a.webp",
    ...Object.fromEntries(Object.entries(COLISEUM_MODEL_ALIASES).map(([alias, id]) =>
        [id, "pet-poses/" + alias + "-idle.webp"])),
};

const cell = 192;
const anchor = Math.floor(cell * RALLY_ECONOMY_CONTACT_ANCHOR);
async function rally(field) {
    // All six poses share the same camera and scale. Translate each to the
    // road's contact point without distorting its skeleton or trimming toes.
    const frame = await sharp(field).ensureAlpha().raw().toBuffer();
    const row = cell * 4;
    assert.equal(frame.length, row * 8 * 24 * cell);
    const phases = [[12 + 2, 0], [12 + 2, 2], [12 + 2, 4], [12 + 2, 6], [12, 0], [0, 0]];
    const layers = [];
    let span = 0;
    for (const [heading, phase] of phases) {
        const pixels = Buffer.alloc(row * cell);
        for (let y = 0; y < cell; y++) {
            const start = ((heading * cell + y) * 8 + phase) * row;
            frame.copy(pixels, y * row, start, start + row);
        }
        let bottom = -1;
        for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
            if (pixels[y * row + 4 * x + 3] < 32) continue;
            bottom = y;
            span = Math.max(span, cell - y, Math.abs(2 * x + 1 - cell) + 1);
        }
        assert(bottom > 0, "Empty rally pose");
        layers.push({ pixels, bottom });
    }
    // The field camera leaves room for broadside turns. In a head-on
    // race that shrinks narrow swimmers to a speck. Fit the whole strip
    // once, keeping the original waterline and a single stride scale.
    const inset = Math.max(0, Math.floor((cell - span / .6) / 2));
    const crop = cell - 2 * inset;
    const size = 168;
    const atlas = Buffer.alloc(6 * row * cell);
    for (const [i, { pixels, bottom }] of layers.entries()) {
        const bytes = await sharp(pixels, { raw: { width: cell, height: cell, channels: 4 } })
            .extract({ left: inset, top: 2 * inset, width: crop, height: crop })
            .resize(size, size).raw().toBuffer();
        const left = i * cell + (cell - size) / 2;
        const top = anchor - Math.round((bottom - 2 * inset) * size / crop);
        const scan = size * 4;
        for (let y = 0; y < size && top + y < cell; y++) {
            bytes.copy(atlas, ((top + y) * 6 * cell + left) * 4, y * scan, (y + 1) * scan);
        }
    }
    return sharp(atlas, { raw: { width: cell * 6, height: cell, channels: 4 } })
        .webp({ quality: 70, alphaQuality: 79, smartSubsample: true, effort: 6 }).toBuffer();
}

export async function exportCutouts(id, read, publish) {
    const idle = await sharp(await read("hero.png")).resize(448)
        .webp({ quality: 89, smartSubsample: true, effort: 5 }).toBuffer();
    await publish("idle", "public/pet-poses/" + id + "-idle.webp", idle);
    if (legacyIdle[id]) await publish("idle", "public/" + legacyIdle[id], idle);
    // Older saves use the stage portrait as a full-body sprite. Retain alpha
    // for both those battles and the close view in the evolution ceremony.
    if (/^starter-[a-z]+-[rl]$/.test(id)) {
        const hero = await sharp(await read("hero.png")).resize(768)
            .webp({ quality: 92, smartSubsample: true, effort: 5 }).toBuffer();
        await publish("evolution", "public/pet-evos/" + id + ".webp", hero);
    }

    const family = PET_SUMMON_KINDS.get(id);
    assert(family, "Missing summon type " + id);
    const view = LEFT_FACING_PETS.has(id) ? 7 : 1;
    const pose = await sharp(await read("source-views.png"))
        .extract({ left: 0, top: view * 416, width: 416, height: 416 }).png().toBuffer();
    // Summons share their delivery budget with the illustrated portraits.
    // Keep the original resolution and lossless alpha on fur and feather edges.
    const guard = await sharp(pose).trim({ threshold: 2 }).resize(244, 244, { fit: "inside" })
        .extend({ top: 3, left: 3, bottom: 3, right: 3, background: "#0000" })
        .webp({ quality: 76, smartSubsample: true, effort: 6 }).toBuffer();
    await publish("guard", "public/combat-actors/pets/" + family + "/" + id + "-guard.webp", guard);
    await publish("rally", "public/pet-rally/" + id + ".webp", await rally(await read("field.png")));
}
