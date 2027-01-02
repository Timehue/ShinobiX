// Offline costume fitting for the 144 px painted world cycle. Register the five
// turnaround paintings to the crown and sash of each pose. Draw the original
// moving sleeves, hands and pleats above the new costume at the marked joints.
// Nothing here, including the source paintings, loads on a player's device.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { joints } from './registration.mjs';
import { roadWalk } from './footing.mjs';
import { costume } from './wardrobe.mjs';
import sources from '../../shinobij.client/art/painted-npcs/sources.json' with { type: 'json' };
const out = fileURLToPath(new URL('../../shinobij.client/art/painted-npcs/', import.meta.url));
const frames = new URL(
    '../../shinobij.client/public/sector-starters/one/3e5cc8e892c04b0eec29ea2a2089a3e6ed3c1dd148fae50809312c26e7f289f7.webp',
    import.meta.url,
);
const {
    data: atlas,
    info: { width },
} = await sharp(fileURLToPath(frames)).raw().toBuffer({ resolveWithObject: true });
const unit = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const blend = (a, b, t) => a + (b - a) * unit(t);
function bone(x, y, ax, ay, bx, by, w1, w2) {
    const dx = bx - ax,
        dy = by - ay,
        t = unit(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1));
    const X = x - ax - dx * t,
        Y = y - ay - dy * t;
    return unit((blend(w1, w2, t) + 1.8 - Math.sqrt(X * X + Y * Y)) * 0.33);
}
function arm(x, y, p, k) {
    if (k >= p.length) return 0;
    const [sx, sy, ex, ey, wx, wy] = p.slice(k, k + 6);
    return Math.max(bone(x, y, sx, sy, ex, ey, 7, 7.4), bone(x, y, ex, ey, wx, wy, 7.2, 5.2));
}
// The reference is packed row-major, 20 poses per heading. We use the
// planted pose and both eight-step loops. Post gestures animate the rest.
function body(v, i, rest = 0, pose = joints[v][i]) {
    const f = v * 20 + (i === 0 ? rest : i + 3);
    const raw = Buffer.alloc(144 * 144 * 4);
    let crown = 144;
    for (let y = 0; y < 144; y++) {
        let k = ((Math.floor(f / 16) * 144 + y) * width + (f % 16) * 144) * 4;
        atlas.copy(raw, y * 144 * 4, k, k + 144 * 4);
        if (y < crown)
            for (let p = k; p < k + 576; p += 4)
                if (atlas[p + 3] > 95) {
                    crown = y;
                    break;
                }
    }
    const [hx, , by] = pose;
    const guide = [];
    for (let y = 0; y < 144; y++)
        for (let x = 0; x < 144; x++) {
            const idx = (y * 144 + x) * 4;
            const near = Math.max(arm(x, y, pose, 3), arm(x, y, pose, 9));
            const limit = (v === 4 || v === 3 ? 30 : 35) + (Math.abs(x - hx) > 20 && x < hx ? 4 : 0);
            const keep = (unit((y - crown - limit) * 0.55) * raw[idx + 3]) / 255;
            if (keep || (y >= Math.max(2, crown - 5) && y <= by + 17 && x > 4 && x < 140)) {
                const red = raw[idx],
                    green = raw[idx + 1],
                    blue = raw[idx + 2];
                const light = red * 0.28 + green * 0.5 + blue * 0.22;
                const bronze = unit((red - blue + 3) / 16);
                const shoulder = unit((by + 6 - y) / 11);
                const panels = unit((by + 34 - y) / 12);
                guide.push({ idx, x, y, near, keep, light, bronze, shoulder, panels });
            }
        }
    return { raw, crown, guide, pose };
}
const poses = joints.map((row, v) => row.map((_, i) => body(v, i)));
// Profile sprints lift the far fist level with the old scarf. Track the
// original forearm separately so trimming the collar leaves its hand whole.
const farSleeve = {
    9: [98, 65, 114, 56],
    10: [96, 71, 110, 67],
    16: [96, 64, 109, 57],
};
const W = 200,
    H = 216;
