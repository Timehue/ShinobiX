// node --import tsx scripts/bake-post-gestures.mjs
// Cut the game's painted front poses into registered parts. Keeping everything
// on the source pixel grid preserves the embroidery and the grounded silhouette.
// The client moves the parts, so a new action never needs 98 new sprite sheets.
import { NPC_VILLAGE_ROSTER } from '../shared/npc-village-roster.ts';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import excluded from '../shared/world-gesture-exclusions.json' with { type: 'json' };

const root = new URL('../shinobij.client/public/world-figures/', import.meta.url);
const input = new URL('v1/', root);
const output = new URL('gestures/', root);
const index = new URL('../../src/data/post-joints.json', root);
const clamp = x => Math.max(0, Math.min(1, x));
const fit = {
    // Shoulder, elbow and cuff heights in hundredths. Long sleeves, plate
    // and high belts need different joints even on people of the same height.
    'iron-pilgrim-daigo': [31, 45, 64],
    'ashbound-slag': [27, 42, 61],
    'ashenleaf-defender': [33, 45, 61],
    'elder-mori': [30, 46, 66],
    'elder-vanta': [29, 45, 65],
    'chronicle-scribe': [31, 46, 66],
    'coast-sovereign-smith': [30, 45, 66],
    'coast-sovereign-artificer': [29, 45, 64],
    'coast-veil-gambler': [30, 45, 66],
    'coast-wild-beastkeeper': [32, 46, 64],
    'coast-wild-tracker': [30, 47, 63],
    'pet-mentor-tomoe': [31, 45, 63],
    'coast-nameless-exile': [30, 45, 63],
    'cinderhold-nyra': [30, 46, 66],
    'cinderhold-hayate': [30, 45, 63],
    'cinderhold-sayo': [29, 44, 62],
    'cinderhold-kairo': [30, 45, 63],
    'cinderhold-seiran': [32, 47, 66],
    'cinderhold-jiro': [30, 44, 61],
    'cinderhold-riven': [31, 45, 64],
    'cinderhold-renji': [29, 44, 62],
    'cinderhold-roy': [29, 43, 61],
    'cinderhold-reika': [31, 46, 65],
    'cinderhold-veyl': [30, 45, 62],
    'courier': [28, 42, 62],
    'medic': [31, 46, 66],
    'merchant': [29, 45, 65],
    'tracker': [30, 45, 63],
    'angler': [30, 46, 65],
    'wandering-sage': [32, 47, 65],
    'rival-miner': [31, 46, 66],
    'storm-caller-ryn': [28, 43, 61],
    'mapless-ojii': [30, 44, 64],
    'blade-keeper-hana': [28, 43, 62],
    'captain-yura': [31, 47, 65],
    'sage': [30, 45, 64],
    'duel-broker-kesshi': [29, 45, 64],
};

// Painted eye level for unobstructed faces. Leave helmets, masks and heavy
// hoods alone. Centre adjustment is for portraits that face slightly off-axis.
const eyes = {
    'pet-mentor-tomoe': [17], 'cinderhold-jiro': [17], 'courier': [13, 1],
    'chronicle-scribe': [18], 'medic': [18], 'elder-vanta': [14], 'elder-sova': [17],
    'coast-sovereign-smith': [15], 'coast-sovereign-artificer': [14], 'captain-yura': [17],
    'cinderhold-suiren': [15], 'cinderhold-daigo': [10], 'cinderhold-ayame': [17],
    'cinderhold-nyra': [14], 'cinderhold-raku': [14], 'cinderhold-reika': [17],
    'cinderhold-akari': [15], 'cinderhold-kaien': [14], 'cinderhold-mizuki': [17],
    'cinderhold-kairo': [15, 1], 'cinderhold-riven': [14], 'underground-medic': [17],
    'mapless-ojii': [16], 'lantern-warden-mei': [19], 'toma-reed': [14],
};
const scarves = {
    // x/y of the root and the end of the wind-blown cloth or locks.
    courier: [-.07, .12, .2], 'cinderhold-hayate': [.083, .21, .282],
    'cinderhold-nyra': [-.078, .135, .274], 'cinderhold-kairo': [-.09, .14, .235],
};

