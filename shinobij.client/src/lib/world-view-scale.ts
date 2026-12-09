/** Tiles across the map: a whole sector from 528 px (44 px tiles). A narrower (phone) map aims
 *  for 52 px tiles, down to 7 across, so a figure about 0.8 tile tall stays readable. */
export const worldTilesAcross = (width: number) => width >= 528 ? 12 : Math.max(7, width / 52);
/** The closest zoom: a little nearer than the default view. */
export const WORLD_ZOOM_IN = 1.25;
/** Tiles that fit the view at the farthest zoom: a little more than a 12-tile sector. The camera stays on the player. */
export const WORLD_ZOOM_OUT_TILES = 15;
// A wider desktop viewport reveals more ground beside the player at the same scale.
const defaultTilePx = (width: number, height: number) => {
    const side = width >= 528 && height > 0 ? Math.min(width, height) : width;
    return side / worldTilesAcross(side);
};
/** [farthest, closest] zoom for a view; 1 is the default scale. Never farther than the default where it already fits. */
export function worldZoomRange(width: number, height: number): [number, number] {
    if (!(width > 0 && height > 0)) return [1, WORLD_ZOOM_IN];
    const base = defaultTilePx(width, height);
    return [Math.min(1, Math.min(width, height) / WORLD_ZOOM_OUT_TILES / base), WORLD_ZOOM_IN];
}
/** Pixels per world tile at a zoom, held inside the view's range. */
export function worldTilePx(width: number, height: number, zoom = 1) {
    if (!(width > 0)) return 0;
    const [far, near] = worldZoomRange(width, height);
    return defaultTilePx(width, height) * Math.min(near, Math.max(far, zoom));
}
