import art from '../../shared/coast-art.json';
import { coastLayout } from '../../shared/coast-world.js';
import { COAST_GRID, coastPropPieces, type CoastForegroundCrop } from '../../shared/coast-world-rules.js';

const floors: Record<string, { bytes: number; foreground?: CoastForegroundCrop[] }> = art.floors;
const masks = new Map<number, readonly string[]>();

/** Residents and patrols use the public side of tall props. Only cutouts sharing the actor depth order can be crossed behind. */
export function coastActorMask(sector: number): readonly string[] {
    const known = masks.get(sector);
    if (known) return known;
    const layout = coastLayout(sector);
    if (!layout) return [];
    const props = coastPropPieces(floors[sector]?.foreground ?? []);
    const mask = props.length ? layout.mask.map((line, row) => [...line].map((cell, col) => {
        if (cell !== '.' && cell !== '=') return cell;
        const x = (col + .5) / COAST_GRID, y = (row + .5) / COAST_GRID;
        return props.some(p => !p.sortActors && y >= p.top && y <= p.feet && x >= p.left - .04 && x <= p.left + p.width + .04)
            ? '#' : cell;
    }).join('')) : layout.mask;
    masks.set(sector, mask);
    return mask;
}
