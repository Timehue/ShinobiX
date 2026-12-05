import { pointAlong, type WorldChunk, type WorldPoint, type WorldRoad } from '../../../shared/continuous-world-space';
import type { SectorExit } from '../../../shared/sector-links';
import { inward } from './world-road-mouths';

export const trailRow = (terrain: string) => terrain === 'snow' ? 3
    : ['salt', 'brackwater', 'schist', 'meadow'].includes(terrain) ? 2
    : terrain === 'cinder' || terrain === 'masonry' ? 1 : 0;

export function trailPattern(ctx: CanvasRenderingContext2D, atlas: HTMLImageElement, row: number, local = false) {
    const tile = document.createElement('canvas');
    const n = tile.width = tile.height = local ? atlas.naturalHeight - atlas.naturalWidth : atlas.naturalWidth / 2;
    const surface = tile.getContext('2d')!;
    surface.drawImage(atlas, local ? 2 * n : row % 2 * n, local ? atlas.naturalWidth : Math.floor(row / 2) * n, n, n, 0, 0, n, n);
    if (row === 3 && !local) {
        // Packed snow picks up exposed earth on the traveled strip, so it can be
        // followed even where the surrounding snow and trail share a texture.
        surface.globalCompositeOperation = 'multiply';
        surface.fillStyle = '#a482655c';
        surface.fillRect(0, 0, n, n);
    }
    const pattern = ctx.createPattern(tile, 'repeat')!;
    pattern.setTransform(new DOMMatrix().rotate(row * 17 + 9).scale((local ? 2.4 : 5.6) / n));
    return pattern;
}

const ENTRANCE_IN = 1.65, ENTRANCE_HALF = 1.25, ENTRANCE_RESOLUTION = 64;
const soften = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
export type TrailEntrance = ReturnType<typeof trailEntrance>;

// Smooth cell noise puts bends and worn patches at different intervals on each road.
const trailNoise = (distance: number, seed: number) => {
    const i = Math.floor(distance);
    const sample = (n: number) => (Math.sin(n * 78.23 + seed * 33.17) * 43758.54 % 1);
    return sample(i) + (sample(i + 1) - sample(i)) * soften(distance - i);
};

/** The authored stone or dirt fades out in both directions around the mouth. */
export function trailEntrance(floor: HTMLCanvasElement, chunk: WorldChunk, exit: SectorExit, straight: number, depth: number, pavedSpan = false) {
    const tile = floor.width / 12, [dx, dy] = inward[exit.direction];
    const angle = Math.atan2(-dy, -dx);
    const sampleX = (exit.tile % 12 + .5 + dx * (depth - 1) / 2) * tile;
    const sampleY = (Math.floor(exit.tile / 12) + .5 + dy * (depth - 1) / 2) * tile;
    const patch = document.createElement('canvas');
    const length = Math.round(tile * depth), band = Math.round(tile * 1.65);
    patch.width = length; patch.height = band;
    const paint = patch.getContext('2d')!;
    paint.translate(length / 2, band / 2); paint.rotate(-angle);
    paint.drawImage(floor, -sampleX, -sampleY);
    const surface = document.createElement('canvas');
    // Stone gives way to gravel along the actual departure. Stop the sample
    // before a corner so a road turning beside the gate has no false straight spur.
    const reach = Math.max(.45, Math.min(straight - .5, depth * 1.25, pavedSpan ? straight * .72 : 5));
    const span = ENTRANCE_IN + reach;
    const width = surface.width = Math.round(span * ENTRANCE_RESOLUTION);
    const height = surface.height = Math.round(ENTRANCE_HALF * 2 * ENTRANCE_RESOLUTION);
    const ctx = surface.getContext('2d')!;
    {
        // One continuous strip of pavement. Each stone occurs once, even on the
        // longest approach. Short source lanes turn into packed earth sooner.
        const bandHeight = band * ENTRANCE_RESOLUTION / tile;
        const used = Math.min(length, span * tile);
        ctx.drawImage(patch, length - used, 0, used, band, 0, (height - bandHeight) / 2, width, bandHeight);
        const sample = ctx.getImageData(0, 0, width, height);
        const pixels = ctx.createImageData(width, height);
        for (let x = 0; x < width; x++) {
            const d = x / ENTRANCE_RESOLUTION;
            const turn = trailNoise(d * .66, exit.tile);
            const shift = trailNoise(d * .79, chunk.sector) * 8;
            const along = d - ENTRANCE_IN, progress = Math.max(0, along / reach);
            const center = .19 * Math.sin(along * 1.5) * progress;
            const half = .66 - (pavedSpan ? .05 : .25) * progress;
            const left = half + .15 * trailNoise(along * 1.7, exit.tile + 1);
            const right = half + .15 * trailNoise(along * 1.7, exit.tile + 2);
            const fade = soften(1 + along / ENTRANCE_IN) * soften((1 - progress) * 1.5);
            for (let y = 0; y < height; y++) {
                const across = y / ENTRANCE_RESOLUTION - ENTRANCE_HALF;
                const sx = Math.max(0, Math.min(width - 1, Math.round(x + turn * (8 + across * 9))));
                const sy = Math.max(0, Math.min(height - 1, Math.round(y + shift)));
                const s = (sy * width + sx) * 4, t = (y * width + x) * 4;
                pixels.data[t] = sample.data[s]; pixels.data[t + 1] = sample.data[s + 1]; pixels.data[t + 2] = sample.data[s + 2];
                pixels.data[t + 3] = sample.data[s + 3] * fade * soften(((across < 0 ? left : right) - Math.abs(across - center)) / .24);
            }
        }
        ctx.putImageData(pixels, 0, 0);
    }
    patch.width = patch.height = 0;
    return { surface, span, x: chunk.x + exit.tile % 12 + .5 - dx * .5,
        y: chunk.y + Math.floor(exit.tile / 12) + .5 - dy * .5, angle };
}

