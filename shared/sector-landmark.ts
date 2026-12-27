import { arrivalStandTile, travelArrivalTile } from './sector-links';
import { lifeStandingTiles } from './sector-life-standing';
import { sectorWalkMask, tileNeighbors, walkableInMask } from './sector-walk-mask';

const apart = (a: number, b: number) => Math.max(Math.abs(a % 12 - b % 12), Math.abs(Math.floor(a / 12) - Math.floor(b / 12)));

/**
 * Where something everyone shares stands: the middle of the sector. A resident
 * who works on the next tile is drawn over it, so it moves up to three steps to
 * ground with nobody beside it, and stays put where there is none.
 */
export function landmarkTile(sector: number): number {
    const middle = arrivalStandTile(sector, travelArrivalTile(sector, sector) ?? 66);
    const mask = sectorWalkMask(sector), residents = lifeStandingTiles(sector), steps = new Map([[middle, 0]]);
    for (const [at, step] of steps) {
        if (at % 12 > 0 && at % 12 < 11 && at > 11 && at < 132 && residents.every((tile) => apart(tile, at) > 1)) return at;
        if (step < 3) for (const next of tileNeighbors(at)) if (walkableInMask(mask, next) && !steps.has(next)) steps.set(next, step + 1);
    }
    return middle;
}
