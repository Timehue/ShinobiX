import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { WARFRONT_PET_LOD_MANIFEST, WARFRONT_PET_LOD_REVISION } from "../generated/pet-warfront-lod-manifest";
import type { PetCombatModelConfig } from "./pet-3d-models";
import {
    alternateBattleModel,
    warfrontPetLodEnabled,
    warfrontPetLodEntry,
    warfrontPetModelConfig,
    warfrontPetModelSourceUrl,
} from "./pet-warfront-model-lod";

const source: PetCombatModelConfig = {
    visualId: "mythic-3",
    url: "/pet-models/roster/mythic-3.glb?v=source-revision",
    profile: "quadruped",
    targetHeight: 2.35,
    fit: "height",
    yawOffset: 0,
    outlineScale: 1,
};

test("Warfront maps a revisioned authored source to its certified battle LOD", () => {
    assert.equal(warfrontPetModelSourceUrl(source.url), "/pet-models/roster/mythic-3.glb");
    const certified = JSON.parse(readFileSync(new URL('../../public/pet-models/warfront-lod/manifest.json', import.meta.url), 'utf8')).entries.find((entry: { sourceUrl: string }) => entry.sourceUrl === '/pet-models/roster/mythic-3.glb');
    const expectedUrl = `/pet-models/warfront-lod/roster/mythic-3.glb?v=${WARFRONT_PET_LOD_REVISION}-${certified.sourceSha256.slice(0, 12)}-${certified.lodSha256.slice(0, 12)}`;
    assert.equal(certified.sourceTriangles, 40_000);
    assert.equal(certified.lodTriangles, 10_000);
    assert.deepEqual(warfrontPetLodEntry(source.url), {
        lodUrl: expectedUrl,
        sourceTriangles: 58_260,
        lodTriangles: 14_935,
    });
    const selected = warfrontPetModelConfig(source, true);
    assert.notEqual(selected, source);
    assert.equal(selected?.url, expectedUrl);
    assert.equal(source.url, "/pet-models/roster/mythic-3.glb?v=source-revision");
});

test("source A/B and unknown assets retain the authored model", () => {
    assert.equal(warfrontPetLodEnabled("?ritelod=0"), false);
    assert.equal(warfrontPetLodEnabled("?ritelod=1"), true);
    assert.equal(warfrontPetModelConfig(source, false), source);
    const unknown = { ...source, url: "/pet-models/future-pet.glb?v=1" };
    assert.equal(warfrontPetModelConfig(unknown, true), unknown);
    assert.equal(alternateBattleModel(unknown), null);
    assert.equal(warfrontPetModelConfig(null, true), null);
});

test("runtime metadata pairs every certified rig URL with the two delivered triangle counts", () => {
    const certified = JSON.parse(readFileSync(new URL("../../public/pet-models/warfront-lod/manifest.json", import.meta.url), "utf8")) as {
        revision: string;
        entries: Array<{ sourceUrl: string; lodUrl: string; sourceSha256: string; lodSha256: string }>;
    };
    assert.equal(certified.entries.length, 161);
    assert.equal(WARFRONT_PET_LOD_REVISION, certified.revision);
    type Mesh = { triangles: number; sourceSha256: string };
    const painted = JSON.parse(readFileSync(new URL("../../art-source/painted-companions/production.json", import.meta.url), "utf8")) as {
        entries: Array<{ path: string; source: Mesh; battle: Mesh }>;
    };
    const byPath = new Map(painted.entries.map(row => ["/" + row.path, row]));
    assert.equal(byPath.size, certified.entries.length);
    const expected = Object.fromEntries(certified.entries.map(({ sourceUrl, lodUrl, sourceSha256, lodSha256 }) => {
        const pair = byPath.get(sourceUrl)!;
        assert.equal(pair.source.sourceSha256, sourceSha256);
        assert.equal(pair.battle.sourceSha256, lodSha256);
        assert.ok(pair.battle.triangles <= Math.min(15_000, .4 * pair.source.triangles));
        return [sourceUrl, { lodUrl, sourceTriangles: pair.source.triangles, lodTriangles: pair.battle.triangles }];
    }));
    assert.deepEqual(Object.keys(WARFRONT_PET_LOD_MANIFEST), Object.keys(expected), "entry order and exact source keys remain stable");
    assert.deepEqual(WARFRONT_PET_LOD_MANIFEST, expected, "every URL, revision suffix and triangle count matches the certified asset reference");
    for (const entry of certified.entries) {
        const original = { ...source, visualId: entry.sourceUrl.split("/").pop()!.slice(0, -4), url: entry.sourceUrl + "?v=painted" };
        const alternate = alternateBattleModel(original);
        assert.deepEqual(alternate, { ...original, url: entry.lodUrl });
        assert.equal(alternateBattleModel(alternate!), null, original.visualId + " attempted more than one recovery");
        assert.deepEqual(warfrontPetLodEntry(`${entry.sourceUrl}?v=owner-revision`), expected[entry.sourceUrl]);
    }
});
