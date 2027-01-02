// node --import tsx scripts/painted-npcs/bake.mjs [kind ...]
// Sources live outside public. Rebuild the still, both motion resolutions,
// the small standing fallback and post gestures together after a costume edit.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import residents from '../../shared/cinderhold-world-models.json' with { type: 'json' };
import sources from '../../shinobij.client/art/painted-npcs/sources.json' with { type: 'json' };
import { standingFigureRevision } from '../world-standing-revision.mjs';
import { actorPoses } from './biped.mjs';
import { standingPose } from './standing.mjs';

const client = new URL('../../shinobij.client/', import.meta.url);
const root = new URL('public/world-figures/', client);
const index = new URL('src/data/painted-npcs.json', client);
const creatures = sources.creatureRest.ids;
const raw = { width: 144, height: 144, channels: 4 };
const kinds = [
    ...(await readdir(new URL('src/data/sector-models/', client)))
        .filter((file) => file.endsWith('.json') && !file.startsWith('starter-'))
        .map((file) => file.slice(0, -5)),
    ...residents.map(({ id }) => 'cinderhold-' + id),
    // Event costumes are painted directly from character studies. They have
    // no downloadable sector model and need no model pin.
    ...Object.keys(sources.eventReferences),
].sort();

// Quadrupeds, the hovering wraith and the long-armed riftspawn have
// individually painted cycles. Their source rows are ready to lay out.
async function creaturePoses(id, directory = 'creatures', columns = 17) {
    const src = new URL('art/painted-npcs/' + directory + '/' + id + '.webp', client);
    const { data, info } = await sharp(await readFile(src))
        .raw()
        .toBuffer({ resolveWithObject: true });
    if (info.width !== columns * 144 || info.height !== 5 * 144 || info.channels !== 4)
        throw Error('Invalid poses for ' + id);
    return Array.from({ length: 5 }, (_, row) =>
        Array.from({ length: columns }, (_, column) => {
            const cell = Buffer.alloc(144 * 144 * 4);
            for (let y = 0; y < 144; y++) {
                const offset = ((row * 144 + y) * info.width + column * 144) * 4;
                data.copy(cell, y * 144 * 4, offset, offset + 144 * 4);
            }
            return cell;
        }),
    );
}

async function sheet(cells, columns) {
    const layout = cells.map((input, i) => ({
        input,
        raw,
        left: (i % columns) * 144,
        top: Math.floor(i / columns) * 144,
    }));
    const create = { width: columns * 144, height: (cells.length / columns) * 144, channels: 4, background: '#0000' };
    return sharp({ create }).composite(layout).raw().toBuffer({ resolveWithObject: true });
}

// Keep bright brass, straw and fire inside the silhouette. In the outer
// two pixels their highlights can otherwise read as a halo on night maps.
function shadeContour(cell) {
    for (let i = 0; i < cell.length; i += 4) {
        const r = cell[i], g = cell[i + 1], b = cell[i + 2];
        if (!cell[i + 3] || r < 140 || g < 95 || g - b < 24 || r - b < 42) continue;
        let light = 1;
        for (const d of [-144, -1, 1, 144]) {
            if (cell[i + d * 4 + 3] < 110 || cell[i + 3] < 160) light = 0.57;
            else if (cell[i + d * 8 + 3] < 110) light = Math.min(light, 0.76);
        }
        for (let c = 0; c < 3; c++) cell[i + c] = Math.round(cell[i + c] * light);
    }
}

async function bake(id) {
    const poses = await (creatures.includes(id) ? creaturePoses(id) : actorPoses(id));
    for (const row of poses) for (const cell of row) shadeContour(cell);
    // The wraith keeps floating while stationary. Sample the ragged robe at
    // quarter turns of its glide, without requesting the walking page at rest.
    const pauses = id === 'bell-wraith' ? poses.flatMap(row => [row[1], row[3], row[5], row[7]]) :
        creatures.includes(id) ? (await creaturePoses(id, 'rest', 4)).flat() : poses.map(row => row[0]);
    if (creatures.includes(id) && id !== 'bell-wraith') for (const cell of pauses) shadeContour(cell);
    const rest = await sheet(pauses, creatures.includes(id) ? 4 : 5);
    const cycle = await sheet(
        poses.flatMap((row) => row.slice(1)),
        8,
    );
    const opts = { effort: 5, smartSubsample: true, alphaQuality: 94 };
    const idle = await sharp(rest.data, { raw: rest.info })
        .webp({ ...opts, quality: 93 })
        .toBuffer();
    const detail = await sharp(cycle.data, { raw: cycle.info })
        .webp({ ...opts, quality: 86 })
        .toBuffer();
    const standard = await sharp(cycle.data, { raw: cycle.info })
        // Mitchell keeps fine pale hair from picking up a bright fringe on the smaller page.
        .resize({ width: 8 * 96, kernel: 'mitchell' })
        .webp({ ...opts, quality: 82 })
        .toBuffer();
    const still = await standingPose(idle);
    const digest = createHash('sha256');
    for (const [directory, bytes] of [
        ['idle', idle],
        ['motion', detail],
        ['motion-1x', standard],
    ]) {
        await writeFile(new URL('painted/' + directory + '/' + id + '.webp', root), bytes);
        digest.update(bytes);
    }
    await writeFile(new URL('v1/' + id + '.webp', root), still);
    console.log(id, idle.length, detail.length, standard.length, still.length);
    return digest.digest('hex').slice(0, 16);
}

const selected = process.argv.slice(2);
for (const id of selected) if (!kinds.includes(id)) throw Error('Unknown NPC ' + id);
const versions = selected.length ? JSON.parse(await readFile(index)) : {};
for (const dir of ['idle', 'motion', 'motion-1x'])
    await mkdir(new URL('painted/' + dir + '/', root), { recursive: true });
for (const id of selected.length ? selected : kinds) versions[id] = await bake(id);
await writeFile(index, JSON.stringify(versions, kinds, 2) + '\n');
const revision = await standingFigureRevision(fileURLToPath(new URL('v1/', root)));
await writeFile(new URL('../shared/world-standing-revision.json', client), JSON.stringify(revision) + '\n');
await import('../bake-post-gestures.mjs');
