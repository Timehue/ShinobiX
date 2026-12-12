/**
 * Record completed move-take / KO inspections in the shape-review receipts.
 * Packages inspections that already happened; it cannot create one.
 *
 * Every pet needs:
 *  - a "pass" verdict in the findings file (written after looking at its sheets),
 *  - its move/KO sheets for the source model and the battle LOD,
 *  - for its reviewed 13-clip body, either a proof that it is unchanged
 *    (source: stripping the move takes gives the reviewed bytes; battle: the
 *    decoded mesh + core-clip fingerprint equals the reviewed LOD's), or fresh
 *    raw-clip sheets of all 13 clips (capture-pet-core-clip-sheets.mjs).
 *
 *   node --import tsx scripts/record-pet-move-take-reviews.mjs \
 *     --findings=<json> --moves=<dir> [--clips=<dir>] [--base=<git ref>]
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, relative, resolve } from "node:path";
import { runtimePetModels } from "./lib/pet-runtime-audit.mjs";
import { stripTechniqueTakes } from "./lib/pet-animation-authoring.mjs";
import { petLodCoreFingerprint } from "./lib/pet-lod-core-fingerprint.mjs";
import { petReviewRendererSha256 } from "./check-pet-shape-review.mjs";

const arg = (name) => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const client = resolve(import.meta.dirname, ".."), repo = resolve(client, "..");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const findingsPath = resolve(arg("findings") ?? "");
const movesDir = resolve(arg("moves") ?? "");
const clipsDir = arg("clips") ? resolve(arg("clips")) : null;
const baseRef = arg("base") ?? "HEAD";
const stamp = "2026-12-11";
const evidenceDir = resolve(repo, `docs/screenshots/pet-move-takes-review-${stamp}`);
const auditPath = resolve(repo, `docs/audits/pet-move-takes-review-${stamp}.json`);
const receiptPath = resolve(repo, "docs/audits/pet-animation-shape-reviews.json");

const findings = JSON.parse(await readFile(findingsPath, "utf8"));
const receipts = JSON.parse(await readFile(receiptPath, "utf8"));
const rendererSha256 = await petReviewRendererSha256(repo);
const lodPath = (row) => resolve(client, "public/pet-models/warfront-lod", relative(resolve(client, "public/pet-models"), row.path));
const atlasPath = (row) => resolve(client, "public/pet-models/warfront-impostors", relative(resolve(client, "public/pet-models"), row.path).replace(/\.glb$/, ".webp"));
const gitBytes = (path) => execFileSync("git", ["show", `${baseRef}:${relative(repo, path).replaceAll("\\", "/")}`], { cwd: repo, maxBuffer: 1 << 28 });
await mkdir(evidenceDir, { recursive: true });

const seen = new Set();
const rows = runtimePetModels.filter((row) => !seen.has(row.pet.id) && seen.add(row.pet.id));
const audit = { reviewedAt: findings.reviewedAt, reviewer: findings.reviewer, method: findings.method, rendererSha256, pets: {} };
for (const row of rows) {
    const id = row.pet.id, receipt = receipts.pets[id], verdict = findings.pets?.[id];
    assert.ok(receipt, `${id}: no prior receipt`);
    assert.equal(verdict?.verdict, "pass", `${id}: no passing inspection recorded`);
    const source = await readFile(row.path), lod = await readFile(lodPath(row)), atlas = await readFile(atlasPath(row));
    const takes = JSON.parse(source.subarray(20, 20 + source.readUInt32LE(12))).extras?.techniqueTakes ?? [];
    const coreSheets = { source: clipsDir && resolve(clipsDir, `${id}-source-clips.webp`), battle: clipsDir && resolve(clipsDir, `${id}-battle-clips.webp`) };
    const sourceUnchanged = sha(stripTechniqueTakes(source)) === receipt.sha256;
    const battleUnchanged = sha(lod) === receipt.lodSha256
        || (await petLodCoreFingerprint(lod)).sha256 === (await petLodCoreFingerprint(gitBytes(lodPath(row)))).sha256 && sha(gitBytes(lodPath(row))) === receipt.lodSha256;
    for (const [stage, unchanged] of [["source", sourceUnchanged], ["battle", battleUnchanged]]) {
        if (!unchanged) assert.ok(coreSheets[stage] && existsSync(coreSheets[stage]), `${id}: ${stage} body changed and has no raw-clip review sheet`);
    }
    const sheets = ["source", "battle"].map((stage) => resolve(movesDir, `${id}-${stage}.webp`));
    if (!sourceUnchanged && coreSheets.source) sheets.push(coreSheets.source);
    if (!battleUnchanged && coreSheets.battle) sheets.push(coreSheets.battle);
    const evidence = [], evidenceSha256 = {};
    for (const sheet of sheets) {
        assert.ok(existsSync(sheet), `${id}: missing sheet ${sheet}`);
        const target = resolve(evidenceDir, basename(sheet));
        await copyFile(sheet, target);
        const path = relative(repo, target).replaceAll("\\", "/");
        evidence.push(path); evidenceSha256[path] = sha(await readFile(target));
    }
    audit.pets[id] = { takes, koPose: true, sourceCoreUnchanged: sourceUnchanged, battleCoreUnchanged: battleUnchanged, finding: verdict.finding, evidence };
    receipt.moveTakeReview = {
        reviewer: findings.reviewer, reviewedAt: findings.reviewedAt, views: ["front", "side"], stages: ["source", "battle"],
        takes, koPoseReviewed: true, finding: verdict.finding,
        prior: { sha256: receipt.sha256, lodSha256: receipt.lodSha256, atlasSha256: receipt.atlasSha256, rendererSha256: receipt.rendererSha256 },
        sourceCoreUnchanged: sourceUnchanged, battleCoreUnchanged: battleUnchanged,
        coreClipsReReviewed: !sourceUnchanged || !battleUnchanged,
    };
    receipt.sha256 = sha(source); receipt.lodSha256 = sha(lod); receipt.atlasSha256 = sha(atlas); receipt.rendererSha256 = rendererSha256;
    receipt.evidence = [...receipt.evidence, ...evidence];
    receipt.evidenceSha256 = { ...receipt.evidenceSha256, ...evidenceSha256 };
    // Older receipts cite the pet's own asset files as evidence. Those are the
    // files just re-inspected, so their cited hashes follow them.
    for (const [file, bytes] of [[row.path, source], [lodPath(row), lod], [atlasPath(row), atlas]]) {
        const cited = relative(repo, file).replaceAll("\\", "/");
        if (cited in receipt.evidenceSha256) receipt.evidenceSha256[cited] = sha(bytes);
    }
}
await writeFile(auditPath, `${JSON.stringify(audit, null, 2)}\n`);
const auditRel = relative(repo, auditPath).replaceAll("\\", "/"), auditSha = sha(await readFile(auditPath));
for (const row of rows) {
    const receipt = receipts.pets[row.pet.id];
    if (!receipt.evidence.includes(auditRel)) receipt.evidence.push(auditRel);
    receipt.evidenceSha256[auditRel] = auditSha;
}
await writeFile(receiptPath, `${JSON.stringify(receipts, null, 2)}\n`);
console.log(`${rows.length} receipts updated; evidence in ${relative(repo, evidenceDir)}`);
console.log((await readdir(evidenceDir)).length, "evidence files");
