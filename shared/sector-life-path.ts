import { pathInMask, sectorWalkMask, type WalkMask } from './sector-walk-mask.js';
import { worldCanvasHiddenTile } from './world-canvas-hidden.js';

// Players can pass behind this foreground art. Keep staged residents and their
// walking routes in sight at the quay stairs and the inn. (Sector 43's mill yard list went with the
// 2026-12 world painting: its windmill, cottage and barn are real cut-outs with solid bases now.)
const coverBySector: Readonly<Partial<Record<number, readonly number[]>>> = {
    7: [27, 28, 29, 41],
    45: [43, 44, 45, 102],
};
const residentMasks = new Map<number, WalkMask>();
const shadedMasks = new Map<number, WalkMask>();
const noCover: readonly number[] = [];
export const lifeForegroundTiles = (sector: number): readonly number[] => coverBySector[sector] ?? noCover;

/** A resident's route. Everywhere else, residents walk around the tiles the world painting's houses, trees and
 * walls hide whenever another way exists, so a walking NPC does not vanish behind a roof on the way to work. */
export function lifeWalkPath(sector: number, from: number, to: number): number[] | null {
    const ground = sectorWalkMask(sector), cover = coverBySector[sector];
    if (!ground) return pathInMask(ground, from, to);
    if (!cover) {
        if (worldCanvasHiddenTile(sector, from) || worldCanvasHiddenTile(sector, to)) return pathInMask(ground, from, to);
        let soft = shadedMasks.get(sector);
        if (!soft) {
            soft = ground.map((row, y) => Array.from(row, (cell, x) => worldCanvasHiddenTile(sector, y * 12 + x) ? '#' : cell).join(''));
            shadedMasks.set(sector, soft);
        }
        return pathInMask(soft, from, to) ?? pathInMask(ground, from, to);
    }
    let mask = residentMasks.get(sector);
    if (!mask) {
        mask = ground.map((row, y) => Array.from(row, (cell, x) => cover.includes(y * 12 + x) ? '#' : cell).join(''));
        residentMasks.set(sector, mask);
    }
    return pathInMask(mask, from, to);
}
