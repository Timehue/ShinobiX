// Generate the Elemental Relic Dungeon room paintings (docs/elemental-relic-dungeons-plan.md, Art).
//
//   node scripts/gen-elemental-dungeon-art.mjs [--only Fire] [--role gate] [--dry-run] [--package-only]
//
// Each room is an OpenAI images/edits (gpt-image-2) repaint of the Hollow Gate
// crypt painting it replaces on the floor, so the footprint, the rock lip and the
// doorway gaps stay where shared/elemental-dungeon-floor.ts expects them. Its
// -sealed copy is then made from the new painting with the same prompt Hollow
// Gate used (art-source/hollow-gate-cavern-chambers.json). The source is placed
// on a black letterbox canvas at a known rectangle and the result is cut back
// from that same rectangle, so no band detection is needed.
//
// Raw PNGs go to .ci-evidence/elemental-dungeon-art/ (gitignored); the shipped
// WebPs to shinobij.client/public/underground/relic-<element>-<role>-v1[-sealed].webp.
// OPENAI_API_KEY resolves from env or the worktree/main shinobij.client/.env (untracked).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = path.join(ROOT, "shinobij.client", "public");
const RAW = path.join(ROOT, ".ci-evidence", "elemental-dungeon-art");

function resolveKey() {
    if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY.trim();
    for (const envPath of [path.join(ROOT, "shinobij.client", ".env"), "C:/Users/Tyler R/source/repos/NinjaK/shinobij.client/.env"]) {
        if (!fs.existsSync(envPath)) continue;
        for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
            const m = line.match(/^OPENAI_API_KEY\s*=\s*(.+)$/);
            if (m) return m[1].trim().replace(/^["']|["']$/g, "");
        }
    }
    return "";
}

// Prefab shapes: the shipped size, the canvas sent to the model, and where the room sits on it.
const SHAPES = {
    hall: { size: [2100, 700], canvas: [1536, 1024], rect: { left: 0, top: 256, width: 1536, height: 512 } },
    room: { size: [980, 700], canvas: [1536, 1024], rect: { left: 68, top: 12, width: 1400, height: 1000 } },
    small: { size: [700, 700], canvas: [1024, 1024], rect: { left: 0, top: 0, width: 1024, height: 1024 } },
    tile: { size: [256, 256], canvas: [1024, 1024], rect: { left: 0, top: 0, width: 1024, height: 1024 }, unsealed: true },
};

// The crypt painting each floor room repaints (the same one DungeonMap borrows today).
const ROLES = {
    gate: { base: "crypt-threshold-hall-v1", shape: "hall", brief: "the ENTRANCE HALL of the dungeon: a long processional gallery where the visitor arrives, worn flagstones down its length, two weathered guardian statues' plinths near the ends." },
    card: { base: "crypt-reliquary-room-a-v1", shape: "room", brief: "the CARD SHRINE: a guardian's reliquary with a low stone offering altar tucked into the north-west CORNER (never in front of a doorway) holding a few scattered painted cards and an incense bowl. The doorway gaps are at the middle of each of the four edges and stay completely clear." },
    beast: { base: "crypt-kennels-room-b-v1", shape: "room", brief: "the BEAST DEN: a guardian beast's lair, deep claw marks scored into the floor, a heap of old bones and straw in one corner, a broken iron chain anchored to the wall." },
    side: { base: "crypt-ossuary-small-v1", shape: "small", brief: "a small WARD CHAMBER: a quiet side cave with a carved elemental ward stone standing against one wall and a few offering candles." },
    passage: { base: "crypt-threshold-passage-v1", shape: "tile", brief: "ONE square cell of a narrow stone PASSAGE: worn flagstones run straight across the middle half from the left edge to the right edge, open at both edges; rough natural rock fills the top quarter and the bottom quarter. Keep that layout exactly. Plain and even: no lanterns, no candles, no light pools, no objects, no vignette." },
    sanctum: { base: "crypt-sanctum-arena-v1", shape: "hall", brief: "the BOSS SANCTUM: a grand arena hall where the dungeon's Warden waits, a large carved elemental seal inlaid in the middle of the floor (flat, part of the floor, never blocking movement), braziers at the corners." },
};

const ELEMENTS = {
    Fire: "EMBER CRYPT (fire nature): blackened basalt flagstones split by thin glowing molten-orange seams, scorch marks and soot, iron braziers with low flames, drifting embers, hot red-orange light pooling on the floor, deep smoky shadows.",
    Water: "DROWNED CRYPT (water nature): wet slate-blue flagstones glistening with a thin film of water, shallow puddles and runnels (the floor stays fully walkable), dripping moss and pale shells along the edges, cold teal-green lantern light, drifting mist.",
    Wind: "HOWLING CRYPT (wind nature): pale wind-scoured grey limestone flagstones, swirling drifts of dust and dry leaves blown into curves, torn paper prayer streamers along the edges, cool silver-white light falling through cracks above, airy and cold.",
    Earth: "BEDROCK CRYPT (earth nature): heavy ochre and umber bedrock slabs, thick old roots pushing through cracks, packed clay and gravel, tumbled boulders hugging the edges, warm amber lantern light, a dusty heavy atmosphere.",
    Lightning: "STORM CRYPT (lightning nature): dark charcoal slate flagstones etched with faint branching blue-white scorch traces, copper lightning rods and green-patinated metal fittings along the edges, crackling violet-blue light and a few small sparks, dramatic cold contrast.",
};

// A Warden's standee is named after the boss (the VN actor map wants the speaker's name in the file).
const STANDEE = { Fire: "cinder-warden", Water: "drowned-warden", Wind: "howling-warden", Earth: "bedrock-warden", Lightning: "thunder-warden" };

const SEALED_PROMPT = "Edit this hand-painted top-down RPG floor map. Keep EVERYTHING exactly the same: same camera, same floor, same lighting, same objects in the same places, same colours, same size and framing (any black letterbox stays black). The ONLY change: every doorway gap in the outer rock edge (the openings where the floor runs out to the edge of the room, often with a threshold stone or framing stones) is closed up with solid natural rock, continuing the rock edge on either side so the edge runs unbroken around the whole room. Do not add any new object, lantern, candle or light. No text.";

function repaintPrompt(element, role) {
    return [
        "Repaint this hand-painted top-down RPG GAMEPLAY FLOOR MAP for a dark fantasy shinobi RPG in a new theme.",
        "KEEP EXACTLY: the camera (strictly straight overhead orthographic, no perspective, no visible vertical faces), the room footprint, the thin rock lip around the edge, and every doorway gap in that lip in exactly the same place and width (never close, move or add a doorway). Any pure black letterbox outside the room stays pure flat black (#000000).",
        "The floor stays open, level and walkable; set dressing only hugs the corners and edges and never blocks a doorway or the middle.",
        "Same hand-painted finish, detail and material scale as the input. No characters, no creatures, no text, no letters, no logos, no UI, no grid lines, no frame.",
        `This room is ${ROLES[role].brief}`,
        `Theme: ${ELEMENTS[element]}`,
    ].join(" ");
}

async function canvasFor(file, shape) {
    const { canvas: [w, h], rect } = SHAPES[shape];
    const inner = await sharp(file).resize(rect.width, rect.height, { fit: "fill" }).png().toBuffer();
    return sharp({ create: { width: w, height: h, channels: 3, background: "#000000" } }).composite([{ input: inner, left: rect.left, top: rect.top }]).png().toBuffer();
}

/**
 * gpt-image-2 refuses a transparent background, so icons are painted on flat
 * magenta and keyed out here: alpha from the distance to #FF00FF, and the pink
 * spill left on the soft edge pulled back toward the pixel's own green.
 */
async function keyOutMagenta(png, neutralPurple = false) {
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const magenta = Math.min(r, b) - g; // high only for pink-magenta
        const a = Math.max(0, Math.min(1, 1 - (magenta - 60) / 120));
        data[i + 3] = Math.round(255 * a);
        // A soft edge that leans pink took its colour from the backdrop (the
        // model tints pale wisps lavender): show it at its own brightness,
        // without hue. Teal spray, fire and blue lightning never lean pink.
        // The Wind set has no purple of its own, but the model paints its pale
        // wind lavender over the backdrop even where it is solid: grey all of it.
        if ((a < 1 || neutralPurple) && magenta > 0) {
            const grey = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
            data[i] = data[i + 1] = data[i + 2] = grey;
        }
    }
    return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

async function edit(key, png, prompt, size, label) {
    const form = new FormData();
    form.append("model", "gpt-image-2");
    form.append("prompt", prompt);
    form.append("size", size);
    form.append("quality", "high");
    form.append("n", "1");
    form.append("image[]", new Blob([png], { type: "image/png" }), "input.png");
    // This offline generator intentionally sends its curated prompt, the game's own art and the configured key to OpenAI.
    const res = await fetch("https://api.openai.com/v1/images/edits", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form });
    if (!res.ok) throw new Error(`${label}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
    const b64 = (await res.json())?.data?.[0]?.b64_json;
    if (!b64) throw new Error(`${label}: no image in response`);
    return Buffer.from(b64, "base64");
}

async function packageOne(rawFile, shape, out) {
    const { canvas: [w, h], rect, size } = SHAPES[shape];
    const meta = await sharp(rawFile).metadata();
    const sx = meta.width / w, sy = meta.height / h;
    const crop = { left: Math.round(rect.left * sx), top: Math.round(rect.top * sy), width: Math.round(rect.width * sx), height: Math.round(rect.height * sy) };
    if (shape === "hall") {
        // The model sometimes paints a hall's band taller than asked; keep the rows it lit.
        const { data, info } = await sharp(rawFile).greyscale().raw().toBuffer({ resolveWithObject: true });
        const lit = (y) => { let sum = 0; for (let x = 0; x < info.width; x += 1) sum += data[y * info.width + x]; return sum / info.width > 10; };
        let top = 0, bottom = info.height - 1;
        while (top < bottom && !lit(top)) top += 1;
        while (bottom > top && !lit(bottom)) bottom -= 1;
        Object.assign(crop, { left: 0, top, width: info.width, height: bottom - top + 1 });
    }
    await sharp(rawFile).extract(crop).resize(size[0], size[1], { fit: "fill" }).webp({ quality: 74, effort: 6 }).toFile(out);
}

const args = process.argv.slice(2);
const arg = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : "");
const onlyElement = arg("--only"), onlyRole = arg("--role");
const jobs = [];
for (const element of Object.keys(ELEMENTS)) {
    if (onlyElement && element !== onlyElement) continue;
    for (const role of Object.keys(ROLES)) {
        if (onlyRole && role !== onlyRole) continue;
        const name = `relic-${element.toLowerCase()}-${role}-v1`;
        jobs.push({ element, role, name, shape: ROLES[role].shape });
    }
}
fs.mkdirSync(RAW, { recursive: true });
if (args.includes("--manifest")) {
    // The art-source receipt scripts/verify-dist.mjs reads (RELIC_ART_FILES): every shipped file, its recipe and bytes.
    const records = [];
    const add = (output, from, recipe) => {
        const file = path.join(PUBLIC, output);
        if (!fs.existsSync(file)) throw new Error(`missing ${output}`);
        records.push({ output: `shinobij.client/public/${output}`, from, recipe, bytes: fs.statSync(file).size });
    };
    for (const element of Object.keys(ELEMENTS)) {
        const slug = element.toLowerCase();
        for (const [role, def] of Object.entries(ROLES)) {
            add(`underground/relic-${slug}-${role}-v1.webp`, `underground/${def.base}.webp`, "repaint");
            if (!SHAPES[def.shape].unsealed) add(`underground/relic-${slug}-${role}-v1-sealed.webp`, `underground/relic-${slug}-${role}-v1.webp`, "sealed");
        }
        add(`items/dungeon-key-${slug}-v1.webp`, "items/starter-dungeon-key-v2.webp", "repaint on magenta, keyed");
        add(`scenes/story/cinematic/side-stories/relic-${slug}-intro-v1.webp`, "scenes/story/cinematic/side-stories/craft-dungeon-<biome>.webp", "intro repaint, letterboxed");
        for (const marker of ["card", "beast", "ward", "sanctum"]) {
            add(`underground/relic-${slug}-marker-${marker}-v1.webp`, "underground/cavern-prop-shrine-v1.webp", "marker on magenta, keyed");
        }
        add(`combat-actors/relic/${slug}-warden-idle.webp`, "src/assets/combat-actors/bosses/tower-armored-boss-idle.webp", "repaint on magenta, keyed");
        add(`portraits/cinematic/relic/${STANDEE[element]}.webp`, `combat-actors/relic/${slug}-warden-idle.webp`, "standee on magenta, keyed");
        for (const form of ["stance", "charge", "burn"]) {
            add(`combat-actors/relic/${slug}-${form}-idle.webp`, `combat-actors/relic/${slug}-warden-idle.webp`, "form edit on magenta, keyed");
            add(`portraits/cinematic/relic/${slug}-${form}.webp`, `portraits/cinematic/relic/${STANDEE[element]}.webp`, "form edit on magenta, keyed");
        }
    }
    const manifest = {
        description: "Elemental Relic Dungeon art (docs/elemental-relic-dungeons-plan.md, Built in Phase 6): five room sets with sealed copies and a passage, five key icons, five Wardens with three forms each, five intro scenes, and four map markers per element (card altar, beast mark, ward stone, Warden's seal).",
        tool: "OpenAI images/edits, gpt-image-2, quality high. Made by scripts/gen-elemental-dungeon-art.mjs; re-run with --manifest after any change.",
        totalBytes: records.reduce((sum, r) => sum + r.bytes, 0),
        records,
    };
    fs.writeFileSync(path.join(ROOT, "shinobij.client", "art-source", "elemental-relic-dungeons.json"), JSON.stringify(manifest, null, 2) + "\n");
    console.log(`${records.length} files, ${manifest.totalBytes} B`);
    process.exit(0);
}
if (args.includes("--sheet")) {
    // Review sheet per element: each room beside its sealed copy, in .ci-evidence/.
    for (const element of new Set(jobs.map((j) => j.element))) {
        const W = 700, parts = [];
        let y = 0;
        for (const job of jobs.filter((j) => j.element === element)) {
            const files = [`${job.name}.webp`, `${job.name}-sealed.webp`].map((f) => path.join(PUBLIC, "underground", f)).filter((f) => fs.existsSync(f));
            let rowH = 0;
            for (const [i, f] of files.entries()) {
                const buf = await sharp(f).resize(job.shape === "tile" ? 256 : W).toBuffer();
                rowH = Math.max(rowH, (await sharp(buf).metadata()).height);
                parts.push({ input: buf, left: i * (W + 8), top: y });
            }
            y += rowH + 8;
        }
        const out = path.join(ROOT, ".ci-evidence", `relic-${element.toLowerCase()}-sheet.jpg`);
        await sharp({ create: { width: 2 * W + 8, height: y, channels: 3, background: "#333333" } }).composite(parts).jpeg({ quality: 80 }).toFile(out);
        console.log(out);
    }
    process.exit(0);
}
const key = resolveKey();
if (args.includes("--bosses")) {
    // Each element's Warden keeps the Dungeon Warden's armored body
    // (src/assets/combat-actors/bosses/tower-armored-boss-idle.webp) so it still
    // reads as the same foe, re-forged in its nature. The battle sprite comes
    // first; the standing portrait is painted from it, and each form
    // (api/dungeon/_elemental-bosses.ts) is an edit of those two.
    const BOSSES = {
        Fire: { look: "CINDER WARDEN: armor of blackened basalt plates split by glowing molten-orange seams, horned helm with burning orange eyes, a heavy greatsword with a glowing red-hot edge, embers drifting off the shoulders.",
            forms: { stance: "BASALT MANTLE: a thick shell of cooled black obsidian rock has grown over the armor like a fortress, the molten seams dimmed to a dull glow, a defensive guarded stance.",
                charge: "KINDLED CORE: the chest plate has cracked open on a blazing white-orange core, flames pour along the arms into the raised greatsword, which burns with fire.",
                burn: "CINDER UNBOUND: the whole figure is wreathed in roaring flames, armor glowing red-hot and crumbling into embers, a cloak of fire and ash streaming behind." } },
        Water: { look: "DROWNED WARDEN: corroded sea-green bronze armor crusted with barnacles and pale shells, dripping water, horned helm with cold teal glowing eyes, a heavy greatsword with a wave-worn blade, strands of kelp hanging from the plates.",
            forms: { stance: "STILL DEPTHS: a calm sheath of clear rippling water flows over the armor like a second skin, a faint pale moonlit glow, a defensive guarded stance.",
                charge: "RISING TIDE: water surges up around the body in a spiralling column, the greatsword raised and streaming with a churning wave, white foam and spray.",
                burn: "MAELSTROM HEART: a roaring whirlpool vortex wraps the whole figure, armor plates torn loose and orbiting in the current, glowing teal eyes blazing." } },
        Wind: { look: "HOWLING WARDEN: pale silver-white armor with swept, blade-like plates, torn grey cloth streamers whipping in the wind, horned helm with cold white glowing eyes, a long curved greatsword, dust and leaves swirling at the feet.",
            forms: { stance: "VEIL OF GALES: a translucent sphere of spiralling wind and blown leaves surrounds the body like a shield, a defensive guarded stance.",
                charge: "EYE OF THE STORM: the body crouches at the still centre of a tight vortex, the greatsword drawn back and humming with condensed white wind blades.",
                burn: "SHRIEKING CYCLONE: a violent cyclone tears around the whole figure, cloth shredding into streamers, armor edges glowing white, debris hurled outward." } },
        Earth: { look: "BEDROCK WARDEN: massive armor of ochre and umber stone slabs fitted like masonry, roots and moss in the cracks, horned helm with warm amber glowing eyes, a huge stone-bladed greatsword, crumbs of rock falling from the joints.",
            forms: { stance: "BEDROCK BASTION: the stone armor has thickened into a fortress-like shell of layered rock and crystal-free boulders, a defensive guarded stance, planted feet sunk into the ground.",
                charge: "TECTONIC WRATH: the ground cracks open beneath the feet with glowing amber fissures, rock fragments lifted into the air around the raised stone greatsword.",
                burn: "AVALANCHE BODY: the armor breaks apart into a churning landslide of boulders around a glowing amber core, rocks tumbling off the shoulders and back." } },
        Lightning: { look: "THUNDER WARDEN: dark charcoal armor with copper fittings and green patina, copper lightning-rod spikes on the shoulders, horned helm with crackling blue-white glowing eyes, a greatsword with a jagged copper edge, small sparks along the plates.",
            forms: { stance: "GROUNDED COIL: coils of copper wire wrap the armor and run into the ground, a faint steady blue glow along them, a defensive guarded stance.",
                charge: "GATHERING THUNDERHEAD: a small dark storm cloud gathers over the helm, blue-white lightning arcs between the shoulder spikes into the raised greatsword.",
                burn: "OVERLOADED STORM HEART: the chest plate is blown open on a blinding blue-white core, violent lightning bolts burst out of every joint, armor scorched and smoking." } },
    };
    const BG = "Keep the character in diffuse, white-balanced daylight, with a clean dark contour. No yellow wash, luminous rim or halo. Keep any colored light inside the elemental details. The background stays one perfectly flat solid magenta (#FF00FF) everywhere outside the figure: no floor, no shadow, no glow spilling onto it, no gradient. Use no pink or magenta anywhere on the figure. No text, no frame.";
    const spriteDir = path.join(PUBLIC, "combat-actors", "relic"), portraitDir = path.join(PUBLIC, "portraits", "cinematic", "relic");
    fs.mkdirSync(spriteDir, { recursive: true }); fs.mkdirSync(portraitDir, { recursive: true });
    const onMagenta = async (file, w, h) => sharp({ create: { width: w, height: h, channels: 3, background: "#ff00ff" } })
        .composite([{ input: await sharp(file).resize(w, h, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer() }]).png().toBuffer();
    const once = async (raw, make) => { if (!fs.existsSync(raw)) fs.writeFileSync(raw, await make()); return raw; };
    let bad = 0;
    for (const [element, boss] of Object.entries(BOSSES)) {
        if (onlyElement && element !== onlyElement) continue;
        const slug = element.toLowerCase();
        try {
            const sprite = await once(path.join(RAW, `${slug}-warden-sprite.png`), async () => edit(key,
                await onMagenta(path.join(ROOT, "shinobij.client", "src", "assets", "combat-actors", "bosses", "tower-armored-boss-idle.webp"), 1024, 1024),
                `Repaint this game battle sprite as a new boss. Keep EXACTLY the same armored body, pose, facing, proportions, framing and size in the frame, and the same hand-painted dark fantasy finish. Only the materials, colours and elemental details change. The boss is the ${boss.look} ${BG}`,
                "1024x1024", `${slug} sprite`));
            const portrait = await once(path.join(RAW, `${slug}-warden-portrait.png`), async () => edit(key,
                await onMagenta(sprite, 1024, 1536),
                `Paint a full-body character standee of this exact boss for a visual novel scene: the same character, armor, helm, eyes, greatsword and colours as the input, standing tall and filling the frame from helm to boots, three-quarter view, richly detailed hand-painted dark fantasy finish at much higher detail than the small input. ${BG}`,
                "1024x1536", `${slug} portrait`));
            await sharp(await keyOutMagenta(fs.readFileSync(sprite), element === "Wind")).resize(384, 384).webp({ quality: 84, alphaQuality: 90 }).toFile(path.join(spriteDir, `${slug}-warden-idle.webp`));
            await sharp(await keyOutMagenta(fs.readFileSync(portrait), element === "Wind")).resize(600, 900).webp({ quality: 72, alphaQuality: 85, effort: 6 }).toFile(path.join(portraitDir, `${STANDEE[element]}.webp`));
            for (const [form, look] of Object.entries(boss.forms)) {
                const formSprite = await once(path.join(RAW, `${slug}-${form}-sprite.png`), async () => edit(key, fs.readFileSync(sprite),
                    `Edit this boss battle sprite into its transformed form. Keep the same character, pose, facing, framing and size in the frame. The transformation: ${look} ${BG}`, "1024x1024", `${slug} ${form} sprite`));
                const formPortrait = await once(path.join(RAW, `${slug}-${form}-portrait.png`), async () => edit(key, fs.readFileSync(portrait),
                    `Edit this boss standee into its transformed form. Keep the same character, pose, framing and size in the frame. The transformation: ${look} ${BG}`, "1024x1536", `${slug} ${form} portrait`));
                await sharp(await keyOutMagenta(fs.readFileSync(formSprite), element === "Wind")).resize(384, 384).webp({ quality: 84, alphaQuality: 90 }).toFile(path.join(spriteDir, `${slug}-${form}-idle.webp`));
                await sharp(await keyOutMagenta(fs.readFileSync(formPortrait), element === "Wind")).resize(600, 900).webp({ quality: 72, alphaQuality: 85, effort: 6 }).toFile(path.join(portraitDir, `${slug}-${form}.webp`));
            }
            console.log(`boss ${element} done`);
        } catch (err) { bad += 1; console.error(`FAIL boss ${element}: ${String(err).slice(0, 300)}`); }
    }
    process.exit(bad ? 1 : 0);
}
// Shared by --intros and --markers: a small worker pool, three requests at a time.
async function pool(tasks) {
    let bad = 0;
    const queue = [...tasks];
    await Promise.all([0, 1, 2].map(async () => {
        while (queue.length) {
            const task = queue.shift();
            for (let attempt = 1; attempt <= 3; attempt += 1) {
                try { await task.run(); console.log(`${task.label} done`); break; }
                catch (err) {
                    if (attempt === 3) { bad += 1; console.error(`FAIL ${task.label}: ${String(err).slice(0, 300)}`); }
                    else await new Promise((r) => setTimeout(r, 5000 * attempt));
                }
            }
        }
    }));
    return bad;
}
const ACCENT = {
    Fire: "molten-orange glowing seams, embers and blackened basalt",
    Water: "sea-green bronze, dripping water, shells and cold teal light",
    Wind: "pale silver-white stone, swirling dust and leaves, torn grey paper streamers",
    Earth: "ochre and umber rock, roots and moss, warm amber light",
    Lightning: "charcoal slate with copper and green patina, crackling blue-white sparks",
};
if (args.includes("--intros")) {
    // The five intro scenes (the VN backdrop of each dungeon): repaints of the
    // biome vault painting each dungeon grew out of, so the framing and finish
    // match the rest of the side stories. Letterboxed to the model's canvas.
    const INTROS = {
        Fire: ["volcano", "the sealed outer gate of the EMBER CRYPT dug into a volcanic slope: a tall basalt door framed by glowing molten-orange cracks, heat haze and drifting embers, iron braziers burning either side, a lone key slot in the door glowing red."],
        Water: ["snow", "the sealed outer gate of the DROWNED CRYPT at the foot of a glacier: a sea-green bronze door crusted with shells, meltwater pouring down a stair carved into the ice and pooling on the threshold, cold teal lantern light, a key slot in the door dripping water."],
        Wind: ["forest", "the sealed outer gate of the HOWLING CRYPT high on a windswept cliff among giant tree roots: a pale silver-white stone door, torn paper prayer streamers whipping in the wind, wind chimes, swirling leaves, a key slot in the door humming with silver light."],
        Earth: ["central", "the sealed outer gate of the BEDROCK CRYPT under old ruins: a massive ochre stone door between cracked pillars, thick roots pushing through the masonry, tumbled boulders, warm amber lantern light, a key slot in the door glowing amber."],
        Lightning: ["shadow", "the sealed outer gate of the STORM CRYPT on a dark storm-lashed ridge: a black slate shrine door with copper lightning rods and green patina, violet-blue lightning in the clouds above, small sparks crawling on the copper, a key slot in the door crackling blue-white."],
    };
    const dir = path.join(PUBLIC, "scenes", "story", "cinematic", "side-stories");
    const bad = await pool(Object.entries(INTROS).filter(([element]) => !onlyElement || element === onlyElement).map(([element, [biome, look]]) => ({
        label: `intro ${element}`,
        run: async () => {
            const raw = path.join(RAW, `relic-${element.toLowerCase()}-intro.png`);
            const band = { left: 0, top: 80, width: 1536, height: 864 };
            if (!fs.existsSync(raw)) {
                const inner = await sharp(path.join(dir, `craft-dungeon-${biome}.webp`)).resize(band.width, band.height, { fit: "fill" }).png().toBuffer();
                const input = await sharp({ create: { width: 1536, height: 1024, channels: 3, background: "#000000" } }).composite([{ input: inner, left: band.left, top: band.top }]).png().toBuffer();
                fs.writeFileSync(raw, await edit(key, input,
                    `Repaint this visual novel background for a dark fantasy shinobi RPG as a new location. Keep the same eye-level cinematic camera, wide framing, depth and richly detailed hand-painted finish. The pure black bars above and below stay pure flat black (#000000). No characters, no creatures, no text, no letters, no logos, no UI, no frame. The location is ${look}`,
                    "1536x1024", `intro ${element}`));
            }
            const meta = await sharp(raw).metadata();
            const s = meta.width / 1536;
            await sharp(raw).extract({ left: 0, top: Math.round(band.top * s), width: meta.width, height: Math.round(band.height * s) })
                .resize(1672, 941, { fit: "fill" }).webp({ quality: 70, effort: 6 }).toFile(path.join(dir, `relic-${element.toLowerCase()}-intro-v1.webp`));
        },
    })));
    process.exit(bad ? 1 : 0);
}
if (args.includes("--markers")) {
    // The map's fight and ward markers (DungeonMap.tsx): small painted floor
    // props in the cavern-prop style, one set per element, cut out on magenta.
    const MARKERS = {
        card: "the CARD GUARDIAN'S ALTAR: a low square stone altar with a fanned spread of painted playing cards on top and a small candle.",
        beast: "the BEAST GUARDIAN'S MARK: a carved stone beast-head totem rising from a ring of old bones, with a broken iron chain coiled at its base.",
        ward: "an ELEMENTAL WARD STONE: a short upright carved standing stone with a glowing elemental sigil on its face and a few offering candles at its foot.",
        sanctum: "the WARDEN'S SEAL: a round flat stone seal set into the floor, carved with a horned helm and an elemental sigil, its grooves glowing.",
    };
    const dir = path.join(PUBLIC, "underground");
    const tasks = [];
    for (const element of Object.keys(ACCENT)) {
        if (onlyElement && element !== onlyElement) continue;
        for (const [marker, look] of Object.entries(MARKERS)) {
            if (onlyRole && marker !== onlyRole) continue;
            const slug = element.toLowerCase();
            tasks.push({
                label: `marker ${element} ${marker}`,
                run: async () => {
                    const raw = path.join(RAW, `relic-${slug}-marker-${marker}.png`);
                    if (!fs.existsSync(raw)) {
                        const prop = await sharp(path.join(dir, "cavern-prop-shrine-v1.webp")).resize(1024, 1024).png().toBuffer();
                        const input = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: "#ff00ff" } }).composite([{ input: prop }]).png().toBuffer();
                        fs.writeFileSync(raw, await edit(key, input,
                            `Paint a new game map prop in exactly the style of this one: the same high top-down three-quarter camera, the same size in the frame, centred, the same hand-painted dark fantasy finish and soft contact shadow on a small patch of floor beneath it. The prop is ${look} Its materials: ${ACCENT[element]}. The background stays one perfectly flat solid magenta (#FF00FF) everywhere outside the prop and its floor patch: no glow spilling onto it, no gradient. Use no pink or magenta anywhere on the prop. No text, no frame.`,
                            "1024x1024", `marker ${element} ${marker}`));
                    }
                    await sharp(await keyOutMagenta(fs.readFileSync(raw), element === "Wind")).resize(256, 256)
                        .webp({ quality: 82, alphaQuality: 90, effort: 6 }).toFile(path.join(dir, `relic-${slug}-marker-${marker}-v1.webp`));
                },
            });
        }
    }
    process.exit((await pool(tasks)) ? 1 : 0);
}
if (args.includes("--keys")) {
    // The five key icons: repaints of the old Dungeon Key, same pose and framing, transparent.
    const KEY_LOOKS = {
        Fire: "EMBER KEY: blackened iron with glowing molten-orange cracks and a small flame motif in the bow, red cord tassel, warm ember glow.",
        Water: "TIDE KEY: dark sea-green bronze beaded with water droplets, a wave motif in the bow, teal cord tassel, cool aqua glow.",
        Wind: "GALE KEY: pale silver-white metal, a swirling wind motif in the bow, light grey-white cord tassel fluttering, soft silver glow.",
        Earth: "STONE KEY: carved from one piece of ochre-brown rock with amber veins, a mountain motif in the bow, brown cord tassel, warm amber glow.",
        Lightning: "STORM KEY: copper with green patina, a lightning-bolt motif in the bow, violet cord tassel, crackling blue-white sparks.",
    };
    let bad = 0;
    for (const [element, look] of Object.entries(KEY_LOOKS)) {
        if (onlyElement && element !== onlyElement) continue;
        const raw = path.join(RAW, `dungeon-key-${element.toLowerCase()}-v1.png`), out = path.join(PUBLIC, "items", `dungeon-key-${element.toLowerCase()}-v1.webp`);
        try {
            if (!fs.existsSync(raw)) {
                const keyArt = await sharp(path.join(PUBLIC, "items", "starter-dungeon-key-v2.webp")).resize(1024, 1024).png().toBuffer();
                const input = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: "#ff00ff" } }).composite([{ input: keyArt }]).png().toBuffer();
                const prompt = `Repaint this game item icon as a new variant. Keep EXACTLY the same key silhouette, diagonal pose, framing, size in the frame and hand-painted RPG icon finish. The background stays one perfectly flat solid magenta (#FF00FF) everywhere outside the key: no shadow, no glow spilling onto it, no gradient, no texture. No text, no frame. Use no pink or magenta anywhere on the key itself. The key is the ${look}`;
                fs.writeFileSync(raw, await edit(key, input, prompt, "1024x1024", element));
            }
            await sharp(await keyOutMagenta(fs.readFileSync(raw))).resize(320, 320).webp({ quality: 86, alphaQuality: 90 }).toFile(out);
            console.log(out);
        } catch (err) { bad += 1; console.error(`FAIL key ${element}: ${String(err).slice(0, 300)}`); }
    }
    process.exit(bad ? 1 : 0);
}
if (!args.includes("--dry-run") && !args.includes("--package-only") && !key) { console.error("No OPENAI_API_KEY found."); process.exit(1); }

