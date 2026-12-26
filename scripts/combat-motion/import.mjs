// Import approved, transparent action sheets. Each row is one actor, or one
// starter spans the whole 4 x 4 sheet. Never crop on a weapon's cell boundary.
// Usage: node scripts/combat-motion/import.mjs batch.json [target directory]
// A batch lists {source, ids, extra, flip?} with zero-based indices for left-facing poses.
// Each set also requires extra for weapons or advanced attacks and strides.
// It has its own source, flip, cuts and threshold.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const client = fileURLToPath(new URL('../../shinobij.client/', import.meta.url));
const residents = JSON.parse(await readFile(join(client, 'src/data/painted-npcs.json'), 'utf8'));
const size = 160;
const clear = { r: 0, g: 0, b: 0, alpha: 0 };
const blank = (width, height) => sharp({ create: { width, height, channels: 4, background: clear } });

// Label connected silhouettes first. This keeps a blade thrust, the tips of
// antlers and even a horizontal fallen figure in the correct frame.
function parts(data, width, height, threshold) {
    const pixels = width * height;
    const mark = new Int32Array(pixels);
    const queue = new Int32Array(pixels);
    const islands = [];
    for (let seed = 0; seed < pixels; seed++) {
        if (mark[seed] || data[4 * seed + 3] < threshold) continue;
        const id = islands.length + 1;
        let x0 = width, x1 = 0, y0 = height, y1 = 0;
        let n = 1;
        queue[0] = seed;
        mark[seed] = id;
        for (let i = 0; i < n; i++) {
            const p = queue[i], x = p % width, y = (p / width) | 0;
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
            for (let dy = -1; dy <= 1; dy++) {
                if (y + dy < 0 || y + dy >= height) continue;
                for (let dx = -1; dx <= 1; dx++) {
                    if (x + dx < 0 || x + dx >= width) continue;
                    const q = p + dy * width + dx;
                    if (mark[q] || data[4 * q + 3] < threshold) continue;
                    queue[n++] = q;
                    mark[q] = id;
                }
            }
        }
        islands.push({ id, n, x0, x1, y0, y1 });
    }
    return { mark, islands };
}

function split(data, w, h, cols, rows, threshold) {
    const { mark, islands } = parts(data, w, h, threshold);
    const count = cols * rows;
    const actors = Array.from({ length: count }, () => []);
    for (const item of islands) {
        if (item.n < 16) continue;
        const col = Math.floor((item.x0 + item.x1) * 0.5 * cols / w);
        const row = Math.floor((item.y0 + item.y1) * 0.5 * rows / h);
        actors[row * cols + col].push(item);
    }
    const labels = new Int16Array(islands.length + 1).fill(-1);
    for (const [index, list] of actors.entries()) {
        list.sort((a, b) => b.n - a.n);
        const main = list[0];
        if (!main || main.n < 900 || main.x1 - main.x0 > 1.55 * w / cols || main.y1 - main.y0 > 1.25 * h / rows)
            throw Error('Inspect cell ' + index + ' at threshold ' + threshold + ' ' + JSON.stringify(main));
        for (const island of list) {
            const dx = Math.max(0, main.x0 - island.x1, island.x0 - main.x1);
            const dy = Math.max(0, main.y0 - island.y1, island.y0 - main.y1);
            if (Math.hypot(dx, dy) <= (island.n < 90 ? 5 : 21)) labels[island.id] = index;
        }
    }
    // Carry feathered edges into the trimmed sprites, while dropping alpha
    // noise outside the characters.
    const ids = new Int16Array(mark.length).fill(-1);
    for (let p = 0; p < ids.length; p++) ids[p] = labels[mark[p]];
    for (let step = 0; step < 3; step++) {
        const before = ids.slice();
        for (let p = 0; p < ids.length; p++) {
            if (before[p] >= 0 || data[4 * p + 3] < 9) continue;
            if (p >= w && before[p - w] >= 0) ids[p] = before[p - w];
            else if (p + w < ids.length && before[p + w] >= 0) ids[p] = before[p + w];
            else if (p % w && before[p - 1] >= 0) ids[p] = before[p - 1];
            else if (p % w < w - 1 && before[p + 1] >= 0) ids[p] = before[p + 1];
        }
    }
    const boxes = actors.map(() => ({ x0: w, y0: h, x1: 0, y1: 0 }));
    for (let p = 0; p < ids.length; p++) {
        const box = boxes[ids[p]];
        if (!box) continue;
        const x = p % w, y = (p / w) | 0;
        box.x0 = Math.min(x, box.x0);
        box.x1 = Math.max(x, box.x1);
        box.y0 = Math.min(y, box.y0);
        box.y1 = Math.max(y, box.y1);
    }
    return boxes.map(({ x0, y0, x1, y1 }, i) => {
        const width = x1 + 1 - x0, height = y1 + 1 - y0;
        const buf = Buffer.alloc(width * height * 4);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const p = (y + y0) * w + x + x0;
                if (ids[p] === i) data.copy(buf, (y * width + x) * 4, p * 4, p * 4 + 4);
            }
        }
        return { width, height, buf };
    });
}

