/** One shared floor per sector: clients and server must agree on every doorway. */
import { planUndergroundFloorFeatures, type UndergroundFloorFeature } from './underground-floor-features.js';
import { siegePassages, type FieldOrder, type SiegeView } from './stronghold-siege.js';
export const STRONGHOLD_DIMS = { width: 37, height: 23 } as const;
export const STRONGHOLD_LAYOUT_VERSION = 1;
export const STRONGHOLD_MIN_LEVEL = 50;
/** Treasury raids remain endgame activities even when exploration unlocks earlier. */
export const HUSH_RAID_MIN_LEVEL = 100;
export function strongholdLevelEligible(level: unknown): boolean {
    const value = Number(level);
    return Number.isFinite(value) && value >= STRONGHOLD_MIN_LEVEL;
}
export const STRONGHOLD_THREAT_PER_STEP = 4;
export const DEATHS_GATE_STRONGHOLD_SECTOR = 99;
export const isDeathsGateStronghold = (sector: number) => sector === DEATHS_GATE_STRONGHOLD_SECTOR;
export const strongholdTitle = (sector: number) => isDeathsGateStronghold(sector) ? 'Obsidian Stronghold' : `Sector ${sector} Stronghold`;
/** Contested-ground PvP multipliers on the anchored purse (2026-10 rebalance #22):
 *  Death's Gate 1.25x, the Obsidian Stronghold interior 1.5x, so contested PvP
 *  pays about 1.7x / 2.0x A(L) per minute. */
export const DEATHS_GATE_PVP_MULT = 1.25;
export const OBSIDIAN_PVP_MULT = 1.5;
/** The flat 75-ryo purse's multipliers, still used when the purse dial is 0. */
export const LEGACY_DEATHS_GATE_PVP_MULT = 2;
export const LEGACY_OBSIDIAN_PVP_MULT = 4;
/** Only the server may stamp the additional interior bonus onto a PvP session.
 *  `anchored` selects the table for the A(L)-sized purse; the legacy x2 / x4
 *  table must never multiply it (api/pvp/_valid-fight.ts pvpStrongholdMult). */
export function strongholdPvpRewardMultiplier(sector: unknown, rewardStronghold?: unknown, anchored = false): number {
    if (Number(sector) !== DEATHS_GATE_STRONGHOLD_SECTOR) return 1;
    const interior = rewardStronghold === 'deathsgate';
    if (anchored) return interior ? OBSIDIAN_PVP_MULT : DEATHS_GATE_PVP_MULT;
    return interior ? LEGACY_OBSIDIAN_PVP_MULT : LEGACY_DEATHS_GATE_PVP_MULT;
}
export const STRONGHOLD_ROOMS = [
    'Entry Hall', 'Watch Barracks', 'Armory', 'Signal Chamber',
    'Supply Depot', 'Training Hall', 'War Archives', 'Officer Quarters',
    'Cistern', 'Seal Workshop', 'Inner Guard', 'Anbu Vault',
].map((name, id) => ({ id, name, x: 2 + (id % 4) * 9, y: 2 + Math.floor(id / 4) * 7, width: 7, height: 5 }));
const OBSIDIAN_ROOM_NAMES = ['Ashen Threshold', 'Cinder Barracks', 'Obsidian Armory', 'Ember Watch',
    'Charred Stores', 'Crucible', 'Hall of Echoes', 'Warden Quarters',
    'Blackwater Cistern', 'Soul Forge', 'Mourning Hall', 'Blood Altar'];
export const OBSIDIAN_STRONGHOLD_ROOMS = STRONGHOLD_ROOMS.map((room, id) => ({ ...room, name: OBSIDIAN_ROOM_NAMES[id] }));
export const strongholdRooms = (sector: number) => isDeathsGateStronghold(sector) ? OBSIDIAN_STRONGHOLD_ROOMS : STRONGHOLD_ROOMS;

export type StrongholdTile = {
    kind: 'wall' | 'empty' | 'boss';
    terrain: 'wall' | 'room_floor' | 'corridor_floor' | 'door';
    roomId: number | null;
    decoration?: number;
    revealed: boolean;
    resolved: boolean;
    solid?: boolean;
};

export const strongholdIndex = (x: number, y: number) => y * STRONGHOLD_DIMS.width + x;
export const STRONGHOLD_SPAWN = strongholdIndex(5, 4);
export const STRONGHOLD_VAULT = strongholdIndex(32, 18);
/** Optional, non-economic field-intel objective in the War Archives. */
export const STRONGHOLD_INTEL_ROOM_ID = 6;
export const STRONGHOLD_INTEL_TILE = strongholdIndex(23, 11);

