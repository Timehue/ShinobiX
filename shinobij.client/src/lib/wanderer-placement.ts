import { isWalkableTile, nearestWalkableTile } from "../../../shared/sector-walk-mask";
import { lifeStandingTiles } from "../../../shared/sector-life-standing";
import { lifeForegroundTiles } from "../../../shared/sector-life-path";
import { worldCanvasHiddenTile } from "../../../shared/world-canvas-hidden";
import { loiterRouteClearsTiles } from "./wanderer-loiter";
import type { Wanderer } from "./wanderers";

const GRID = 12;

/** An interior encounter area that changes with the sector, not just the NPC.
 *
 * The stride is coprime to the 64 interior tiles, so a recurring character
 * occupies a different tile in every consecutive sector for a full 64-sector
 * cycle. The position is stable within a sector for every render and reload.
 */
export function sectorStrideTile(id: string, sector: number): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < id.length; i++) {
        hash ^= id.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    const index = (((hash + sector * 13) % 64) + 64) % 64;
    const col = 2 + index % 8;
    const row = 2 + Math.floor(index / 8);
    return row * 12 + col;
}

// Authored post keys are finite. Cache their terrain searches across atlas and sector renders.
const postTiles = new Map<string, number>();

/** Where a story or service character stands: its stride tile, moved off the
 *  sector's residents when it would stand on or beside one. `walkerId` is the
 *  wanderer id its loiter walk follows, when that differs from the placement key. */
export function sectorWandererHomeTile(id: string, sector: number, walkerId = id): number {
    const key = sector + "/" + id + "/" + walkerId;
    const cached = postTiles.get(key);
    if (cached !== undefined) return cached;
    // The open verge below the Waymarker shelter clears the pack inspector and both cedar crowns.
    // Tomoe keeps her grove post at tile 54. Her loiter loop goes two tiles west, then two south
    // (wanderer-loiter.ts routeFor), so from 54 it covers columns 4 to 6 and stays inside a phone's
    // 7.5-tile view around the road. With the grove opened west, a post at 52 or 38 walked her to
    // column 2, off the left edge for most of each loop.
    const preferred = sector === 55 && id === 'story-road-border-smoke' ? 111
        : sector === 11 && id === 'pet-mentor-tomoe' ? 54
        : sectorStrideTile(id, sector);
    const tile = clearOfSectorResidents(walkerId, sector, preferred);
    if (postTiles.size >= 512) postTiles.clear();
    postTiles.set(key, tile);
    return tile;
}

const tileGap = (a: number, b: number) =>
    Math.max(Math.abs(a % GRID - b % GRID), Math.abs(Math.floor(a / GRID) - Math.floor(b / GRID)));

/** Painted frontier gear (FRONTIER_SITES clearance), inlined so the client bundle
 * does not pull in the frontier work module. The test pins it to the source. */
export const PAINTED_GEAR_TILES: Readonly<Partial<Record<number, readonly number[]>>> = { 55: [88, 100, 101], 60: [77] };

/**
 * A stationary NPC's home tile, kept clear of the sector's residents.
 *
 * Sector-life residents and quest givers are drawn by separate systems, so before
 * this a giver could roll a resident's rest stop and the two portraits stacked
 * (Mapless Ojii beside Gen in sector 55). The preferred tile is kept when its
 * whole loiter walk stays at least two tiles from every resident standing tile;
 * otherwise the nearest interior tile whose walk does. Where the sector is too
 * crowded for that (the Midlands field, 42), the actor still stands two tiles
 * clear and never walks onto a resident's tile. Everything here is a pure
 * function of (id, sector, preferred), so every player sees the same spot.
 */
export function clearOfSectorResidents(id: string, sector: number, preferred: number): number {
    const standing = lifeStandingTiles(sector);
    const walkable = (tile: number) => isWalkableTile(sector, tile);
    const foreground = [...lifeForegroundTiles(sector), ...(PAINTED_GEAR_TILES[sector] ?? [])];
    const gap = (tile: number) => standing.reduce((least, other) => Math.min(least, tileGap(tile, other)), Infinity);
    // A walk that clears every tile on or beside a resident by a full tile
    // keeps two tiles between the actor and that resident.
    const besideStanding = Array.from({ length: GRID * GRID }, (_, tile) => tile).filter((tile) => gap(tile) <= 1);
    // 0: the whole walk keeps a free tile between it and a resident. 1: it never
    // steps onto one and the home tile is not beside one. 2: home is not on one.
    const rank = (home: number) => {
        if (!walkable(home) || worldCanvasHiddenTile(sector, home)) return 4;
        if (foreground.length && !loiterRouteClearsTiles(id, home, walkable, foreground)) return 4;
        if (loiterRouteClearsTiles(id, home, walkable, besideStanding)) return 0;
        return loiterRouteClearsTiles(id, home, walkable, standing) && gap(home) >= 2 ? 1 : gap(home) >= 1 ? 2 : 3;
    };
    const start = nearestWalkableTile(sector, preferred);
    let best = start, bestRank = rank(start);
    if (bestRank === 0) return start;
    const distance = (tile: number) => Math.abs(tile % GRID - start % GRID) + Math.abs(Math.floor(tile / GRID) - Math.floor(start / GRID));
    const interior = Array.from({ length: 64 }, (_, i) => (2 + Math.floor(i / 8)) * GRID + 2 + i % 8)
        .sort((a, b) => distance(a) - distance(b) || a - b);
    for (const tile of interior) {
        const tileRank = rank(tile);
        if (tileRank < bestRank) { best = tile; bestRank = tileRank; }
        if (bestRank === 0) break;
    }
    // A gate village fills half its sector and its residents crowd the ground
    // left outside the walls. When no interior post even keeps the walk off a
    // resident's tile, try the ring just inside the board's edge.
    if (bestRank >= 2) {
        const ring = Array.from({ length: GRID * GRID }, (_, tile) => tile).filter((tile) => {
            const col = tile % GRID, row = Math.floor(tile / GRID);
            return (Math.min(col, row) === 1 && Math.max(col, row) <= GRID - 2) || (Math.max(col, row) === GRID - 2 && Math.min(col, row) >= 1);
        }).sort((a, b) => distance(a) - distance(b) || a - b);
        for (const tile of ring) {
            const tileRank = rank(tile);
            if (tileRank < bestRank) { best = tile; bestRank = tileRank; }
            if (bestRank === 0) break;
        }
    }
    return best;
}

/** Stable id the WorldMap engage handler keys off. */
export const LEGACY_SAGE_WANDERER_ID = "legacy-sage";

/** The Wandering Sage as a sector NPC — rendered by the existing
 *  <SectorWanderer> billboard (violet tell, never hostile, never cooled).
 *  Placement is stable per sector so he doesn't jump between polls. */
export function synthSageWanderer(sector: number): Wanderer {
    const home = sectorWandererHomeTile(LEGACY_SAGE_WANDERER_ID, sector);
    return {
        id: LEGACY_SAGE_WANDERER_ID,
        name: "Wandering Sage",
        archetype: "wanderingSage",
        verb: "quest",
        level: 99,
        homeTile: home,
        waypoints: [home],
        movement: "stationary",
        // Deliberately NOT the VN's opening line — the player reads the
        // billboard first and the VN seconds later (polish-audit finding).
        greeting: "An old man checks your name against a bundle of field notes, circles it, and rubs at a blister from the road.",
        tellTint: "#c084fc",
        avatarKey: "wanderingSage",
    };
}