// Carry the east-facing eight-step sprint from the same painted model. Keep
// the original cell offsets so the running feet clear the floor on takeoff.
async function gait(id) {
    if (Object.hasOwn(residents, id)) {
        return { file: join(client, 'public/world-figures/painted/motion', id + '.webp'), start: 40, columns: 8 };
    }
    if (!/^starter-(one|two)$/.test(id)) return;
    const folder = join(client, 'public/sector-starters', id.slice(8));
    const manifest = id === 'starter-one'
        ? 'b70301245712424b1a07509c57e3cee1fdd4cc0579930f901d3a2a0a5070cba0'
        : 'd7b1158fb68d46c569585c0b6f4d3bf0fff3169d256339cdf4e883ed2f33bd04';
    const { banks } = JSON.parse(await readFile(join(folder, manifest + '.json'), 'utf8'));
    const { url, firstCell, cols } = banks[2].run;
    return { file: join(folder, url), start: firstCell, columns: cols };
}

async function pack(id, frames, flip, target) {
    const count = frames.length;
    const run = await gait(id);
    if (count !== 12 && (count !== 32 || !run)) throw Error('Incomplete action sheet for ' + id);
    const cols = count === 32 ? 8 : run ? 5 : 4;
    const layers = [];
    // A standing figure occupies 120 logical pixels. The additional space
    // leaves room for weapons and leaps. Ground contact is on line 156.
    const scale = Math.min(120 / frames[0].height, 132 / frames[0].width);
    // Separate paintings of a charge can span a different part of their
    // source grid. Match opaque area across each set of poses as a whole.
    // Per-frame scaling would cancel the crouch and stretch a falling body.
    function paintedArea(group) {
        const areas = group.map(({ buf }) => {
            let area = 0;
            for (let i = 3; i < buf.length; i += 4) area += buf[i] / 255;
            return area;
        }).sort((a, b) => a - b);
        const middle = areas.length / 2;
        return (areas[middle - 1] + areas[middle]) / 2;
    }
    const splitAt = count / 2;
    const ratio = Math.sqrt(paintedArea(frames.slice(0, splitAt)) / paintedArea(frames.slice(splitAt)));
    const extraScale = scale * Math.min(1.42, Math.max(0.72, ratio));
    for (const [index, frame] of frames.entries()) {
        const { width, height, buf } = frame;
        const k = Math.min(index < splitAt ? scale : extraScale, 154 / width, 139 / height);
        const image = sharp(buf, { raw: { width, height, channels: 4 } });
        if (flip.includes(index)) image.flop();
        const w = Math.round(k * width), h = Math.round(k * height);
        const input = await image.resize(w, h, { fit: 'fill' }).png().toBuffer();
        layers.push({ input, left: index % cols * size + Math.round((size - w) / 2),
            top: Math.floor(index / cols) * size + size - 4 - h });
    }
    if (run) {
        const stride = await sharp(run.file).raw().toBuffer({ resolveWithObject: true });
        // The field gives quadrupeds a smaller footprint. Restore their
        // battle scale as a group so the airborne strides keep their lift.
        const side = id === 'ember-fox' ? 204 : id === 'hollow-hound' || id === 'raiju-storm-hound' ? 164 : 132;
        const inset = Math.max(0, (size - side) / 2);
        for (let i = 0; i < 8; i++) {
            const cell = run.start + i;
            const pose = sharp(stride.data, { raw: stride.info })
                .extract({ left: cell % run.columns * 144, top: Math.floor(cell / run.columns) * 144, width: 144, height: 144 })
                .resize(side);
            if (side > size) {
                const floor = Math.round(side * 128 / 132);
                pose.extract({ left: (side - size) / 2, top: floor - 156, width: size, height: size });
            }
            const input = await pose.png().toBuffer();
            layers.push({ input, left: (count + i) % cols * size + inset,
                top: Math.floor((count + i) / cols) * size + 2 * inset });
        }
    }
    const page = await blank(size * cols, size * layers.length / cols).composite(layers)
        .webp({ quality: count === 32 ? 94 : 88, effort: 5, smartSubsample: true }).toBuffer();
    await writeFile(join(target, id + '.webp'), page);
    if (count === 32) {
        // Starter stills retain their established left-facing URL and anchor.
        await mkdir(join(target, '..', 'combat-actors', 'starters'), { recursive: true });
        const { buf, width, height } = frames[0];
        const still = sharp(buf, { raw: { width, height, channels: 4 } });
        if (!flip.includes(0)) still.flop();
        await still.resize(192, 192, { fit: 'inside' }).webp({ quality: 95, effort: 6, smartSubsample: true })
            .toFile(join(target, '..', 'combat-actors', 'starters', id + '-idle.webp'));
    }
}

