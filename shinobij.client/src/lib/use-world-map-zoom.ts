// World-map pinch/drag zoom (worldMapZoom.v1).
//
// The painted world map (`world_map-v2.webp`) is a fixed 1672x941 layer with 75 sector
// markers pinned to percentage coordinates. On desktop it already fits the
// screen responsively (`.generated-world-map { width:100%; aspect-ratio }`), but
// the legacy MOBILE path forced it to a fixed 1100×733 canvas with horizontal
// scrolling + 2× inflated markers — which piled the markers into an unreadable,
// un-tappable blob and clipped the map at the screen edges.
//
// This hook fits six overlapping atlas areas within the mobile game shell, with
// one-finger pan, pinch zoom, and a complete-world overview. The whole map
// (background + every marker
// + the ownership overlay) rides ONE transform on the map div, so everything
// stays perfectly registered. Gameplay is untouched — only how the map meets the
// screen changes.
//
// COSMETIC / UI ONLY: no balance, saves, rewards, or travel logic here.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getWorldMapRegionView, WORLD_MAP_ASPECT_RATIO, WORLD_MAP_MOBILE_QUERY, type WorldMapRegionId } from "./world-map-regions";
export { WORLD_MAP_ASPECT_RATIO } from "./world-map-regions";
import { observeMapPins } from "./world-map-pin-spacing";
import { isWorldMapZoomEnabled } from "./world-map-zoom-preference";
export { isWorldMapZoomEnabled } from "./world-map-zoom-preference";
import { normalizeOnboardingStep } from "./onboarding-step";
import { ACADEMY_TRAIL_FOCUS_EVENT } from "./academy-trail-focus";
import { villageOutskirtsSectorNumber } from "../data/sectors";
import type { Character } from "../types/character";

const MIN_ZOOM = 1;            // fit-to-width; short screens can fit below 1
const MAX_ZOOM = 4;            // deep enough for comfortable tap targets
const DOUBLE_TAP_ZOOM = 2.6;   // detail view; marker targets keep their screen size
const CHIP_ZOOM = 2.4;         // village quick-jump target zoom
const DOUBLE_TAP_MS = 320;     // max gap between taps to count as a double-tap
const TAP_SLOP_PX = 14;        // max finger travel that still counts as a tap
// The percentage-positioned landmarks and the painting share this exact source
// aspect. All viewports use a uniform camera transform; the artwork is never
// stretched away from its interactive coordinate system.
const MOBILE_SHELL_QUERY = WORLD_MAP_MOBILE_QUERY;
const WORLD_MAP_CONTROL_SELECTOR = "button, a, input, select, textarea, [role='button']";
const COUNTER_SCALED_MARKERS = ".wm-scale-pin";

/** Keep a 48px target above the minimum after transform rounding. Rounding the
 * inverse DOWN, or reusing it while zooming out, can shrink the target. Upward
 * 0.005 buckets retain the existing write cadence without that unsafe deadband:
 * at the maximum 4x zoom the extra painted size stays below one screen pixel. */
export function worldMapMarkerScaleForZoom(zoom: number): number {
    const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    return Math.ceil((1.001 / safeZoom) / 0.005) * 0.005;
}

/** A camera interpolates zoom, not its reciprocal. Giving its pins the same
 * easing would enlarge them between endpoints. Native linear() stops trace
 * the reciprocal of the existing ease-out camera, without JS animation frames
 * or inherited custom-property writes on each frame. */
export function worldMapMarkerTransitionEasing(fromZoom: number, toZoom: number): string {
    const from = Number.isFinite(fromZoom) && fromZoom > 0 ? fromZoom : 1;
    const to = Number.isFinite(toZoom) && toZoom > 0 ? toZoom : 1;
    if (from === to) return "ease-out";
    const startScale = worldMapMarkerScaleForZoom(from);
    const endScale = worldMapMarkerScaleForZoom(to);
    const point = (time: number) => {
        // CSS ease-out is cubic-bezier(0, 0, .58, 1). Solve its x coordinate.
        let lo = 0; let hi = 1;
        for (let iteration = 0; iteration < 30; iteration += 1) {
            const u = (lo + hi) / 2;
            if (1.74 * u * u - .74 * u * u * u < time) lo = u; else hi = u;
        }
        const u = (lo + hi) / 2;
        const progress = time === 0 ? 0 : time === 1 ? 1 : 3 * u * u - 2 * u * u * u;
        const zoom = from + (to - from) * progress;
        return { time, value: progress * to / zoom, zoom };
    };
    type Stop = ReturnType<typeof point>;
    const stops: Stop[] = [point(0)];
    const append = (left: Stop, right: Stop, depth: number) => {
        const probes = [.25, .5, .75].map((fraction) => {
            const actual = point(left.time + (right.time - left.time) * fraction);
            const interpolated = left.value + (right.value - left.value) * fraction;
            return { actual, error: Math.abs((endScale - startScale) * (interpolated - actual.value) * actual.zoom) };
        });
        // Error is in screen scale: .0001 is less than .005px on a 48px pin,
        // well inside the existing .1% rounding reserve and compactness bound.
        if (depth < 16 && probes.some((probe) => probe.error > .0001)) {
            append(left, probes[1].actual, depth + 1);
            append(probes[1].actual, right, depth + 1);
        } else stops.push(right);
    };
    append(stops[0], point(1), 0);
    return `linear(${stops.map(({ time, value }) => `${value.toFixed(9)} ${(time * 100).toFixed(7)}%`).join(", ")})`;
}

/** Interactive descendants keep ownership of a clean tap. Capturing their
 * pointer on the pan surface retargets the browser's synthesized click to the
 * viewport, so sector and landmark buttons look pressed but never activate. */
