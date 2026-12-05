import type { WorldTerrain } from '../../../shared/world-frontier';

export const forestGround = (biome: string) => biome === 'forest' || biome === 'humus';
const noise = (x: number, y: number) => Math.abs(Math.sin(x * 18.71 + y * 9.23) * 47891.34) % 1;
const reach = [-3, -2, -1, 0, 1, 2, 3].flatMap(dy => [-3, -2, -1, 0, 1, 2, 3]
    .map(dx => ({ dx, dy, distance: Math.hypot(dx, dy) }))
    .filter(p => p.distance > 0 && p.distance <= 3.2)).sort((a, b) => a.distance - b.distance);

/** Groves have jittered roots, smaller forward trees and taller crowns behind.
 * Every trunk is on closed ground and the art carries no ground color. */
export function visitForestRim(terrain: WorldTerrain, biomeAt: (x: number, y: number) => string,
    left: number, top: number, right: number, bottom: number,
    draw: (rootX: number, rootY: number, size: number, variant: number) => void) {
    for (let y = Math.floor(top) - 1; y < bottom + 4; y++) for (let x = Math.floor(left) - 2; x < right + 2; x++) {
        if (terrain.kind(x, y) !== 0) continue;
        const clump = noise(Math.floor((x + y * .45) / 3), Math.floor((y - x * .35) / 3));
        const sample = noise(x, y);
        if (sample < .60 - clump * .47 || !forestGround(biomeAt(x + .5, y + .5))) continue;
        const edge = reach.find(p => terrain.kind(x + p.dx, y + p.dy));
        if (!edge) continue;
        const rootX = x + .5 + (noise(y + 12, x) - .5) * .70;
        const rootY = y + .5 + (noise(x + 9, y) - .5) * .70;
        const size = .98 + edge.distance * .36 + noise(x - 6, y) * .59;
        const variant = Math.floor(noise(x, y - 11) * 6);
        draw(rootX, rootY, size, variant);
    }
}
