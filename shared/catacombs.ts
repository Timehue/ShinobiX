/**
 * The Catacombs: the rules and floors both the server and the browser read.
 *
 * A run is one seed. Each floor is drawn from it by Hollow Gate's seeded
 * generator, so every member of the party sees the same boards, and the server
 * draws them again to check each step. A floor here is its walls, its stairs,
 * and the two chests and the Shrine Keeper the Catacombs places. Hollow Gate's
 * own tiles (fights, traps, chests, shrines, veins) are not part of the Catacombs,
 * so they are read as plain floor.
 */
import { generateSeededHollowGateBoard } from "./hollow-gate-seeded-floor.js";
import { HOLLOW_GATE_CRYPT_DIMS } from "./hollow-gate-crypt-layout.js";
import type { HollowGateGeneratedFloor } from "./hollow-gate-board.js";
import { CATACOMBS_BOSSES_PER_FLOOR, catacombsBossTiles } from "./catacombs-boss.js";

/** Owner rulings C1 to C3 (docs/clan-objectives-plan.md, section 6). */
export const CATACOMBS_MIN_LEVEL = 50;
export const CATACOMBS_RUNS_PER_DAY = 2;
export const CATACOMBS_PARTY_MIN = 2;
export const CATACOMBS_PARTY_MAX = 3;
export const CATACOMBS_RUN_MS = 30 * 60_000;
/** How many floors a run has. The deepest has no stair down. */
export const CATACOMBS_FLOOR_DEPTH = 5;

export const CATACOMBS_RUN_ID = /^tower-[a-f0-9]{32}$/;
export const CATACOMBS_REQUEST_ID = /^[A-Za-z0-9:_-]{8,96}$/;

/** Socket: a member asks to join their run's room, then hears each step. */
export const CATACOMBS_SUBSCRIBE_EVENT = "catacombs:subscribe";
export const CATACOMBS_UNSUBSCRIBE_EVENT = "catacombs:unsubscribe";
export const CATACOMBS_STEP_EVENT = "catacombs:step";
/** Socket: a hint to refetch the party or the run over HTTP. */
export const CATACOMBS_KICK_EVENT = "catacombs:kick";
export const catacombsRoom = (runId: string) => `catacombs:${runId}`;

/** `invite` goes to the invited player alone, with the leader's name in `by`. */
export type CatacombsKick = { reason: "party" | "started" | "ended" | "boss" | "invite"; partyId?: string; runId?: string; by?: string };
export type CatacombsStep ={ runId: string; slug: string; floor: number; x: number; y: number };

/**
 * The way in is safe ground (owner ruling 2026-12-06): a member standing on the tile where the run
 * starts cannot be caught or chased by a roaming mob, so a party can gather there.
 */
export const catacombsAtEntrance = (floorNumber: number, floor: Pick<CatacombsFloor, "spawn">, x: number, y: number) =>
    floorNumber === 1 && x === floor.spawn.x && y === floor.spawn.y;

export type CatacombsFloor = {
    floor: number;
    width: number;
    height: number;
    /** Where a member arrives from the floor above (and where the run starts). */
    spawn: { x: number; y: number };
    /** One character per tile, row by row: '1' can be walked on. */
    walkable: string;
    /** Tile indexes of the stairs down, lowest first. Empty on the deepest floor. */
    downs: number[];
    /** Tile indexes of the stairs up, lowest first. Floor 1 has one: the way in. */
    ups: number[];
    /** Tile indexes of the chests, lowest first. Absent on a floor sealed before chests: it has none. */
    chests?: number[];
    /** Tile index of the Shrine Keeper, as a list of at most one. Absent on a floor sealed before the Keeper. */
    keepers?: number[];
};

/**
 * Owner ruling 2026-12-04 ("Keep the draft"): the most chests a floor holds, and Keepers. The
 * Catacombs places them itself (catacombsFloorFromBoard), out in the open.
 */
export const CATACOMBS_CHESTS_PER_FLOOR = 2;
export const CATACOMBS_KEEPERS_PER_FLOOR = 1;
/** The key a run uses for one chest or one Keeper: "<floor>:<tile>". */
export const catacombsTileKey = (floor: number, tile: number) => `${floor}:${tile}`;

/**
 * Owner ruling 2026-12-03: a party may split up, so a floor has several ways
 * down. Stair k down arrives on stair k up of the floor below, and back.
 */
export const CATACOMBS_STAIRS_PER_FLOOR = 3;

const isFloorTile = (tile: HollowGateGeneratedFloor["tiles"][number]) => tile.kind !== "wall" && tile.terrain !== "wall";

/**
 * Turn the middle tile of `count` more rooms into stairs of `kind`: rooms with
 * no stair and no arrival point, each as far as it can be from the stairs
 * already placed. Fewer are added when the floor has too few rooms.
 */
