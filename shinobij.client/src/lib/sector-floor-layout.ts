import { sectorArtKey } from "../../../shared/sector-geo";
import { SECTOR_FLOOR_LAYOUTS, FLOOR_ART_VERSIONS, LANDMARK_ART_VERSIONS } from "../../../shared/sector-floor-layouts";
export function sectorFloorLayout(sector: number) { return SECTOR_FLOOR_LAYOUTS[sectorArtKey(sector)]; }
export function sectorSiteImage(sector: number, kind: "shrine" | "stronghold" | "rift") {
    const layout = sectorFloorLayout(sector);
    if (!layout) return undefined;
    const region = layout.biome === "volcano" ? "lavafront" : layout.region;
    const version = LANDMARK_ART_VERSIONS[`${region}:${kind}`];
    return `/landmarks/sector-${region}-${kind}.webp${version ? `?v=${version}` : ""}`;
}
export function sectorFloorImage(sector: number) {
    const key = sectorArtKey(sector), version = FLOOR_ART_VERSIONS[key];
    return `/sector-map/s${key}.webp${version ? `?v=${version}` : ""}`;
}
/** A 256 px copy of the floor painting for small cards, or undefined for
 *  unreviewed art. Regenerate with scripts/gen-sector-map-thumbs.mjs. */
export function sectorFloorThumb(sector: number) {
    const key = sectorArtKey(sector), version = FLOOR_ART_VERSIONS[key];
    return version ? `/sector-map/thumbs/s${key}-${version}.webp` : undefined;
}
