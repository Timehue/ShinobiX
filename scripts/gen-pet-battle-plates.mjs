// Pet battle painted plates: one high-resolution painted effect per cast and
// impact key the Showdown layer spawns (showdown-vfx-map castFlipbookKey /
// impactFlipbookKey), plus projectile heads for the elements that had none.
// The 64px flipbook frames keep their motion; the plate under them is what
// gives every cast and hit a painted silhouette at battle size.
//
//   shinobij.client/src/assets/fx/plates/<key>.webp          (alpha WebP, 512px)
//   shinobij.client/src/assets/fx/projectiles-v2/<el>.webp   (alpha WebP, 1024px)
//
// Two families, matching how PetShowdownVfx composites them:
//   - "color" plates (the five elements, explosion, ice, poison, blood, burn,
//     magma) are painted in their true colors and render normal-blended.
//   - "light" plates (every other mechanic) are painted as pale luminous
//     energy so the caster's element tint colors them under additive blending.
//
// Run from repo root:  node --import tsx scripts/gen-pet-battle-plates.mjs [--only key] [--dry-run] [--force]
// OPENAI_API_KEY resolves exactly as in gen-showdown-vfx.mjs. Existing outputs
// are skipped unless --force.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const CLIENT = path.join(ROOT, "shinobij.client");
const PLATE_DIR = path.join(CLIENT, "src", "assets", "fx", "plates");
const PROJECTILE_DIR = path.join(CLIENT, "src", "assets", "fx", "projectiles-v2");