function addCatacombsStairs(board: HollowGateGeneratedFloor, kind: "descend" | "exit", count: number): void {
    const { width, tiles } = board;
    const distance = (a: number, b: number) => Math.abs(a % width - b % width) + Math.abs(Math.floor(a / width) - Math.floor(b / width));
    const rooms = new Map<number, number[]>();
    const stairs: number[] = [];
    const spawn = board.playerY * width + board.playerX;
    tiles.forEach((tile, index) => {
        const room = tile.roomId;
        if (tile.kind === "descend" || tile.kind === "exit") stairs.push(index);
        if (room != null && room >= 0 && isFloorTile(tile)) rooms.set(room, [...(rooms.get(room) ?? []), index]);
    });
    // A room's tiles are listed row by row, so the middle of the list is the middle of the room.
    const middles = [...rooms.values()]
        .filter((cells) => !cells.some((index) => index === spawn || stairs.includes(index)))
        .map((cells) => cells[cells.length >> 1]);
    for (let added = 0; added < count && middles.length; added += 1) {
        const reach = (index: number) => Math.min(...stairs.map((stair) => distance(index, stair)));
        const pick = middles.reduce((best, index) => reach(index) > reach(best) ? index : best);
        middles.splice(middles.indexOf(pick), 1);
        tiles[pick] = { ...tiles[pick], kind };
        stairs.push(pick);
    }
}

/** DRAFT, not owner-approved: the percent of the other walled-up doorways a floor opens. */
export const CATACOMBS_EXTRA_ROUTE_PERCENT = 50;

/**
 * Owner ruling 2026-12-04: a floor has "3 to 4 ways to go". The Hollow Gate's
 * generator joins its rooms as a tree with one or two loops and walls up every
 * other doorway, so most arrival rooms had one way out. Here the walled-up
 * doorways between two rooms that face each other are opened again: every one
 * of a room a member arrives in (the way in, and each stair up), even across an
 * empty slot, and a seeded share of the rest. A passage never cuts across
 * another. A room's painting already shows a doorway on each side.
 */
function openCatacombsRoutes(board: HollowGateGeneratedFloor, seed: string, floor: number): void {
    const { width, tiles } = board;
    const roomOf = (index: number) => (tiles[index] && isFloorTile(tiles[index]) ? tiles[index].roomId ?? -1 : -2);
    const arrives = (room: number) => tiles.some((tile, index) => tile.roomId === room && (tile.kind === "exit" || index === board.playerY * width + board.playerX));
    let hash = floor;
    for (const char of seed) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    tiles.forEach((_, index) => {
        // A walled-up doorway is rock with the same room's floor on both sides of it. `side` is 1 or a row.
        for (const side of [1, width]) {
            const room = roomOf(index - side);
            if (roomOf(index) !== -2 || room < 0 || roomOf(index + side) !== room) continue;
            for (const step of [width + 1 - side, side - width - 1]) {
                // Walk out through solid rock, at most 12 tiles, to the facing doorway of the next room.
                const cells = [index];
                let next = index + step;
                // A run along a row stops at the row's end.
                const reach = (cell: number) => (side < 2 || Math.floor(cell / width) === Math.floor(index / width) ? roomOf(cell) : -1);
                while (cells.length < 13 && reach(next) === -2) { cells.push(next); next += step; }
                const other = reach(next);
                if (other < 0 || other === room || cells.length < 2) continue;
                const far = cells[cells.length - 1];
                const drawn = (Math.imul(hash ^ Math.min(index, far), 0x9e3779b1) >>> 8) % 100 < CATACOMBS_EXTRA_ROUTE_PERCENT;
                if (!arrives(room) && !arrives(other) && (cells.length > 5 || !drawn)) continue;
                for (const cell of cells) {
                    tiles[cell] = { ...tiles[cell], kind: "empty", terrain: cell === index || cell === far ? "door" : "corridor_floor", roomId: cell === index ? room : cell === far ? other : null };
                }
            }
        }
    });
}

/** The board a run's seed draws for a floor. Throws when the generator cannot draw it. */
export function catacombsBoard(seed: string, floor: number, depth = CATACOMBS_FLOOR_DEPTH): HollowGateGeneratedFloor {
    const board = generateSeededHollowGateBoard(floor, floor >= depth, HOLLOW_GATE_CRYPT_DIMS, seed, false, false, "auto");
    const count = (kind: string) => board.tiles.filter((tile) => tile.kind === kind).length;
    if (floor < depth) addCatacombsStairs(board, "descend", CATACOMBS_STAIRS_PER_FLOOR - count("descend"));
    if (floor > 1) addCatacombsStairs(board, "exit", CATACOMBS_STAIRS_PER_FLOOR - count("exit"));
    openCatacombsRoutes(board, seed, floor);
    return board;
}