type Bank = { x: number; y: number; nx: number; ny: number; left: number; right: number };

function outline(banks: Bank[], start: number, end: number, width: number) {
    const path = new Path2D();
    const side = (bank: Bank, offset: number): WorldPoint => ({ x: bank.x + bank.nx * offset, y: bank.y + bank.ny * offset });
    const p = side(banks[start], banks[start].left * width);
    path.moveTo(p.x, p.y);
    for (let i = start + 1; i <= end; i++) {
        const p = side(banks[i], banks[i].left * width); path.lineTo(p.x, p.y);
    }
    for (let i = end; i >= start; i--) {
        const p = side(banks[i], -banks[i].right * width); path.lineTo(p.x, p.y);
    }
    path.closePath(); return path;
}

/** World-space surfaces continue through bends. The outlines follow the surveyed path,
 * with different erosion on each shoulder and a short material transition between regions. */
export function surveyTrail(road: WorldRoad, from: number, to: number, seed: number, villageEntry = false, villageExit = false) {
    const banks: Bank[] = [];
    const grass: { x: number; y: number; size: number }[] = [];
    const steps = Math.ceil(road.length / .19);
    for (let i = 0; i <= steps; i++) {
        const d = road.length * i / steps, p = pointAlong(road.points, d);
        const a = pointAlong(road.points, Math.max(0, d - 1.35)), b = pointAlong(road.points, Math.min(road.length, d + 1.35));
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const nx = -(b.y - a.y) / length, ny = (b.x - a.x) / length;
        const drift = (.38 * Math.sin(d * .68 + seed) + .10 * Math.sin(d * 1.57 + seed)) * Math.min(1, d / 2, (road.length - d) / 2);
        const curve = i === 0 || i === steps ? 0 : .48;
        const gateDistance = Math.min(villageEntry ? d : Infinity, villageExit ? road.length - d : Infinity);
        const laneWidth = .58 + .42 * Math.min(1, gateDistance / 5);
        banks.push({
            x: p.x + curve * (a.x + b.x - 2 * p.x) + nx * drift,
            y: p.y + curve * (a.y + b.y - 2 * p.y) + ny * drift, nx, ny,
            left: laneWidth * (.54 + .17 * Math.sin(d * .81 + seed) + .14 * trailNoise(d * 2.1, seed)),
            right: laneWidth * (.52 + .15 * Math.cos(d * .73 + seed) + .15 * trailNoise(d * 1.84, seed + 3))
        });
        const surface = d < road.length / 2 ? from : to;
        if ((surface === 0 || surface === 2) && d > 1.6 && d < road.length - 1.6) {
            const bank = banks[i];
            for (const side of [-1, 1]) {
                const noise = Math.sin(i * 32.17 + seed * 3.61 + side * 59.4) * 7531.13;
                const t = noise - Math.floor(noise);
                if (t > .19 + .13 * Math.sin(d * 1.9 + side)) continue;
                const offset = (side > 0 ? bank.left : -bank.right) * (.84 + t);
                grass.push({ x: bank.x + nx * offset, y: bank.y + ny * offset, size: .19 + t * .72 });
            }
        }
    }
    const layers = [];
    // Each translucent band changes material at a different point on the road.
    // Both surfaces then keep the same feathered shoulder through the crossing.
    for (let i = 0; i < 12; i++) {
        const width = 1.65 - i * .115, alpha = .045 + i * .018;
        const offset = ((i * 7) % 12 - 5.5) * Math.min(.7 / road.length, .055);
        const split = from === to ? steps : Math.round(steps * (.5 + offset));
        layers.push({ path: outline(banks, 0, split, width), row: from, alpha });
        if (split < steps) layers.push({ path: outline(banks, split, steps, width), row: to, alpha });
    }
    return { layers, grass };
}

export function paintTrail(ctx: CanvasRenderingContext2D, patterns: CanvasPattern[], trail: ReturnType<typeof surveyTrail>,
    mouths: (TrailEntrance | undefined)[], grasses?: HTMLImageElement) {
    ctx.save();
    for (const layer of trail.layers) {
        ctx.fillStyle = patterns[layer.row]; ctx.globalAlpha = layer.alpha; ctx.fill(layer.path);
    }
    ctx.globalAlpha = 1;
    for (const mouth of mouths) {
        if (!mouth) continue;
        ctx.save(); ctx.translate(mouth.x, mouth.y); ctx.rotate(mouth.angle);
        ctx.drawImage(mouth.surface, -ENTRANCE_IN, -ENTRANCE_HALF, mouth.span, ENTRANCE_HALF * 2);
        ctx.restore();
    }
    if (grasses) {
        ctx.globalAlpha = .78;
        for (const g of trail.grass) ctx.drawImage(grasses, 0, 0, grasses.naturalWidth, grasses.naturalHeight * .69,
            g.x - g.size / 2, g.y - g.size * .49, g.size, g.size * .52);
    }
    ctx.restore();
}
