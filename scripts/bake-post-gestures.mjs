// node --import tsx scripts/bake-post-gestures.mjs
// Cut the game's painted front poses into registered parts. Keeping everything
// on the source pixel grid preserves the embroidery and the grounded silhouette.
// The client moves the parts, so a new action never needs a new sprite sheet per character.
import { NPC_VILLAGE_ROSTER } from '../shared/npc-village-roster.ts';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import excluded from '../shared/world-gesture-exclusions.json' with { type: 'json' };
import sources from '../shinobij.client/art/painted-npcs/sources.json' with { type: 'json' };

const root = new URL('../shinobij.client/public/world-figures/', import.meta.url);
const input = new URL('v1/', root);
const output = new URL('gestures/', root);
const index = new URL('../../src/data/post-joints.json', root);
const clamp = x => Math.max(0, Math.min(1, x));
// Shoulder, elbow and cuff in hundredths of the cropped standing height.
// The new costumes use one painted gait and share its vertical landmarks.
const fit = {
    'starter-one': [29, 44, 64],
    'starter-two': [29, 44, 64],
};

// Eye line and optional centre adjustment for faces with visible eyes.
// The metal masks and faces hidden under a brim have no blink layer.
const eyes = {
    'messenger-courier': [17], 'messenger-courier-2': [12], 'messenger-courier-3': [15],
    'messenger-informant': [17, 1], 'road-lookout': [14], 'manhunt-deserter': [13],
    'smuggler-buyer': [15],
    'wandering-master': [18], 'wandering-master-rokuro': [15], 'wandering-master-toma': [10],
    'weekly-captain': [15],
    'cellar-sentry': [11], 'caravan-guard': [16], 'messenger-guard': [14],
    merchant: [17, 1], patrol: [18, 1], medic: [19, 1], courier: [16, 2], pilgrim: [16],
    'rival-miner': [14], 'world-bandit': [16], 'ambush-bandit-2': [16],
    'ambush-bandit-3': [16], 'bandit-captain-goro': [13], 'scarred-nemesis': [15],
    'house-kuroban': [17], 'underground-medic': [16], 'underground-wayfarer': [13, 1],
    'coast-banner-sentry': [12, 1], 'coast-wild-beastkeeper': [16],
    'coast-sovereign-smith': [13], 'coast-sovereign-artificer': [14], 'chronicle-scribe': [16],
    'pet-mentor-tomoe': [18], 'blade-keeper-hana': [18], 'iron-pilgrim-daigo': [16],
    'lantern-warden-mei': [18], 'mapless-ojii': [16], 'veil-mother-suzu': [16],
    'elder-mori': [13], 'elder-sova': [17], 'elder-vanta': [18], 'captain-yura': [19],
    'storm-caller-ryn': [12], 'kite-harrow': [19], 'toma-reed': [19, 1], 'ashbound-cinder': [17],
    'ashbound-slag': [13], 'cinderhold-akari': [19], 'cinderhold-alisia': [15],
    'cinderhold-ayame': [18], 'cinderhold-daigo': [10], 'cinderhold-isamu': [17],
    'cinderhold-jiro': [16], 'cinderhold-kaien': [14], 'cinderhold-kairo': [15],
    'cinderhold-kat': [17], 'cinderhold-kohaku': [18], 'cinderhold-lumen': [16],
    'cinderhold-nyra': [15, 2], 'cinderhold-reika': [16], 'cinderhold-renji': [16],
    'cinderhold-riven': [15], 'cinderhold-roy': [16], 'cinderhold-sayo': [14],
    'cinderhold-seiran': [14], 'cinderhold-shion': [17], 'cinderhold-tavi': [16],
    'cinderhold-vesper': [12], 'cinderhold-veyl': [14],
};
const scarves = {
    // Root and end of the wind-blown ribbons.
    courier: [-.095, .13, .26], merchant: [.095, .13, .25],
    'world-bandit': [.089, .147, .238], 'cinderhold-hayate': [-.105, .21, .282],
    'cinderhold-nyra': [-.085, .14, .238],
};

