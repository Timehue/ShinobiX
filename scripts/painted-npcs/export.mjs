// node --import tsx scripts/painted-npcs/export.mjs <output-directory> [kind ...]
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import versions from '../../shinobij.client/src/data/painted-npcs.json' with { type: 'json' };
import { npcCell, paintedNpcModel } from '../../shinobij.client/src/lib/painted-npc.ts';

const root = new URL('../../shinobij.client/public/world-figures/painted/', import.meta.url);
const rows = ['south', 'southeast', 'east', 'northeast', 'north', 'northwest', 'west', 'southwest'];
const cell = 144, output = 125, width = cell * 16, height = cell * 8;

/** Reconstruct the full eight-direction sheet using the same camera banks and
 * leading foot as the game. Two adjacent groups of eight are walk and run. */
export async function movementSheet(id) {
    if (!Object.hasOwn(versions, id)) throw Error('Unknown NPC ' + id);
    const read = tier => readFile(new URL(tier + '/' + id + '.webp', root));
    const [idle, motion, small] = await Promise.all(['idle', 'motion', 'motion-1x'].map(read));
    const revision = createHash('sha256').update(idle).update(motion).update(small).digest('hex').slice(0, 16);
    if (revision !== versions[id]) throw Error('Stale NPC pages for ' + id);
    const { data, info } = await sharp(motion).raw().toBuffer({ resolveWithObject: true });
    if (info.width !== 8 * cell || info.height !== 10 * cell || info.channels !== 4)
        throw Error('Invalid NPC sheet for ' + id);
    const sheet = Buffer.alloc(width * height * 4);
    const { banks } = paintedNpcModel(id, false, false);
    for (const [row, bank] of banks.entries()) {
        const mirror = row > 4;
        for (let col = 0; col < 16; col++) {
            const clip = col < 8 ? bank.walk : bank.run;
            const frame = npcCell(clip.firstCell, col % 8, clip.count, mirror);
            const left = frame % clip.cols * cell, top = Math.floor(frame / clip.cols) * cell;
            for (let y = 0; y < cell; y++) {
                const from = ((top + y) * info.width + left) * 4;
                const to = ((row * cell + y) * width + col * cell) * 4;
                if (!mirror) data.copy(sheet, to, from, from + cell * 4);
                else for (let x = 0; x < cell; x++)
                    sheet.writeUInt32LE(data.readUInt32LE(from + (cell - x - 1) * 4), to + x * 4);
            }
        }
    }
    return sharp(sheet, { raw: { width, height, channels: 4 } }).resize(16 * output, 8 * output)
        .png({ compressionLevel: 8, adaptiveFiltering: true }).toBuffer();
}

if (import.meta.main) {
    const [folder, ...selected] = process.argv.slice(2);
    if (!folder) throw Error('Specify an output directory for the transparent sheets');
    const ids = selected.length ? [...new Set(selected)] : Object.keys(versions);
    const images = [];
    await mkdir(folder, { recursive: true });
    for (const id of ids) {
        const bytes = await movementSheet(id);
        const file = id + '.png';
        await writeFile(join(folder, file), bytes);
        images.push({ id, file, revision: versions[id], sha256: createHash('sha256').update(bytes).digest('hex') });
        console.log(images.length + '/' + ids.length, file);
    }
    const atlas = {
        name: 'Shinobi Journey', width: 16 * output, height: 8 * output, cell: [output, output],
        origin: [output / 2, Number((139 * output / cell).toFixed(2))], rowOrder: rows,
        clips: { walk: { first: 0, count: 8 }, run: { first: 8, count: 8 } }, images,
    };
    await writeFile(join(folder, 'atlas.json'), JSON.stringify(atlas, null, 2) + '\n');
}