export function catacombsFloorFromBoard(board: HollowGateGeneratedFloor, floor: number): CatacombsFloor {
    const downs: number[] = [];
    const ups: number[] = [];
    let walkable = "";
    board.tiles.forEach((tile, index) => {
        walkable += isFloorTile(tile) ? "1" : "0";
        if (tile.kind === "descend") downs.push(index);
        else if (tile.kind === "exit") ups.push(index);
    });
    if (!ups.length) throw new Error(`Catacombs floor ${floor} has no stair up.`);
    // Owner 2026-12-05: chests in a wall corner, side by side, "does not look good or natural".
    // So the generator's own chest and Keeper tiles are not used. Each stands out in the open
    // of a room: room floor on every side and two rows of it above (clear of the painted wall),
    // as far as it can be from the arrival tile, the stairs, the bosses and each other.
    const { width, tiles } = board;
    const marks = [board.playerY * width + board.playerX, ...downs, ...ups, ...catacombsBossTiles(board, CATACOMBS_BOSSES_PER_FLOOR)];
    const room = (index: number) => (tiles[index]?.terrain === "room_floor" && isFloorTile(tiles[index]) ? tiles[index].roomId ?? -1 : -1);
    const open = tiles.map((_, index) => index).filter((index) => room(index) >= 0
        && [index - 1, index + 1, index + width, index - width, index - 2 * width].every((near) => room(near) === room(index)));
    const distance = (a: number, b: number) => Math.abs(a % width - b % width) + Math.abs(Math.floor(a / width) - Math.floor(b / width));
    const place = (): number[] => {
        const reach = (index: number) => Math.min(...marks.map((mark) => distance(index, mark)));
        const pick = open.reduce((best, index) => (reach(index) > reach(best) ? index : best), open[0] ?? -1);
        // Never beside a stair, a boss or another prop.
        if (pick < 0 || reach(pick) < 2) return [];
        marks.push(pick);
        return [pick];
    };
    const chests = Array.from({ length: CATACOMBS_CHESTS_PER_FLOOR }, place).flat().sort((a, b) => a - b);
    const keepers = Array.from({ length: CATACOMBS_KEEPERS_PER_FLOOR }, place).flat();
    return { floor, width: board.width, height: board.height, spawn: { x: board.playerX, y: board.playerY }, walkable, downs, ups, chests, keepers };
}

/** Where a stair leads: the same-numbered stair of the other kind on the next floor, or its last one. */
export function catacombsStairArrival(from: CatacombsFloor, to: CatacombsFloor, here: number, direction: "down" | "up"): number | null {
    const taken = (direction === "down" ? from.downs : from.ups).indexOf(here);
    const landings = direction === "down" ? to.ups : to.downs;
    if (taken < 0 || !landings.length) return null;
    return landings[Math.min(taken, landings.length - 1)];
}

export function catacombsFloor(seed: string, floor: number, depth = CATACOMBS_FLOOR_DEPTH): CatacombsFloor {
    return catacombsFloorFromBoard(catacombsBoard(seed, floor, depth), floor);
}

/** Every floor of a run, keyed by floor number. */
export function catacombsFloors(seed: string, depth = CATACOMBS_FLOOR_DEPTH): Record<string, CatacombsFloor> {
    const floors: Record<string, CatacombsFloor> = {};
    for (let floor = 1; floor <= depth; floor += 1) floors[String(floor)] = catacombsFloor(seed, floor, depth);
    return floors;
}

const validMask = (mask: unknown, size: number): mask is string =>
    typeof mask === "string" && mask.length === size && /^[01]*$/.test(mask);

/** `mask` with one more tile marked as stood on. Returns `mask` itself when nothing changes. */
export function catacombsMarkVisited(mask: string | undefined, size: number, index: number): string {
    const current = validMask(mask, size) ? mask : "0".repeat(size);
    if (index < 0 || index >= size || current[index] === "1") return current;
    return `${current.slice(0, index)}1${current.slice(index + 1)}`;
}

/** The tiles any of these masks has marked. */
export function catacombsMergeVisited(masks: ReadonlyArray<string | undefined>, size: number): string {
    const valid = masks.filter((mask): mask is string => validMask(mask, size));
    if (!valid.length) return "0".repeat(size);
    let merged = "";
    for (let index = 0; index < size; index += 1) merged += valid.some((mask) => mask[index] === "1") ? "1" : "0";
    return merged;
}

export function catacombsUtcDay(now: number): string {
    return new Date(now).toISOString().slice(0, 10);
}
