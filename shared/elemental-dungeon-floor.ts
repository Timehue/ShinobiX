/**
 * Elemental Relic Dungeons: the run's floor (docs/elemental-relic-dungeons-plan.md,
 * Phase 5). Five painted crypt rooms on the Hollow Gate crypt grid, so the
 * Hollow Gate room paintings, doorways and passages line up exactly:
 *
 *           [      Boss Sanctum (hall)      ]
 *             |  sealed doors   |
 *   [side]-[Card Shrine]   [Beast Den]          (or the mirror image)
 *             |                 |
 *           [        Gate hall (hall)       ]
 *
 * The run token picks which side the Card Shrine is on and where the side
 * chamber hangs, so two runs need not look alike. Nothing else is random: the
 * dungeon is a fixed set of fights, and the floor is the way between them.
 *
 * Pure and shared. The server checks every step against this floor
 * (api/dungeon/step.ts); the client draws it.
 */
import type { HollowGateTerrain } from './hollow-gate-board.js';

export const ELEMENTAL_FLOOR_WIDTH = 31;
export const ELEMENTAL_FLOOR_HEIGHT = 21;

export type ElementalRoom = 'gate' | 'card' | 'beast' | 'side' | 'sanctum';
export type ElementalFloorTile = { kind: 'floor' | 'wall'; terrain: HollowGateTerrain; roomId: number | null };
export type ElementalFloorRoom = { id: number; prefab: 'room' | 'small' | 'hall'; x: number; y: number; w: number; h: number; anchor: number };
export type ElementalDungeonFloor = {
    width: number;
    height: number;
    /** With the Sanctum's doors sealed. `elementalFloorTiles` opens them. */
    tiles: ElementalFloorTile[];
    rooms: Record<ElementalRoom, ElementalFloorRoom>;
    spawn: number;
    /** The Sanctum's doorways from the guardian rooms. Closed until both guardians fall. */
    sanctumDoors: number[];
};

const W = ELEMENTAL_FLOOR_WIDTH, H = ELEMENTAL_FLOOR_HEIGHT;
const slotX = (i: number) => 8 * i, slotY = (j: number) => 1 + 7 * j;
const idx = (x: number, y: number) => y * W + x;

function hash(text: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return h >>> 0;
}

/** The floor of the run with this token. */
export function elementalDungeonFloor(runToken: string): ElementalDungeonFloor {
    const bits = hash(`elemental-floor:${runToken}`);
    const cardSlot = bits & 1 ? 1 : 2, beastSlot = 3 - cardSlot;
    const sideSlot = bits & 2 ? 0 : 3;
    const terrain: HollowGateTerrain[] = new Array(W * H).fill('wall');
    const roomIds: Array<number | null> = new Array(W * H).fill(null);
    const order: Array<[ElementalRoom, ElementalFloorRoom['prefab'], number, number]> = [
        ['gate', 'hall', 1, 2], ['card', 'room', cardSlot, 1], ['beast', 'room', beastSlot, 1],
        ['side', 'small', sideSlot, 1], ['sanctum', 'hall', 1, 0],
    ];
    const rooms = {} as Record<ElementalRoom, ElementalFloorRoom>;
    // Every doorway the room's painting has, by slot side.
    const doorways = new Map<number, number>();
    order.forEach(([name, prefab, i, j], id) => {
        const x = slotX(i) + (prefab === 'small' ? 1 : 0), y = slotY(j), w = prefab === 'hall' ? 15 : prefab === 'small' ? 5 : 7, h = 5;
        for (let ty = y; ty < y + h; ty += 1) for (let tx = x; tx < x + w; tx += 1) { terrain[idx(tx, ty)] = 'room_floor'; roomIds[idx(tx, ty)] = id; }
        rooms[name] = { id, prefab, x, y, w, h, anchor: idx(x + Math.floor(w / 2), y + 2) };
        const centres = prefab === 'hall' ? [slotX(i) + 3, slotX(i + 1) + 3] : [slotX(i) + 3];
        for (const cx of centres) { doorways.set(idx(cx, y), id); doorways.set(idx(cx, y + 4), id); }
        doorways.set(idx(x, y + 2), id); doorways.set(idx(x + w - 1, y + 2), id);
    });
    // Linked doorways become doors joined by a painted passage; the rest are
    // walled up (the renderer paints the room's sealed doorway there).
    const doors = new Set<number>();
    const vertical = (i: number, upperY: number) => {
        const cx = slotX(i) + 3;
        doors.add(idx(cx, upperY + 4)); doors.add(idx(cx, upperY + 7));
        terrain[idx(cx, upperY + 5)] = 'corridor_floor'; terrain[idx(cx, upperY + 6)] = 'corridor_floor';
    };
    for (const i of [1, 2]) { vertical(i, slotY(1)); vertical(i, slotY(0)); }
    // The side chamber opens off the guardian room beside it.
    const side = rooms.side, guardian = rooms[(sideSlot === 0) === (cardSlot === 1) ? 'card' : 'beast'];
    const [left, right] = side.x < guardian.x ? [side, guardian] : [guardian, side];
    const cy = left.y + 2;
    doors.add(idx(left.x + left.w - 1, cy)); doors.add(idx(right.x, cy));
    for (let x = left.x + left.w; x < right.x; x += 1) terrain[idx(x, cy)] = 'corridor_floor';
    for (const [cell] of doorways) {
        if (doors.has(cell)) terrain[cell] = 'door';
        else { terrain[cell] = 'wall'; roomIds[cell] = null; }
    }
    const sanctumDoors = [idx(slotX(1) + 3, slotY(0) + 4), idx(slotX(2) + 3, slotY(0) + 4)];
    const tiles = terrain.map((t, i): ElementalFloorTile => ({ kind: t === 'wall' ? 'wall' : 'floor', terrain: t, roomId: roomIds[i] }));
    return { width: W, height: H, tiles: elementalFloorTiles({ tiles, sanctumDoors }, false), rooms, spawn: rooms.gate.anchor, sanctumDoors };
}

/** The floor's tiles with the Sanctum's doors open or sealed. A sealed door is
 * a wall that keeps its room, so the Sanctum's painting closes it. */
export function elementalFloorTiles(floor: Pick<ElementalDungeonFloor, 'tiles' | 'sanctumDoors'>, sanctumOpen: boolean): ElementalFloorTile[] {
    return floor.tiles.map((tile, i) => floor.sanctumDoors.includes(i)
        ? sanctumOpen ? { ...tile, kind: 'floor', terrain: 'door' } : { ...tile, kind: 'wall', terrain: 'wall' }
        : tile);
}

/** Whether a step may land on this tile. */
export function elementalFloorWalkable(floor: ElementalDungeonFloor, index: number, sanctumOpen: boolean): boolean {
    if (!Number.isInteger(index) || index < 0 || index >= floor.tiles.length) return false;
    if (floor.sanctumDoors.includes(index)) return sanctumOpen;
    return floor.tiles[index]!.kind !== 'wall';
}

/** Which room a tile belongs to, or null for a passage. */
export function elementalFloorRoomAt(floor: ElementalDungeonFloor, index: number): ElementalRoom | null {
    const roomId = floor.tiles[index]?.roomId;
    if (roomId == null) return null;
    return (Object.keys(floor.rooms) as ElementalRoom[]).find((name) => floor.rooms[name].id === roomId) ?? null;
}