function resolveKey() {
    if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY.trim();
    for (const envPath of [path.join(CLIENT, ".env"), "C:/Users/Tyler R/source/repos/NinjaK/shinobij.client/.env"]) {
        if (!fs.existsSync(envPath)) continue;
        for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
            const m = line.match(/^OPENAI_API_KEY\s*=\s*(.+)$/);
            if (m) return m[1].trim().replace(/^["']|["']$/g, "");
        }
    }
    return "";
}

const COMMON = `Style rules:
- painted anime battle VFX in the same family as a hand-painted fireball sprite: bold painterly strokes, crisp silhouette, glowing core, dramatic value range
- an isolated EFFECT SPRITE, not a scene: no creatures, no characters, no ground plane, no sky, no horizon, no arena
- no text, no logos, no UI, no watermarks, no frame or border
- centered, the whole effect fits inside the canvas with soft feathered edges, nothing cut off at the edges
- painted on one perfectly flat pure black (#000000) background everywhere outside the effect: no vignette, no gradient, no texture, no stars, no smoke haze reaching the edges
- the effect itself is luminous: every part of it is lit or glowing, with no black outlines and no near-black shapes inside it`;

function wrap(job) {
    const palette = job.family === "light"
        ? "Palette: paint it almost entirely in pale luminous whites, silvers and very light warm greys with a brilliant white core, so a color tint can be multiplied over it in-game. No saturated hues."
        : "Palette: the element's own rich natural colors as described.";
    return `Create a AAA-quality painted game VFX sprite for a 3D monster-battling RPG, viewed from a three-quarter battle camera.\n\nEffect:\n${job.prompt}\n\n${palette}\n\n${COMMON}`;
}

// 512px: the plate is a billboard under 64px flipbook frames, never shown
// larger than that on screen; 768px cost 2.3 MB more for no visible detail.
const plate = (key, family, prompt) => ({ key, family, prompt, dir: PLATE_DIR, size: "1024x1024", out: 512 });
const head = (key, prompt) => ({ key, family: "color", prompt, dir: PROJECTILE_DIR, size: "1024x1024", out: 1024 });

const JOBS = [
    // — element impacts (true color) —
    plate("fire", "color", "a fire impact burst: a rounded explosion of orange and crimson flame tongues bursting outward from a blinding yellow-white center, licks of flame curling at the rim, scattered embers flying out"),
    plate("water", "color", "a water impact splash: a crown of deep teal and aqua water bursting outward from the center, curling droplet sheets with white foam edges, flying spray droplets"),
    plate("wind", "color", "a wind impact: a swirling burst of pale seafoam-green and silver air blades spiraling out from the center, crescent gust streaks, a few torn green leaves"),
    plate("earth", "color", "an earth impact: jagged brown and slate stone shards and pebbles bursting outward from the center with a puff of sandy dust, amber glow in the cracks"),
    plate("lightning", "color", "a lightning impact: a starburst of branching electric blue and violet arcs exploding outward from a blinding white center, crackling sparks"),
    plate("none", "color", "a neutral chakra impact: a burst of soft lavender and pale violet spirit energy rings and petal-like light shards radiating from a white center"),
    plate("explosion", "color", "a big signature explosion: a towering rounded fireball blast of gold, orange and white with a shockwave ring and flying debris sparks"),
    plate("ice", "color", "a freezing burst: sharp pale-blue ice crystals and frost spikes erupting outward from the center in a star pattern, frozen mist and glittering frost motes"),
    plate("poison", "color", "a poison burst: a splash of glossy toxic green and purple venom droplets with bubbling drips and a thin sickly green haze"),
    plate("blood", "color", "a life-drain burst: crimson and deep red spirit wisps and droplets spiralling inward toward a dark red glowing center, like life force being torn away"),
    plate("burn", "color", "a searing burn mark: a ring of clinging orange flames and glowing ember flakes around a scorched glowing center, smoke wisps"),
    plate("magma", "color", "a magma snare: a ring of cracked black basalt with glowing orange molten veins and bubbling lava drips forming a heavy binding circle, viewed at a three-quarter angle"),
    // — mechanic plates (pale, tinted in-game) —
    plate("spark", "light", "a sharp hit spark: a bright starburst of crisp light rays and streaks bursting from a point, a few flying spark fragments"),
    plate("slash", "light", "a claw slash: three curved crescent slash streaks sweeping diagonally across the frame with bright leading edges and fading tails"),
    plate("impact", "light", "a blunt impact: a round concussive shockwave ring with radial speed lines and a burst of dust puffs at the rim"),
    plate("bighit", "light", "a heavy crushing hit: a big jagged starburst shockwave with thick radial cracks of light and a second outer ring, debris flecks flying"),
    plate("power", "light", "a challenge aura: a flaring ring of upward-licking spirit flames and rising light streaks, like a fighter's battle aura igniting"),
    plate("charge", "light", "a gathering charge: streaks of light spiralling inward into a brilliant condensed orb at the center, small motes being pulled in"),
    plate("aura", "light", "a calm spirit aura: concentric soft rings of light with gently rising motes and a faint circular glyph of flowing strokes"),
    plate("vortex", "light", "a binding vortex: a tight spiral of energy ribbons swirling into the center like a whirlpool seen from a three-quarter angle"),
    plate("shadow", "light", "a curse hex: wispy smoke-like tendrils of energy curling around a hollow center with thin sigil marks, sinister and fraying at the edges"),
    plate("buff", "light", "a power-up: bright upward chevron-shaped light streaks and rising sparkles bursting upward from a glowing base ring"),
    plate("heal", "light", "a healing bloom: soft petals of light opening like a blossom with gentle rising sparkle motes and a warm glowing center"),
    plate("shield", "light", "a protective barrier: a curved hexagonal energy shield panel with bright edges and a soft translucent glowing face, seen from the front"),
    plate("eshield", "light", "a guarding ward: a bright circular ward sigil of interlocking rings and short radial bars flaring outward, like a raised energy guard"),
    // — projectile heads for elements that had none —
    head("none", "a flying neutral chakra orb seen from the side, a glowing lavender and pale violet sphere of spirit energy with a white core, trailing wisps of violet light streaming behind it to the left, flying toward the right"),
    head("shadow", "a flying shadow orb seen from the side, a swirling sphere of inky purple-black smoke with a cold violet glowing core, trailing tattered smoke tendrils behind it to the left, flying toward the right"),
    head("blood", "a flying blood orb seen from the side, a glossy crimson sphere of swirling blood energy with a bright red core, trailing droplets and red wisps behind it to the left, flying toward the right"),
];

const outPathOf = (job) => path.join(job.dir, `${job.key}.webp`);

async function generate(job, key) {
    // This offline generator intentionally sends its curated prompt and configured API credential to OpenAI.
    // codeql[js/file-access-to-http]
    const res = await fetch("https://api.openai.com/v1/images/generations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        // gpt-image-2 refuses a transparent background: paint on black, key below.
        body: JSON.stringify({ model: "gpt-image-2", prompt: wrap(job), size: job.size, quality: "high", n: 1 }),
    });
    if (!res.ok) throw new Error(`${job.key}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    const b64 = data?.data?.[0]?.b64_json;
    if (!b64) throw new Error(`${job.key}: no image in response`);
    // The full-size painting stays out of the bundle, in the gitignored .tmp folder.
    const raw = path.join(CLIENT, ".tmp", "plate-raw", `${path.basename(job.dir)}-${job.key}.png`);
    fs.mkdirSync(path.dirname(raw), { recursive: true });
    fs.writeFileSync(raw, Buffer.from(b64, "base64"));
    await keyToWebp(raw, job.out, outPathOf(job));
}

/** Black-keyed light to straight alpha: alpha is the brightest channel (a
 * touch of gain so glow cores go fully opaque), color is un-premultiplied by
 * it, so the plate composites normal-blended with the same look it had
 * painted over black, and additive use stays identical. */
export async function keyToWebp(raw, size, out) {
    const { default: sharp } = await import("sharp");
    const { data, info } = await sharp(raw).resize(size, size).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const rgba = Buffer.alloc(info.width * info.height * 4);
    for (let i = 0, o = 0; i < data.length; i += 3, o += 4) {
        const m = Math.max(data[i], data[i + 1], data[i + 2]);
        // Floor: JPEG-ish noise in the "black" never becomes a visible haze.
        const a = m <= 10 ? 0 : Math.min(255, Math.round(((m - 10) / 245) * 255 * 1.2));
        const k = a > 0 ? Math.min(255 / m, 255 / Math.max(1, a)) : 0;
        rgba[o] = Math.min(255, Math.round(data[i] * k));
        rgba[o + 1] = Math.min(255, Math.round(data[i + 1] * k));
        rgba[o + 2] = Math.min(255, Math.round(data[i + 2] * k));
        rgba[o + 3] = a;
    }
    await sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } }).webp({ quality: 86, alphaQuality: 90 }).toFile(out);
}

async function main() {
    const args = process.argv.slice(2);
    const dryRun = args.includes("--dry-run");
    const force = args.includes("--force");
    const only = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;
    fs.mkdirSync(PLATE_DIR, { recursive: true });
    let jobs = JOBS;
    if (only) jobs = jobs.filter((j) => only.includes(j.key) || only.includes(`${path.basename(j.dir)}/${j.key}`));
    // --rekey: re-encode from the saved full-size paintings; no API call.
    if (args.includes("--rekey")) {
        for (const job of jobs) {
            const raw = path.join(CLIENT, ".tmp", "plate-raw", `${path.basename(job.dir)}-${job.key}.png`);
            if (!fs.existsSync(raw)) { console.log(`skip ${job.key}: no saved painting`); continue; }
            await keyToWebp(raw, job.out, outPathOf(job));
            console.log(`rekeyed ${path.basename(job.dir)}/${job.key} at ${job.out}px`);
        }
        return;
    }
    if (!force) jobs = jobs.filter((j) => !fs.existsSync(outPathOf(j)));
    console.log(`${jobs.length} job(s): ${jobs.map((j) => `${path.basename(j.dir)}/${j.key}`).join(", ")}`);
    if (dryRun || jobs.length === 0) return;
    const key = resolveKey();
    if (!key) { console.error("No OPENAI_API_KEY found."); process.exit(1); }
    let done = 0, failed = 0;
    const queue = [...jobs];
    async function worker() {
        while (queue.length) {
            const job = queue.shift();
            for (let attempt = 1; attempt <= 3; attempt++) {
                try {
                    await generate(job, key);
                    done++;
                    console.log(`ok  (${done + failed}/${jobs.length}) ${path.basename(job.dir)}/${job.key}`);
                    break;
                } catch (err) {
                    if (attempt === 3) { failed++; console.error(`FAIL ${job.key}: ${String(err).slice(0, 200)}`); }
                    else await new Promise((r) => setTimeout(r, 5000 * attempt));
                }
            }
        }
    }
    await Promise.all(Array.from({ length: 2 }, worker));
    console.log(`done: ${done} ok, ${failed} failed`);
    if (failed) process.exit(1);
}

main().catch((err) => { console.error(err); process.exit(1); });
