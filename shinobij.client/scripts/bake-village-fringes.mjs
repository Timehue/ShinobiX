import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const maps = new URL('../public/sector-map/', import.meta.url);
const { layouts } = JSON.parse(await readFile(new URL('../../shared/sector-floor-layout-data.json', import.meta.url), 'utf8'));
const maskSize = 144;

function smooth(t) {
    t = Math.max(0, Math.min(1, t));
    return t * t * (3 - 2 * t);
}

// Preserve the paved threshold at an exit. Between exits let the two landscapes
// meet along irregular banks, well outside the walls.
function bank(layout, side, along, depth, seed) {
    const phase = along * Math.PI * 2;
    let reach = .18 + .045 * Math.sin(phase * 2 + seed) + .027 * Math.cos(phase * 5 - seed);
    for (const exit of layout.exits) {
        if (exit.direction !== side) continue;
        const lane = side === 'west' || side === 'east' ? Math.floor(exit.tile / 12) : exit.tile % 12;
        reach = .085 + (reach - .085) * smooth(Math.abs(along * 12 - lane - .5) - .35);
    }
    return smooth(depth / reach);
}

// Blend ordinary sector paintings into the land beneath them as well. A single
// small alpha texture lets distant cameras share the same irregular edges.
const floorEdge = Buffer.alloc(maskSize * maskSize * 4, 255);
for (let y = 0; y < maskSize; y++) for (let x = 0; x < maskSize; x++) {
    const u = (x + .5) / maskSize, v = (y + .5) / maskSize;
    const fade = (along, depth, phase) => smooth(depth / (.18 + .056 * Math.sin(along * 16 + phase) + .023 * Math.cos(along * 43 - phase)));
    floorEdge[(y * maskSize + x) * 4 + 3] = Math.round(255 * fade(v, u, 0) * fade(v, 1 - u, 2) * fade(u, v, 4) * fade(u, 1 - v, 6));
}
await sharp(floorEdge, { raw: { width: maskSize, height: maskSize, channels: 4 } }).webp({ lossless: true })
    .toFile(fileURLToPath(new URL('world-terrain/floor-edge-v1.webp', maps)));

