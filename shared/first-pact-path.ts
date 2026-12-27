import { entersWalkingExit, journeyStepAllowed, siteAvailable, walkingExitTile, type JourneyArea, type JourneySite, type Tile } from './first-pact-journey-world.js';
import type { JourneyProgress } from './first-pact-journey.js';

export const walkingDirections = {up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]} as const;

/** Crossing tiles sometimes double as road. Only the step that leaves the area is barred. */
export function localWalkBarrier(area: JourneyArea, journey: JourneyProgress, selected?: JourneySite) {
    const gates = new Map<number, JourneySite>();
    for (const site of area.sites) {
        const sill = walkingExitTile(area, site);
        if (!sill || site === selected || !siteAvailable(site, journey)) continue;
        gates.set(sill[1] * area.width + sill[0], site);
        if (site.workSide && site.paint) gates.set(site.paint[1] * area.width + site.paint[0], site);
    }
    return (next: number, from: Tile, to: Tile) => {
        const gate = gates.get(next);
        return !!gate && entersWalkingExit(area, gate, from, to);
    };
}

/** Find a shortest walk on the currently visible floor, excluding the start tile. */
export function journeyPath(area: JourneyArea, mask: Uint8Array, from: Tile, to: Tile | ((tile: Tile) => boolean), blocked?: ReturnType<typeof localWalkBarrier>): Tile[] {
    const start = from[1] * area.width + from[0];
    if (typeof to !== 'function' && (to[0] < 0 || to[0] >= area.width || !mask[to[1] * area.width + to[0]])) return [];
    const parents = new Int32Array(mask.length).fill(-1);
    const queue = [start];
    parents[start] = start;
    for (let i = 0; i < queue.length; i++) {
        const current = queue[i], x = current % area.width, y = Math.floor(current / area.width);
        if (typeof to === 'function' ? to([x,y]) : x === to[0] && y === to[1]) {
            const steps: Tile[] = [];
            for (let cell = current; cell !== start; cell = parents[cell]) steps.push([cell % area.width, Math.floor(cell / area.width)]);
            return steps.reverse();
        }
        for (const [dx,dy] of Object.values(walkingDirections)) {
            const tx = x + dx, ty = y + dy, next = ty * area.width + tx;
            if (tx < 0 || ty < 0 || tx >= area.width || ty >= area.height || !mask[next] || parents[next] !== -1) continue;
            if (blocked?.(next, [x,y], [tx,ty]) || !journeyStepAllowed(area, [x,y], [tx,ty])) continue;
            parents[next] = current;
            queue.push(next);
        }
    }
    return [];
}