function cut(data, w, h, name) {
    const atlas = Buffer.alloc((h + 2) * (h + 2) * 9 * 4);
    const mid = Math.floor(w / 2), left = Math.floor(h / 2) - mid;
    const [shoulder, elbow, cuff] = (fit[name] ?? [29, 44, 64]).map(y => Math.round(y * h / 100));
    const scarf = scarves[name];
    const arm = side => {
        const widths = [-.065, -.03, 0, .034, .068].map(delta => {
            const y = Math.round(elbow + h * delta);
            for (let col = side < 0 ? 0 : w - 1; col !== mid; col -= side) {
                if (data[(y * w + col) * 4 + 3] > 105) return Math.abs(col - mid);
            }
            return 0;
        });
        const edge = Math.min(.233 * h, widths.sort((a, b) => a - b)[2]);
        const radius = Math.max(2, Math.round(Math.min(.042 * h, edge * .218)));
        const axis = Math.round(edge - radius);
        return { axis, radius, inner: axis - radius, first: side < 0 ? 3 : 5 };
    };
    const arms = [arm(-1), arm(1)];
    const put = (cell, x, y, pixel, weight = 1, shade = 1) => {
        if (weight <= 0) return;
        const size = h + 2; // Transparent gutter on each side prevents bilinear bleed at fractional zoom.
        const i = ((Math.floor(cell / 3) * size + y + 1) * 3 * size + (cell % 3) * size + left + x + 1) * 4;
        for (let k = 0; k < 3; k++) atlas[i + k] = Math.round(data[pixel + k] * shade);
        atlas[i + 3] = Math.round(data[pixel + 3] * clamp(weight));
    };
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const pixel = (y * w + x) * 4;
            if (!data[pixel + 3]) continue;
            const side = x < mid ? -1 : 1, d = Math.abs(x - mid);
            const { axis, radius, inner, first } = arms[Number(side > 0)];
            const hem = clamp((y - elbow) / (cuff - elbow));
            const sleeve = clamp((d - inner + 1) / 1.4) * clamp((y - shoulder + radius) / radius)
                * clamp((cuff - y) / 1.5) * clamp(axis + radius + 2 - d);
            const seam = (y * w + mid + side * Math.floor(inner - 1)) * 4;
            const lining = clamp(inner + 1.8 + radius * 1.1 * hem * hem - d);
            const cape = name === 'ashenleaf-defender' && side > 0 && d > axis + radius;
            // One pixel of overlap at the rotating joints. The lining behind
            // a lifted sleeve is sampled from the adjacent coat, below the sash.
            const hinge = clamp(radius + .8 - Math.hypot(y - elbow, d - axis));
            const wrist = clamp(radius + 1 - Math.hypot(y - cuff + radius, d - axis));
            const arm = y > cuff - radius ? sleeve * wrist : sleeve;
            put(first, x, y, pixel, arm * (y <= elbow ? 1 : hinge));
            put(first + 1, x, y, pixel, arm * (y >= elbow ? 1 : hinge));
            const armBand = y >= shoulder && y < cuff + 1 && d >= inner && !cape;
            const fill = armBand ? seam : pixel;
            const opacity = armBand ? lining : 1;
            const shade = armBand ? .65 + .13 * hem : 1;
            const collar = Math.round(h * .263 - Math.min(d * .55, .054 * h));
            if (scarf && side === Math.sign(scarf[0]) && d > h * Math.abs(scarf[0])
                && y > h * scarf[1] && y < h * scarf[2] && d > h * .102) {
                put(8, x, y, pixel);
                if (d > h * .121) continue;
            }
            if (y < collar + 2) {
                put(2, x, y, pixel, clamp((collar + 2 - y) / 2));
                const [eyeY, eyeX = 0] = eyes[name] ?? [-100];
                const lid = Math.abs(d - side * eyeX - .032 * h) < .017 * h
                    && Math.abs(y - Math.round(eyeY * h / 100)) <= 1;
                put(7, x, y, lid ? pixel + 8 * w : pixel, clamp((collar + 2 - y) / 2), lid ? .86 : 1);
            }
            if (y < collar - 2) continue;
            const hip = Math.round(.505 * h);
            if (y < hip + 3) put(1, x, y, fill, opacity * clamp((hip + 3 - y) / 3), shade);
            if (y >= hip - 2) put(0, x, y, fill, opacity, shade);
        }
    }
    return { atlas, joints: [arms[0].axis, arms[1].axis, shoulder, elbow, cuff - Math.round(h * .035),
        ...(scarf ? [scarf[0], scarf[1]] : [])] };
}

await mkdir(output, { recursive: true });
const files = (await readdir(input)).filter(f => f.endsWith('.webp') && !excluded.includes(f.slice(0, -5))).sort();
const joints = {};
const digest = createHash('sha256');
for (const file of files) {
    const name = file.slice(0, -5);
    const { data, info: { width, height } } = await sharp(await readFile(new URL(file, input)))
        .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const rig = cut(data, width, height, name);
    const sheet = await sharp(rig.atlas, { raw: { width: 3 * (height + 2), height: 3 * (height + 2), channels: 4 } })
        .webp({ lossless: true, effort: 3 }).toBuffer();
    joints[name] = rig.joints;
    digest.update(sheet);
    await writeFile(new URL(file, output), sheet);
}
// Preserve resident temperament without bringing each character's entire
// combat kit into the map bundle. The Coast assigns its own offices.
const residents = Object.fromEntries(NPC_VILLAGE_ROSTER.map(person => [person.id, person.personality]));
await writeFile(index, JSON.stringify({ revision: digest.digest('hex').slice(0, 12), joints, residents }) + '\n');