const floorTemplates = new Map<boolean, StrongholdTile[]>();
const siegeTemplates = new Map<string, StrongholdTile[]>();
/** The shared floor itself, for read-only lookups: a step reads one tile, not a copy of all 851. */
function strongholdTemplate(sector: number, instance?: string): readonly Readonly<StrongholdTile>[] {
    if (instance) {
        const key = sector + '/' + instance;
        const cached = siegeTemplates.get(key);
        if (cached) return cached;
        const tiles = buildStrongholdTiles(sector, instance);
        if (siegeTemplates.size >= 32) siegeTemplates.delete(siegeTemplates.keys().next().value!);
        siegeTemplates.set(key, tiles);
        return tiles;
    }
    return floorTemplates.get(isDeathsGateStronghold(sector)) ?? (buildStrongholdTiles(sector), floorTemplates.get(isDeathsGateStronghold(sector))!);
}
export function buildStrongholdTiles(sector = 0, instance?: string): StrongholdTile[] {
    const key = isDeathsGateStronghold(sector), template = !instance && floorTemplates.get(key);
    if (template) return template.map(tile => ({ ...tile }));
    const { width, height } = STRONGHOLD_DIMS;
    const tiles: StrongholdTile[] = Array.from({ length: width * height }, () => ({
        kind: 'wall', terrain: 'wall', roomId: null, revealed: false, resolved: false,
    }));
    for (const room of STRONGHOLD_ROOMS) {
        for (let y = room.y; y < room.y + room.height; y++) {
            for (let x = room.x; x < room.x + room.width; x++) {
                tiles[strongholdIndex(x, y)] = {
                    kind: 'empty', terrain: 'room_floor', roomId: room.id, revealed: false, resolved: false,
                };
            }
        }
    }
    // Three wings with cross passages and alternate routes.
    const links = [[0, 1], [1, 2], [2, 3], [4, 5], [5, 6], [6, 7], [8, 9], [9, 10], [10, 11],
        [0, 4], [2, 6], [3, 7], [4, 8], [5, 9], [7, 11]];
    if (instance && !key) {
        // Keep all three wings connected. Each has two independent ways across.
        links.length = 9;
        const [upper, lower] = siegePassages(instance);
        for (const col of upper) links.push([col, col + 4]);
        for (const col of lower) links.push([col + 4, col + 8]);
    }
    for (const [a, b] of links) {
        const from = STRONGHOLD_ROOMS[a], to = STRONGHOLD_ROOMS[b];
        const x1 = from.x + 3, y1 = from.y + 2, x2 = to.x + 3, y2 = to.y + 2;
        const dx = Math.sign(x2 - x1), dy = Math.sign(y2 - y1);
        for (let x = x1, y = y1; x !== x2 || y !== y2; x += dx, y += dy) {
            const tile = tiles[strongholdIndex(x, y)];
            if (tile.kind === 'wall') { tile.kind = 'empty'; tile.terrain = 'corridor_floor'; }
        }
    }
    for (let i = 0; i < tiles.length; i++) {
        const tile = tiles[i];
        if (tile.terrain !== 'room_floor') continue;
        if ([i - 1, i + 1, i - width, i + width].some(j => tiles[j]?.terrain === 'corridor_floor')) tile.terrain = 'door';
    }
    // The Blood Altar is an open dueling chamber, with no village treasury boss.
    if (!isDeathsGateStronghold(sector)) tiles[STRONGHOLD_VAULT].kind = 'boss';
    for (const feature of strongholdFloorFeatures(sector, tiles)) for (const index of feature.cells) tiles[index].solid = true;
    if (!instance) floorTemplates.set(key, tiles.map(tile => ({ ...tile })));
    return tiles;
}

export function strongholdFloorFeatures(sector: number, tiles: StrongholdTile[]): UndergroundFloorFeature[] {
    return planUndergroundFloorFeatures(tiles, STRONGHOLD_DIMS.width, false, !isDeathsGateStronghold(sector), STRONGHOLD_SPAWN);
}

