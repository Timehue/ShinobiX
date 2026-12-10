import type { WorldChunk } from '../../../shared/continuous-world-space';

/** Select the district that supplies a patch of open land. Along the bisector,
 * patches from either district can extend five cells into the other's terrain. */
export function groundTransition(chunks: readonly WorldChunk[], material: (sector: number) => string) {
    const centres = chunks.map(c => ({x: c.x + c.size / 2, y: c.y + c.size / 2,
        sector: c.sector, source: material(c.sector)}));
    return (x: number, y: number, variation: number) => {
        let near = centres[0]!;
        let nearest = Infinity;
        for (const c of centres) {
            const d = (x - c.x) ** 2 + (y - c.y) ** 2;
            if (d < nearest) { near = c; nearest = d; }
        }
        let other = near, edge = 5;
        for (const c of centres) {
            if (c.source === near.source) continue;
            const d = (x - c.x) ** 2 + (y - c.y) ** 2;
            const separation = Math.hypot(c.x - near.x, c.y - near.y);
            if (!separation) continue;
            const distance = (d - nearest) / (2 * separation);
            if (distance < edge) { other = c; edge = distance; }
        }
        const proportion = (5 - edge) / 10;
        // Assign the same ordering to both sides so the sampling field is continuous.
        const pickOther = near.source < other.source ? variation > 1 - proportion : variation < proportion;
        return pickOther ? other : near;
    };
}