function cut(data, w, h, name, closeUp = false) {
    const atlas = Buffer.alloc((h + 2) * (h + 2) * 9 * 4);
    const mid = Math.floor(w / 2), left = Math.floor(h / 2) - mid;
    const event = Object.hasOwn(sources.eventReferences, name);
    const [shoulder, elbow, cuff] = (closeUp ? [31, 45, 65] : event ? [32, 46, 65] : fit[name] ?? [34, 47, 65])
        .map(y => Math.round(y * h / 100));
    const scarf = !closeUp && scarves[name];
    const arm = side => {
        const widths = [-.065, -.03, 0, .034, .068].map(delta => {
            const y = Math.round(elbow + h * delta);
            for (let col = side < 0 ? 0 : w - 1; col !== mid; col -= side) {
                if (data[(y * w + col) * 4 + 3] > 105) return Math.abs(col - mid);
            }
            return 0;
        });
        const edge = Math.min((fit[name] ? .233 : .29) * h, widths.sort((a, b) => a - b)[2]);
        const radius = Math.max(2, Math.round(closeUp ? .054 * h : event ? .049 * h : Math.min(.042 * h, edge * .218)));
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
            const side = x < mid ? -1 : 1, d = Math.abs(x - mid);
            const { axis, radius, inner, first } = arms[Number(side > 0)];
            // A short cape hides the top of the sleeve in the standing art.
            // Continue its painted cloth round the hinge under the yoke, so
            // the full shoulder is present even with the arm turned upward.
            const cap = event ? clamp(radius * .77 + .6 - Math.hypot(y - shoulder, d - axis)) : 0;
            if (cap) {
                // Keep the original cape hem over the joint. Only sample the
                // next fold where the original sleeve turns out of view.
                const below = Math.round(shoulder + radius + (y - shoulder) * .6);
                const offset = 2 * axis - Math.max(d, axis);
                const cloth = data[pixel + 3] > 202 ? pixel : (below * w + mid + side * offset) * 4;
                put(first, x, y, cloth, cap);
                put(1, x, y, cloth, cap, .86);
            }
            if (!data[pixel + 3]) continue;
            if (closeUp && name === 'gambler') {
                // Rest the hands on the lap. The mask and shoulders can move
                // independently without lifting the folded legs off the seat.
                const neck = Math.round(h * .345 - Math.min(d * .29, .045 * h));
                const lap = Math.round(h * .69);
                if (y >= lap - 8) put(0, x, y, pixel);
                if (y > neck - 12 && y < lap + 4) put(1, x, y, pixel, clamp((lap + 4 - y) / 6));
                if (y < neck + 5) put(2, x, y, pixel, clamp((neck + 5 - y) / 5));
                continue;
            }
            const hem = clamp((y - elbow) / (cuff - elbow));
            const sleeve = clamp((d - inner + 1) / 1.4) * clamp((y - shoulder + radius) / radius)
                * clamp((cuff - y) / 1.5) * clamp(axis + radius + 2 - d);
            const lining = clamp(inner + 1.8 + radius * 1.1 * hem * hem - d);
            // One pixel of overlap at the rotating joints.
            const hinge = clamp(radius + .8 - Math.hypot(y - elbow, d - axis));
            const wrist = clamp(radius + 1 - Math.hypot(y - cuff + radius, d - axis));
            const arm = y > cuff - radius ? sleeve * wrist : sleeve;
            if (arm * data[pixel + 3] >= 255 * cap) put(first, x, y, pixel, arm * (y <= elbow ? 1 : hinge));
            put(first + 1, x, y, pixel, arm * (y >= elbow ? 1 : hinge));
            const armBand = y >= shoulder && y < cuff + 1 && d >= inner;
            let fill = pixel;
            if (armBand && lining) {
                // Continue the diagonal coat fold underneath a raised wrist.
                // Where the hem is narrower, turn the adjacent cloth inward.
                const below = Math.round(cuff + 1 + (cuff - y) * .18);
                const reach = Math.round(d + (below - y) * .52);
                const sample = (below * w + mid + side * reach) * 4;
                const inside = Math.max(0, 2 * inner - d - 1);
                fill = hem > .38 && reach < mid && data[sample + 3] > 192
                    ? sample : (y * w + mid + side * inside) * 4;
            }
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
                const [eyeY, eyeX = 0] = closeUp ? [name === 'merchant' ? 18 : 19] : eyes[name] ?? [-100];
                const lid = Math.abs(d - side * eyeX - .032 * h) < .017 * h
                    && Math.abs(y - Math.round(eyeY * h / 100)) <= (closeUp ? 3 : 1);
                put(7, x, y, lid ? pixel + (closeUp ? 24 : 8) * w : pixel, clamp((collar + 2 - y) / 2), lid ? .86 : 1);
            }
            if (y < collar - 2) continue;
            const hip = Math.round(.505 * h);
            if (y < hip + 3 && opacity * data[fill + 3] >= 255 * cap)
                put(1, x, y, fill, opacity * clamp((hip + 3 - y) / 3), shade);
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
// These three actors fill much more of the screen than an outdoor figure.
// Keep the room painting's pixels and give it an independent cache key.
const rooms = {};
const room = new URL('../coast-map/residents/', root);
const roomSheets = new URL('room-gestures/', root);
await mkdir(roomSheets, { recursive: true });
for (const name of ['merchant', 'tracker', 'gambler']) {
    const file = name + (name === 'gambler' ? '-seated-v1.webp' : '-room-v1.webp');
    const { data, info: { width, height } } = await sharp(await readFile(new URL(file, room)))
        .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const rig = cut(data, width, height, name, true);
    const sheet = await sharp(rig.atlas, { raw: { width: 3 * (height + 2), height: 3 * (height + 2), channels: 4 } })
        .webp({ lossless: true, effort: 4 }).toBuffer();
    rooms[name] = { revision: createHash('sha256').update(sheet).digest('hex').slice(0, 12), joints: rig.joints };
    await writeFile(new URL(name + '.webp', roomSheets), sheet);
}
await writeFile(index, JSON.stringify({ revision: digest.digest('hex').slice(0, 12), joints, residents, rooms }) + '\n');
