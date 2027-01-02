import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { wildSheetName } from "../../../shared/first-pact-meadows.ts";
import { PET_SUMMON_KINDS } from "../../src/lib/pet-summon-index.ts";
import { companionDelivery } from "./catalog.mjs";
import { castSockets } from "./cast-sockets.mjs";
import { PET_CAST_SOCKETS } from "../../src/generated/pet-cast-sockets.ts";
import { client, deliveries, digest, distancePath, verifyDelivery } from "./manifest.mjs";

const pub = resolve(client, "public");

// Always assemble from the rig and painted plates, including on a warm
// developer machine. A previously cached GLB could hide a generator change.
async function modelProof(path, id, yaw, low) {
    const model = deliveries().get(path);
    assert.equal(model?.id, id);
    assert.equal(model.yaw, yaw);
    assert.equal(model.low, low);
    const rig = await readFile(resolve(pub, path));
    const file = await companionDelivery(rig, id, yaw, low, sculpture => {
        assert.deepEqual(castSockets(id, low, sculpture), PET_CAST_SOCKETS[id][low ? 1 : 0], id + ": stale casting landmarks");
    });
    verifyDelivery(path, rig, file);
    return model.expected;
}

export async function companionProof({ pet: { id }, path: donor, model }) {
    const path = relative(pub, donor).replaceAll("\\", "/");
    const low = distancePath(path);
    const source = await modelProof(path, id, model.yawOffset, false);
    const battle = await modelProof(low, id, model.yawOffset, true);
    const family = PET_SUMMON_KINDS.get(id);
    assert(family, "Missing summon " + id);
    const images = {
        field: "src/assets/first-pact/journey/" + wildSheetName(id) + ".webp",
        idle: "public/pet-poses/" + id + "-idle.webp",
        guard: "public/combat-actors/pets/" + family + "/" + id + "-guard.webp",
        rally: "public/pet-rally/" + id + ".webp",
        capture: "public/pet-capture/" + id + ".webp",
        portrait: "public/pet-portraits/shinobi-v1/" + id + ".webp",
    };
    if (/^starter-[a-z]+-[rl]$/.test(id)) images.evolution = "public/pet-evos/" + id + ".webp";
    if (/^starter-[a-z]+$/.test(id)) images.dialogue = "public/academy-companions/" + id + ".webp";
    const art = {};
    for (const [name, url] of Object.entries(images)) art[name] = digest(await readFile(resolve(client, url)));
    // Presentation can change while both GLBs and the renderer stay identical.
    // Pin the configuration the live identity lookup returned for this form.
    const { profile, fit, targetHeight, yawOffset, outlineScale } = model;
    return {
        id, sha256: source.sourceSha256, lodSha256: battle.sourceSha256,
        atlasSha256: digest(await readFile(resolve(pub, low.replace("warfront-lod/", "warfront-impostors/").replace(/\.glb$/, ".webp")))),
        painted: { source, battle, art, presentation: { profile, fit, targetHeight, yawOffset, outlineScale } },
    };
}
