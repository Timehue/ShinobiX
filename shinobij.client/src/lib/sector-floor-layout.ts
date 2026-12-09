import { sectorArtKey } from "../../../shared/sector-geo";
import { SECTOR_FLOOR_LAYOUTS, FLOOR_ART_VERSIONS, LANDMARK_ART_VERSIONS } from "../../../shared/sector-floor-layouts";
import previews from "../data/painted-sector-previews.json";
const previewVersions: Readonly<Partial<Record<number, string>>> = previews.versions;
const statefulPreviews: ReadonlySet<number> = new Set(previews.stateful);

export const boardImageFallback = "/sector-map/previews/terrain.webp";
export function recoverBoardImage(image: HTMLImageElement) {
    image.removeAttribute("srcset");
    if (image.getAttribute("src") !== boardImageFallback) image.src = boardImageFallback;
}
export function paintedBoardPreview(sector: number) {
    const id = Math.floor(sector), version = previewVersions[id];
    return version ? `/sector-map/previews/p${id}.webp?v=${version}` : undefined;
}
export const hasPaintedBoardStates = (sector: number) => statefulPreviews.has(Math.floor(sector));
export function sectorFloorLayout(sector: number) { return SECTOR_FLOOR_LAYOUTS[sectorArtKey(sector)]; }
export function sectorSiteImage(sector: number, kind: "shrine" | "stronghold" | "rift") {
    const layout = sectorFloorLayout(sector);
    if (!layout) return undefined;
    const region = layout.biome === "volcano" ? "lavafront" : layout.region;
    const version = LANDMARK_ART_VERSIONS[`${region}:${kind}`];
    return `/landmarks/sector-${region}-${kind}.webp${version ? `?v=${version}` : ""}`;
}
export function sectorFloorImage(sector: number) {
    const preview = paintedBoardPreview(sector);
    if (preview) return preview;
    const key = sectorArtKey(sector), version = FLOOR_ART_VERSIONS[key];
    return `/sector-map/s${key}.webp${version ? `?v=${version}` : ""}`;
}
/** A 256 px copy of the floor painting for small cards, or undefined for
 *  unreviewed art. Regenerate with scripts/gen-sector-map-thumbs.mjs. */
export function originalFloorThumb(sector: number) {
    const key = sectorArtKey(sector), version = FLOOR_ART_VERSIONS[key];
    return version ? `/sector-map/thumbs/s${key}-${version}.webp` : undefined;
}
export function sectorFloorThumb(sector: number) {
    return paintedBoardPreview(sector) ?? originalFloorThumb(sector);
}
