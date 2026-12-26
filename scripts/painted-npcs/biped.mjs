// Offline costume fitting for the 144 px painted world cycle. Register the five
// turnaround paintings to the crown and sash of each pose. Draw the original
// moving sleeves, hands and pleats above the new costume at the marked joints.
// Nothing here, including the source paintings, loads on a player's device.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { joints } from './registration.mjs';
import { costume } from './wardrobe.mjs';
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
function makeView(data) {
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
    const { coat, lining, pants, wide, edge } = actor;
    const cell = Buffer.alloc(144 * 144 * 4);
    const fg = [0, 0, 0, 0],
        run = i > 8;
    const direction = [0, 0.707, 1, 0.707, 0][v];
    const targetY = by + 1,
        targetX = bx;
    const headX = hx - direction * 1.5;
    const lean = run ? direction * 0.21 : direction * 0.035;
    const origin = crown;
    for (const { idx, x, y, near, keep, light, bronze, shoulder, panels } of guide) {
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
        const sx = center + dx / (0.555 / Math.pow(wide, 0.38));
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
            const arms = near * unit((fromHead - 38) / 11);
            mask = fg[3] * waist * (1 - arms) * (1 - sleeveCut);
        }
        const base = keep * (1 - mask),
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
            const tone = blend(blend(dye, leather, boot * 0.75), leather * 0.55, glove);
            cell[idx + c] = Math.min(255, Math.max(0, Math.round((fg[c] * mask + tone * base) / opacity)));
        }
        cell[idx + 3] = Math.min(255, Math.round(255 * opacity));
    }
    return clean(cell);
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
            ),
        );
    return { views, ...costume(id) };
}
export async function actorPoses(id) {
    const art = await actor(id),
        poses = [];
    for (let v = 0; v < 5; v++) {
        const row = [];
        for (let i = 0; i < 17; i++) row.push(proportions(paint(art, v, i), art, v));
        poses.push(row);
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
