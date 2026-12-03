import { worldTilePx, worldZoomRange } from './continuous-world-renderer';

const STORAGE_KEY = 'sj:world-zoom';
/** Zoom moves in 4% steps. Each new scale re-rasters the terrain tiles, so a
 *  trackpad's stream of tiny wheel deltas or a pinch repaints a few times, not every frame. */
const STEP = 1.04;

export function storedWorldZoom(): number {
    try {
        // Missing, garbage or not positive reads as the default; the view clamps the rest.
        const value = Number(localStorage.getItem(STORAGE_KEY));
        return value > 0 ? value : 1;
    } catch { return 1; }
}

export function storeWorldZoom(zoom: number) {
    try { localStorage.setItem(STORAGE_KEY, String(zoom)); } catch { /* private mode */ }
}

export const clampWorldZoom = (zoom: number, width: number, height: number) => {
    const [far, near] = worldZoomRange(width, height);
    return Math.min(near, Math.max(far, zoom));
};

/** The zoom actually drawn: the wanted zoom on the nearest step, inside the view's range. 1 stays exactly 1. */
export function steppedWorldZoom(zoom: number, width: number, height: number) {
    return clampWorldZoom(STEP ** Math.round(Math.log(zoom) / Math.log(STEP)), width, height);
}

/** Wheel delta to a zoom factor: one 100 px notch is about 14%. Firefox's line deltas count 16 px a line
 *  (a page delta, rare, is counted the same). */
export function wheelZoomFactor(deltaY: number, deltaMode = 0) {
    const pixels = deltaMode ? deltaY * 16 : deltaY;
    return Math.exp(-Math.max(-300, Math.min(300, pixels)) * .0015);
}

/**
 * How far to move the camera off the player, in tiles, as the view zooms out.
 * At the default zoom it is zero: the camera follows the player as before. At
 * the farthest zoom the view frames the whole sector, centred. In between it
 * blends, so zooming out glides toward the frame.
 */
export function sectorFrameOffset(camera: { x: number; y: number }, chunk: { x: number; y: number } | undefined,
    width: number, height: number, zoom: number): [number, number] {
    const farthest = worldZoomRange(width, height)[0], size = worldTilePx(width, height, zoom);
    if (!chunk || !size || !(farthest < 1) || zoom >= 1) return [0, 0];
    const across = width / size, down = height / size;
    const blend = Math.min(1, (1 - zoom) / (1 - farthest));
    const fit = (at: number, start: number, span: number) => {
        const half = span / 2;
        // A view as wide as the sector centres on it, the road margin even on every side; a narrower one stays inside it.
        const framed = span >= 12 ? start + 6 : Math.min(start + 12 - half, Math.max(start + half, at));
        // On a road out of the sector the player is off its painting: the view follows them
        // rather than leave them off screen, keeping a tile of room for the figure.
        const room = Math.max(0, half - 1);
        return Math.min(at + room, Math.max(at - room, framed));
    };
    return [(fit(camera.x, chunk.x, across) - camera.x) * blend, (fit(camera.y, chunk.y, down) - camera.y) * blend];
}

/** Eight headings, the same snap a drag uses. */
export function snapHeading(dx: number, dy: number) {
    const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4;
    return { x: Math.cos(angle), y: Math.sin(angle) };
}
