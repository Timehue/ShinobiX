import { pathInMask, sectorWalkMask, type WalkMask } from './sector-walk-mask.js';

// Players can pass behind this foreground art. Keep staged residents and their
// walking routes in sight at the quay stairs, the mill yard and the inn.
const coverBySector: Readonly<Partial<Record<number, readonly number[]>>> = {
    7: [27, 28, 29, 41],
    43: [43, 45, 55, 56, 57, 67, 68, 79, 80, 81, 85, 86],
    45: [43, 44, 45, 102],
};
const residentMasks = new Map<number, WalkMask>();
const noCover: readonly number[] = [];
export const lifeForegroundTiles = (sector: number): readonly number[] => coverBySector[sector] ?? noCover;

export function lifeWalkPath(sector: number, from: number, to: number): number[] | null {
    const ground = sectorWalkMask(sector), cover = coverBySector[sector];
    if (!cover || !ground) return pathInMask(ground, from, to);
    let mask = residentMasks.get(sector);
    if (!mask) {
        mask = ground.map((row, y) => Array.from(row, (cell, x) => cover.includes(y * 12 + x) ? '#' : cell).join(''));
        residentMasks.set(sector, mask);
    }
    return pathInMask(mask, from, to);
}
