import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { client, deliveries, digest, verifyDelivery } from "./manifest.mjs";
import { companionDelivery } from "./catalog.mjs";

const cache = resolve(client, "node_modules/.cache/painted-companions");
const pending = new Map();

async function build(model) {
    const { path, id, yaw, low, expected } = model;
    // Only the approved path from the manifest may reach the filesystem.
    const source = await readFile(resolve(client, "public", path));
    assert.equal(digest(source), expected.sourceSha256, path + ": unreviewed source rig");
    const cached = resolve(cache, expected.sha256 + ".glb");
    const previous = await readFile(cached).catch(() => null);
    if (previous && digest(previous) === expected.sha256) return previous;
    const file = await companionDelivery(source, id, yaw, low);
    verifyDelivery(path, source, file);
    await mkdir(cache, { recursive: true });
    await writeFile(cached, file);
    return file;
}

// Dev GLTF and atlas loads can race one another. Share the same in-flight
// assembly, then release the binary once both requests have completed.
export function loadCompanion(path) {
    const model = deliveries().get(path);
    if (!model) return null;
    if (!pending.has(path)) pending.set(path, build(model).finally(() => pending.delete(path)));
    return pending.get(path);
}

export async function writeCompanions(jobs) {
    for (const { path, destination } of jobs) {
        const file = await loadCompanion(path);
        assert(file, "Unselected companion asset " + path);
        // Store one compressed representation. Browsers still request the
        // canonical GLB URL and receive the exact reviewed bytes after decode.
        await writeFile(destination + ".gz", gzipSync(file, { level: 6 }));
    }
}
