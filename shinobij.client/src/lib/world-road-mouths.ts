import type { ContinuousWorldSpace, WorldChunk, WorldRoad } from '../../../shared/continuous-world-space';
import type { SectorDirection, SectorExit } from '../../../shared/sector-links';
import { sectorWalkMask } from '../../../shared/sector-walk-mask';
import type { WorldTerrain } from '../../../shared/world-frontier';

export const inward = { north: [0, 1], east: [-1, 0], south: [0, -1], west: [1, 0] } as const;
const directions = Object.keys(inward) as SectorDirection[];
const axis = (exit: SectorExit) => inward[exit.direction][1] ? exit.tile % 12 : Math.floor(exit.tile / 12);

export function edgeTile(direction: SectorDirection, along: number, depth: number) {
    switch (direction) {
        case 'north': return [along, depth];
        case 'south': return [along, 11 - depth];
        case 'west': return [depth, along];
        case 'east': return [11 - depth, along];
    }
}

const isOpen = (mask: readonly string[], direction: SectorDirection, along: number, depth: number) => {
    const [x, y] = edgeTile(direction, along, depth);
    return '.='.includes(mask[y]?.[x] ?? '#');
};

export type RoadMouth = { direction: SectorDirection; first: number; last: number; exits: SectorExit[] };

/** A traversable strip between nearby exits is part of a shared threshold. A wall,
 * stream or a wider piece of countryside between them keeps the entrances distinct. */
export function roadMouths(exits: readonly SectorExit[], mask: readonly string[]) {
    const mouths: RoadMouth[] = [];
    for (const direction of directions) {
        let current: RoadMouth | undefined;
        for (const exit of exits.filter(e => e.direction === direction).sort((a, b) => axis(a) - axis(b))) {
            const lane = axis(exit);
            if (current && lane - current.last <= 2 && isOpen(mask, direction, lane, 0)
                && isOpen(mask, direction, current.last, 0) && isOpen(mask, direction, Math.floor((current.last + lane) / 2), 0)) {
                current.last = lane;
                current.exits.push(exit);
            } else {
                current = { direction, first: lane, last: lane, exits: [exit] };
                mouths.push(current);
            }
        }
    }
    return mouths;
}

export function mouthDepth(mask: readonly string[], mouth: RoadMouth) {
    let depth = .9;
    for (let step = 1; step <= 2; step++) {
        let clear = true;
        for (let lane = mouth.first; lane <= mouth.last; lane++) clear &&= isOpen(mask, mouth.direction, lane, step);
        if (!clear || !mouth.exits.every(exit => {
            const [x, y] = edgeTile(mouth.direction, axis(exit), step);
            return mask[y][x] === '=';
        })) break;
        depth += .85;
    }
    return depth;
}

/** The contiguous painted road available as a source for this exact lane. */
export function pavedDepth(mask: readonly string[], exit: SectorExit) {
    let depth = 1;
    while (depth < 12) {
        const [x, y] = edgeTile(exit.direction, axis(exit), depth);
        if (mask[y]?.[x] !== '=') break;
        depth++;
    }
    return depth;
}

function straightRun(road: WorldRoad, exit: SectorExit) {
    const points = road.a === exit ? road.points : [...road.points].reverse();
    const [dx, dy] = inward[exit.direction];
    let run = 0;
    for (const p of points.slice(1)) {
        const x = p.x - points[0].x, y = p.y - points[0].y;
        if (x * dy !== y * dx || -x * dx - y * dy <= run) break;
        run = -x * dx - y * dy;
    }
    return Math.min(run, road.length / 2) - .5;
}

type Grit = { x: number; y: number; width: number; height: number; alpha: number; sector: number };

/** Continue shared surfaces beyond the sector painting only while the routes
 * actually run beside one another and the intervening frontier is open. */
export function sharedApproaches(space: ContinuousWorldSpace, terrain: WorldTerrain, coast: boolean | undefined) {
    const byChunk = new Map<number, RoadMouth[]>(), strips: Grit[] = [];
    const roads = new Map<SectorExit, WorldRoad>();
    for (const road of space.roads) { roads.set(road.a, road); roads.set(road.b, road); }
    for (const chunk of space.chunks) {
        const mask = chunk.mask ?? sectorWalkMask(chunk.sector, !coast);
        if (!mask) continue;
        const mouths = roadMouths([...roads.keys()].filter(exit => exit.sector === chunk.sector), mask);
        byChunk.set(chunk.sector, mouths);
        for (const mouth of mouths) if (mouth.exits.length > 1) {
            const lanes = mouth.exits.map(exit => ({ at: axis(exit), run: straightRun(roads.get(exit)!, exit) }));
            surveyStrips(chunk, mouth.direction, lanes, terrain, strips);
        }
    }
    return { byChunk, strips };
}

function surveyStrips(chunk: WorldChunk, direction: SectorDirection, lanes: { at: number; run: number }[],
    terrain: WorldTerrain, strips: Grit[]) {
    const [dx, dy] = inward[direction];
    const limit = Math.max(...lanes.map(l => l.run));
    const prior = new Map<string, Grit>();
    for (let d = 0; d < limit; d++) {
        const active = lanes.filter(lane => lane.run > d);
        for (let i = 1; i < active.length; i++) {
            const a = active[i - 1], b = active[i];
            if (b.at - a.at > 3) continue;
            const [col, row] = edgeTile(direction, a.at, 0);
            const x = chunk.x + col + .5 - (d + 1) * dx, y = chunk.y + row + .5 - (d + 1) * dy;
            let clear = true;
            for (let offset = 0; offset <= b.at - a.at; offset++) {
                clear &&= !!terrain.kind(Math.floor(x + Math.abs(dy) * offset), Math.floor(y + Math.abs(dx) * offset));
            }
            if (!clear) continue;
            const width = dx ? 1 : b.at - a.at, height = dy ? 1 : b.at - a.at;
            const remaining = Math.min(limit, a.run, b.run) - d;
            const next = { x: x - Math.abs(dx) * .5, y: y - Math.abs(dy) * .5, width, height,
                alpha: .90 * Math.min(1, remaining / 2.5), sector: chunk.sector };
            const key = a.at + ',' + b.at;
            const last = prior.get(key);
            if (last && last.alpha === next.alpha && (dx
                ? last.x + last.width === next.x || next.x + next.width === last.x
                : last.y + last.height === next.y || next.y + next.height === last.y)) {
                if (dx) { last.x = Math.min(last.x, next.x); last.width += width; }
                else { last.y = Math.min(last.y, next.y); last.height += height; }
            } else {
                strips.push(next);
                prior.set(key, next);
            }
        }
    }
}
