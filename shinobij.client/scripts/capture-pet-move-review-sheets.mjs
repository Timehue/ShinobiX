/**
 * Review sheets for the move takes and the KO pose, drawn by the production
 * renderer (PetModel3D through petmotionpreview.html). One sheet per pet and
 * stage (source roster model, battle LOD):
 *
 *   rows 1-6  bite, swipe, slam, roar, blast, rise (pets that carry move takes)
 *   last row  KO, settling over four seconds
 *   columns   five beats from the front (0°), then the same five from the side (90°)
 *
 * The sheets record what was looked at; this script approves nothing.
 *
 * Usage (needs the preview dev server: node scripts/pet-motion-dev.mjs):
 *   node scripts/capture-pet-move-review-sheets.mjs --out=<dir> [--model=id,id] [--port=5199]
 */
import { chromium } from "@playwright/test";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { runtimePetModels } from "./lib/pet-runtime-audit.mjs";
import { parseGlb } from "./lib/pet-animation-authoring.mjs";

const arg = (name) => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const out = resolve(arg("out") ?? ".tmp/pet-move-review");
const port = Number(arg("port") ?? 5199);
const only = arg("model")?.split(",");
const skipExisting = process.argv.includes("--resume");
const koOnly = process.argv.includes("--ko-only");
const stages = (arg("stage") ?? "source,battle").split(",");
await mkdir(out, { recursive: true });

export const REVIEW_MOVES = [
    { take: "bite", move: "Fang Rush" },
    { take: "swipe", move: "Claw Rend" },
    { take: "slam", move: "Ground Slam" },
    { take: "roar", move: "Howl", kind: "stun" },
    { take: "blast", move: "Flame Burst", casting: true },
    { take: "rise", move: "Spirit Ward", kind: "buff" },
];
export const REVIEW_FACES = [0, 90];
export const MOVE_BEATS = [0.15, 0.32, 0.45, 0.58, 0.9];
export const KO_BEATS = [0.25, 0.6, 1.2, 2.2, 4];
const TILE = { w: 176, h: 176 };
const CROP = { left: 220, top: 40, width: 460, height: 460 };
// A lying body is longer than a standing one and comes to rest off-centre.
const KO_CROP = { left: 130, top: 10, width: 640, height: 640 };

const rows = runtimePetModels.filter((row) => !only || only.includes(row.pet.id));
// Hardware WebGL: SwiftShader is ~18x slower per frame and loads the CPU.
const browser = await chromium.launch({ headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
page.on("pageerror", (error) => console.log("pageerror", error.message));
const manifest = [];

async function setReview(values) {
    await page.evaluate((v) => Object.assign(window, v), values);
}
async function shot(crop = CROP) {
    const png = await page.locator("canvas").screenshot({ type: "png" });
    const { width = 0, height = 0 } = await sharp(png).metadata();
    if (width < crop.left + crop.width || height < crop.top + crop.height) {
        throw new Error(`canvas ${width}x${height} is smaller than the review crop`);
    }
    return sharp(png).extract(crop).resize(TILE.w, TILE.h).png().toBuffer();
}

for (const row of rows) {
    const id = row.pet.id;
    const json = parseGlb(await readFile(row.path), id).json;
    const takes = json.extras?.techniqueTakes ?? [];
    for (const stage of stages) {
        const file = resolve(out, `${id}-${stage}${koOnly ? "-ko" : ""}.webp`);
        if (skipExisting && existsSync(file)) continue;
        const query = new URLSearchParams({ pet: id, close: "", sequence: "", time: "0", ...(stage === "battle" ? { battle: "" } : {}) });
        await page.goto(`http://127.0.0.1:${port}/petmotionpreview.html?${query}`, { waitUntil: "domcontentloaded", timeout: 240000 });
        // The toolbar wraps for long names and would shrink the canvas: hide it
        // so every pet is drawn on the same 900x700 canvas and framing.
        await page.addStyleTag({ content: "main > div:first-child { display: none !important; }" });
        await page.waitForSelector(`canvas[data-pet-ready="${id}"]`, { timeout: 240000 });
        await page.waitForFunction(() => document.querySelector("canvas")?.height === 700, null, { timeout: 30000 });
        await page.waitForTimeout(900);
        const grid = [];
        for (const move of takes.length && !koOnly ? REVIEW_MOVES : []) {
            const line = [];
            for (const face of REVIEW_FACES) {
                await setReview({ __petReviewFace: face, __petReviewMove: move.move, __petReviewKind: move.kind, __petReviewCasting: move.casting ?? false, __petReviewMotion: undefined, __petReviewTime: 0 });
                await page.waitForTimeout(500);
                for (const beat of MOVE_BEATS) {
                    await setReview({ __petReviewTime: beat });
                    await page.waitForTimeout(200);
                    line.push(await shot());
                }
            }
            grid.push(line);
        }
        const ko = [];
        for (const face of REVIEW_FACES) {
            await setReview({ __petReviewFace: face, __petReviewMove: undefined, __petReviewKind: undefined, __petReviewCasting: false, __petReviewMotion: "dead", __petReviewTime: 0 });
            await page.waitForTimeout(500);
            // Walk the clock up to each beat. PetModel3D advances its mixer at
            // most 0.1 s per frame, so a jump left an authored death take (the
            // Azure Ryujin's) parked near its start and the sheet showed it
            // standing although battles lay it down.
            let now = 0;
            for (const beat of KO_BEATS) {
                while (now < beat - 1e-6) {
                    now = Math.min(beat, now + 0.05);
                    await setReview({ __petReviewTime: now });
                    await page.waitForTimeout(40);
                }
                await page.waitForTimeout(beat >= 2 ? 900 : 450);
                ko.push(await shot(KO_CROP));
            }
            await setReview({ __petReviewMotion: "idle", __petReviewTime: 0 });
            await page.waitForTimeout(1200);
        }
        grid.push(ko);
        const columns = REVIEW_FACES.length * MOVE_BEATS.length;
        const bytes = await sharp({ create: { width: TILE.w * columns, height: TILE.h * grid.length, channels: 3, background: "#0b1220" } })
            .composite(grid.flatMap((line, y) => line.map((input, x) => ({ input, left: x * TILE.w, top: y * TILE.h }))))
            .webp({ quality: 82 }).toBuffer();
        await writeFile(file, bytes);
        manifest.push({ id, stage, rows: [...(takes.length && !koOnly ? REVIEW_MOVES.map((m) => m.take) : []), "ko"], file, sha256: createHash("sha256").update(bytes).digest("hex") });
        console.log(`${id} ${stage}`);
    }
}
await browser.close();
const manifestPath = resolve(out, `capture-manifest-${Date.now()}.json`);
await writeFile(manifestPath, JSON.stringify({ faces: REVIEW_FACES, crop: CROP, koCrop: KO_CROP, moveBeats: MOVE_BEATS, koBeats: KO_BEATS, moves: REVIEW_MOVES, entries: manifest }, null, 2));
console.log(manifestPath);