export function isWorldMapControlTarget(target: EventTarget | null): boolean {
    const closest = (target as { closest?: (selector: string) => unknown } | null)?.closest;
    return typeof closest === "function" && Boolean(closest.call(target, WORLD_MAP_CONTROL_SELECTOR));
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

interface Pt { x: number; y: number }
interface TapMark extends Pt { t: number }
interface Size { w: number; h: number }
interface MapView { zoom: number; tx: number; ty: number }

/** Whether a tap at `p` completes the double-tap `prev` began. Times are the
 *  input events' own timestamps, not when a handler ran: a long task between
 *  the two taps would otherwise stretch a quick double-tap past the window. */
function completesDoubleTap(prev: TapMark | null, p: Pt, now: number): boolean {
    return prev !== null && now - prev.t < DOUBLE_TAP_MS && Math.hypot(p.x - prev.x, p.y - prev.y) < 40;
}

function clampPanForSize(size: Size, zoom: number, tx: number, ty: number): Pt {
    const { w, h } = size;
    const baseHeight = w / WORLD_MAP_ASPECT_RATIO;
    const contentWidth = w * zoom;
    const contentHeight = baseHeight * zoom;
    return {
        x: contentWidth <= w ? (w - contentWidth) / 2 : clamp(tx, w - contentWidth, 0),
        y: contentHeight <= h ? (h - contentHeight) / 2 : clamp(ty, h - contentHeight, 0),
    };
}

function coverZoomForSize(size: Size): number {
    if (!size.w || !size.h) return MIN_ZOOM;
    // Pinch-out must reach the complete world even on a short landscape phone.
    return Math.min(MIN_ZOOM, size.h / (size.w / WORLD_MAP_ASPECT_RATIO));
}

function coverViewForSize(size: Size): MapView {
    if (!size.w || !size.h) return { zoom: MIN_ZOOM, tx: 0, ty: 0 };
    const zoom = coverZoomForSize(size);
    const baseHeight = size.w / WORLD_MAP_ASPECT_RATIO;
    const point = clampPanForSize(
        size,
        zoom,
        (size.w - size.w * zoom) / 2,
        (size.h - baseHeight * zoom) / 2,
    );
    return { zoom, tx: point.x, ty: point.y };
}

function sameView(a: MapView, b: MapView): boolean {
    return a.zoom === b.zoom && a.tx === b.tx && a.ty === b.ty;
}

export interface WorldMapZoomApi {
    /** True within the mobile shell unless opted out. When false the map
     *  renders exactly as the legacy path — this hook adds nothing. */
    active: boolean;
    /** Presentation clocks can defer an atlas-wide refresh while fingers move. */
    isGestureActive: () => boolean;
    /** Attach to the `.world-map-scroll` viewport element. */
    viewportRef: (el: HTMLDivElement | null) => void;
    /** Attach to the `.wm-camera` wrapper. The pan/zoom transform is written straight
     *  onto this node (see `applyView`), never through React or a CSS variable. */
    contentRef: (el: HTMLDivElement | null) => void;
    /** Pointer handlers for the viewport (no-ops when inactive). Wheel zoom and
     *  the pan's touchmove guard are installed natively by viewportRef so they
     *  can be explicitly non-passive. */
    viewportHandlers: {
        onPointerDown: (e: React.PointerEvent) => void;
        onPointerMove: (e: React.PointerEvent) => void;
        onPointerUp: (e: React.PointerEvent) => void;
        onPointerCancel: (e: React.PointerEvent) => void;
        onLostPointerCapture: (e: React.PointerEvent) => void;
        onClickCapture: (e: React.MouseEvent) => void;
        onFocusCapture: (e: React.FocusEvent) => void;
        onMouseDownCapture: () => void;
        onMouseUpCapture: () => void;
    };
    /** Static inline style for the map div — the displayed aspect only. The
     *  transform deliberately does NOT live here: see `applyView`. */
    contentStyle: React.CSSProperties;
    zoomIn: () => void;
    zoomOut: () => void;
    reset: () => void;
    /** Fly to a map point given in map-percent coords (0–100) at a tappable zoom. */
    focusPoint: (xPct: number, yPct: number, targetZoom?: number) => void;
    /** A selected area stays selected and is re-fitted after browser/rotation resize. */
    selectedRegion: WorldMapRegionId | null;
    focusRegion: (region: WorldMapRegionId) => void;
}

type AcademyMapPoint = Readonly<{ id: number; x: number; y: number }>;

/** Keep the mobile Academy handoff visible without putting onboarding camera
 * choreography back into the already-large WorldMap owner. */
export function useAcademyWorldMapFocus({ character, sectorPoints, zoomActive, focusPoint }: {
    character: Pick<Character, "onboardingStep" | "academySectorVisited" | "village">;
    sectorPoints: readonly AcademyMapPoint[];
    zoomActive: boolean;
    focusPoint: WorldMapZoomApi["focusPoint"];
}): number | null {
    const targetId = normalizeOnboardingStep(character.onboardingStep) === "sectorReturn" && !character.academySectorVisited
        ? villageOutskirtsSectorNumber(character.village)
        : null;
    useEffect(() => {
        if (!zoomActive || targetId == null) return;
        const target = sectorPoints.find((sector) => sector.id === targetId);
        if (!target) return;
        const frame = window.requestAnimationFrame(() => focusPoint(target.x, target.y, DOUBLE_TAP_ZOOM));
        return () => window.cancelAnimationFrame(frame);
    }, [focusPoint, sectorPoints, targetId, zoomActive]);
    // "Find the trail" on the coach's chip: re-aim for a player who panned away.
    // The legacy scroll map has no camera, so scroll the real pin into view
    // instead — the same move the coach's own reveal makes.
    useEffect(() => {
        if (targetId == null) return;
        const onFindTrail = () => {
            const target = sectorPoints.find((sector) => sector.id === targetId);
            if (!target) return;
            if (zoomActive) { focusPoint(target.x, target.y, DOUBLE_TAP_ZOOM); return; }
            document.querySelector<HTMLElement>(".atlas-sector.academy-click-target")
                ?.scrollIntoView({ block: "center", inline: "center" });
        };
        window.addEventListener(ACADEMY_TRAIL_FOCUS_EVENT, onFindTrail);
        return () => window.removeEventListener(ACADEMY_TRAIL_FOCUS_EVENT, onFindTrail);
    }, [focusPoint, sectorPoints, targetId, zoomActive]);
    return targetId;
}

export function useWorldMapZoom(initialRegion: WorldMapRegionId = "ashen"): WorldMapZoomApi {
    const [active, setActive] = useState<boolean>(() => isWorldMapZoomEnabled());
    const [selectedRegion, setSelectedRegion] = useState<WorldMapRegionId | null>(initialRegion);
    const regionRef = useRef<WorldMapRegionId | null>(initialRegion);
    const regionRefreshPendingRef = useRef(false);
    const elRef = useRef<HTMLDivElement | null>(null);
    const pointers = useRef<Map<number, Pt>>(new Map());
    const pinch = useRef<{ dist: number; mid: Pt } | null>(null);
    const lastTap = useRef<TapMark | null>(null);
    const moved = useRef(0);
    const suppressClick = useRef(false);
    // Compatibility mouse focus arrives after a touch pointer-up.
    const mousePressed = useRef(false);
    const releaseRegion = useCallback(() => {
        if (regionRef.current === null) return;
        regionRef.current = null;
        if (pointers.current.size) {
            // Deselect the preset immediately without rendering WorldMap's
            // entire controller on the first drag/pinch frame. React catches
            // up once the gesture's last camera frame has painted.
            regionRefreshPendingRef.current = true;
            elRef.current?.closest(".world-atlas-frame")?.querySelectorAll('.wm-village-chip[aria-pressed="true"]')
                .forEach((chip) => chip.setAttribute("aria-pressed", "false"));
        } else setSelectedRegion(null);
    }, []);

    // Live refs so pointer handlers never read stale closure state.
    const contentElRef = useRef<HTMLDivElement | null>(null);
    const resizeCleanupRef = useRef<(() => void) | null>(null);
    const nativeListenerCleanupRef = useRef<(() => void) | null>(null);
    const wheelHandlerRef = useRef<(event: WheelEvent) => void>(() => undefined);
    const sizeRef = useRef({ w: 0, h: 0 });
    // The viewport measurer, so the activation effect can re-measure the moment
    // the `wm-zoom` class lands (see that effect for why the order matters).
    const measureRef = useRef<() => void>(() => undefined);
    const activationRef = useRef<() => void>(() => undefined);
    // Attaches or detaches the pan's touchmove guard to match zoom mode, so the
    // activation effect can re-sync it (see viewportRef for why it exists).
    const syncTouchGuardRef = useRef<() => void>(() => undefined);
    // ── The camera lives in a ref, NOT in React state ────────────────────────
    // A finger drag produces a pointermove every frame, and this hook is called
    // from WorldMap — a 5k-line owner rendering 75 sector markers, 95 road paths
    // and the ownership overlay. Routing the camera through setState re-rendered
    // that whole tree per move (measured: ~16ms of reconciliation per frame on a
    // mid-range phone, before the browser had painted anything). Nothing outside
    // this hook reads the live camera, so it is a ref and the transform is
    // written straight to the DOM in `applyView`.
    const viewRef = useRef<MapView>({ zoom: MIN_ZOOM, tx: 0, ty: 0 });
    const activeRef = useRef(active);
    // Last native marker scale actually written. See applyView for why this is
    // tracked separately from the zoom.
    const appliedMarkerScaleRef = useRef(Number.NaN);
    const applyFrameRef = useRef(0);
    const markerMotionCleanupRef = useRef<(() => void) | null>(null);
    const rasterReleaseFrameRef = useRef(0);
    const markerElementsRef = useRef<HTMLElement[]>([]);
    const markerObserverRef = useRef<{ layout(): void; disconnect(): void } | null>(null);

    // ── Writing the camera to the DOM ────────────────────────────────────────
    // `transform` is set DIRECTLY on the element and never through a CSS custom
    // property. Custom properties inherit, so writing one on this container
    // invalidates the computed style of every descendant: measured on the real
    // build at 390x844 with a 4x CPU throttle, one pan update cost 0.50ms as a
    // plain `transform` write and 70ms as a `--wm-tf` variable write — 140x, for
    // an identical visual result. (The variable indirection originally existed
    // to out-specify a legacy `transform: none !important` mobile rule; that rule
    // is gone, so the inline style now wins on its own.)
    //
    // Pin wrappers use the native scale property. Updating an inherited marker variable
    // here restyled every road, banner and decorative child on each pinch frame.
    // A scale write only updates the pin itself; panning never changes its scale.
    //
    // Counter-scale pins by the inverse camera zoom. Their touch targets stay
    // the same screen size, while pinch zoom spreads crowded destinations apart.
    const applyView = useCallback((animate: boolean) => {
        const el = contentElRef.current;
        if (!el) return;
        // Only a discrete move reads the painted camera. A second move starts
        // there, not at the previous endpoint or a shortened reverse transition.
        const animated = animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const painted = animated ? new DOMMatrixReadOnly(getComputedStyle(el).transform) : null;
        markerMotionCleanupRef.current?.();
        const markers = markerElementsRef.current;
        if (!activeRef.current) {
            el.style.transform = "";
            el.style.transition = "";
            el.removeAttribute("data-wm-compact-overview");
            el.querySelector<HTMLElement>("[data-map-clearance-art]")?.style.removeProperty("--wm-marker-scale");
            for (const marker of markers) marker.style.removeProperty("scale");
            appliedMarkerScaleRef.current = Number.NaN;
            return;
        }
        const v = viewRef.current;
        const writeMarkerScale = (zoom: number) => {
            const markerScale = worldMapMarkerScaleForZoom(zoom);
            const compact = sizeRef.current.w * zoom < 600;
            if (el.hasAttribute("data-wm-compact-overview") !== compact) {
                el.toggleAttribute("data-wm-compact-overview", compact);
            }
            if (markerScale !== appliedMarkerScaleRef.current) {
                appliedMarkerScaleRef.current = markerScale;
                for (const marker of markers) marker.style.scale = String(markerScale);
                // Only the tightly packed crest needs zoom-aware artwork sizing.
                // Keep its variable on the image so roads and other pins never inherit it.
                el.querySelector<HTMLElement>("[data-map-clearance-art]")?.style.setProperty("--wm-marker-scale", String(markerScale));
            }
        };
        let finishMotion: (() => void) | null = null;
        if (painted && painted.a > 0 && Math.abs(painted.a - v.zoom) > .000001) {
            // Flush a shared start pose before arming both native transitions.
            // This happens once per discrete zoom, never during an ordinary pan.
            el.style.transition = "none";
            el.style.transform = painted.toString();
            writeMarkerScale(painted.a);
            // A method call survives property-read elimination in production
            // and flushes cancellation before the new transitions are armed.
            el.getAnimations({ subtree: true });
            const motion = `140ms ${worldMapMarkerTransitionEasing(painted.a, v.zoom)}`;
            for (const marker of markers) marker.style.setProperty("--wm-marker-motion", motion);
            const finish = () => {
                if (markerMotionCleanupRef.current !== finish) return;
                markerMotionCleanupRef.current = null;
                for (const marker of markers) marker.style.removeProperty("--wm-marker-motion");
            };
            markerMotionCleanupRef.current = finish;
            finishMotion = finish;
        }
        const cameraTransition = animated ? "transform 140ms ease-out" : "none";
        if (el.style.transition !== cameraTransition) el.style.transition = cameraTransition;
        el.style.transform = `translate(${v.tx}px, ${v.ty}px) scale(${v.zoom})`;
        writeMarkerScale(v.zoom);
        if (finishMotion) {
            // Tie cleanup to this native camera transition, including cancel.
            // Unlike a bubbling transitionend event, an old finished promise
            // cannot clear a newer move; the cleanup identity guards that race.
            const camera = el.getAnimations().find((animation) =>
                animation instanceof CSSTransition && animation.transitionProperty === "transform");
            if (camera) void camera.finished.then(finishMotion, finishMotion);
            else finishMotion();
        }
    }, []);

    /** Move the camera. Gesture updates coalesce into one write per frame — a
     *  120Hz phone otherwise asks for two transforms per displayed frame. */
    const commitView = useCallback((
        next: MapView | ((current: MapView) => MapView),
        animate = false,
        immediate = false,
    ) => {
        viewRef.current = typeof next === "function" ? next(viewRef.current) : next;
        if (animate || immediate) {
            if (applyFrameRef.current) { cancelAnimationFrame(applyFrameRef.current); applyFrameRef.current = 0; }
            applyView(animate);
            return;
        }
        if (applyFrameRef.current) return;
        applyFrameRef.current = requestAnimationFrame(() => {
            applyFrameRef.current = 0;
            applyView(false);
        });
    }, [applyView]);

    useEffect(() => () => {
        if (applyFrameRef.current) cancelAnimationFrame(applyFrameRef.current);
        if (rasterReleaseFrameRef.current) cancelAnimationFrame(rasterReleaseFrameRef.current);
        markerObserverRef.current?.disconnect();
        markerMotionCleanupRef.current?.();
    }, []);

    // Attach point for the camera wrapper. Re-applies its view on (re)mount so
    // a React remount never leaves the node without its transform.
    const contentRef = useCallback((el: HTMLDivElement | null) => {
        markerMotionCleanupRef.current?.();
        markerObserverRef.current?.disconnect();
        markerObserverRef.current = null;
        contentElRef.current?.style.removeProperty("will-change");
        contentElRef.current = el;
        markerElementsRef.current = el ? [...el.querySelectorAll<HTMLElement>(COUNTER_SCALED_MARKERS)] : [];
        appliedMarkerScaleRef.current = Number.NaN;
        if (!el) {
            if (applyFrameRef.current) { cancelAnimationFrame(applyFrameRef.current); applyFrameRef.current = 0; }
            if (rasterReleaseFrameRef.current) { cancelAnimationFrame(rasterReleaseFrameRef.current); rasterReleaseFrameRef.current = 0; }
            pointers.current.clear();
            pinch.current = null;
            lastTap.current = null;
            moved.current = 0;
            suppressClick.current = false;
            mousePressed.current = false;
            if (regionRefreshPendingRef.current) {
                regionRefreshPendingRef.current = false;
                setSelectedRegion(regionRef.current);
            }
        }
        if (el) {
            applyView(false);
            const pins = observeMapPins(el);
            const currentSize = () => activeRef.current ? sizeRef.current : null;
            pins.sync(markerElementsRef.current, currentSize());
            // Poll-driven ownership/quest markers can mount during a gesture.
            // Initialize only those new nodes, leaving the camera in flight.
            const observer = new MutationObserver(() => {
                const previous = new Set(markerElementsRef.current);
                const markers = [...el.querySelectorAll<HTMLElement>(COUNTER_SCALED_MARKERS)];
                markerElementsRef.current = markers;
                pins.sync(markers, currentSize());
                if (!activeRef.current) return;
                for (const marker of markers) {
                    if (!previous.has(marker)) marker.style.scale = String(worldMapMarkerScaleForZoom(viewRef.current.zoom));
                }
            });
            observer.observe(el, { childList: true, subtree: true });
            markerObserverRef.current = {
                layout() { pins.arrange(currentSize()); },
                disconnect() { observer.disconnect(); pins.disconnect(); },
            };
        }
    }, [applyView]);

    // Entering zoom mode paints the camera; leaving it strips the inline transform
    // so the legacy/desktop path renders exactly as it did before this hook.
    useEffect(() => {
        activeRef.current = active;
        markerObserverRef.current?.layout();
        applyView(false);
        syncTouchGuardRef.current();
    }, [active, applyView]);

    const isGestureActive = useCallback(() => pointers.current.size > 0, []);
    const releaseGestureRaster = useCallback(() => {
        if (rasterReleaseFrameRef.current) cancelAnimationFrame(rasterReleaseFrameRef.current);
        // Let the final queued camera write paint before dropping promotion.
        // A permanent hint retained a blurry raster after phone rotation, so
        // promotion is only kept while the player has a finger on the map.
        rasterReleaseFrameRef.current = requestAnimationFrame(() => {
            rasterReleaseFrameRef.current = requestAnimationFrame(() => {
                rasterReleaseFrameRef.current = 0;
                if (!pointers.current.size) {
                    contentElRef.current?.style.removeProperty("will-change");
                    if (regionRefreshPendingRef.current) {
                        regionRefreshPendingRef.current = false;
                        setSelectedRegion(regionRef.current);
                    }
                }
            });
        });
    }, []);
    // ── Activation: track viewport width + the flag override ──────────────────
    useEffect(() => {
        if (typeof window === "undefined") return;
        const recompute = () => {
            const next = isWorldMapZoomEnabled();
            setActive(next);
            // Leaving zoom mode (resized to desktop): drop back to the fit view so
            // a later re-entry doesn't start mid-zoom. The `active` effect below
            // clears the inline transform once React has caught up.
            if (!next) {
                viewRef.current = { zoom: MIN_ZOOM, tx: 0, ty: 0 };
                lastTap.current = null;
                moved.current = 0;
                suppressClick.current = false;
                // End every gesture in flight too. endPointer ignores pointer-ups
                // once zoom mode is off, and a press on a map control holds no
                // viewport capture to lose, so its pointer would stay tracked and
                // make later touches the second finger of a pinch, whose click
                // the map swallows.
                releaseGestureRaster();
                pointers.current.clear();
                pinch.current = null;
                mousePressed.current = false;
            }
        };
        let mq: MediaQueryList | null = null;
        try { mq = window.matchMedia(MOBILE_SHELL_QUERY); } catch { mq = null; }
        // The existing viewport observer also rechecks this after layout when
        // WebKit misses a query notification across a held-pointer resize.
        activationRef.current = recompute;
        mq?.addEventListener?.("change", recompute);
        return () => {
            mq?.removeEventListener?.("change", recompute);
            activationRef.current = () => undefined;
        };
    }, [releaseGestureRaster]);

    // Tag <html> so the CSS override (fit-to-screen + reset marker sizing) applies
    // only in zoom mode; the legacy fixed-canvas rules stay the fallback.
    //
    // A LAYOUT effect, deliberately. As a passive effect the class landed after
    // the browser had already painted the atlas in the legacy layout, so every
    // phone saw the map paint tall and then snap into the fitted frame — a
    // layout shift of 0.63 (nearly the whole viewport) measured on a throttled
    // 390x844 restore, invisible on desktop only because desktop never enters
    // zoom mode. Toggling the class before paint puts the first frame in the
    // right layout; the measurement below still runs in the same task.
    useLayoutEffect(() => {
        if (typeof document === "undefined") return;
        const root = document.documentElement;
        if (active) root.classList.add("wm-zoom");
        else root.classList.remove("wm-zoom");
        // Re-measure NOW, in the same task as the class change. The ref callback
        // measured the viewport during commit, before this effect added the
        // class — i.e. in the LEGACY layout, whose tall fixed canvas puts the
        // cover-zoom floor at ~3.6. Every frame scheduled off that size (the
        // home view, the Academy trail focus) then computed against the wrong
        // box, and when the ResizeObserver reported the real zoom-mode size the
        // "still at the floor" branch below snapped the camera back to the home
        // view: the Academy target opened OFF camera on every phone. Reading
        // the size here forces layout with the class applied, so sizeRef is
        // right before any of those frames run, and the observer's report of
        // the same size is a no-op.
        measureRef.current();
        return () => root.classList.remove("wm-zoom");
    }, [active]);

    // ── Measure the viewport (drives pan clamping) ───────────────────────────
    const viewportRef = useCallback((el: HTMLDivElement | null) => {
        resizeCleanupRef.current?.();
        resizeCleanupRef.current = null;
        nativeListenerCleanupRef.current?.();
        nativeListenerCleanupRef.current = null;
        elRef.current = el;
        if (!el) {
            measureRef.current = () => undefined;
            syncTouchGuardRef.current = () => undefined;
            pointers.current.clear();
            pinch.current = null;
            lastTap.current = null;
            suppressClick.current = false;
            mousePressed.current = false;
            return;
        }
        const onWheel = (event: WheelEvent) => wheelHandlerRef.current(event);
        el.addEventListener("wheel", onWheel, { passive: false });
        // A pan released while the finger is still moving makes Chromium start
        // a fling, and `touch-action: none` does not prevent it. The browser's
        // fling controller takes the fling before its touch-action filter, and
        // that filter only discards the scroll updates the fling then produces.
        // The fling therefore runs unseen, and the touch-down that stops a fling
        // is by design never a tap: the first tap after a flick (on a region
        // chip, a marker or the nav bar) reaches its button and never clicks.
        // Cancelling the pan's touchmoves drops its scroll updates, and Chromium
        // starts no fling when the last scroll update was dropped. Only a
        // gesture this hook has claimed (a drag past the slop, or a pinch) is
        // cancelled. A tap's touchmoves, and every touchstart and touchend, are
        // left alone, so controls keep their clicks. The guard is attached only
        // in zoom mode. Outside zoom mode a touch on the map scrolls natively,
        // and a non-passive touch listener would make that scroll wait for script.
        const onTouchMove = (event: TouchEvent) => {
            if (suppressClick.current && event.cancelable) event.preventDefault();
        };
        let touchGuardAttached = false;
        const syncTouchGuard = () => {
            if (activeRef.current === touchGuardAttached) return;
            touchGuardAttached = activeRef.current;
            if (touchGuardAttached) el.addEventListener("touchmove", onTouchMove, { passive: false });
            else el.removeEventListener("touchmove", onTouchMove);
        };
        syncTouchGuardRef.current = syncTouchGuard;
        syncTouchGuard();
        nativeListenerCleanupRef.current = () => {
            el.removeEventListener("wheel", onWheel);
            el.removeEventListener("touchmove", onTouchMove);
            touchGuardAttached = false;
        };
        const measure = () => {
            activationRef.current();
            const previousSize = sizeRef.current;
            const nextSize = { w: el.clientWidth, h: el.clientHeight };
            if (previousSize.w === nextSize.w && previousSize.h === nextSize.h) return;
            sizeRef.current = nextSize;
            markerObserverRef.current?.layout();
            if (!activeRef.current) return;

            // Remap NOW, in the same task that moves sizeRef. Every camera move
            // after this line (a keyboard focus reveal, a focusPoint, a pan)
            // is computed against nextSize. A remap deferred to the next frame
            // would then shift that newer view as if it still assumed
            // previousSize: on a 360px phone the map frame settles from 251px
            // to 120px just after mount, and a reveal in that frame landed its
            // marker half the difference (65px) above the visible map.
            commitView((current) => {
                if (regionRef.current !== null) {
                    return getWorldMapRegionView(nextSize, regionRef.current);
                }
                // "At home" means the camera IS the home view — at the
                // floor zoom AND at the cover pan — not merely at the floor
                // zoom. A trail focus or a player's pan can sit at the floor
                // too (focusPoint clamps its zoom up to the floor on tall
                // phones), and snapping those back to centre on every
                // address-bar resize threw the Academy target off camera.
                const previousCover = coverViewForSize(previousSize);
                const atHome = !previousSize.w || (
                    current.zoom <= previousCover.zoom + 0.05
                    && Math.abs(current.tx - previousCover.tx) <= 1
                    && Math.abs(current.ty - previousCover.ty) <= 1
                );
                if (atHome) {
                    const next = coverViewForSize(nextSize);
                    return sameView(current, next) ? current : next;
                }

                // Keep the same logical map point under the viewport center
                // while the base map width changes during resize/rotation.
                const logicalX = (previousSize.w / 2 - current.tx)
                    / (previousSize.w * current.zoom);
                const logicalY = (previousSize.h / 2 - current.ty)
                    / ((previousSize.w / WORLD_MAP_ASPECT_RATIO) * current.zoom);
                const zoom = clamp(current.zoom, coverZoomForSize(nextSize), MAX_ZOOM);
                const point = clampPanForSize(
                    nextSize,
                    zoom,
                    nextSize.w / 2 - logicalX * nextSize.w * zoom,
                    nextSize.h / 2 - logicalY * (nextSize.w / WORLD_MAP_ASPECT_RATIO) * zoom,
                );
                const next = { zoom, tx: point.x, ty: point.y };
                return sameView(current, next) ? current : next;
            });
        };
        // Child refs run before the enclosing atlas measures its frame.
        // Use the fitted layout for both reads so the region buttons do not
        // jump when the first resize notification arrives. The layout effect
        // owns changes to the preference and removes the class on cleanup.
        if (activeRef.current) el.ownerDocument.documentElement.classList.add("wm-zoom");
        measureRef.current = measure;
        measure();
        const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
        ro?.observe(el);
        resizeCleanupRef.current = () => {
            ro?.disconnect();
        };
    }, [commitView]);

    useEffect(() => () => {
        resizeCleanupRef.current?.();
        resizeCleanupRef.current = null;
        nativeListenerCleanupRef.current?.();
        nativeListenerCleanupRef.current = null;
    }, []);

    const clampPan = useCallback((zoom: number, tx: number, ty: number) => {
        const point = clampPanForSize(sizeRef.current, zoom, tx, ty);
        return { tx: point.x, ty: point.y };
    }, []);

    // The minimum zoom fits the entire painting, including landscape phones.
    const coverZoom = useCallback(() => {
        return coverZoomForSize(sizeRef.current);
    }, []);

    // A complete-world overview remains available through pinch-out/double-tap.
    const coverView = useCallback(() => {
        return coverViewForSize(sizeRef.current);
    }, []);

    const focusRegion = useCallback((region: WorldMapRegionId) => {
        suppressClick.current = false;
        lastTap.current = null;
        // Clear any legacy scroll offset when returning to a camera preset.
        if (elRef.current) {
            elRef.current.scrollLeft = 0;
            elRef.current.scrollTop = 0;
        }
        regionRef.current = region;
        setSelectedRegion(region);
        commitView(getWorldMapRegionView(sizeRef.current, region), true);
    }, [commitView]);

    // Open at the player's area. Academy focus runs afterward and can still
    // point directly at its target without being reset by viewport measurement.
    useEffect(() => {
        if (!active) return;
        const id = requestAnimationFrame(() => focusRegion(initialRegion));
        return () => cancelAnimationFrame(id);
    }, [active, initialRegion, focusRegion]);

    // Zoom to `nextZoom` while holding the map point under (fx,fy) — viewport-
    // relative pixels — fixed on screen.
    // `animate` marks a discrete camera move (button, wheel, double-tap) so it
    // eases; a continuous gesture passes false and lands on the finger.
    const zoomAt = useCallback((nextZoom: number, fx: number, fy: number, animate = true) => {
        releaseRegion();
        const minZ = coverZoom();
        commitView((v) => {
            const z1 = clamp(nextZoom, minZ, MAX_ZOOM);
            const tx = fx - (fx - v.tx) / v.zoom * z1;
            const ty = fy - (fy - v.ty) / v.zoom * z1;
            const p = clampPan(z1, tx, ty);
            return { zoom: z1, tx: p.tx, ty: p.ty };
        }, animate);
    }, [clampPan, coverZoom, commitView, releaseRegion]);

    const centerZoom = useCallback((nextZoom: number) => {
        const { w, h } = sizeRef.current;
        zoomAt(nextZoom, w / 2, h / 2);
    }, [zoomAt]);

    // ── Pointer gestures ─────────────────────────────────────────────────────
    const localPt = (e: React.PointerEvent): Pt => {
        const r = elRef.current?.getBoundingClientRect();
        return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
    };

    const onPointerDown = useCallback((e: React.PointerEvent) => {
        if (!activeRef.current) return;
        if (rasterReleaseFrameRef.current) {
            cancelAnimationFrame(rasterReleaseFrameRef.current);
            rasterReleaseFrameRef.current = 0;
        }
        if (contentElRef.current) contentElRef.current.style.willChange = "transform";
        // Track a gesture even when it starts on a marker, but keep a clean
        // tap's native target. Capture it only once it becomes an actual drag.
        const onControl = isWorldMapControlTarget(e.target);
        if (!onControl) {
            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        }
        if (pointers.current.size === 0) suppressClick.current = false;
        const p = localPt(e);
        // The likely second tap of a background double-tap. A touch tap's
        // compatibility mouse events arrive after its pointer-up, when the
        // double-tap has already moved the camera, so they would focus
        // whatever marker now sits under the finger, one the player never
        // aimed at. Cancelling the pointer-down withholds them;
        // a click can still come, and endPointer arms onClickCapture to swallow
        // it. A mouse sends its events before the pointer-up, on the old
        // camera, so it is left alone.
        if (!onControl && e.pointerType !== "mouse" && pointers.current.size === 0
            && completesDoubleTap(lastTap.current, p, e.timeStamp)) e.preventDefault();
        pointers.current.set(e.pointerId, p);
        moved.current = 0;
        if (pointers.current.size === 2) {
            suppressClick.current = true;
            const [a, b] = [...pointers.current.values()];
            pinch.current = {
                dist: Math.hypot(a.x - b.x, a.y - b.y),
                mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
            };
        }
    }, []);

    const onPointerMove = useCallback((e: React.PointerEvent) => {
        if (!activeRef.current) return;
        if (!pointers.current.has(e.pointerId)) return;
        const prev = pointers.current.get(e.pointerId)!;
        const p = localPt(e);
        pointers.current.set(e.pointerId, p);

        if (pointers.current.size >= 2 && pinch.current) {
            releaseRegion();
            const [a, b] = [...pointers.current.values()];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            const ratio = pinch.current.dist > 0 ? dist / pinch.current.dist : 1;
            const dMidX = mid.x - pinch.current.mid.x;
            const dMidY = mid.y - pinch.current.mid.y;
            const minZ = coverZoom();
            commitView((v) => {
                const z1 = clamp(v.zoom * ratio, minZ, MAX_ZOOM);
                const tx = mid.x - (mid.x - v.tx) / v.zoom * z1 + dMidX;
                const ty = mid.y - (mid.y - v.ty) / v.zoom * z1 + dMidY;
                const c = clampPan(z1, tx, ty);
                return { zoom: z1, tx: c.tx, ty: c.ty };
            });
            pinch.current = { dist, mid };
            moved.current += Math.abs(dMidX) + Math.abs(dMidY) + Math.abs(ratio - 1) * 100;
            return;
        }

        // Single-finger drag → pan.
        const dx = p.x - prev.x;
        const dy = p.y - prev.y;
        moved.current += Math.abs(dx) + Math.abs(dy);
        if (moved.current <= TAP_SLOP_PX) return;
        releaseRegion();
        suppressClick.current = true;
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        commitView((v) => {
            const c = clampPan(v.zoom, v.tx + dx, v.ty + dy);
            return { zoom: v.zoom, tx: c.tx, ty: c.ty };
        });
    }, [clampPan, coverZoom, commitView, releaseRegion]);

    const endPointer = useCallback((e: React.PointerEvent) => {
        if (!activeRef.current) return;
        if (!pointers.current.has(e.pointerId)) return;
        const p = localPt(e);
        pointers.current.delete(e.pointerId);
        if (pointers.current.size < 2) pinch.current = null;
        if (!pointers.current.size) releaseGestureRaster();

        // Double-tap toggle (only a clean tap — little finger travel).
        if (moved.current <= TAP_SLOP_PX && !suppressClick.current && !isWorldMapControlTarget(e.target)) {
            const now = e.timeStamp;
            if (completesDoubleTap(lastTap.current, p, now)) {
                // A background double-tap toggles detail and the entire world.
                if (viewRef.current.zoom <= coverZoom() + 0.05) zoomAt(DOUBLE_TAP_ZOOM, p.x, p.y);
                else { releaseRegion(); commitView(coverView(), true); }
                // A browser can still send this tap's click after the
                // pointer-up, and the new camera can have put a landmark or
                // sector under the finger. The tap was a camera gesture, so
                // onClickCapture swallows that click. The next pointer-down
                // clears the flag if none comes, and keyboard activation
                // (detail 0) always passes.
                suppressClick.current = true;
                lastTap.current = null;
                return;
            }
            lastTap.current = { t: now, x: p.x, y: p.y };
        }
    }, [zoomAt, coverZoom, coverView, commitView, releaseRegion, releaseGestureRaster]);

    const cancelPointer = useCallback((e: React.PointerEvent) => {
        pointers.current.delete(e.pointerId);
        if (pointers.current.size < 2) pinch.current = null;
        if (!pointers.current.size) releaseGestureRaster();
    }, [releaseGestureRaster]);

    const lostPointerCapture = useCallback((e: React.PointerEvent) => {
        // Touch starts with implicit capture on a marker. When a drag transfers
        // that capture to the viewport, the marker's lost event bubbles here;
        // it must not cancel the gesture that the viewport has just acquired.
        if (e.target !== e.currentTarget) return;
        cancelPointer(e);
    }, [cancelPointer]);

    // A press that starts on a map control is not captured (see onPointerDown),
    // so a mouse released outside the map sends its pointer-up to whatever is
    // under it, and endPointer never runs. The pointer would stay in `pointers`:
    // onFocusCapture would skip every keyboard and assistive reveal, and the
    // next touch would count as the second finger of a pinch, whose click is
    // swallowed. While zoom mode is on, a capture listener on window ends such
    // a gesture. A release that reaches the map, including one the viewport
    // has captured, is left to endPointer and cancelPointer. Leaving zoom mode
    // removes the listener, and recompute ends any gesture still in flight.
    useEffect(() => {
        if (!active) return;
        const onWindowRelease = (event: PointerEvent) => {
            if (!pointers.current.has(event.pointerId)) return;
            const viewport = elRef.current;
            if (viewport && event.target instanceof Node && viewport.contains(event.target)) return;
            pointers.current.delete(event.pointerId);
            if (pointers.current.size < 2) pinch.current = null;
            if (!pointers.current.size) releaseGestureRaster();
            // The press's mouseup lands outside the map too, so it cannot end
            // the press mark, and WebKit focuses nothing on a press, so no
            // focus consumes the mark either.
            mousePressed.current = false;
        };
        window.addEventListener("pointerup", onWindowRelease, true);
        window.addEventListener("pointercancel", onWindowRelease, true);
        return () => {
            window.removeEventListener("pointerup", onWindowRelease, true);
            window.removeEventListener("pointercancel", onWindowRelease, true);
        };
    }, [active, releaseGestureRaster]);

    const onClickCapture = useCallback((e: React.MouseEvent) => {
        if (!activeRef.current || !suppressClick.current) return;
        // Keyboard and assistive activation is a fresh action, even after a
        // drag was interrupted without producing its own pointer click.
        if (e.detail === 0) {
            suppressClick.current = false;
            return;
        }
        // Some mobile browsers still synthesize a click after a captured drag.
        // Block only that gesture's click; the next pointer-down clears the flag.
        e.preventDefault();
        e.stopPropagation();
        suppressClick.current = false;
    }, []);

    useEffect(() => {
        wheelHandlerRef.current = (event: WheelEvent) => {
            if (!activeRef.current) return;
            event.preventDefault();
            const r = elRef.current?.getBoundingClientRect();
            const fx = event.clientX - (r?.left ?? 0);
            const fy = event.clientY - (r?.top ?? 0);
            const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
            zoomAt(viewRef.current.zoom * factor, fx, fy);
        };
        return () => { wheelHandlerRef.current = () => undefined; };
    }, [zoomAt]);

    const focusPoint = useCallback((xPct: number, yPct: number, targetZoom = CHIP_ZOOM) => {
        releaseRegion();
        const { w, h } = sizeRef.current;
        const bh = w / WORLD_MAP_ASPECT_RATIO;
        const z = clamp(targetZoom, coverZoom(), MAX_ZOOM);
        // Marker sits at (xPct%, yPct%) of the base map, whose size is w × bh.
        const cx = (xPct / 100) * w;
        const cy = (yPct / 100) * bh;
        const p = clampPan(z, w / 2 - cx * z, h / 2 - cy * z);
        commitView({ zoom: z, tx: p.tx, ty: p.ty }, true);
    }, [clampPan, coverZoom, commitView, releaseRegion]);

    const onMouseDownCapture = useCallback(() => { mousePressed.current = true; }, []);
    const onMouseUpCapture = useCallback(() => { mousePressed.current = false; }, []);

    const onFocusCapture = useCallback((e: React.FocusEvent) => {
        const viewport = elRef.current;
        const target = e.target as HTMLElement;
        // A pointer tap keeps its destination still. Keyboard and assistive
        // focus instead reveal an off-camera marker before it is activated.
        // A mouse focuses on its mousedown while `pointers` still holds it. A
        // touch tap does not: the browser sends its compatibility mousedown,
        // which does the focusing, after the pointer-up. Revealing then would
        // slide the marker out from under the finger before the mouseup, and
        // the click would land on the map instead. So a focus that arrives
        // between a mousedown and its mouseup also counts as a tap. A press
        // focuses at most once, so the focus consumes the mark: a press that
        // focused a marker cannot leave it set, even when its mouseup lands
        // outside the map.
        const pressed = pointers.current.size > 0 || mousePressed.current;
        mousePressed.current = false;
        if (!activeRef.current || !viewport || pressed
            || !target.matches(".atlas-sector, .atlas-landmark")) return;
        // The intersection observer reports the old camera until the next
        // frame. Make the destination hit-testable in this focus event, even
        // if a queued resize has already brought it inside the viewport.
        target.removeAttribute("data-camera-edge");
        // A region may still be easing toward viewRef's endpoint. Finish that
        // move before comparing painted marker bounds with camera coordinates.
        commitView(viewRef.current, false, true);
        viewport.scrollLeft = 0;
        viewport.scrollTop = 0;
        const bounds = viewport.getBoundingClientRect();
        const marker = target.getBoundingClientRect();
        const left = bounds.left + viewport.clientLeft;
        const top = bounds.top + viewport.clientTop;
        const { w, h } = sizeRef.current;
        const ring = target.matches(".atlas-sector") ? 6 : 0;
        if (marker.left - ring >= left && marker.right + ring <= left + w
            && marker.top - ring >= top && marker.bottom + ring <= top + h) return;
        const current = viewRef.current;
        const pan = clampPan(current.zoom,
            current.tx + left + w / 2 - (marker.left + marker.width / 2),
            current.ty + top + h / 2 - (marker.top + marker.height / 2));
        releaseRegion();
        // Apply synchronously so the browser's focus reveal sees the marker
        // inside its camera, rather than scrolling the page toward stale bounds.
        commitView({ ...current, ...pan }, false, true);
    }, [clampPan, commitView, releaseRegion]);

    // Deliberately camera-INDEPENDENT, so a re-render from anywhere else in
    // WorldMap (a presence poll, a timer) can never write a stale transform over
    // a gesture in flight. The camera is owned end-to-end by `applyView`; this
    // only drives the map box's displayed aspect (`background-size: 100% 100%`
    // then stretches the art to it). Single source of truth = MAP_AR.
    const contentStyle = useMemo<React.CSSProperties>(() => ({
        ["--wm-map-ar" as string]: String(WORLD_MAP_ASPECT_RATIO),
    } as React.CSSProperties), []);

    return {
        active,
        isGestureActive,
        viewportRef,
        contentRef,
        viewportHandlers: {
            onPointerDown,
            onPointerMove,
            onPointerUp: endPointer,
            onPointerCancel: cancelPointer,
            onLostPointerCapture: lostPointerCapture,
            onClickCapture,
            onFocusCapture,
            onMouseDownCapture,
            onMouseUpCapture,
        },
        contentStyle,
        zoomIn: () => centerZoom(viewRef.current.zoom * 1.4),
        zoomOut: () => centerZoom(viewRef.current.zoom / 1.4),
        reset: () => { releaseRegion(); commitView(coverView(), true); },
        focusPoint,
        selectedRegion,
        focusRegion,
    };
}
