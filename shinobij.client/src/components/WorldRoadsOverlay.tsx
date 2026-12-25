/* eslint-disable react-refresh/only-export-components -- the feature probe is shared with source-level tests */
/*
 * WorldRoadsOverlay — charts the road graph + region names over the painted
 * world map, so the (previously invisible) sector connectivity reads at a
 * glance. Pure presentation: pointer-events none, sits below the z-10 sector
 * markers, rides the same %-coordinate space (and mobile-zoom transform) as
 * the markers. Flag `worldRoads.v1` default ON; "off" is the kill switch.
 *
 * Styles live in world-map-charting.css, imported by the WorldMap SCREEN
 * (components must not import CSS — it breaks the node test runner).
 */
import { memo } from "react";
import { SECTOR_REGION_LABELS, type SectorRegionKey } from "../../../shared/sector-geo";
import { ATLAS_SECTOR_POINTS } from "../data/sector-points";
import { worldMapRoads } from "../lib/world-road-path";
import { WorldMapPin } from "./WorldMapPin";

export function isWorldRoadsEnabled(): boolean {
    if (typeof window === "undefined") return false;
    try { return window.localStorage?.getItem("worldRoads.v1") !== "off"; } catch { return true; }
}

// Each road leaves its pins on the sides their floors paint the exits (lib/world-road-path).
const ROADS = worldMapRoads(ATLAS_SECTOR_POINTS);

// Name plates for the connective regions. The four village homelands keep
// their painted banners and Death's Gate its skull marker, so labeling them
// again would double-caption the map. Hand-placed against the keyart.
// Only the regions that DON'T already carry a POI plaque get a region label —
// otherwise the map double-captions itself. The Castle City is named by "The
// Gates", the Festival Grounds by "Sunscar Festival", the Hollow Road by
// "Hollow Gate" and the Lavafront by "Death's Gate", so the two connective
// regions with no landmark of their own are all that remain. Placed on open
// ground in the 2026-07 keyart, clear of the sector pins.
const REGION_LABEL_POINTS: ReadonlyArray<{ key: SectorRegionKey; x: number; y: number }> = [
    { key: "frostborder", x: 65, y: 41 },
    { key: "midlands", x: 25, y: 44 },
];

// Name plaques for the eight headline places on the world keyart. The painting
// deliberately carries no lettering, so these are load-bearing (not flag-gated)
// — they are how a player reads the world. Positions are %-coordinates in the
// same space as the sector markers.
//
// Each plate must read as ATTACHED to its landmark, so it is placed just clear
// of the icon's own anchor — the `icon:` note on each row below, which is the
// authoritative coordinate from the `locations` table in screens/WorldMap.tsx
// (plus ATLAS_SECTOR_POINTS 99 / 54 for Death's Gate and the Festival). Placement was
// re-derived 2026-07-30: the plates had drifted 14-26% BELOW their icons, which
// on the 16:9 board is 120-220px and reads as a caption for nothing.
//
// Owner direction 2026-07-30: EVERY plate sits DIRECTLY UNDER its icon (plate x
// == icon x), the way The Gates does — not off to one side. No exceptions.
//
// Several icons had a sector pin sitting almost exactly beneath them (pin 9
// under Ashen Leaf, 26 under Frostfang, 1 under Stormveil, 24 under Moonshadow,
// 64 below the obelisk, 54 above the Festival plate), so a plate tucked close
// could not avoid clipping one. Rather than push the plates back out, those six
// PINS were nudged 7-25px in shared/sector-links.ts — see the constraint list
// there; the derived exit directions are unchanged. Keep that in mind when
// editing either file: the two are now fitted against each other.
//
// Before moving one, re-measure: plate boxes are shrink-to-fit and the pins are
// a fixed 28px, so both the plate's %-footprint and the pin's grow as the board
// narrows. These offsets were fitted at 1660x860.
//
// The `tag` line is flavour drawn from the canon village paths in
// data/guides.ts; it is hidden on narrow screens (see world-map-charting.css)
// so phones get a clean name-only plate.
const POI_PLATES: ReadonlyArray<{ key: string; name: string; tag: string; x: number; y: number; tone?: string }> = [
    // icon (47, 8) — Cinderhold's crest on the volcano cone (2026-11-08). Its
    // eight sectors ring the crest and this plate (shared/sector-links.ts); the
    // plate sits a step lower than the other villages' so the top row of pins
    // (y 8) clears its top edge, while still clearing pin 58 below.
    { key: "cinderhold", name: "Cinderhold Village", tag: "The fortress on the volcano", x: 47, y: 15, tone: "ember" },
    // icon (83, 42) — sector 99's skull, which renders at 36px rather than the
    // usual 28px, so this sits a little lower than the rest. 2026-11-11 (owner):
    // Death's Gate left the crowded cone for the open hills between Frostfang
    // (31, 34, 65) and Moonshadow (19). The plate threads the gap between pins
    // 34 and 65 and clears 19 below it; keep its tag this short to fit that gap.
    { key: "deathsgate", name: "Death’s Gate", tag: "Open PvP for bigger rewards", x: 83, y: 46.2, tone: "ember" },
    // icon (16, 20) — pin 9 was moved out from under this crest
    { key: "ashenleaf", name: "Ashen Leaf Village", tag: "The Living Branch: old vows, new growth", x: 16, y: 26, tone: "leaf" },
    // icon (76, 20) — pin 26 was moved down off this plate
    { key: "frostfang", name: "Frostfang Village", tag: "The Answered Roll: no name left in the snow", x: 76, y: 26, tone: "frost" },
    // icon (48, 40) — the one that always fitted: the band between pins 47 / 48
    { key: "gates", name: "Central", tag: "The neutral hub, where every road converges", x: 48, y: 45.8, tone: "gold" },
    // icon (16, 74) — pin 1 was moved down off this plate
    { key: "stormveil", name: "Stormveil Village", tag: "The Open Challenge: post a reason, answer the bell", x: 16, y: 79.8, tone: "tide" },
    // icon (63, 65) — pin 64 was moved down; pin 56 clears the plate's left edge.
    // Threads a 3.9% band: the obelisk is the tallest crest (74px) and pin 64 is
    // just below, so this y has under 1% of slack at either end.
    { key: "hollowgate", name: "Hollow Gate", tag: "A Sunken Court intake still running below Central", x: 63, y: 71.3, tone: "violet" },
    // icon (84, 71) — the central court inside Moonshadow's sector ring.
    { key: "moonshadow", name: "Moonshadow Village", tag: "The Held Secret: every truth has a keeper", x: 84, y: 78, tone: "violet" },
    // icon (47, 84.5) — sector 54's marker, which was nudged up off this plate
    { key: "sunscar", name: "Sunscar Festival", tag: "A caravan fair that never packed up", x: 47, y: 89, tone: "sand" },
];

