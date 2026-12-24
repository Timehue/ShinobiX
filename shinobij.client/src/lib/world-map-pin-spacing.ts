import { getWorldMapRegionView, WORLD_MAP_ASPECT_RATIO, type WorldMapViewSize } from "./world-map-regions";

type Pin = Readonly<{ x: number; y: number; fixed?: boolean }>;
type Offset = { dx: number; dy: number };

const GAP = 37; // 32px number disc plus clearance for its neighbouring hit ring
// A 48px crest needs an extra pixel to clear each neighbour's central
// 24px touch area, including fractional camera scaling.
const CREST_GAP = 38;
const LIMIT = 8;
const NEARBY = CREST_GAP + 2 * LIMIT;

function shift(pin: Offset, x: number, y: number) {
    const dx = pin.dx + x;
    const dy = pin.dy + y;
    const scale = LIMIT / Math.max(LIMIT, Math.hypot(dx, dy));
    pin.dx = dx * scale;
    pin.dy = dy * scale;
}

/** Nudge only the drawn numbers on small maps. Anchors, roads and travel
 * coordinates remain unchanged. Input points are percentages of the painting,
 * offsets are screen pixels inside the counter-scaled markers. */
export function worldMapPinOffsets(points: readonly Pin[], width: number): Offset[] {
    const pins = points.map(({ x, y, fixed }) => ({
        x: x * width / 100, y: y * width / (100 * WORLD_MAP_ASPECT_RATIO), fixed, dx: 0, dy: 0,
    }));
    const pairs: [typeof pins[number], typeof pins[number]][] = [];
    for (let i = 0; i < pins.length; i++) {
        const a = pins[i];
        for (let j = i + 1; j < pins.length; j++) {
            const b = pins[j];
            if ((a.fixed && b.fixed) || Math.abs(a.x - b.x) > NEARBY || Math.abs(a.y - b.y) > NEARBY) continue;
            pairs.push([a, b]);
        }
    }

    // Resolve short chains of overlapping labels together. A hard bound on
    // both the pass count and displacement also covers split-screen resizes.
    for (let pass = 0; pass < 8; pass++) {
        let changed = false;
        for (const [a, b] of pairs) {
            const dx = (a.x + a.dx) - (b.x + b.dx);
            const dy = (a.y + a.dy) - (b.y + b.dy);
            const distance = Math.hypot(dx, dy);
            const fixed = a.fixed || b.fixed;
            const gap = fixed ? CREST_GAP : GAP;
            if (!distance || distance >= gap - 0.02) continue;
            const delta = (gap - distance) / distance * (fixed ? 1 : 0.5);
            if (!a.fixed) shift(a, dx * delta, dy * delta);
            if (!b.fixed) shift(b, -dx * delta, -dy * delta);
            changed = true;
        }
        if (!changed) break;
    }
    return pins.map(({ dx, dy }) => ({ dx, dy }));
}

function reset(button: HTMLElement) {
    button.style.removeProperty("translate");
    button.removeAttribute("data-camera-edge");
}

/** The camera scales its pins independently during gestures. Recompute the
 * arrangement only for a new viewport or a changed set of destinations. */
export function observeMapPins(camera: HTMLDivElement) {
    // At most 4.8px of trim on a 32px marker. Keep keyboard focus available:
    // the camera's focus handler reveals pins beyond the viewport.
    const threshold = 0.85;
    const edges = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(entries => {
        for (const entry of entries) {
            if (watched.has(entry.target as HTMLElement)) {
                entry.target.toggleAttribute("data-camera-edge", entry.intersectionRatio < threshold);
            }
        }
    }, { root: camera.parentElement, threshold });
    const watched = new Map<HTMLElement, Pin>();
    let arrangedWidth = 0;

    function arrange(size: WorldMapViewSize | null) {
        // All six regions share a scale. Wide paintings are already clear.
        const width = size && size.w > 0 && size.h > 0 ? size.w * getWorldMapRegionView(size, "storm").zoom : 0;
        const compactWidth = width < 1000 ? width : 0;
        if (compactWidth === arrangedWidth) return;
        arrangedWidth = compactWidth;
        const offsets = compactWidth ? worldMapPinOffsets([...watched.values()], compactWidth) : [];
        let i = 0;
        for (const button of watched.keys()) {
            const offset = offsets[i++];
            if (offset && Math.hypot(offset.dx, offset.dy) > 0.05) {
                button.style.translate = `${offset.dx.toFixed(2)}px ${offset.dy.toFixed(2)}px`;
            } else {
                button.style.removeProperty("translate");
            }
        }
    }

    return {
        arrange,
        sync(markers: HTMLElement[], size: WorldMapViewSize | null) {
            for (const button of watched.keys()) {
                if (camera.contains(button)) continue;
                edges?.unobserve(button);
                reset(button);
                watched.delete(button);
                arrangedWidth = -1;
            }
            for (const marker of markers) {
                const button = marker.firstElementChild;
                if (!(button instanceof HTMLElement) || watched.has(button) || !button.matches(".atlas-sector, .atlas-landmark")) continue;
                watched.set(button, {
                    x: parseFloat(marker.style.left), y: parseFloat(marker.style.top),
                    fixed: button.matches(".atlas-landmark"),
                });
                edges?.observe(button);
                arrangedWidth = -1;
            }
            arrange(size);
        },
        disconnect() {
            edges?.disconnect();
            for (const button of watched.keys()) reset(button);
            watched.clear();
        },
    };
}
