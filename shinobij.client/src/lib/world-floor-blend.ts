import type { WalkMask } from '../../../shared/sector-walk-mask';

export const FLOOR_SKIRT = 2.5;
const SIZE = 12, SAMPLE = 60;
const sides = [[0, 0, 0, 1], [11, 0, 0, 1], [0, 0, 1, 0], [0, 11, 1, 0]] as const;
const smooth = (t: number) => { const a = Math.min(1, Math.max(0, t)); return a * a * (3 - 2 * a); };
const grain = (t: number) => .15 + .70 * (1 - Math.abs((t - Math.floor(t)) * 2 - 1));

/** Use small patches of bare ground for the skirt. Road, water, trees and
 * buildings stay in the painting, so no feature is duplicated outside it. */
export function blendWorldFloor(floor: HTMLCanvasElement, mask: WalkMask | undefined, sector: number, groundSamples?: readonly number[]) {
    const size = SIZE * SAMPLE, surface = document.createElement('canvas');
    const extent = (SIZE + 2 * FLOOR_SKIRT) * SAMPLE;
    surface.width = surface.height = extent;
    const ctx = surface.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(floor, 0, 0, size, size);
    const source = ctx.getImageData(0, 0, size, size).data;
    const ground: { x: number; y: number }[] = [];
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
        if ((mask?.[y]?.[x] ?? '.') === '.' && (!groundSamples || groundSamples.includes(y * SIZE + x))) ground.push({ x, y });
    }
    const lanes = sides.map(([x, y, dx, dy]) => Array.from({ length: SIZE }, (_, i) => {
        const atX = x + dx * i, atY = y + dy * i;
        return ground.reduce((best, t) => Math.hypot(t.x - atX, t.y - atY) < Math.hypot(best.x - atX, best.y - atY) ? t : best,
            ground[0] ?? { x: 5, y: 5 });
    }));
    const ribbon = ctx.createImageData(extent, extent);
    for (let y = 0; y < extent; y++) for (let x = 0; x < extent; x++) {
        const u = x / SAMPLE - FLOOR_SKIRT, v = y / SAMPLE - FLOOR_SKIRT;
        const acrossX = Math.min(u, SIZE - u), acrossY = Math.min(v, SIZE - v);
        const depth = Math.min(acrossX, acrossY);
        if (depth > 1.8) continue;
        const side = acrossX < acrossY ? Number(u > SIZE / 2) : 2 + Number(v > SIZE / 2);
        const lane = Math.max(0, Math.min(11, (side < 2 ? v : u) - .5));
        const before = Math.floor(lane), mix = smooth(lane - before), pair = lanes[side];
        const a = pair[before], b = pair[Math.min(11, before + 1)];
        const dx = Math.floor(grain(u + .23 * Math.sin(v * 1.6)) * SAMPLE);
        const dy = Math.floor(grain(v + .26 * Math.sin(u * 1.5)) * SAMPLE);
        const p = ((a.y * SAMPLE + dy) * size + a.x * SAMPLE + dx) * 4;
        const q = ((b.y * SAMPLE + dy) * size + b.x * SAMPLE + dx) * 4;
        const j = (y * extent + x) * 4;
        for (let i = 0; i < 3; i++) ribbon.data[j + i] = source[p + i] * (1 - mix) + source[q + i] * mix;
        const lobe = Math.sin(u * 1.32 + v * .93 + sector) + .45 * Math.sin(u * 3.6 - v * 2.4);
        const feather = 1.52 + .62 * lobe;
        ribbon.data[j + 3] = 255 * smooth(1 + depth / feather) * (.54 + .46 * smooth(1 + depth + lobe * .4));
    }
    ctx.putImageData(ribbon, 0, 0);

    const edge = document.createElement('canvas');
    const cells = edge.width = edge.height = 120;
    const alpha = edge.getContext('2d')!;
    const pixels = alpha.createImageData(cells, cells);
    for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
        const u = x / (cells - 1) * SIZE, v = y / (cells - 1) * SIZE;
        const depth = Math.min(u, v, SIZE - u, SIZE - v);
        const feather = 1.12 + .37 * Math.sin(u * 2.5 + v * 1.8 + sector) + .21 * Math.sin(u * 5.6 - v * 4.3);
        pixels.data[(y * cells + x) * 4 + 3] = 255 * smooth(depth / feather);
    }
    alpha.putImageData(pixels, 0, 0);
    const paint = floor.getContext('2d')!;
    paint.globalCompositeOperation = 'destination-in';
    paint.drawImage(edge, 0, 0, floor.width, floor.height);
    edge.width = edge.height = 0;
    return surface;
}
