// Squad boss strike + rule-event combat VFX plates (2026-12-10).
// Paints each plate on pure black with OpenAI image generation, then keys black
// to alpha the way the existing combat plates were made (README in
// shinobij.client/public/combat-vfx), and writes 384x384 WebP plates there.
//
//   node scripts/gen-squad-strike-vfx.mjs generate [--only squad-soak] [--n 2]
//       -> .ci-evidence/vfx-gen/<slug>-<i>.png  (raw candidates, untracked)
//   node scripts/gen-squad-strike-vfx.mjs key <slug>=<candidate index> ...
//       -> shinobij.client/public/combat-vfx/<slug>.webp
//
// OPENAI_API_KEY resolves from env, this worktree's shinobij.client/.env, or the
// MAIN checkout's shinobij.client/.env (keys are untracked there on purpose).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const CLIENT = path.join(ROOT, "shinobij.client");
const RAW_DIR = path.join(ROOT, ".ci-evidence", "vfx-gen");
const OUT_DIR = path.join(CLIENT, "public", "combat-vfx");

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

const STYLE = `Create a AAA-quality painted 2.5D combat VFX plate for a tactical shinobi RPG battle board.

Hard rules:
- pure solid black background (#000000) everywhere outside the effect, so black can be keyed to transparency
- a single isolated effect, centered, seen from a three-quarter top-down camera like a game board tile
- painted anime VFX with crisp silhouettes, bright luminous cores, fine particle and ember detail, dramatic value range
- the effect fills about 80% of the square canvas with a small black margin on every side
- no characters, no people, no creatures, no weapons, no faces, no silhouettes of bodies
- no text, no letters, no logos, no UI, no watermark, no frame or border

Effect:
`;

// Each plate's read: what it tells a player on the board.
const JOBS = [
    {
        slug: "squad-soak",
        prompt: "a heavy golden crushing-mark sigil pressed onto the ground: a wide glowing amber-gold ritual circle seen in perspective, with an inner ring of square stone-seal glyph shapes, cracked ground beneath it glowing through the cracks, faint downward pressure lines and slow-falling gold dust above it, warm amber and molten gold light, the center of the circle open and calm so a fighter can stand inside it",
    },
    {
        slug: "squad-soak-crush",
        prompt: "an enormous unseen weight slamming down onto a golden ground circle: a bright amber-gold shockwave ring bursting outward along the ground, chunks of stone and gold-lit dust thrown up around the rim, vertical streaks of golden force driving down into the center, heavy and impactful, warm amber, gold and earth-brown colors",
    },
    {
        slug: "squad-channel",
        prompt: "a storm being gathered and drawn inward: a ring of violet and electric-blue storm cloud spiraling tightly inward toward an open center, thin lightning threads and wind streaks curling toward the middle, small sparks being sucked in, a menacing build-up of power, the center left dark and open so the casting figure stays visible",
    },
    {
        slug: "squad-channel-break",
        prompt: "a channelled storm spell shattering apart: a violet and electric-blue energy ring cracking like glass and exploding outward into sharp glowing shards and broken lightning arcs, bright white flash fractures, fragments flying away from an open dark center, the feeling of an interrupted spell",
    },
    {
        slug: "squad-channel-release",
        prompt: "a violent storm downburst striking the ground: a column of violet storm wind and forked electric-blue lightning crashing down onto one spot, a churning ring of storm cloud and crackling arcs spreading across the ground at the impact, rain-like streaks of energy, intense and dangerous",
    },
    {
        slug: "rule-swap",
        prompt: "a shadow displacement technique: two swirling rings of dark indigo smoke and pale silver-violet light linked by a curving ribbon of drifting ink and afterimage streaks, as if something was pulled through space from one spot to another, wisps and small glowing motes, the centers of the rings open and empty",
    },
    {
        slug: "rule-rise",
        prompt: "an arrival from the ground: a pale jade-green and soft gold column of spirit light rising from a glowing ring on the ground, drifting embers and leaf-shaped motes floating upward, gentle upward streaks, a calm but powerful return to the field, the center of the column clear and open",
    },
];

async function generate(job, key, n) {
    // This offline generator intentionally sends its curated prompt and configured API credential to OpenAI.
    const res = await fetch("https://api.openai.com/v1/images/generations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: "gpt-image-2", prompt: STYLE + job.prompt, size: "1024x1024", quality: "high", n }),
    });
    if (!res.ok) throw new Error(`${job.slug}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    const images = (data?.data ?? []).map((d) => d.b64_json).filter(Boolean);
    if (!images.length) throw new Error(`${job.slug}: no image in response`);
    fs.mkdirSync(RAW_DIR, { recursive: true });
    images.forEach((b64, i) => fs.writeFileSync(path.join(RAW_DIR, `${job.slug}-${i}.png`), Buffer.from(b64, "base64")));
    return images.length;
}

/** Glow on black -> transparent glow: alpha = max(r,g,b), colour un-premultiplied. */
async function keyPlate(slug, index, size = 384) {
    const { default: sharp } = await import("sharp");
    const src = path.join(RAW_DIR, `${slug}-${index}.png`);
    const { data, info } = await sharp(src).resize(size, size, { fit: "contain", background: "#000" })
        .removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const out = Buffer.alloc(info.width * info.height * 4);
    for (let p = 0, q = 0; p < data.length; p += 3, q += 4) {
        const r = data[p], g = data[p + 1], b = data[p + 2];
        let a = Math.max(r, g, b);
        a = a < 10 ? 0 : Math.min(255, Math.round((a - 10) * 255 / 245)); // drop near-black noise
        const k = a ? 255 / Math.max(r, g, b, 1) : 0;
        out[q] = Math.min(255, Math.round(r * k)); out[q + 1] = Math.min(255, Math.round(g * k)); out[q + 2] = Math.min(255, Math.round(b * k)); out[q + 3] = a;
    }
    const dest = path.join(OUT_DIR, `${slug}.webp`);
    await sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).webp({ quality: 72, alphaQuality: 70, effort: 6, smartSubsample: true }).toFile(dest);
    return dest;
}

const [mode, ...rest] = process.argv.slice(2);
if (mode === "generate") {
    const key = resolveKey();
    if (!key) throw new Error("OPENAI_API_KEY not found");
    const only = rest.includes("--only") ? rest[rest.indexOf("--only") + 1] : "";
    const n = rest.includes("--n") ? Number(rest[rest.indexOf("--n") + 1]) : 2;
    const jobs = JOBS.filter((job) => !only || only.split(",").includes(job.slug));
    const results = await Promise.allSettled(jobs.map((job) => generate(job, key, n)));
    results.forEach((r, i) => console.log(jobs[i].slug, r.status === "fulfilled" ? `${r.value} image(s)` : r.reason.message));
} else if (mode === "key") {
    for (const pick of rest) {
        const [slug, index] = pick.split("=");
        console.log(await keyPlate(slug, Number(index ?? 0)));
    }
} else {
    console.log("usage: generate [--only a,b] [--n 2] | key slug=index ...");
}