// Sample in premultiplied alpha so a dark contour stays clean over snow.
function interp(rgb, x, y, rgba) {
    rgba.fill(0);
    const ix = Math.floor(x),
        iy = Math.floor(y),
        fx = x - ix,
        fy = y - iy;
    if (ix < 0 || iy < 0 || ix >= W - 1 || iy >= H - 1) return;
    let a = 0;
    for (let v = 0; v < 2; v++)
        for (let u = 0; u < 2; u++) {
            const k = ((iy + v) * W + ix + u) * 4;
            const f = ((u ? fx : 1 - fx) * (v ? fy : 1 - fy) * rgb[k + 3]) / 255;
            a += f;
            for (let c = 0; c < 3; c++) rgba[c] += f * rgb[k + c];
        }
    if (a) for (let c = 0; c < 3; c++) rgba[c] /= a;
    rgba[3] = a;
}
function makeView(data, id, index) {
    const bounds = [];
    for (let y = 0; y < H; y++) {
        let l = W,
            r = 0;
        for (let x = 0; x < W; x++)
            if (data[(y * W + x) * 4 + 3] > 142) {
                l = Math.min(l, x);
                r = Math.max(r, x);
            }
        bounds.push([l, r]);
    }
    const top = bounds.findIndex(([l, r]) => r > l + 6);
    const head = bounds
        .slice(top + 18, top + 49)
        .map(([l, r]) => (l + r) / 2)
        .sort((a, b) => a - b)[15];
    const belt = bounds
        .slice(104, 117)
        .map(([l, r]) => (l + r) / 2)
        .sort((a, b) => a - b)[6];
    // A projecting staff and a broad pack shift the silhouette independently
    // of the face. Register those two studies to the skull and sash by hand.
    if (id === 'wandering-master') return {
        data, top, head: [99, 109, 111, 117, 99][index], belt: [99, 106, 108, 110, 99][index],
    };
    if (id === 'wandering-master-toma') return {
        data, top, head: [101, 111, 114, 115, 99][index], belt: [102, 112, 109, 110, 97][index],
    };
    return { data, head, top, belt };
}
function paint(actor, v, i, frame = poses[v][i]) {
    const { data, head, top, belt } = actor.views[v];
    const {
        guide,
        crown,
        pose: [hx, bx, by],
        raw,
    } = frame;
    const { coat, lining, pants, wide, edge, event } = actor;
    const straw = actor.id === 'wandering-master';
    const portly = actor.id === 'wandering-master-toma';
    const jerkin = actor.id === 'cellar-sentry';
    const cell = Buffer.alloc(144 * 144 * 4);
    const fg = [0, 0, 0, 0],
        run = i > 8;
    const direction = [0, 0.707, 1, 0.707, 0][v];
    const targetY = by + 1,
        targetX = bx;
    const headX = hx - direction * 1.5;
    const lean = run ? direction * 0.21 : direction * 0.035;
    const origin = crown;
    const far = event && v === 2 && farSleeve[i];
    for (const { idx, x, y, near: front, keep: bodyMask, light, bronze, shoulder, panels } of guide) {
        const reach = far ? bone(x, y, ...far, 7.5, 8) : 0;
        const near = Math.max(front, reach);
        // A sleeveless jerkin follows the slope of the far shoulder. The
        // rectangular crop underneath a cape would show along the back.
        const slope = Math.min(15, (hx - x - 10) * .9);
        const keep = jerkin && v === 3 && x < hx - 10
            ? unit((y - origin - 24 - slope) * .6) * raw[idx + 3] / 255
            : Math.max(bodyMask, reach * raw[idx + 3] / 255);
        const fromHead = y - origin;
        const neck = 35;
        const t = unit((fromHead - 16) / (targetY - origin - 16));
        const turning = t * t * (3 - 2 * t);
        const cx = blend(headX, targetX, turning);
        const dx = x - cx;
        const shoulderRow = fromHead - lean * dx;
        const ty = top - 1 + ((70 - (top - 1)) * shoulderRow) / neck;
        const sy = shoulderRow < neck ? ty : 70 + (shoulderRow - neck) * ((114 - 70) / (targetY - origin - neck));
        const center = blend(head, belt, turning);
        // Fit the short travelling capes over the extended shoulders, not
        // inside them. Keep the painted yoke above the swinging sleeve.
        const yoke = event ? unit((shoulderRow - 23) / 12) * unit((62 - shoulderRow) / 13) : 0;
        const ease = straw || portly ? 1 : 1 + yoke *
            ((v === 0 || v === 4 ? (run ? 0.24 : 0.12) : 0.10) - Math.max(0, wide - 1));
        const sx = center + dx / (0.555 * ease / Math.pow(wide, 0.38));
        let mask = 0;
        if (sy < 152 && Math.abs(dx) < 58) {
            interp(data, sx, sy, fg);
            const pack = (v === 2 || v === 3 || v === 1) && dx < 0 ? unit((-dx - 8) / 9) : 0;
            const waist = unit((by + 7 - y + pack * 8 - Math.abs(dx) * 0.12) / 8);
            const armGate = unit((shoulderRow - 38) / 13);
            const outer = unit((Math.abs(dx) - 13) / 6);
            let sleeveCut = outer * armGate;
            if (v > 0 && v < 4 && dx < 0) sleeveCut *= 0.15;
            if (v === 2) sleeveCut = 0;
            if (v === 3 && dx > 0) sleeveCut = outer * armGate;
            if (v === 4) sleeveCut *= 0.75;
            if (event) {
                // End the turn's resting sleeve at the armhole. In profile
                // it would otherwise show a second elbow under a lifted arm.
                const cut = unit((sy - 81) / 10);
                sleeveCut = v === 2 ? cut : cut * unit((Math.abs(dx) - 12) / 5);
                if (portly) {
                    // Leave room for the wrapped belly and the kettle on the
                    // back. Trim only the stationary upper sleeve in profile.
                    const outside = unit((Math.abs(dx) - 17) / 6);
                    sleeveCut = unit((sy - 75) / 14) * outside;
                    if (v === 2) sleeveCut = cut * unit((118 - sx) / 12);
                    if (v === 1 && dx > 0) sleeveCut = cut * unit((sx - 139) / 6);
                    // Preserve the kettle, but ease the loose canvas back to
                    // the outside edge of the moving sleeve below it.
                    const kettle = v === 4 ? dx > 0 : dx < 0;
                    const drop = kettle ? (v === 3 ? 80 : 72) : 36;
                    const seam = unit((sy - drop) / 14) * outside * (1 - keep);
                    sleeveCut = Math.max(sleeveCut, seam);
                }
                if (straw && v > 0 && v < 4 && sx < 80) sleeveCut *= unit((sy - 118) / 7);
                if ((straw && v === 0) || jerkin) {
                    const shoulderEdge = unit((Math.abs(dx) - (jerkin ? 14 : 17)) / 9) * (1 - keep);
                    sleeveCut = Math.max(sleeveCut, shoulderEdge * unit((sy - 52) / 22));
                }
            }
            const arms = event ? near * keep * unit((fromHead - 43) / 9) : near * unit((fromHead - 38) / 11);
            mask = fg[3] * waist * (1 - arms) * (1 - sleeveCut);
            if (jerkin && v === 3) {
                const shoulder = unit((-dx - 11 - .05 * (shoulderRow - 30)) / 3);
                mask *= 1 - (1 - keep) * shoulder * unit((shoulderRow - 14) / 8);
            }
            // In the rear views the woven hat hangs outside both shoulders.
            // Keep its painted brim in front of the passing sleeve.
            if (straw && v >= 3) {
                const brim = v === 4 ? unit((41 - Math.hypot(sx - 89, (sy - 85) * 1.1)) / 3) :
                    unit((100 - sx - (sy - 55) * .36) / 4) * unit((123 - sy) / 4);
                mask = Math.max(mask, fg[3] * brim);
            }
        }
        // On a clean profile the last wisp of the starter's scarf can
        // project under a beard. Keep the raised fist when it crosses there.
        const chin = event && v === 2 ? unit((46 - fromHead) / 5) *
            unit((dx - 10) / 4) * (1 - near) : 0;
        const base = keep * (1 - mask) * (1 - chin),
            opacity = base + mask;
        if (opacity < 0.04) continue;
        for (let c = 0; c < 3; c++) {
            const garment = blend(pants[c], blend(lining[c], coat[c], Math.max(near, shoulder)), panels);
            const value =
                light * (1 + (garment / 69 - 1) * Math.min(1, (255 - light) / 125) * 0.79) +
                (raw[idx + c] - light) * 0.22;
            const glove = unit((light - 115) / 48) * unit((raw[idx] - raw[idx + 2] - 16) / 18) * near;
            const trim = light * (1 + (edge[c] / 119 - 1) * unit((270 - light) / 120));
            const leather = light * (0.94 + (pants[c] - 69) * 0.003 + [0.08, 0, -0.04][c]);
            const dye = blend(value, trim, bronze * 0.73);
            const boot = unit((y - 98) / 15) * (1 - near);
            const cuff = event ? dye * (1 - 0.22 * bronze) : dye;
            const tone = blend(blend(cuff, leather, boot * 0.75), leather * 0.55, glove);
            cell[idx + c] = Math.min(255, Math.max(0, Math.round((fg[c] * mask + tone * base) / opacity)));
        }
        cell[idx + 3] = Math.min(255, Math.round(255 * opacity));
    }
    if (actor.gear) hangGear(cell, actor, frame, v, i);
    return clean(cell);
}

