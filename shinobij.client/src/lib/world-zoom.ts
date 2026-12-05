import { worldZoomRange } from './continuous-world-renderer';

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

/** Eight headings, the same snap a drag uses. */
export function snapHeading(dx: number, dy: number) {
    const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4;
    return { x: Math.cos(angle), y: Math.sin(angle) };
}
