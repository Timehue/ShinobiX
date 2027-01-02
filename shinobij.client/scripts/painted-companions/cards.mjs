import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";
import { cardLight } from "./card-light.mjs";
import { habitats } from "./landscapes.mjs";
import { client, digest } from "./manifest.mjs";

const places = new Map(habitats.flatMap(h => h.forms.map(id => [id, h])));
assert.equal(places.size, 161);
const size = 640;
const quality = 87;

export async function renderCard(id, bytes, read, publish) {
    const metadata = JSON.parse(await read("source.json"));
    assert.equal(metadata.deliverySha256, digest(bytes));
    const place = places.get(id);
    const backdrop = await readFile(resolve(client, "art-source/painted-companions/landscapes", place.file + ".webp"));
    const { shade, lift } = await cardLight(bytes, metadata.yawOffset, size, id);
    const subject = await sharp(await read("hero.png")).resize(size).png().toBuffer();
    // Depth of field and bounced light keep a busy skyline behind the face.
    const framing = place.forms.indexOf(id);
    const extra = [0, 88, 60, 124, 50, 92][framing % 6];
    const left = Math.round(extra * [0, .81, .16, .3, .72, .54][framing % 6]);
    const top = Math.round(extra * (.34 + (framing % 3) * .17));
    const plate = await sharp(backdrop).resize(size + extra, size + extra)
        .extract({ left, top, width: size, height: size }).blur(1.3)
        .modulate({ brightness: .88, saturation: .84 }).png().toBuffer();
    const swimming = id === "standard-32" || id === "standard-34";
    const full = await sharp(plate)
        .composite([...(swimming ? [] : [shade]), { input: subject, left: 0, top: -lift - (swimming ? 30 : 0) }]).png().toBuffer();
    const master = await sharp(full).removeAlpha().png({ compressionLevel: 8 }).toBuffer();
    const card = await sharp(master).webp({ quality, smartSubsample: true, effort: 6 }).toBuffer();
    await publish("comparisonSource", "model-comparisons/" + id + ".png", master);
    await publish("comparison", "model-comparisons/" + id + ".webp", card);
    return { scene: place.name, backdrop: place.file + ".webp", backdropSha256: digest(backdrop), framing,
        modelSha256: metadata.deliverySha256, sourceSha256: digest(master), outputSha256: digest(card), quality };
}
