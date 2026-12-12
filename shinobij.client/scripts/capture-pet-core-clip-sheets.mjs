/**
 * Raw-clip review sheets for pets whose reviewed body changed: every one of the
 * 13 reviewed clips (PET_REVIEW_CLIPS) at five phases, front then side, for the
 * source model and its battle LOD. Drawn by petshapeaudit.html (raw clips,
 * fixed cameras). Records what was looked at; approves nothing.
 *
 *   node scripts/pet-motion-dev.mjs
 *   node --import tsx scripts/capture-pet-core-clip-sheets.mjs --model=a,b --out=<dir>
 */
import { chromium } from "@playwright/test";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { runtimePetModels } from "./lib/pet-runtime-audit.mjs";
import { PET_REVIEW_CLIPS } from "./check-pet-shape-review.mjs";

const arg = (name) => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const ids = arg("model")?.split(",");
if (!ids?.length) throw new Error("--model=<ids> is required");
const out = resolve(arg("out") ?? ".tmp/pet-core-clip-review");
const base = arg("base-url") ?? "http://127.0.0.1:5199";
export const CORE_PHASES = [0, 0.25, 0.5, 0.75, 1];
export const CORE_VIEWS = ["front", "side"];
const CELL = 150;
await mkdir(out, { recursive: true });

const browser = await chromium.launch({ headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 320, height: 320 } });
page.on("pageerror", (error) => console.log("pageerror", error.message));
await page.goto(`${base}/petshapeaudit.html`, { waitUntil: "domcontentloaded", timeout: 120000 });
await page.waitForFunction(() => !!window.petShapeAudit, {}, { timeout: 120000 });
const entries = [];
for (const id of ids) {
    const row = runtimePetModels.find((candidate) => candidate.pet.id === id);
    if (!row) throw new Error(`${id}: not a runtime pet`);
    for (const stage of ["source", "battle"]) {
        const url = stage === "battle" ? row.model.url.replace("/pet-models/", "/pet-models/warfront-lod/") : row.model.url;
        const model = await page.evaluate(({ url, yaw }) => window.petShapeAudit.load(url, yaw), { url, yaw: row.model.yawOffset ?? 0 });
        const tiles = [];
        for (const name of PET_REVIEW_CLIPS) {
            const clip = model.clips.find((c) => c.name.split("|").at(-1).toLowerCase() === name);
            if (!clip) throw new Error(`${id} ${stage}: no ${name} clip`);
            for (const view of CORE_VIEWS) for (const at of CORE_PHASES) {
                const data = await page.evaluate(({ name, at, view }) => window.petShapeAudit.render(name, at, view), { name: clip.name, at, view });
                tiles.push(await sharp(Buffer.from(data.split(",")[1], "base64")).resize(CELL, CELL).png().toBuffer());
            }
        }
        const columns = CORE_VIEWS.length * CORE_PHASES.length;
        const bytes = await sharp({ create: { width: CELL * columns, height: CELL * PET_REVIEW_CLIPS.length, channels: 3, background: "#101726" } })
            .composite(tiles.map((input, i) => ({ input, left: (i % columns) * CELL, top: Math.floor(i / columns) * CELL })))
            .webp({ quality: 82 }).toBuffer();
        const file = resolve(out, `${id}-${stage}-clips.webp`);
        await writeFile(file, bytes);
        entries.push({ id, stage, clips: PET_REVIEW_CLIPS, file, sha256: createHash("sha256").update(bytes).digest("hex") });
        console.log(`${id} ${stage}`);
    }
}
await browser.close();
await writeFile(resolve(out, `core-clip-manifest-${Date.now()}.json`), JSON.stringify({ phases: CORE_PHASES, views: CORE_VIEWS, entries }, null, 2));