let failed = 0;
async function run(job) {
    const raw = path.join(RAW, `${job.name}.png`), rawSealed = path.join(RAW, `${job.name}-sealed.png`);
    const out = path.join(PUBLIC, "underground", `${job.name}.webp`), outSealed = path.join(PUBLIC, "underground", `${job.name}-sealed.webp`);
    const size = SHAPES[job.shape].canvas.join("x");
    if (args.includes("--dry-run")) { console.log(`${job.name} <- ${ROLES[job.role].base} (${size})`); return; }
    for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
            if (!args.includes("--package-only")) {
                if (!fs.existsSync(raw)) {
                    const input = await canvasFor(path.join(PUBLIC, "underground", `${ROLES[job.role].base}.webp`), job.shape);
                    fs.writeFileSync(raw, await edit(key, input, repaintPrompt(job.element, job.role), size, job.name));
                    console.log(`painted ${job.name}`);
                }
                if (!SHAPES[job.shape].unsealed && !fs.existsSync(rawSealed)) {
                    fs.writeFileSync(rawSealed, await edit(key, fs.readFileSync(raw), SEALED_PROMPT, size, `${job.name}-sealed`));
                    console.log(`sealed  ${job.name}`);
                }
            }
            if (fs.existsSync(raw)) await packageOne(raw, job.shape, out);
            if (fs.existsSync(rawSealed)) await packageOne(rawSealed, job.shape, outSealed);
            return;
        } catch (err) {
            if (attempt === 3) { failed += 1; console.error(`FAIL ${job.name}: ${String(err).slice(0, 300)}`); }
            else await new Promise((r) => setTimeout(r, 5000 * attempt));
        }
    }
}
const queue = [...jobs];
await Promise.all([0, 1, 2].map(async () => { while (queue.length) await run(queue.shift()); }));
console.log(`done: ${jobs.length - failed} ok, ${failed} failed`);
if (failed) process.exitCode = 1;
