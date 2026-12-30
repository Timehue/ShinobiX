/** Sectors whose walk masks were remade from the one mainland painting (public/world-canvas), 2026-12-24.
 *  Ground the new painting shows as open is walkable, so the old invisible walls are gone; villages,
 *  buildings, ruin plots, resource rocks, cliffs and listed water keep their reviewed solid tiles.
 *
 *  Their old per-sector floor paintings and district cut-outs now draw only if the world painting
 *  fails to load, so checks that pin that old art's placement against the mask no longer describe
 *  what players see, and they skip these sectors. Heartwood (15) is not listed: it still draws its
 *  own trial grove over the world painting, and its mask still follows that grove. */
export const WORLD_CANVAS_MASK_SECTORS: ReadonlySet<number> = new Set([
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30,
    31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 55, 56, 57, 58,
    59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74,
]);

/** Why a check of a sector's old floor art is skipped, or false when that art is still what draws. */
export const oldArtCheckSkipped = (sector: number) =>
    WORLD_CANVAS_MASK_SECTORS.has(sector) && `sector ${sector} draws from the world painting; its mask follows that painting`;
