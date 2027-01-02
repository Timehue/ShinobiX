// Build inspection material only. No renderer, model or review decision is
// written by this command. Keep all output under the ignored evidence root.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import sharp from "sharp";
import { inspectField } from "./review.mjs";
import { trackContacts } from "./contacts.mjs";
import { paintedStudies } from "./catalog.mjs";

const root = resolve(import.meta.dirname, "../../../.ci-evidence/companions");
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const background = "#49474a";
const at = (input, left, top) => ({ input, left, top });

export async function reviewDeck(id, folder = resolve(root, id)) {
    assert(paintedStudies.includes(id), "Unknown companion");
    const path = name => resolve(folder, name);
    const read = name => readFile(path(name));
    const hash = async name => digest(await read(name));
    const stages = ["source", "battle"];
    const delivery = [];
    const issues = [];
    const clearance = [];
    for (const stage of stages) {
        const model = await hash(stage + ".glb");
        assert.equal(JSON.parse(await read(stage + ".json")).deliverySha256, model, id + " " + stage);
        delivery.push(model);
        const low = stage === "battle";
        const { cells } = await inspectField(id, low, folder);
        for (const { angular, action, col, components } of cells) {
            if (components[1] > 3) issues.push({ stage, angular, action, col, pixels: components[1] });
        }
        const contact = trackContacts(id, low, true);
        for (const [i, key] of ["tail", "feet", "body"].entries()) {
            if (contact.limits[i] >= -.0001) continue;
            const frame = contact.frames.find(f => f[key] === contact.limits[i]);
            issues.push({ stage, key, clip: frame.name, frame: frame.t, ...frame.lowest[key] });
        }
        clearance.push(contact);
    }
    await writeFile(path("clearance.json"), JSON.stringify(clearance, null, 2) + "\n");

    const tile = (file, w) => sharp(path(file)).flatten({ background }).resize(w).png().toBuffer();
    const compose = (width, height) => sharp({ create: { width, height, channels: 3, background } });
    const actions = await Promise.all(stages.map(name => tile(name + "-actions.png", 1200)));
    const heights = await Promise.all(actions.map(async bytes => (await sharp(bytes).metadata()).height));
    const y = heights[0] + heights[1] + 6;
    await compose(1200, y + 360).composite([
        at(actions[0], 0, 0), at(actions[1], 0, heights[0] + 3),
        at(await tile("face-check.png", 720), 60, y), at(await tile("hero.png", 360), 780, y),
    ]).webp({ quality: 94 }).toFile(path("moves.webp"));
    await compose(1174, 1376).composite([
        at(await read("battle-motion.webp"), 0, 0),
        at(await tile("battle-views.png", 128), 916, 0),
        at(await tile("source-views.png", 128), 1046, 0),
    ]).webp({ quality: 95 }).toFile(path("distance-review.webp"));
    const sheet = await compose(1830, 1376).composite([
        at(await read("motion.webp"), 0, 0), at(await read("battle-motion.webp"), 916, 0),
    ]).webp({ quality: 96 }).toBuffer();
    await writeFile(path("dual-review.webp"), sheet);
    const files = ["before-views.png", "source.json", "battle.json", "hero.png", "face-check.png",
        "moves.webp", "clearance.json", "distance-review.webp", "dual-review.webp",
        ...stages.flatMap(s => [s + "-actions.png", s + "-views.png"]),
        ...["", "battle-"].flatMap(prefix => ["field.png", "motion.webp", "contacts.webp", "coverage.json"]
            .map(file => prefix + file))];
    const hashes = {};
    for (const name of files) hashes[name] = await hash(name);
    const candidate = { delivery, hashes, issues };
    await writeFile(path("candidate.json"), JSON.stringify(candidate, null, 2) + "\n");
    return candidate;
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
    const selected = process.argv.slice(2);
    assert(selected.length, "Pass a species id or --all");
    for (const id of selected.includes("--all") ? paintedStudies : selected) {
        const { issues } = await reviewDeck(id);
        console.log(id, "Inspect both sizes, contacts, face and transitions", issues);
    }
}
