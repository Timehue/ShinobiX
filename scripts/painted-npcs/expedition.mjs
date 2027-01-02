// node scripts/painted-npcs/expedition.mjs
// Pack the two diagonals the projected rooms need without downloading an
// entire map model. The renderer mirrors each left-facing cell on demand.
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { diagonalRests } from './biped.mjs';

const client = new URL('../../shinobij.client/', import.meta.url);
const file = name => new URL(name, client);
const json = async name => JSON.parse(await readFile(file(name), 'utf8'));
const save = (name, value) => writeFile(file(name), JSON.stringify(value, null, 2) + '\n');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const size = 144;
const raw = { width: size, height: size, channels: 4 };
const figures = await json('art-source/underground-actors.json');
const walk = await json('art-source/expedition-walk.json');
const packed = new Map([...figures.files, ...walk.files].map(entry => [entry.file.split('/').at(-1), entry]));
const revisions = {};

async function unpack(path) {
    const input = await readFile(file(path));
    const { data, info } = await sharp(input).raw().toBuffer({ resolveWithObject: true });
    if (info.channels !== 4 || info.width % size || info.height % size) throw Error(path);
    const cols = info.width / size;
    return {
        source: sha(input),
        cell(i) {
            const pixels = Buffer.alloc(size * size * 4);
            for (let y = 0; y < size; y++) {
                const start = ((Math.floor(i / cols) * size + y) * info.width + i % cols * size) * 4;
                data.copy(pixels, y * size * 4, start, start + size * 4);
            }
            return pixels;
        },
    };
}

// The field has a flight phase up to eight pixels above the ground.
// Ground the projected strip at the common shadow without stretching a pose.
function planted(input) {
    let last = input.length - 1;
    while (last > 0 && input[last] < 64) last -= 4;
    const shift = 138 - Math.floor(last / (size * 4));
    if (Math.abs(shift) > 12) throw Error('Unexpected frame contact ' + (138 - shift));
    const output = Buffer.alloc(input.length);
    input.copy(output, Math.max(0, shift) * size * 4, Math.max(0, -shift) * size * 4);
    return output;
}

async function pack(kind, mode, rows, mirror = false, source) {
    const name = kind + '-' + mode + '-v1.webp';
    const entry = packed.get(name);
    const cols = rows[0].length;
    if (!entry || rows.length !== entry.rows || rows.some(row => row.length !== cols)) throw Error(name);
    const create = { width: size * cols, height: size * rows.length, channels: 4, background: '#0000' };
    const cells = await Promise.all(rows.flat().map(async (pixels, i) => {
        const body = planted(pixels);
        const input = mirror ? await sharp(body, { raw }).flop().raw().toBuffer() : body;
        return { input, raw, left: i % cols * size, top: Math.floor(i / cols) * size };
    }));
    const output = await sharp({ create }).composite(cells)
        .webp({ quality: 91, alphaQuality: 100, effort: 5, smartSubsample: true }).toBuffer();
    await writeFile(file('public/underground/actors/' + name), output);
    Object.assign(entry, { cell: size, bytes: output.length, sha256: sha(output) });
    if (source) entry.source = source;
    revisions[kind] ??= createHash('sha256');
    revisions[kind].update(output);
}

for (const id of ['one', 'two']) {
    const folder = 'public/sector-starters/' + id + '/';
    const files = await readdir(file(folder));
    const models = await Promise.all(files.filter(name => name.endsWith('.json')).map(name => json(folder + name)));
    const [model] = models.filter(m => m.banks[0].idle.cell[0] === size);
    const sheet = await unpack(folder + model.banks[0].idle.url);
    for (const [mode, clip, step] of [['idle', 'idle', 1], ['walk', 'walk', 2], ['step', 'run', 1]]) {
        const rows = [7, 5].map(view => {
            const bank = model.banks[view][clip];
            if (bank.url !== model.banks[0].idle.url) throw Error('Starter bank moved');
            return Array.from({ length: bank.count / step }, (_, i) => sheet.cell(bank.firstCell + step * i));
        });
        await pack('starter-' + id, mode, rows, false, sheet.source);
    }
}

const actors = [
    'ashenleaf-defender', 'frostfang-defender', 'moonshadow-defender', 'stormveil-defender',
    'hollow-warden', 'underground-bandit', 'underground-medic', 'underground-night-ninja',
    'underground-patrol', 'underground-wayfarer', 'bell-wraith', 'hollow-hound',
    'cellar-sentry',
];
for (const kind of actors) {
    const single = kind === 'bell-wraith' || kind === 'hollow-hound';
    if (single) {
        const rest = await unpack('public/world-figures/painted/idle/' + kind + '.webp');
        await pack(kind, 'idle', [[4, 5, 6, 7].map(rest.cell)], true, rest.source);
    } else {
        const source = await readFile(file('art/painted-npcs/turns/' + kind + '.webp'));
        await pack(kind, 'idle', await diagonalRests(kind), true, sha(source));
    }
    if (!packed.has(kind + '-step-v1.webp')) continue;
    const motion = await unpack('public/world-figures/painted/motion/' + kind + '.webp');
    // The sentry patrols at a walk. Sample alternating contacts and passing
    // poses from the first eight cells of each heading, with no flight phase.
    const offset = kind === 'cellar-sentry' ? 0 : 8;
    const rows = (single ? [1] : [1, 3]).map(view => [4, 6, 0, 2].map(phase => motion.cell(view * 16 + offset + phase)));
    await pack(kind, 'step', rows, true, motion.source);
}

for (const receipt of [figures, walk]) receipt.totalBytes = receipt.files.reduce((sum, row) => sum + row.bytes, 0);
figures.projectedCast = 'The two starter atlases and painted field cast are registered by scripts/painted-npcs/expedition.mjs.';
walk.artwork = 'Four alternating steps per diagonal from each detailed sector starter atlas. Source digests identify the original WebP pages.';
delete walk.prompts;
await save('art-source/underground-actors.json', figures);
await save('art-source/expedition-walk.json', walk);
await save('src/data/expedition-cast.json', Object.fromEntries(Object.entries(revisions)
    .map(([kind, digest]) => [kind, digest.digest('hex').slice(0, 16)])));
console.log('Figures', figures.totalBytes, 'Walk', walk.totalBytes);
