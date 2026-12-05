import type { WorldChunk } from '../../../shared/continuous-world-space';
import { sectorWalkMask } from '../../../shared/sector-walk-mask';
import type { WorldTerrain } from '../../../shared/world-frontier';

const cardinal = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
type Ground = 'open' | 'frontier' | 'rock' | 'trees' | 'authored';

/** Keep the contact point well inside the blocked cell, including at corners. */
export function rimFoot(x: number, y: number, rim: { dx: number; dy: number }, jitterX: number, jitterY: number) {
    return { x: x + .5 - rim.dx * .08 + (jitterX - .5) * .56,
        y: y + .5 - rim.dy * .08 + (jitterY - .5) * .56 };
}

/** A painted cell can hide collision even when the frontier reports a floor there. */
export function terrainRim(terrain: WorldTerrain, chunks: readonly WorldChunk[], coast: boolean) {
    const floors = chunks.map(chunk => ({ ...chunk, mask: chunk.mask ?? sectorWalkMask(chunk.sector, !coast) }));
    const ground = (x: number, y: number): Ground => {
        const kind = terrain.kind(x, y);
        if (kind !== 2) return kind ? 'open' : 'frontier';
        const floor = floors.find(c => x >= c.x && x < c.x + c.size && y >= c.y && y < c.y + c.size);
        const cell = floor?.mask?.[y - floor.y]?.[x - floor.x] ?? '.';
        if (cell === '#') return 'rock';
        if (cell === 'T') return 'trees';
        // Water, gates and buildings have their own silhouettes in the floor painting.
        return '.='.includes(cell) ? 'open' : 'authored';
    };
    return (x: number, y: number) => {
        const material = ground(x, y);
        if (material === 'open' || material === 'authored') return;
        let count = 0, dx = 0, dy = 0;
        for (const [col, row] of cardinal) {
            if (ground(x + col, y + row) !== 'open') continue;
            count++;
            dx += col;
            dy += row;
        }
        if (count) return { material, dx: dx / count, dy: dy / count };
    };
}
