// node --import tsx shinobij.client/scripts/bake-painted-pets.mts starter-lightning [--proof]
// All candidates stay in .ci-evidence until inspected and explicitly published.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, relative } from "node:path";
import { createHash } from "node:crypto";
import { chromium } from "playwright";
import { build } from "esbuild";
import sharp from "sharp";
import { runtimePetModels } from "./lib/pet-runtime-audit.mjs";
import { parseGlb, stripTechniqueTakes } from "./lib/pet-glb-core.mjs";
import { companionDelivery, paintedStudies } from "./painted-companions/catalog.mjs";
import { fieldCapture, growthCamera } from "./painted-companions/field-camera.mjs";
import { cardCamera } from "./painted-companions/card-light.mjs";

const client = resolve(import.meta.dirname, ".."), models = resolve(client, "public/pet-models");
const contour = process.argv.includes("--contour");
const out = resolve(client, contour ? "../.ci-evidence/contour85" : "../.ci-evidence/companions");
const selected = process.argv.slice(2).filter(a => !a.startsWith("--"));
if (contour) {
    if (!selected.length) selected.push(...paintedStudies);
    for (const id of selected) if (!paintedStudies.includes(id)) throw Error("No contour profile for " + id);
}
const battleOnly = process.argv.includes("--battle-only");
const proof = battleOnly || process.argv.includes("--proof"), compare = process.argv.includes("--compare");
const scout = process.argv.includes("--scout");
const quick = process.argv.includes("--quick");
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const bundle = await build({ entryPoints: [resolve(import.meta.dirname, "lib/painted-pet-stage.mjs")], bundle: true, write: false, format: "iife" });
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
const page = await browser.newPage();
const failures: string[] = [];
page.on("pageerror", error => failures.push(error.message));
page.on("console", msg => { if (msg.type() === "error") failures.push(msg.text()); });
let delivery: Buffer;
await page.route("**/*", route => {
    const file = new URL(route.request().url()).pathname;
    if (file === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Pet art</title>" });
    if (file === "/pet-pigment-v1.webp") return route.fulfill({ path: resolve(client, "public/pet-pigment-v1.webp") });
    if (file === "/model.glb") return route.fulfill({ body: delivery, contentType: "model/gltf-binary" });
    return route.abort();
});
const { degrees: angles, poses: stride } = fieldCapture;
try {
    await page.goto("http://pet.local/");
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (const { pet: { id }, model, path: source } of runtimePetModels) {
        if (selected.length && !selected.includes(id)) continue;
        const folder = resolve(out, id);
        await mkdir(folder, { recursive: true });
        console.time(id);
        const stages = battleOnly ? ["battle"] : [...(compare ? ["before"] : []), "source", ...(proof ? ["battle"] : [])];
        for (const stage of stages) {
            const path = stage === "battle" ? resolve(models, "warfront-lod", relative(models, source)) : source;
            const file = await readFile(path);
            delivery = stage === "before" ? file : await companionDelivery(file, id, model.yawOffset, stage === "battle");
            if (stage !== "before" && (!scout || contour)) await writeFile(resolve(folder, stage + ".glb"), delivery);
            const core = stripTechniqueTakes(file);
            const { json } = parseGlb(core, id);
            const result = await page.evaluate(args => window.stage.load(args),
                { url: "/model.glb", yawOffset: model.yawOffset, original: stage === "before" });
            const data = { ...result, id, stage, yawOffset: model.yawOffset, sha256: sha(file), coreSha256: sha(core),
                coreClips: json.animations.map(a => a.name), directions: angles, stride, deliverySha256: sha(delivery) };
            await writeFile(resolve(folder, (scout ? "scout" : stage) + ".json"), JSON.stringify(data, null, 2) + "\n");
            async function capture(name: string, config: object) {
                const raw = await page.evaluate(params => window.stage.render(params), config);
                if (failures.length) throw Error(failures.join("\n"));
                const img = Buffer.from(raw, "base64");
                if (!img.length) throw Error(id + ": empty render");
                const target = resolve(folder, name + ".png");
                await writeFile(target, img);
                return img;
            }
            if (scout) {
                await capture("scout-card", cardCamera(id));
                await capture("scout", { poses: [["idle", .18], ["gallop", .38]], degrees: [0, 48, 90, 145], size: 230, pitch: 13, uniform: false });
                continue;
            }
            if (stage !== "battle") {
                if (stage === "source" && process.argv.includes("--faces")) {
                    const size = 560, degrees = [0, 22, 38, 55, 75, 90, 145, 180];
                    const shots = await capture("heads", { poses: [["idle", .1]], degrees, size, pitch: 7, base: .94, coverage: .86, focus: "^(head|ear)" });
                    const tiles = await Promise.all(degrees.map(async (_, i) => ({
                        input: await sharp(shots).extract({ left: 0, top: size * i, width: size, height: size }).resize(336).png().toBuffer(),
                        left: i % 4 * 336, top: Math.floor(i / 4) * 336,
                    })));
                    await sharp({ create: { width: 1344, height: 672, channels: 3, background: "#282526" } })
                        .composite(tiles).png().toFile(resolve(folder, "face-check.png"));
                }
                const views = await capture(stage + "-views", { poses: [["idle", .12]], degrees: [0,45,90,135,180,225,270,315], size: 416, pitch: 15 });
                await sharp(views).flatten({ background: "#817764" }).resize(240).png().toFile(resolve(folder, stage + "-views-small.png"));
                if (stage === "before") continue;
                if (!quick) await capture("field", growthCamera(fieldCapture, id));
                await capture("hero", cardCamera(id));
            }
            if (stage === "battle") {
                await capture("battle-views", { poses: [["idle", .12]], degrees: angles, size: 416, pitch: 15 });
                await capture("battle-field", growthCamera(fieldCapture, id));
            }
            if (proof) {
                const clips = Object.keys(result.clips);
                const poses = clips.flatMap(name => [.08, .38, .68, .97].map(p => [name, p]));
                const transitions = clips.map((name, i) => [name, .8, clips[(i+1)%clips.length], .5]);
                await capture(stage + "-actions", { poses: [...poses, ...transitions], degrees: [0, 90], columns: clips.length, size: 160, pitch: 7, uniform: false });
            }
        }
        console.timeEnd(id);
    }
} finally { await browser.close(); }