// Memoised: only the counter-scale mode and fixed tables affect this projection.
// (WorldRoadsOverlay below is not: it reads its localStorage kill switch while rendering.)
export const WorldPoiPlates = memo(function WorldPoiPlates({ counterScalePins = false }: { counterScalePins?: boolean }) {
    return (
        <>
            {POI_PLATES.map((plate) => (
                <WorldMapPin key={plate.key} active={counterScalePins} x={plate.x} y={plate.y} layer={4} anchorClass={`wpk-${plate.key}`}>
                <span
                    key={plate.key}
                    // `wpk-<key>` is the per-place hook the small-board layout in
                    // world-map-charting.css needs to re-anchor an individual
                    // plate; `wpp-<tone>` is the shared colour accent.
                    className={`world-poi-plate wpk-${plate.key}` + (plate.tone ? ` wpp-${plate.tone}` : "")}
                    style={{ left: `${plate.x}%`, top: `${plate.y}%` }}
                    aria-hidden="true"
                >
                    <span className="world-poi-plate-name">
                        {plate.name.replace(/ Village$/, "")}
                        {plate.name.endsWith(" Village") && <span className="world-poi-plate-suffix"> Village</span>}
                    </span>
                    <span className="world-poi-plate-tag">{plate.tag}</span>
                </span>
                </WorldMapPin>
            ))}
        </>
    );
});

export function WorldRoadsOverlay({ counterScalePins = false }: { counterScalePins?: boolean }) {
    if (!isWorldRoadsEnabled()) return null;
    return (
        <>
            <svg className="world-roads-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                {ROADS.map((road) => (
                    <path key={road.id} d={road.d} className="world-road" vectorEffect="non-scaling-stroke" />
                ))}
            </svg>
            {REGION_LABEL_POINTS.map((entry) => (
                <WorldMapPin key={entry.key} active={counterScalePins} x={entry.x} y={entry.y} layer={3}>
                <span
                    key={entry.key}
                    className="world-region-label"
                    style={{ left: `${entry.x}%`, top: `${entry.y}%` }}
                    aria-hidden="true"
                >
                    {SECTOR_REGION_LABELS[entry.key]}
                </span>
                </WorldMapPin>
            ))}
        </>
    );
}
