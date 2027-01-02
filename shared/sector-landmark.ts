import { HARVEST_NODES, RESOURCE_NODES, TIMBER_NODES, WORLD_BOSS_CRYSTAL_NODES } from './resource-nodes';
import { arrivalStandTile, travelArrivalTile } from './sector-links';
import { lifeStandingTiles } from './sector-life-standing';
import { sectorWalkMask, tileNeighbors, walkableInMask } from './sector-walk-mask';

const apart = (a: number, b: number) => Math.max(Math.abs(a % 12 - b % 12), Math.abs(Math.floor(a / 12) - Math.floor(b / 12)));

/** What is drawn over its neighbours: the residents at their work, and the plants and ore of the gathering spots. */
export const landmarkCrowd = (sector: number): number[] => [...lifeStandingTiles(sector),
    ...[RESOURCE_NODES, HARVEST_NODES, TIMBER_NODES, WORLD_BOSS_CRYSTAL_NODES].flatMap((nodes) => nodes.filter((node) => node.sector === sector).map((node) => node.target))];

/**
 * Where something everyone shares stands: near the middle of the sector, up to
 * three steps from it, on the ground with the least crowded beside it.
 */
export function landmarkTile(sector: number): number {
    const middle = arrivalStandTile(sector, travelArrivalTile(sector, sector) ?? 66);
    const mask = sectorWalkMask(sector), crowd = landmarkCrowd(sector), steps = new Map([[middle, 0]]);
    let best = middle, least = Infinity;
    for (const [at, step] of steps) {
        const edge = at % 12 < 1 || at % 12 > 10 || at < 12 || at > 131;
        const beside = crowd.filter((tile) => apart(tile, at) <= 1).length;
        if (!edge && beside < least) { best = at; least = beside; }
        if (step < 3) for (const next of tileNeighbors(at)) if (walkableInMask(mask, next) && !steps.has(next)) steps.set(next, step + 1);
    }
    return best;
}
