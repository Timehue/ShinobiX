import data from './sector-floor-layout-data.json';
/** Painting-keyed layouts. Only reviewed painting/mask pairs enter this registry. */
export type SectorSite = { left: number; top: number; width: number; approach: number; footprint: readonly number[] };
export type SectorFloorLayout = {
    sector: number; artKey: number; region: string; biome: string; name: string; mask: readonly string[];
    sites: { stronghold?: SectorSite; rift?: SectorSite; shrine?: SectorSite; cairn?: SectorSite };
    cairnId?: string;
    bakedLandmarks?: boolean;
    exits?: readonly { tile: number; direction: string; destination: number }[];
    hydrology?: { kind: string; waterTiles: readonly number[]; bridgeTiles: readonly number[] };
    village?: { name: string; left: number; top: number; width: number; approach: number };
};
export const SECTOR_FLOOR_LAYOUTS: Readonly<Record<number, SectorFloorLayout>> = data.layouts;
// Outdoor movement ends at the gate thresholds. These are the open streets
// enclosed by each painting's palisade, indexed by gameplay sector.
const enclosedVillageStreets: Readonly<Record<number, readonly number[]>> = {
    1: [51, 52, 53, 54, 64, 66, 67, 68, 76, 77, 78, 80, 90],
    9: [41, 42, 43, 44, 52, 54, 55, 56, 63, 64, 66, 67, 76, 77, 78, 88],
    17: [52, 53, 55, 64, 66, 67, 76, 77, 79, 80, 89, 90, 91, 103],
    26: [43, 54, 55, 64, 66, 67, 76, 77, 78, 79, 88, 90],
    67: [54, 55, 63, 64, 67, 75, 76, 77, 78, 79, 88, 90, 91],
};
export const FLOOR_WALK_MASKS: Readonly<Record<number, readonly string[]>> = Object.fromEntries(
    Object.entries(SECTOR_FLOOR_LAYOUTS).map(([art, layout]) => {
        const streets = enclosedVillageStreets[layout.sector];
        return [art, streets ? layout.mask.map((row, y) =>
            Array.from(row, (cell, x) => streets.includes(y * 12 + x) ? 'P' : cell).join('')) : layout.mask];
    }));
export const FLOOR_ART_SHA256: Readonly<Record<number, string>> = data.floors;
export const LANDMARK_ART_SHA256: Readonly<Record<string, string>> = data.landmarks;

export function artVersions(hashes: Readonly<Record<string, string>>): Readonly<Record<string, string>> {
    return Object.fromEntries(Object.entries(hashes).map(([key, hash]) => [key, hash.slice(0, 12)]));
}

export const FLOOR_ART_VERSIONS = artVersions(FLOOR_ART_SHA256);
export const LANDMARK_ART_VERSIONS = artVersions(LANDMARK_ART_SHA256);
