/**
 * Where a Catacombs floor's bosses stand (step C-2).
 *
 * The server reads it when a run starts and seals each tile on the run row.
 * The mob roads (shared/catacombs-mobs.ts) read the same rule, on the server
 * and in the browser, to keep clear of every boss room.
 */
import type { HollowGateGeneratedFloor } from "./hollow-gate-board.js";

/** Owner ruling 2026-12-04: two bosses a floor. */
export const CATACOMBS_BOSSES_PER_FLOOR = 2;

/**
 * Where a floor's bosses stand: the middle tiles of rooms that hold neither a
 * stair nor the place the party arrives. The first is the room farthest from
 * those; each one after it is the room farthest from them AND from the bosses
 * already placed, so a party that splits up walks different ways. A floor with
 * too few such rooms puts the rest on the open room tile farthest from all of
 * those, so every floor holds `count` bosses.
 */
export function catacombsBossTiles(board: HollowGateGeneratedFloor, count: number): number[] {
    const { width, tiles } = board;
    const spawn = board.playerY * width + board.playerX;
    const rooms = new Map<number, number[]>();
    const marks = [spawn];
    tiles.forEach((tile, index) => {
        if (tile.kind === "descend" || tile.kind === "exit") marks.push(index);
        const room = tile.roomId;
        if (room != null && room >= 0 && tile.kind !== "wall" && tile.terrain !== "wall") rooms.set(room, [...(rooms.get(room) ?? []), index]);
    });
    const distance = (a: number, b: number) => Math.abs(a % width - b % width) + Math.abs(Math.floor(a / width) - Math.floor(b / width));
    const reach = (index: number) => Math.min(...marks.map((mark) => distance(index, mark)));
    // A room's tiles are listed row by row, so the middle of the list is the middle of the room.
    const open = [...rooms.values()].filter((cells) => !cells.some((index) => marks.includes(index))).map((cells) => cells[cells.length >> 1]!);
    const placed: number[] = [];
    while (placed.length < count && open.length) {
        let best = 0;
        for (let index = 1; index < open.length; index += 1) if (reach(open[index]!) > reach(open[best]!)) best = index;
        const tile = open.splice(best, 1)[0]!;
        placed.push(tile);
        marks.push(tile);
    }
    // Too few rooms without a stair: the farthest open room tile from every stair and boss.
    const roomTiles = [...rooms.values()].flat();
    while (placed.length < count) {
        let best = -1;
        for (const index of roomTiles) if (reach(index) > (best < 0 ? 1 : reach(best))) best = index;
        if (best < 0) break;
        placed.push(best);
        marks.push(best);
    }
    return placed;
}

/** The floor's first boss room: the one farthest from the stairs and the way in. Null when there is none. */
export function catacombsBossTile(board: HollowGateGeneratedFloor): number | null {
    return catacombsBossTiles(board, 1)[0] ?? null;
}