for (const layout of Object.values(layouts).filter(layout => layout.village)) {
    const cinder = layout.sector === 67;
    const size = cinder ? 512 : 944;
    const roads = sharp(await readFile(new URL('world-terrain/road-surfaces.webp', maps)));
    const roadSize = (await roads.metadata()).width / 2;
    const roadRow = layout.sector === 26 ? 3 : cinder ? 1 : layout.sector === 1 ? 2 : 0;
    const path = await roads.extract({ left: roadRow % 2 * roadSize, top: Math.floor(roadRow / 2) * roadSize,
        width: roadSize, height: roadSize }).resize(maskSize, maskSize).removeAlpha().raw().toBuffer();
    const landscape = sharp(await readFile(cinder ? new URL('world-terrain/cinder.webp', maps)
        : new URL(`../art-source/village-wilderness/sector-${layout.sector}.png`, import.meta.url)));
    const rgba = await landscape.resize(size, size).removeAlpha().ensureAlpha().raw().toBuffer();
    const mask = Buffer.alloc(maskSize * maskSize * 4, 255);
    // Match the earth and rock values at the edge of the approved painting.
    // Skyline, walls and buildings are excluded from this colour sample.
    const edge = await sharp(await readFile(new URL(`s${layout.artKey}.webp`, maps))).resize(64, 64).removeAlpha().raw().toBuffer();
    const village = [0, 0, 0], wild = [0, 0, 0];
    let count = 0;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
        if (Math.min(x, y, 63 - x, 63 - y) > 5) continue;
        for (let c = 0; c < 3; c++) village[c] += edge[(y * 64 + x) * 3 + c];
        count++;
    }
    for (let i = 0; i < rgba.length; i += 4) for (let c = 0; c < 3; c++) wild[c] += rgba[i + c];
    const shift = village.map((sum, c) => .8 * (sum / count - wild[c] / (size * size)));
    // Carry a quiet patch of local soil down the roads beyond the painting.
    // Lowest variance avoids putting a conspicuous tree or boulder on repeat.
    let best = Infinity, swatchX = 0, swatchY = 0;
    for (let y = 0; y + maskSize <= size; y += 32) for (let x = 0; x + maskSize <= size; x += 32) {
        let sum = 0, squares = 0, samples = 0;
        for (let j = y; j < y + maskSize; j += 8) for (let i = x; i < x + maskSize; i += 8) {
            const p = (j * size + i) * 4;
            const light = .25 * rgba[p] + .5 * rgba[p + 1] + .25 * rgba[p + 2];
            sum += light; squares += light * light; samples++;
        }
        const variance = squares / samples - (sum / samples) ** 2;
        if (variance < best) { best = variance; swatchX = x; swatchY = y; }
    }
    const soil = Buffer.alloc(maskSize * maskSize * 4, 255);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        for (let c = 0; c < 3; c++) rgba[i + c] = Math.max(0, Math.min(255, Math.round(rgba[i + c] + shift[c])));
        if (x >= swatchX && x < swatchX + maskSize && y >= swatchY && y < swatchY + maskSize) {
            rgba.copy(soil, ((y - swatchY) * maskSize + x - swatchX) * 4, i, i + 3);
        }
        const u = (x + .5) / size * 2 - 1, v = (y + .5) / size * 2 - 1;
        const angle = Math.atan2(v, u), radius = Math.hypot(u, v);
        const fadeStart = .57 + .09 * Math.sin(angle * 3 + layout.sector) + .04 * Math.sin(angle * 7);
        const exposed = smooth((Math.max(Math.abs(u), Math.abs(v)) - .17) / .045);
        rgba[i + 3] = Math.round(255 * exposed * smooth((1 - radius) / (1 - fadeStart)));
    }
    for (let y = 0; y < maskSize; y++) for (let x = 0; x < maskSize; x++) {
        const i = y * maskSize + x;
        for (let c = 0; c < 3; c++) {
            // Local soil shows through the worn gravel and compacted snow.
            path[i * 3 + c] = Math.round(.52 * path[i * 3 + c] + .48 * soil[i * 4 + c]);
        }
        const u = (x + .5) / maskSize, v = (y + .5) / maskSize, seed = layout.sector;
        mask[(y * maskSize + x) * 4 + 3] = Math.round(255 * bank(layout, 'west', v, u, seed)
            * bank(layout, 'east', v, 1 - u, seed + 2) * bank(layout, 'north', u, v, seed + 4)
            * bank(layout, 'south', u, 1 - v, seed + 6));
    }
    // One request delivers the continuous wilderness painting and the floor cutout.
    // Downsample only the distant wilderness. Keep the three road and floor samples at native resolution.
    const width = Math.min(size, 768);
    const wilderness = await sharp(rgba, { raw: { width: size, height: size, channels: 4 } }).resize(width, width).raw().toBuffer();
    await sharp({ create: { width, height: width + maskSize, channels: 4, background: '#0000' } })
        .composite([{ input: wilderness, raw: { width, height: width, channels: 4 }, left: 0, top: 0 },
            { input: mask, raw: { width: maskSize, height: maskSize, channels: 4 }, left: 0, top: width },
            { input: soil, raw: { width: maskSize, height: maskSize, channels: 4 }, left: maskSize, top: width },
            { input: path, raw: { width: maskSize, height: maskSize, channels: 3 }, left: maskSize * 2, top: width }])
        .webp({ quality: 53, alphaQuality: 90, effort: 6 }).toFile(fileURLToPath(new URL(`world-terrain/village-fringe-${layout.sector}-v2.webp`, maps)));
}
