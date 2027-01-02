import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { PET_COMBAT_MODEL_IDS } from "../shinobij.client/src/lib/pet-3d-models";
import { WARFRONT_PET_LOD_MANIFEST } from "../shinobij.client/src/generated/pet-warfront-lod-manifest";
import { APPROVED_ROSTER_MODEL_IDS, approvedRosterCombatModel } from "../shinobij.client/src/lib/pet-3d-roster";
import { HOLLOW_HOUND_MODEL_SOURCE_ID } from "../shared/hollow-gate-contract";
import { PET_SHOWDOWN_ANIMATION_MODEL_IDS, petShowdownAnimationModelUrl } from "../shinobij.client/src/lib/pet-showdown-animation-assets";

/*
 * Pet-model SHIPPING contract.
 *
 * shinobij.client/public/pet-models/ holds generated work products (QA renders,
 * concepts, sources) next to the handful of reviewed runtime GLBs, so both
 * .gitignore and .dockerignore exclude the whole directory and then re-include
 * an explicit allowlist. That allowlist is hand-maintained, and a model missing
 * from it does not fail the build — it 404s at runtime, in production only,
 * inside an r3f Suspense boundary, which takes the whole screen down to the
 * "This screen hit a snag" card.
 *
 * That is exactly how the five STAGE-0 starters shipped broken: the -r and -l
 * evolutions were allowlisted and the base models were not, so the Pet Coliseum
 * crashed for every brand-new player and worked for everyone who had evolved.
 *
 * This asserts every model the client can ask for is (a) present on disk and
 * (b) re-included in BOTH ignore files. Docker is the load-bearing one — git
 * keeps already-tracked files regardless of a later ignore rule, so .gitignore
 * drift is silent until someone re-clones.
 */

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const modelsDir = join(repoRoot, "shinobij.client", "public", "pet-models");

/** Lines of an ignore file that re-include a path (`!path`), comments stripped. */
function allowedPaths(ignoreFile: string): Set<string> {
    const text = readFileSync(join(repoRoot, ignoreFile), "utf8");
    return new Set(
        text.split(/\r?\n/)
            .map((line) => line.trim())
            .filter((line) => line.startsWith("!"))
            .map((line) => line.slice(1)),
    );
}

/** Every top-level runtime model URL petCombatModel() can produce, as a repo path. */
const starterModelPaths = PET_COMBAT_MODEL_IDS.map((id) => `shinobij.client/public/pet-models/${id}.glb`);

test("every authored Warfront battle rig is shipped with its model manifest", () => {
    const entries = Object.values(WARFRONT_PET_LOD_MANIFEST);
    assert.ok(entries.length >= 146, "the battle rig manifest must cover the approved roster");
    for (const entry of entries) {
        const model = entry.lodUrl.split("?")[0];
        assert.ok(existsSync(join(repoRoot, "shinobij.client/public", model)), `missing Warfront battle rig: ${model}`);
    }
    for (const ignoreFile of [".gitignore", ".dockerignore"]) {
        const allowed = allowedPaths(ignoreFile);
        for (const suffix of ["/", "/*.glb", "/roster/", "/roster/*.glb", "/showdown-v2/", "/showdown-v2/*.glb"]) {
            assert.ok(allowed.has(`shinobij.client/public/pet-models/warfront-lod${suffix}`), `${ignoreFile} excludes battle rigs: ${suffix}`);
        }
    }
});

test("a clean build gets both reviewed texture plates for each delivered pet", () => {
    const root = "shinobij.client/art-source/painted-companions";
    const docker = allowedPaths(".dockerignore");
    for (const suffix of ["/", "/production.json", "/plates/", "/plates/*.webp"]) {
        assert.ok(docker.has(root + suffix), `missing painted companion input from build context: ${suffix}`);
    }
    type Mesh = { textureSha256: string };
    const { entries } = JSON.parse(readFileSync(join(repoRoot, root, "production.json"), "utf8")) as {
        entries: { id: string; path: string; source: Mesh; battle: Mesh }[];
    };
    assert.equal(new Set(entries.map(e => e.id)).size, 161);
    assert.deepEqual(new Set(entries.map(e => "/" + e.path)), new Set(Object.keys(WARFRONT_PET_LOD_MANIFEST)));
    for (const { id, source, battle } of entries) {
        for (const [suffix, model] of [[".webp", source], [".lod.webp", battle]] as const) {
            const file = join(repoRoot, root, "plates", id + suffix);
            assert.equal(createHash("sha256").update(readFileSync(file)).digest("hex"), model.textureSha256, id + suffix);
        }
    }
});