async function readPoses({ source, threshold, cuts = [] }, rows, root) {
    const { data, info: { width, height, channels } } =
        await sharp(resolve(root, source)).raw().toBuffer({ resolveWithObject: true });
    if (channels !== 4 || ![1, 3, 4].includes(rows)) throw Error('Unexpected sheet format');
    const cols = rows === 1 ? 4 : 6;
    for (const [x, y, w, h] of cuts) {
        for (let i = y; i < y + h; i++) data.fill(0, (width * i + x) * 4, (width * i + x + w) * 4);
    }
    let cells;
    for (const alpha of threshold ? [threshold] : [58, 100, 145, 204]) {
        try { cells = split(data, width, height, cols, rows === 1 ? 4 : rows, alpha); break; }
        catch (err) { if (threshold || alpha === 204) throw err; }
    }
    return cells;
}

async function ingest(record, target, root) {
    const { ids, flip = [], extra } = record;
    if (!extra) throw Error('Missing supplementary sheet');
    const cells = await readPoses(record, ids.length, root);
    const more = await readPoses(extra, ids.length, root);
    const count = cells.length / ids.length;
    for (const [n, id] of ids.entries()) {
        if (!/^[a-z0-9-]+$/.test(id)) throw Error('Invalid id');
        const row = (array) => array.slice(n * count, (n + 1) * count);
        const flips = (indices) => indices.map(i => i - n * count).filter(i => i >= 0 && i < count);
        const frames = [...row(cells), ...row(more)];
        const mirrored = [...flips(flip), ...flips(extra.flip ?? []).map(i => i + count)];
        await pack(id, frames, mirrored, target);
    }
}

const root = dirname(resolve(process.argv[2]));
const target = resolve(process.argv[3] || join(client, 'public/combat-motion'));
await mkdir(target, { recursive: true });
const batch = JSON.parse(await readFile(process.argv[2], 'utf8'));
let total = 0;
for (const record of batch) {
    try {
        await ingest(record, target, root);
        total += record.ids.length;
    } catch (err) {
        console.error(record.ids, err.message);
        process.exitCode = 1;
    }
}
console.log('Packed', total, 'combatants.');
