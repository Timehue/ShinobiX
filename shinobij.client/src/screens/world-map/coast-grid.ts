import { sectorGaitTilesPerSecond } from '../../../../shared/sector-gait-rates';
import { SECTOR_GRID_WIDTH as GRID, tileNeighbors as neighbours, walkableInMask as open, pathInMask, nearestInMask } from "../../../../shared/sector-walk-mask";
export { GRID, neighbours, open };
export const STEP = { ArrowUp: -GRID, ArrowDown: GRID, ArrowLeft: -1, ArrowRight: 1, w: -GRID, s: GRID, a: -1, d: 1 } as Record<string, number>;
export const col = (tile: number) => tile % GRID, row = (tile: number) => Math.floor(tile / GRID);
export const centre = (tile: number) => ({ left: `${(col(tile) + .5) / GRID * 100}%`, top: `${(row(tile) + .5) / GRID * 100}%` });

/** Blend the painted foot or cushion anchor into the first step. Adjacent
 * tiles keep their actual centres, including the player's speaking spot. */
export function residentFootPosition(tile: number, feet: readonly [number, number], x: number, y: number) {
    const homeX = col(tile), homeY = row(tile);
    const weight = Math.max(0, 1 - Math.hypot(x - homeX, y - homeY));
    return {
        x: x + weight * (feet[0] * GRID / 100 - .5 - homeX),
        y: y + weight * (feet[1] * GRID / 100 - .5 - homeY),
    };
}

/** Position a painted site's hit area by its centre on the coast grid. */
export function footprintStyle(x: number, y: number, width: number, height = width) {
    const percent = (cells: number) => cells / GRID * 100 + "%";
    return { left: percent(x + width / 2), top: percent(y + height / 2), width: percent(width), height: percent(height) };
}

/** Shortest walk over open ground, or null when there is none. */
export function pathTo(mask: readonly string[], from: number, to: number): number[] | null {
    return pathInMask(mask, from, to)?.slice(1) ?? null;
}

/** A patrol's button is a little wider than a cell and can extend a full
 * cell above its feet. Reserve the neighbours too, without changing the
 * walk mask used by players, residents or doorway approaches. */
export function coastPatrolMask(mask: readonly string[], exits: readonly { tile: number }[]) {
    return mask.map((line, y) => [...line].map((cell, x) =>
        exits.some(({ tile }) => Math.abs(col(tile) - x) <= 1 && Math.abs(row(tile) - y) <= 1)
            ? "#" : cell).join(""));
}

/** Keep an intact circuit. If it runs through a trailhead, turn back along
 * its longest clear stretch. Never join the two sides across a blocked gap. */
function coastPatrolRoute(mask: readonly string[], tile: number, round: number[] | undefined, taken: Set<number>) {
    if (round?.length) {
        const cut = round.findIndex(at => !open(mask, at));
        if (cut < 0 && !taken.has(tile)) return { tile, round };
        const loop = round.slice(0, -1);
        let stretch: number[] = [], best: number[] = [];
        for (let i = 1; cut >= 0 && i < loop.length; i++) {
            const at = loop[(cut + i) % loop.length]!;
            if (!open(mask, at)) { stretch = []; continue; }
            stretch.push(at);
            if (stretch.length > best.length) best = stretch;
        }
        if (best.length > 1 && !taken.has(best[0]!)) return { tile: best[0]!, round: [...best, ...best.slice(0, -1).reverse()] };
    }
    // The daily post can itself be on the approach. Start on the same
    // clear road that the generated walk will use, even before frame one.
    return { tile: nearestInMask(mask.map(line => line.replaceAll(".", "#")), tile, taken), round: undefined };
}

export function coastPatrolRoutes<T extends { tile: number; round?: number[] }>(mask: readonly string[], patrols: readonly T[]) {
    const taken = new Set<number>();
    return patrols.map(patrol => {
        const route = coastPatrolRoute(mask, patrol.tile, patrol.round, taken);
        taken.add(route.tile);
        return { ...patrol, ...route };
    });
}

/** A patrol follows the painted trail. A resident paces a short stretch near their station. */
export function coastRoutine(mask: readonly string[], tile: number, patrol: boolean, speakingTile?: number) {
    const road = patrol ? mask.map(row => row.replaceAll(".", "#")) : mask;
    const start = nearestInMask(road, tile);
    const seen = new Set([start]), paths = [[start]];
    // Count actual footsteps around scenery so a resident stays near their station.
    let path = paths[0];
    for (path of paths) {
        if (path.length > (patrol ? 7 : 2)) break;
        for (const next of neighbours(path.at(-1)!)) {
            if (next === speakingTile || seen.has(next) || !open(road, next)) continue;
            seen.add(next);
            paths.push([...path, next]);
        }
    }
    if (path.length < 2) {
        if (start === tile || !open(road, start)) return;
        return { start: 0, frames: [[0, start] as const] };
    }
    const circuit = [...path, ...path.toReversed(), start];
    return patrolCircuit(tile, circuit);
}

export function patrolCircuit(tile: number, circuit: readonly number[]) {
    const step = 1000 / sectorGaitTilesPerSecond.walk;
    return { start: tile * 1000, repeat: (circuit.length - 1) * step,
        frames: circuit.map((at, i) => [i * step, at] as const) };
}
