import { pointAlong, type WorldPoint, type WorldRoad } from '../../../shared/continuous-world-space';

export const trailRow = (terrain: string) => terrain === 'snow' ? 3
    : ['salt', 'brackwater', 'schist', 'meadow'].includes(terrain) ? 2
    : terrain === 'cinder' || terrain === 'masonry' ? 1 : 0;

export function trailPattern(ctx: CanvasRenderingContext2D, atlas: HTMLImageElement, row: number) {
    const tile = document.createElement('canvas');
    const n = tile.width = tile.height = atlas.naturalWidth / 2;
    tile.getContext('2d')!.drawImage(atlas, row % 2 * n, Math.floor(row / 2) * n, n, n, 0, 0, n, n);
    const pattern = ctx.createPattern(tile, 'repeat')!;
    pattern.setTransform(new DOMMatrix().rotate(row * 17 + 9).scale(5.6 / n));
    return pattern;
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
export function surveyTrail(road: WorldRoad, from: number, to: number, seed: number) {
    const banks: Bank[] = [];
    const steps = Math.ceil(road.length / .35);
    for (let i = 0; i <= steps; i++) {
        const d = road.length * i / steps, p = pointAlong(road.points, d);
        const a = pointAlong(road.points, Math.max(0, d - .9)), b = pointAlong(road.points, Math.min(road.length, d + .9));
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const nx = -(b.y - a.y) / length, ny = (b.x - a.x) / length;
        const drift = (.12 * Math.sin(d * .64 + seed) + .055 * Math.sin(d * 1.57)) * Math.min(1, d, road.length - d);
        const curve = i === 0 || i === steps ? 0 : .35;
        banks.push({
            x: p.x + curve * (a.x + b.x - 2 * p.x) + nx * drift,
            y: p.y + curve * (a.y + b.y - 2 * p.y) + ny * drift, nx, ny,
            left: .50 + .075 * Math.sin(d * .77 + seed) + .038 * Math.cos(d * 2.29),
            right: .51 + .073 * Math.cos(d * .91 + seed) + .035 * Math.sin(d * 2.61)
        });
    }
    const widths = [1.62, 1.40, 1.23, 1.07, .87];
    const zones = widths.map(width => outline(banks, 0, steps, width));
    const transition: Path2D[] = [];
    if (from !== to) {
        for (let i = 0; i < 8; i++) {
            const start = Math.round(steps * (.5 + (i - 3.5) * Math.min(1 / 12, .8 / road.length)));
            transition.push(outline(banks, start, steps, 1.04));
        }
    }
    return { zones, transition, from, to };
}

export function paintTrail(ctx: CanvasRenderingContext2D, patterns: CanvasPattern[], trail: ReturnType<typeof surveyTrail>) {
    ctx.save(); ctx.fillStyle = patterns[trail.from];
    const opacity = [.09, .16, .28, .49, .88];
    trail.zones.forEach((path, i) => { ctx.globalAlpha = opacity[i]; ctx.fill(path); });
    ctx.fillStyle = patterns[trail.to];
    trail.transition.forEach((path, i) => { ctx.globalAlpha = 1 / (8 - i); ctx.fill(path); });
    ctx.restore();
}