// The strap ends at the sash. Hang the painted accessories from there
// before passing the nearer moving elbow and wrist in front of the leather.
function hangGear(cell, { id, gear: kit }, { pose, raw }, view, phase) {
    const [, x, y] = pose;
    const swing = phase ? [0, 1, 1, 0, 0, -1, -1, 0][(phase - 1) % 8] : 0;
    const stride = phase > 8 ? 2 : 1;
    function layer(part, dx, behind) {
        const left = x + dx - 16 + swing * stride;
        const top = y - 10 + (phase > 8 ? -2 : 0);
        for (let v = 0; v < 32; v++) {
            for (let u = 0; u < 32; u++) {
                const src = v * (kit.length / 32) + (part * 32 + u) * 4;
                if (!kit[src + 3]) continue;
                const px = left + u, py = top + v;
                const dest = (py * 144 + px) * 4;
                const cover = behind ? cell[dest + 3] :
                    Math.max(arm(px, py, pose, 3), arm(px, py, pose, 9)) * raw[dest + 3];
                const a = kit[src + 3] / 255 * (1 - cover / 255);
                const b = cell[dest + 3] / 255 * (1 - a);
                if (!a) continue;
                for (let c = 0; c < 3; c++) {
                    cell[dest + c] = Math.round((kit[src + c] * a + cell[dest + c] * b) / (a + b));
                }
                cell[dest + 3] = Math.round((a + b) * 255);
            }
        }
    }
    if (id === 'cellar-sentry') {
        if (view < 4) layer(Math.min(view, 2), [-8, 0, 12, 12][view], view === 3);
    } else if (id === 'smuggler-buyer') {
        layer([0, 0, 3, 3, 3][view], [-10, -5, 6, 13, 14][view], view === 4);
        if (view < 3) layer(view === 0 ? 1 : 4, [10, 15, 15][view], view === 2);
    } else if (id === 'messenger-informant') {
        if (view < 3) layer(view === 0 ? 1 : 4, [11, 15, 15][view], view === 2);
    } else if (id === 'road-lookout') {
        if (view < 3) layer(view === 0 ? 2 : 5, [10, 15, 15][view], view === 2);
    } else {
        layer([0, 1, 2, 2, 2][view], [10, 16, 16, -16, -15][view], view > 1);
        if (id !== 'messenger-guard') layer([3, 4, 5, 4, 3][view], [-12, -7, 7, 12, 14][view], view === 4);
    }
}
// Discard a loose pixel or detached detail outside the actor.
function clean(cell) {
    const n = 144 * 144,
        belongs = new Uint8Array(n),
        todo = new Int32Array(n);
    let k = 0,
        len = 0;
    const start = 70 * 144 + 72;
    todo[len++] = start;
    belongs[start] = 1;
    while (k < len) {
        const p = todo[k++];
        for (const d of [-145, -144, -143, -1, 1, 143, 144, 145]) {
            const q = p + d;
            if (!belongs[q] && cell[q * 4 + 3] >= 48) {
                belongs[q] = 1;
                todo[len++] = q;
            }
        }
    }
    if (len < 1500) throw Error('broken body ' + len);
    for (let p = 0; p < n; p++) {
        if (belongs[p] || !cell[p * 4 + 3]) continue;
        if (!belongs[p - 1] && !belongs[p + 1] && !belongs[p + 144] && !belongs[p - 144]) cell[p * 4 + 3] = 0;
    }
    return cell;
}
// Keep the same foot plane as the painted starter for every build.
function proportions(input, art, v) {
    const { wide, tall } = art,
        to = Buffer.alloc(input.length);
    const scale = 1 + (wide - 1) * (v === 2 ? 0.76 : 1);
    const rgba = [0, 0, 0, 0];
    for (let y = 2; y < 142; y++) {
        const sy = 139 + (y - 139) / tall,
            iy = Math.floor(sy);
        if (iy < 0 || iy >= 143) continue;
        const sw =
            blend(1 + (scale - 1) * 0.64, scale, (sy - 33) / 21) * blend(1, 1 + (1 - scale) * 0.29, (sy - 90) / 30);
        for (let x = 2; x < 142; x++) {
            let sx = 72 + (x - 72) / sw,
                ix = Math.floor(sx);
            if (ix < 0 || ix >= 143) continue;
            const j = (iy * 144 + ix) * 4;
            if (!(input[j + 3] || input[j + 7] || input[j + 579] || input[j + 583])) continue;
            const fx = sx - ix,
                fy = sy - iy;
            rgba.fill(0);
            for (let q = 0; q < 4; q++) {
                const u = q % 2,
                    r = q >> 1,
                    i = j + u * 4 + r * 576;
                const a = (u ? fx : 1 - fx) * (r ? fy : 1 - fy) * input[i + 3];
                rgba[3] += a;
                for (let c = 0; c < 3; c++) rgba[c] += input[i + c] * a;
            }
            const k = (y * 144 + x) * 4;
            if (rgba[3] < 7) continue;
            for (let c = 0; c < 3; c++) to[k + c] = Math.round(rgba[c] / rgba[3]);
            to[k + 3] = Math.round(rgba[3]);
        }
    }
    return to;
}
async function actor(id) {
    const src = out + 'turns/' + id + '.webp',
        views = [];
    for (let v = 0; v < 5; v++)
        views.push(
            makeView(
                await sharp(src)
                    .extract({ left: W * v, top: 0, width: W, height: H })
                    .raw()
                    .toBuffer(),
                id, v,
            ),
        );
    const kit = id.startsWith('messenger-courier') || id === 'messenger-guard' ? 'dispatch-kit' :
        id === 'cellar-sentry' ? 'sentry-keys' :
        ['smuggler-buyer', 'messenger-informant', 'road-lookout'].includes(id) ? 'traveller-kit' : null;
    const gear = kit ? await sharp(out + kit + '.webp').raw().toBuffer() : undefined;
    return { id, views, gear, event: Object.hasOwn(sources.eventReferences, id), ...costume(id) };
}
export async function actorPoses(id) {
    const art = await actor(id),
        poses = [];
    for (let v = 0; v < 5; v++) {
        const row = Array.from({ length: 17 }, (_, i) => paint(art, v, i));
        poses.push(row.map((cell, i) => {
            const walking = art.event && i >= 1 && i <= 8;
            return proportions(walking ? clean(roadWalk(row, v, i - 1)) : cell, art, v);
        }));
    }
    return poses;
}

// The projected rooms have a four-frame idle strip instead of post gestures.
// Follow the starter's shifting near elbow and wrist across the two diagonals.
export async function diagonalRests(id) {
    const art = await actor(id);
    const landmarks = [
        [1, [joints[1][0], [79, 73, 65, 59, 51, 57, 65, 66, 80],
            [82, 74, 65, 60, 51, 58, 66, 68, 85], [79, 72, 65, 58, 52, 53, 67, 61, 87]]],
        [3, [joints[3][0], [76, 70, 68, 86, 54, 90, 71, 97, 86],
            [78, 71, 68, 86, 54, 90, 71, 98, 90], [75, 70, 68, 85, 54, 88, 70, 95, 88]]],
    ];
    return landmarks.map(([view, frames]) => frames.map((joints, i) =>
        proportions(paint(art, view, 0, body(view, 0, i, joints)), art, view)));
}
