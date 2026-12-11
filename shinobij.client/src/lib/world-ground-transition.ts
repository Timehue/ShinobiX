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

type GroundSeed = Pick<WorldChunk, 'sector' | 'x' | 'y'> & {size?: number};
/** Extra points that claim open land for a sector's terrain where the sector centres alone
 * put the border in the wrong place. South of the Northroad Saddle's painted grass road the
 * nearest centre is the ash plain's, which left a dark band between that grass and the
 * grassland below it. These carry the grassland up to the painting. */
export const OPEN_LAND_SEEDS: readonly GroundSeed[] = [178, 190, 202, 213].map(x => ({sector: 37, x, y: 93}));

/** How far one terrain reaches into the next, in cells either side of the border. */
export const GROUND_BLEND_REACH = 9;
/** A terrain's share falls from 98% to 2% across about a reach and a half. */
const SOFTNESS = GROUND_BLEND_REACH / 5.6;
const lattice = (x: number, y: number) => Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
/** Smooth 0..1 noise with features about `span` cells wide. */
export function drift(x: number, y: number, span: number) {
    const u = x / span, v = y / span, xi = Math.floor(u), yi = Math.floor(v);
    const fx = u - xi, fy = v - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return (lattice(xi, yi) * (1 - sx) + lattice(xi + 1, yi) * sx) * (1 - sy)
        + (lattice(xi, yi + 1) * (1 - sx) + lattice(xi + 1, yi + 1) * sx) * sy;
}

/** Open land near a biome border is several terrains at once: `base` drawn whole, then
 * `over` laid on it at `mix`, then each of `more` in turn. Every terrain has a share that
 * is one continuous field in world coordinates. It falls away with distance past the
 * border, and each terrain's reach wanders on its own, so a border reads as one terrain
 * thinning into the next. Because all terrains are weighed together, the place where
 * three of them meet is as smooth as a border between two. */
export function groundBlend(chunks: readonly GroundSeed[], material: (sector: number) => string) {
    type Centre = {x: number; y: number; sector: number; source: string};
    const bySource = new Map<string, Centre[]>();
    for (const c of chunks) {
        const half = (c.size || 0) / 2;
        const centre = {x: c.x + half, y: c.y + half, sector: c.sector, source: material(c.sector)};
        const list = bySource.get(centre.source);
        if (list) list.push(centre); else bySource.set(centre.source, [centre]);
    }
    // Sorted, so the layers stack in the same order wherever and however they are computed.
    const terrains = [...bySource].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([source, centres]) => {
        let seed = 0;
        for (let i = 0; i < source.length; i++) seed = (seed * 31 + source.charCodeAt(i)) % 9973;
        return {centres, ox: seed % 211, oy: seed % 173};
    });
    const count = terrains.length, reach = new Float64Array(count), weight = new Float64Array(count);
    const nearestOf: Centre[] = [];
    type Layer = {centre: Centre; mix: number};
    return (x: number, y: number): {base: Centre; over?: Centre; mix: number; more?: Layer[]} => {
        let least = Infinity;
        for (let i = 0; i < count; i++) {
            let best = Infinity, at = terrains[i]!.centres[0]!;
            for (const c of terrains[i]!.centres) {
                const d = (x - c.x) ** 2 + (y - c.y) ** 2;
                if (d < best) { best = d; at = c; }
            }
            nearestOf[i] = at;
            reach[i] = Math.sqrt(best) / 2;
            if (reach[i]! < least) least = reach[i]!;
        }
        let total = 0;
        for (let i = 0; i < count; i++) {
            // Far past any border: no share, and no noise to compute.
            if (reach[i]! - least > GROUND_BLEND_REACH) { weight[i] = 0; continue; }
            const t = terrains[i]!;
            // Each wander changes by well under half a cell per cell walked, so two of them
            // together cannot outrun the distance term and close a border into an island.
            const wander = (drift(x + t.ox, y - t.oy, 26) - .5) * 4.5 + (drift(x - t.oy, y + t.ox, 9) - .5);
            total += weight[i] = Math.exp(-(reach[i]! - least + wander) / SOFTNESS);
        }
        // A share under 2% is not worth a layer.
        let kept = 0;
        for (let i = 0; i < count; i++) { if (weight[i]! < total * .02) weight[i] = 0; kept += weight[i]!; }
        let base: Centre | undefined, over: Centre | undefined, mix = 0, more: Layer[] | undefined, below = 0;
        for (let i = 0; i < count; i++) {
            const share = weight[i]! / kept;
            if (!share) continue;
            below += share;
            if (!base) base = nearestOf[i]!;
            else if (!over) { over = nearestOf[i]!; mix = share / below; }
            else (more ??= []).push({centre: nearestOf[i]!, mix: share / below});
        }
        return more ? {base: base!, over, mix, more} : over ? {base: base!, over, mix} : {base: base!, mix: 0};
    };
}
