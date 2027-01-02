// Rebuild player-facing textures from the reviewed skinned renders only.
// Without --write, compare the current assets byte-for-byte. --preview keeps
// all exports local for inspection before changing any tracked art.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import sharp from "sharp";
import { wildSheetName } from "../../shared/first-pact-meadows.ts";
import { runtimePetModels } from "./lib/pet-runtime-audit.mjs";
import { client, digest } from "./painted-companions/manifest.mjs";
import { exportCutouts } from "./painted-companions/cutouts.mjs";
import { renderCard } from "./painted-companions/cards.mjs";

const evidence = resolve(client, "../.ci-evidence");
const inspections = JSON.parse(await readFile(resolve(evidence, "pet-pilot/inspections.json"), "utf8"));
const preview = process.argv.includes("--preview");
const update = process.argv.includes("--write");
assert(!(preview && update));
// Keep the old comparison command usable without letting a model replace a drawing.
const comparisons = process.argv.includes("--compare-models") || process.argv.includes("--portraits");
assert(!comparisons || preview, "Model comparisons require --preview. Scenic cards use pet-portrait-production.mjs.");
const selected = process.argv.slice(2).filter(a => !a.startsWith("--"));
const fieldRoot = "src/assets/first-pact/journey/";
const output = preview ? resolve(evidence, "pet-export") : client;
const totals = new Map<string, number>();

async function publish(group: string, path: string, bytes: Buffer) {
    const target = resolve(output, path);
    if (preview || update) {
        if (preview) await mkdir(dirname(target), { recursive: true });
        await writeFile(target, bytes);
    } else assert(bytes.equals(await readFile(target)), "Stale " + path);
    totals.set(group, (totals.get(group) ?? 0) + bytes.length);
}

for (const { pet: { id } } of runtimePetModels) {
    if (selected.length && !selected.includes(id)) continue;
    const review = inspections[id];
    async function read(name: string) {
        const bytes = await readFile(resolve(evidence, "companions", id, name));
        assert.equal(digest(bytes), review.hashes[name], id + ": review " + name + " first");
        return bytes;
    }
    if (process.argv.includes("--cutouts")) await exportCutouts(id, read, publish);
    if (comparisons) {
        const bytes = await readFile(resolve(evidence, "companions", id, "source.glb"));
        assert.equal(digest(bytes), review.delivery[0]);
        const card = await renderCard(id, bytes, read, publish);
        await publish("cardIndex", "model-comparisons/" + id + ".json", Buffer.from(JSON.stringify(card)));
    }
    if (process.argv.includes("--field")) {
        const input = sharp(await read("field.png"));
        const { width, height } = await input.metadata();
        assert.equal(width, 8 * 192);
        assert.equal(height, 24 * 192);
        const sheet = await input.resize(8 * 96, 24 * 96)
            .webp({ quality: 63, alphaQuality: 72, smartSubsample: true, effort: 6 }).toBuffer();
        await publish("field", fieldRoot + wildSheetName(id) + ".webp", sheet);
    }
}
assert(totals.size > 0, "Choose a roster and at least one export group");
console.log("Pet artwork", Object.fromEntries(totals));
