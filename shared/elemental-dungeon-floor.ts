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
 * Version one remains the exact board of a saved run. Version two places
 * the ward at three depths, with a north or south approach and a working
 * gate between the two guardians. Neither route can bypass the Sanctum.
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
    forge?: ElementalFloorRoom;
    shrine?: ElementalFloorRoom;
    monastery?: ElementalFloorRoom;
    vault?: ElementalFloorRoom;
    temple?: ElementalFloorRoom;
    secretPath?: number[];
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

// Only the low three bits and the following number modulo three affect
// geometry. A guest can carry that pattern without seeing the host's token.
export function dungeonPattern(token: string) {
    return hash(`elemental-floor:${token}`) % 24;
}

export function elementalDungeonFloor(runToken: string, version = 1, shortcut = false, pattern?: number, discovery: boolean | 'shrine' | 'monastery' | 'vault' | 'temple' = false): ElementalDungeonFloor {
    const bits = pattern ?? dungeonPattern(runToken);
    const trial = version === 2;
    const gateRow = trial && (bits & 4) ? 0 : 2;
    const sideRow = trial ? (bits >>> 3) % 3 : 1;
    const cardSlot = bits & 1 ? 1 : 2, beastSlot = 3 - cardSlot;
    const sideSlot = bits & 2 ? 0 : 3;
    const terrain: HollowGateTerrain[] = new Array(W * H).fill('wall');
    const roomIds: Array<number | null> = new Array(W * H).fill(null);
    const order: Array<[ElementalRoom, ElementalFloorRoom['prefab'], number, number]> = [
        ['gate', 'hall', 1, gateRow], ['card', 'room', cardSlot, 1], ['beast', 'room', beastSlot, 1],
        ['side', 'small', sideSlot, sideRow], ['sanctum', 'hall', 1, 2 - gateRow],
    ];
    const rooms = {} as Record<ElementalRoom, ElementalFloorRoom>;
    // Every doorway the room's painting has, by slot side.
    const doorways = new Map<number, number>();
    function paint(prefab: ElementalFloorRoom['prefab'], i: number, j: number, id: number): ElementalFloorRoom {
        const x = slotX(i) + (prefab === 'small' ? 1 : 0), y = slotY(j), w = prefab === 'hall' ? 15 : prefab === 'small' ? 5 : 7, h = 5;
        for (let ty = y; ty < y + h; ty += 1) for (let tx = x; tx < x + w; tx += 1) { terrain[idx(tx, ty)] = 'room_floor'; roomIds[idx(tx, ty)] = id; }
        const centres = prefab === 'hall' ? [slotX(i) + 3, slotX(i + 1) + 3] : [slotX(i) + 3];
        for (const cx of centres) { doorways.set(idx(cx, y), id); doorways.set(idx(cx, y + 4), id); }
        doorways.set(idx(x, y + 2), id); doorways.set(idx(x + w - 1, y + 2), id);
        return { id, prefab, x, y, w, h, anchor: idx(x + Math.floor(w / 2), y + 2) };
    }
    order.forEach(([name, prefab, i, j], id) => {
        rooms[name] = paint(prefab, i, j, id);
    });
    const forge = trial && discovery === true ? paint('small', 3 - sideSlot, gateRow, order.length) : undefined;
    const shrine = trial && discovery === 'shrine' ? paint('small', 3 - sideSlot, 1, order.length) : undefined;
    // A shared party pattern determines both the span and the anchor point.
    // This keeps all six approaches identical for travelers with different tokens.
    const span = Math.floor(bits / 4) % 6;
    const monastery = trial && discovery === 'monastery'
        ? paint('small', 3 - sideSlot, span % 2 ? 2 - gateRow : 1, order.length) : undefined;
    const vault = trial && discovery === 'vault'
        ? paint('small', 3 - sideSlot, span % 2 ? 1 : 2 - gateRow, order.length) : undefined;
    const temple = trial && discovery === 'temple'
        ? paint('small', 3 - sideSlot, 2 - gateRow, order.length) : undefined;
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
    function connect(a: ElementalFloorRoom, b: ElementalFloorRoom) {
        const [left, right] = a.x < b.x ? [a, b] : [b, a];
        const cy = left.y + 2;
        doors.add(idx(left.x + left.w - 1, cy)); doors.add(idx(right.x, cy));
        for (let x = left.x + left.w; x < right.x; x += 1) terrain[idx(x, cy)] = 'corridor_floor';
    }
    if (sideRow === 1) connect(side, guardian);
    else {
        const x = side.x + 2, y = guardian.y + 2;
        const gx = sideSlot === 0 ? guardian.x : guardian.x + guardian.w - 1;
        const sy = sideRow === 0 ? side.y + 4 : side.y;
        doors.add(idx(gx, y)); doors.add(idx(x, sy));
        for (let i = x; i !== gx; i += Math.sign(gx - x)) terrain[idx(i, y)] = 'corridor_floor';
        for (let j = y; j !== sy; j += Math.sign(sy - y)) terrain[idx(x, j)] = 'corridor_floor';
        if (sideRow === gateRow) connect(side, rooms.gate);
    }
    if (trial && shortcut) connect(rooms.card, rooms.beast);
    if (forge) connect(rooms.gate, forge);
    // The tide recedes along the side opposite the ward. Keep the flooded
    // stair separate from the guardian doorways, even on mirrored floors.
    const hidden = temple ?? vault ?? shrine ?? monastery ?? forge;
    const secretPath: number[] = [];
    if (hidden) {
        const cx = hidden.x + 2, cy = rooms.gate.y + 2;
        const direction = Math.sign(cx - 15);
        let bend = monastery || vault || temple ? cx + 2 * (Math.floor(span / 2) - 1) : cx;
        for (let x = 15; x !== bend; x += direction) secretPath.push(idx(x, cy));
        if (shrine || monastery || vault || temple) {
            const gy = gateRow === 0 ? hidden.y : hidden.y + 4;
            const gx = direction > 0 ? rooms.gate.x + rooms.gate.w - 1 : rooms.gate.x;
            doors.add(idx(gx, cy));
            doors.add(idx(cx, gy));
            for (let x = gx + direction; x !== bend; x += direction) terrain[idx(x, cy)] = 'corridor_floor';
            const up = Math.sign(gy - cy);
            for (let y = cy; y !== gy; y += up) {
                // The vault skirts a wall. The temple conductor zigzags
                // between two insulators before reaching the stair.
                const depth = Math.abs(y - cy);
                if ((vault && depth === Math.floor(Math.abs(gy - cy) / 2)) || (temple && (depth === 4 || depth === 8))) {
                    const inner = temple ? cx + (span % 2 ? 1 : -1) * (depth === 4 ? 1 : -1) : cx + (bend > cx ? -1 : 1);
                    while (bend !== inner) {
                        secretPath.push(idx(bend, y));
                        terrain[idx(bend, y)] = 'corridor_floor';
                        bend += Math.sign(inner - bend);
                    }
                }
                secretPath.push(idx(bend, y));
                terrain[idx(bend, y)] = 'corridor_floor';
            }
            for (let x = bend; x !== cx;) {
                x += Math.sign(cx - bend);
                secretPath.push(idx(x, gy - up));
                terrain[idx(x, gy - up)] = 'corridor_floor';
            }
            secretPath.push(idx(cx, gy), idx(cx, gy + up));
        }
        secretPath.push(hidden.anchor);
    }
    for (const [cell] of doorways) {
        if (doors.has(cell)) terrain[cell] = 'door';
        else { terrain[cell] = 'wall'; roomIds[cell] = null; }
    }
    const sanctumDoors = [1, 2].map(i => idx(slotX(i) + 3, rooms.sanctum.y + (gateRow === 2 ? 4 : 0)));
    const tiles = terrain.map((t, i): ElementalFloorTile => ({ kind: t === 'wall' ? 'wall' : 'floor', terrain: t, roomId: roomIds[i] }));
    return { width: W, height: H, tiles: elementalFloorTiles({ tiles, sanctumDoors }, false), rooms,
        ...(forge && { forge }), ...(shrine && { shrine }), ...(monastery && { monastery }), ...(vault && { vault }),
        ...(temple && { temple }), ...(hidden && { secretPath }), spawn: rooms.gate.anchor, sanctumDoors };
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