/** Move an old visit out of a newly solid footprint without erasing threat. */
export function strongholdSafeTile(tile: number, sector: number, instance?: string): number {
    const tiles = strongholdTemplate(sector, instance), queue = [tile], seen = new Set(queue), width = STRONGHOLD_DIMS.width;
    for (let i = 0; i < queue.length; i++) {
        const index = queue[i];
        if (tiles[index]?.kind === 'empty' && !tiles[index].solid) return index;
        for (const next of [index - width, index + 1, index + width, index - 1]) if (tiles[next] && tiles[next].kind !== 'wall' && !seen.has(next) && Math.abs(next % width - index % width) + Math.abs(Math.floor(next / width) - Math.floor(index / width)) === 1) { seen.add(next); queue.push(next); }
    }
    return STRONGHOLD_SPAWN;
}

export type StrongholdVisit = {
    siege?: SiegeView;
    order?: FieldOrder;
    orderSerial?: number;
    /** The currently admitted exploration tab; cleared on an explicit exit. */
    presenceId?: string;
    id: string;
    layoutVersion: number;
    sector: number;
    tile: number;
    steps: number;
    threat: number;
    version: number;
    visited: number[];
    patrolId?: string;
    /** One-time, visit-bound intel interaction. It awards no currency or items. */
    intelClaimed?: boolean;
};

/** Reject repeats, row wrapping, teleporting, walls and the occupied boss tile. */
export function canStepStronghold(from: number, to: number, sector = 0, instance?: string): boolean {
    if (!Number.isInteger(from) || from < 0 || from >= STRONGHOLD_DIMS.width * STRONGHOLD_DIMS.height) return false;
    if (!Number.isInteger(to) || to < 0 || to >= STRONGHOLD_DIMS.width * STRONGHOLD_DIMS.height) return false;
    const width = STRONGHOLD_DIMS.width;
    const adjacent = Math.abs(from % width - to % width) + Math.abs(Math.floor(from / width) - Math.floor(to / width)) === 1;
    const tile = strongholdTemplate(sector, instance)[to];
    return adjacent && tile.kind === 'empty' && !tile.solid;
}

/** Directions to the first usable square in a mission room, excluding the
 * occupied vault and, with a courier, every entrance to the Armory. */
export function orderTrail(visit: StrongholdVisit, room: number): number[] | null {
    const { tile, sector, siege, order } = visit;
    const floor = strongholdTemplate(sector, siege?.instance);
    const escort = order?.kind === 4 && order.stage === 2 && !order.alarm;
    const { width } = STRONGHOLD_DIMS;
    const queue = [tile], previous = new Int16Array(floor.length).fill(-1);
    previous[tile] = tile;
    for (const from of queue) {
        if (floor[from]?.roomId === room) {
            const path: number[] = [];
            for (let i = from; i !== tile; i = previous[i]!) path.push(i);
            return path.reverse();
        }
        for (const next of [from - width, from + 1, from + width, from - 1]) {
            const cell = floor[next];
            if (previous[next] !== -1 || cell?.kind !== 'empty' || cell.solid || (escort && cell.roomId === 2)
                || Math.abs(next % width - from % width) > 1) continue;
            previous[next] = from;
            queue.push(next);
        }
    }
    return null;
}

/** Hitting 100% on the destination itself triggers a patrol before reporting. */
export function silentEntryWindow(visit: StrongholdVisit) {
    const distance = orderTrail(visit, STRONGHOLD_INTEL_ROOM_ID)?.length;
    const quiet = Math.max(0, Math.ceil((100 - visit.threat) / STRONGHOLD_THREAT_PER_STEP) - 1);
    return { distance, quiet, safe: distance != null && distance <= quiet };
}

export function advanceStronghold(visit: StrongholdVisit, to: number): StrongholdVisit | null {
    if (visit.patrolId || visit.threat >= 100 || !canStepStronghold(visit.tile, to, visit.sector, visit.siege?.instance)) return null;
    const order = visit.order;
    if (order?.stage === 2 && ((order.kind === 4 && strongholdTemplate(visit.sector, visit.siege?.instance)[to]?.roomId === 2)
        || (order.kind === 5 && visit.threat + STRONGHOLD_THREAT_PER_STEP >= 100))) {
        visit = { ...visit, order: { ...order, alarm: true } };
    }
    return { ...visit, tile: to, steps: visit.steps + 1, version: visit.version + 1,
        threat: Math.min(100, visit.threat + STRONGHOLD_THREAT_PER_STEP),
        visited: visit.visited.includes(to) ? visit.visited : [...visit.visited, to] };
}
