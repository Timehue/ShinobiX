import type { WorldChunk, WorldPoint } from '../../../shared/continuous-world-space';
import { RESOURCE_NODES, resourceNodePosition } from '../../../shared/resource-nodes';

/** A camera lean can frame a speaker, but must leave reachable fishing targets inside
 * the map, above the phone HUD. Use authored coordinates even while their DOM is loading. */
export function createFishingCameraLimit(chunks: readonly WorldChunk[]) {
    let cachedSector: number | undefined;
    let pins: WorldPoint[] = [];
    return (goal: number[], sector: number, player: WorldPoint, width: number, height: number, tilePx: number) => {
        if (sector !== cachedSector) {
            cachedSector = sector;
            const chunk = chunks.find(entry => entry.sector === sector);
            pins = chunk ? RESOURCE_NODES.filter(node => node.sector === sector && node.activity === 'fishing').map(node => {
                const { left, top } = resourceNodePosition(node);
                return { x: chunk.x + left * chunk.size / 100, y: chunk.y + top * chunk.size / 100 };
            }) : [];
        }
        const halfWidth = width / (2 * tilePx), halfHeight = height / (2 * tilePx);
        const inset = 22 / tilePx; // Half of a 44 px touch target.
        let [x, y] = goal;
        for (const pin of pins) {
            const dx = pin.x - player.x, dy = pin.y - player.y;
            if (Math.abs(dx) + inset > halfWidth || Math.abs(dy) + inset > halfHeight) continue;
            x = Math.max(dx - halfWidth + inset, Math.min(dx + halfWidth - inset, x));
            y = Math.max(dy - halfHeight + inset, Math.min(dy + halfHeight - inset, y));
        }
        return [x, y];
    };
}
