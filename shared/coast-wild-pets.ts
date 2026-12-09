/*
 * The coast's huntable wild pets, by region (docs/coast-of-exiles-plan.md, 7:
 * the Wild Ascendants' Tracked Whistle). Coast sectors have no Explore wild
 * encounters; the Whistle is the one way to meet these on the coast.
 *
 * Every species is an existing standard or rare pet that can already be met in
 * the wild. None is night-only (shared/night-pets.ts), and no legendary or
 * mythic is listed, the same ceiling a Tracker trail has (api/pet/_encounter.ts).
 * The one exception is the whistle's 0.05% legendary roll, which draws from
 * outside this table (COAST_WHISTLE_LEGENDARIES in api/coast/_whistle.ts).
 *
 * Table owner-approved 2026-12-07: five species a region, three standard and two
 * rare, picked to fit the ground.
 *
 * Pure: no KV or auth. Safe to import on the client for display.
 */
import { COAST_REGION_COUNT, COAST_REGION_SIZE, COAST_SECTOR_MIN, isCoastSector } from './world-maps.js';
import { OPEN_COAST_SECTOR_IDS } from './coast-world.js';

export const COAST_WILD_PETS: Readonly<Record<number, readonly string[]>> = {
    // Saltstair Landing: the shore.
    1: ['standard-32', 'standard-31', 'standard-17', 'rare-33', 'rare-4'],
    // Brackwater Fields: marsh and reed.
    2: ['standard-34', 'standard-33', 'standard-19', 'rare-8', 'rare-49'],
    // Briarwood Deep: the old forest.
    3: ['standard-46', 'standard-20', 'standard-23', 'rare-16', 'rare-19'],
    // Whitecrown Passes: snow and cliff.
    4: ['standard-21', 'standard-37', 'standard-1', 'rare-34', 'rare-31'],
    // Hushcrown Heights: wind on the peaks.
    5: ['standard-43', 'standard-3', 'standard-14', 'rare-35', 'rare-39'],
};

/** The coast region (1-5) a sector is in, or 0 for any other sector. */
export function coastRegionOf(sector: number): number {
    return isCoastSector(sector) ? Math.floor((sector - COAST_SECTOR_MIN) / COAST_REGION_SIZE) + 1 : 0;
}

/** The region a species is hunted in on the coast, or 0 if it is not on the table. */
export function coastWildPetRegion(species: unknown): number {
    for (let region = 1; region <= COAST_REGION_COUNT; region += 1) {
        if ((COAST_WILD_PETS[region] ?? []).includes(String(species))) return region;
    }
    return 0;
}

function hash32(key: string): number {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}

/**
 * The open coast sector a Whistle trail leads to, fixed by the trail id: one of
 * the region's walkable sectors. Null when none of the region is open yet.
 */
export function coastWhistleDen(trailId: string, region: number): number | null {
    const open = OPEN_COAST_SECTOR_IDS.filter((sector) => coastRegionOf(sector) === region);
    return open.length ? open[hash32(`whistle:${trailId}`) % open.length] : null;
}