test("every starter combat model exists on disk", () => {
    // 15 = 5 elements x (base, -r, -l). A renamed/missing file would otherwise
    // only surface as a runtime 404.
    assert.equal(starterModelPaths.length, 15);
    for (const path of starterModelPaths) {
        assert.ok(existsSync(join(repoRoot, path)), `missing model file: ${path}`);
    }
});

test("every starter combat model is allowlisted in .dockerignore and .gitignore", () => {
    const docker = allowedPaths(".dockerignore");
    const git = allowedPaths(".gitignore");
    for (const path of starterModelPaths) {
        assert.ok(docker.has(path), `${path} is excluded from the Docker build context — it will 404 in production`);
        assert.ok(git.has(path), `${path} is not re-included in .gitignore — a fresh clone would drop it`);
    }
});

test("the approved roster models are allowlisted and present", () => {
    // The roster ships as a wildcard (`roster/*.glb`) rather than per-file, so
    // the contract here is that the wildcard survives and every approved id
    // behind it actually has a file.
    const docker = allowedPaths(".dockerignore");
    const git = allowedPaths(".gitignore");
    const wildcard = "shinobij.client/public/pet-models/roster/*.glb";
    assert.ok(docker.has(wildcard), "roster GLB wildcard missing from .dockerignore");
    assert.ok(git.has(wildcard), "roster GLB wildcard missing from .gitignore");

    // 146 = 50 standard + 50 rare + 30 legendary + 16 mythic. `approvedRosterCombatModel`
    // returns a config for exactly these ids, so a missing file here is a 404
    // crash — unlike an UNapproved id, which correctly returns null and falls
    // back to the 2D standee.
    assert.equal(APPROVED_ROSTER_MODEL_IDS.size, 146);
    for (const id of APPROVED_ROSTER_MODEL_IDS) {
        assert.ok(
            existsSync(join(modelsDir, "roster", `${id}.glb`)),
            `approved roster id ${id} has no GLB — it resolves to a config and will 404`,
        );
    }

    const manifest = JSON.parse(readFileSync(join(modelsDir, "roster-manifest.json"), "utf8")) as Record<string, unknown>;
    const entries = Array.isArray(manifest) ? manifest : Object.values(manifest);
    assert.ok(entries.length > 0, "roster-manifest.json is empty");
});

test("the Coliseum model aliases resolve to a model that exists", () => {
    // The three legacy AI opponents predate the production roster and borrow another
    // species' model; the Hollow Hound does the same. Driven through the real
    // resolver, so an alias that stops resolving shows up as a null config (silent
    // 2D drop) and one that resolves to a missing file shows up as a 404 crash.
    const aliased = ["generic-ai-pet-sparrow", "generic-ai-pet-guardhound", "generic-ai-pet-emberlynx"];
    for (const id of aliased) {
        const config = approvedRosterCombatModel({ id, name: id });
        assert.ok(config, `${id} no longer resolves to a model — it would fall back to the 2D standee`);
        assert.ok(existsSync(join(repoRoot, "shinobij.client", "public", config.url.split("?")[0])), `${id} resolves to a missing file: ${config.url}`);
    }
    assert.ok(APPROVED_ROSTER_MODEL_IDS.has(HOLLOW_HOUND_MODEL_SOURCE_ID), "the Hollow Hound source model is not an approved roster id");
    assert.ok(existsSync(join(modelsDir, "roster", `${HOLLOW_HOUND_MODEL_SOURCE_ID}.glb`)), "the Hollow Hound source model has no GLB");
});

test("the Showdown four-pet camera models are allowlisted and present", () => {
    // These live in their own subdirectory, so BOTH ignore files need the
    // directory re-included before the wildcard can match. They shipped
    // allowlisted in .gitignore but not .dockerignore, which is invisible to CI
    // (it builds from source, not from the image) and 404s only in production.
    const docker = allowedPaths(".dockerignore");
    const git = allowedPaths(".gitignore");
    const dir = "shinobij.client/public/pet-models/showdown-v2/";
    const wildcard = `${dir}*.glb`;
    for (const [label, allowed] of [[".dockerignore", docker], [".gitignore", git]] as const) {
        assert.ok(allowed.has(dir), `the showdown-v2 directory is not re-included in ${label} — the wildcard below cannot match inside an excluded directory`);
        assert.ok(allowed.has(wildcard), `the showdown-v2 GLB wildcard is missing from ${label}`);
    }

    assert.equal(PET_SHOWDOWN_ANIMATION_MODEL_IDS.size, 4);
    for (const id of PET_SHOWDOWN_ANIMATION_MODEL_IDS) {
        const url = petShowdownAnimationModelUrl(id);
        assert.ok(url, `${id} no longer resolves to a Showdown model URL`);
        assert.ok(
            existsSync(join(repoRoot, "shinobij.client", "public", url!.split("?")[0])),
            `Showdown model ${id} resolves to a missing file: ${url}`,
        );
    }
});
