import { VIEWPORT_BREAKPOINTS } from "./viewport-contract";

// Match the mobile game shell; touch input alone must not replace a desktop map.
export const WORLD_MAP_MOBILE_QUERY = `(max-width: ${VIEWPORT_BREAKPOINTS.md - 1}px)`;

/** Default ON only inside the mobile shell. A per-device `worldMapZoom.v1`
 *  value of "0" opts out; an old "1" cannot enable the mobile map on desktop.
 *  The fallback remains responsive and preserves the source aspect. */
export function isWorldMapZoomEnabled(): boolean {
    try {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function"
            || !window.matchMedia(WORLD_MAP_MOBILE_QUERY).matches) return false;
    } catch {
        return false;
    }
    try {
        const o = localStorage.getItem("worldMapZoom.v1");
        if (o === "0") return false;
    } catch { /* private mode — fall through to viewport default */ }
    return true;
}
