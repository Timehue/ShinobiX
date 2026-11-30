/**
 * Which NEIGHBOURING sector rooms should hear an accepted world move.
 *
 * A sector room only hears its own players, so someone standing just over a
 * border was visible only through the client's 2 s nearby poll
 * (`nearbyWorldPlayers`, distance 10 across any sector on the same map). This
 * names every other sector on the same map that could have a player standing
 * within that distance of the mover, so the move can be pushed to that room
 * too and the poll can slow to a reconcile.
 *
 * "Could have a player standing there" is read off the walk graph itself. The
 * movement gate gives a player the sector of their nearest walk node
 * (`model.location`, world-movement.ts), road nodes included, so every node
 * has exactly one owner. The nodes are bucketed once into a coarse grid, so a
 * move costs about a hundred map lookups.
 *
 * A mover who has just walked out of reach is announced to the rooms they left
 * once more, so viewers there see them walk away instead of freezing at the
 * edge until the next reconcile.
 */
import { CONTINUOUS_WORLD_SPACE } from '../../shared/continuous-world-layout.js';
import { buildWorldNavigation } from '../../shared/continuous-world-navigation.js';
import type { ContinuousWorldSpace, WorldPoint } from '../../shared/continuous-world-space.js';
import type { WorldPosition } from '../../shared/world-position.js';
import { isCoastSector } from '../../shared/world-maps.js';
import { coastWalkSpace, sectorPositionModel } from '../_coast-walk-space.js';

export const WORLD_NEARBY_RADIUS = 10;
/** The nearby radius plus slack for a viewer partway along a graph edge. */
export const WORLD_SEAM_RADIUS = WORLD_NEARBY_RADIUS + 1;
const CELL = 2;

type SeamGrid = Map<string, readonly number[]>;
const cellKey = (cx: number, cy: number) => `${cx}:${cy}`;

function buildGrid(space: ContinuousWorldSpace): SeamGrid {
    const cells = new Map<string, Set<number>>();
    for (const node of buildWorldNavigation(space).byId.values()) {
        const key = cellKey(Math.floor(node.x / CELL), Math.floor(node.y / CELL));
        (cells.get(key) ?? cells.set(key, new Set()).get(key)!).add(node.sector);
    }
    return new Map([...cells].map(([key, owners]) => [key, [...owners]]));
}
let mainGrid: SeamGrid | undefined, coastGrid: SeamGrid | undefined;
const gridFor = (coast: boolean) => coast ? (coastGrid ??= buildGrid(coastWalkSpace)) : (mainGrid ??= buildGrid(CONTINUOUS_WORLD_SPACE));

/** Distance from a point to the nearest point of a grid cell. */
function cellDistance(cx: number, cy: number, p: WorldPoint): number {
    const dx = Math.max(cx * CELL - p.x, 0, p.x - (cx + 1) * CELL);
    const dy = Math.max(cy * CELL - p.y, 0, p.y - (cy + 1) * CELL);
    return Math.hypot(dx, dy);
}

/** Other sectors on the mover's map that may hold a player within the nearby radius. */
export function seamSectorsNear(sector: number, worldPosition: WorldPosition): number[] {
    try {
        const model = sectorPositionModel(sector), cursor = model.read(worldPosition);
        if (!cursor) return [];
        const point = model.point(cursor), grid = gridFor(isCoastSector(sector));
        const out: number[] = [];
        const reach = Math.ceil(WORLD_SEAM_RADIUS / CELL);
        const px = Math.floor(point.x / CELL), py = Math.floor(point.y / CELL);
        for (let cx = px - reach; cx <= px + reach; cx++) for (let cy = py - reach; cy <= py + reach; cy++) {
            const owners = grid.get(cellKey(cx, cy));
            if (!owners || cellDistance(cx, cy, point) > WORLD_SEAM_RADIUS) continue;
            for (const owner of owners) if (owner !== sector && !out.includes(owner)) out.push(owner);
        }
        return out;
    } catch {
        return []; // Presence delivery is best-effort; the reconcile poll still runs.
    }
}

/** Build the grids ahead of the first move (server boot), so no player's move pays for it. */
export function warmSeamGrids(): void {
    try { gridFor(false); gridFor(true); } catch { /* Built lazily on the first move instead. */ }
}

const lastSeams = new Map<string, number[]>();

/**
 * The neighbour rooms for this move: those in reach now, plus those the mover
 * was in reach of on their previous move (one farewell frame). The mover's own
 * sector is never included; its room is sent to separately.
 */
export function seamRoomsForMove(name: string, sector: number, worldPosition: WorldPosition): number[] {
    const key = name.toLowerCase();
    const now = seamSectorsNear(sector, worldPosition);
    const previous = lastSeams.get(key) ?? [];
    if (now.length) lastSeams.set(key, now); else lastSeams.delete(key);
    const rooms = [...now];
    for (const old of previous) if (old !== sector && !rooms.includes(old)) rooms.push(old);
    return rooms;
}

/** Tests only. */
export function resetSeamRoomsForTests(): void {
    lastSeams.clear();
}
