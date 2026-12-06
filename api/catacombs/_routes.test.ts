/**
 * Owner ruling 2026-12-04: a Catacombs floor has several ways to go. The
 * walled-up doorways between neighbouring rooms are opened again: all of them
 * for a room a member arrives in, a seeded share of the rest.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { catacombsBoard, CATACOMBS_FLOOR_DEPTH } from '../../shared/catacombs.js';
import { generateSeededHollowGateBoard } from '../../shared/hollow-gate-seeded-floor.js';
import { HOLLOW_GATE_CRYPT_DIMS } from '../../shared/hollow-gate-crypt-layout.js';
import type { HollowGateGeneratedFloor } from '../../shared/hollow-gate-board.js';

const SEEDS = Array.from({ length: 40 }, (_, index) => `routes-${index}`);
const open = (board: HollowGateGeneratedFloor, index: number) => !!board.tiles[index] && board.tiles[index].kind !== 'wall' && board.tiles[index].terrain !== 'wall';
const around = (board: HollowGateGeneratedFloor, index: number) => {
    const x = index % board.width;
    return [index - board.width, index + board.width, x > 0 ? index - 1 : -1, x < board.width - 1 ? index + 1 : -1].filter((next) => next >= 0 && next < board.tiles.length);
};

/** The rooms a member can walk to from `room` without crossing a third room. */
function waysOut(board: HollowGateGeneratedFloor, room: number): Set<number> {
    const start = board.tiles.map((tile, index) => (tile.roomId === room && open(board, index) ? index : -1)).filter((index) => index >= 0);
    const seen = new Set(start), queue = [...start], out = new Set<number>();
    while (queue.length) {
        for (const next of around(board, queue.shift()!)) {
            if (!open(board, next) || seen.has(next)) continue;
            const other = board.tiles[next].roomId;
            if (other != null && other >= 0 && other !== room) { out.add(other); continue; }
            seen.add(next); queue.push(next);
        }
    }
    return out;
}

/**
 * The rooms `room` faces on the plain Hollow Gate board: from each doorway, a straight run of at most 12
 * tiles ends in them. The run is all passage (already joined) or all rock (walled up). Each neighbour
 * comes with the tiles of that run.
 */
function neighbours(board: HollowGateGeneratedFloor, room: number): Map<number, number[]> {
    const boxes = new Map<number, [number, number, number, number]>();
    board.tiles.forEach((tile, index) => {
        if (tile.roomId == null || tile.roomId < 0) return;
        const x = index % board.width, y = Math.floor(index / board.width), b = boxes.get(tile.roomId);
        boxes.set(tile.roomId, b ? [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)] : [x, y, x, y]);
    });
    const roomAt = (x: number, y: number) => [...boxes].find(([, b]) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])?.[0];
    const [x0, y0, x1, y1] = boxes.get(room)!;
    const out = new Map<number, number[]>();
    const walk = (x: number, y: number, dx: number, dy: number) => {
        // Only a doorway leads out: the one cell of a side that is a door or walled up, not plain room floor.
        if (board.tiles[y * board.width + x].terrain === 'room_floor') return;
        const joined = open(board, y * board.width + x);
        const run: number[] = [];
        for (let step = 1; step <= 12; step += 1) {
            const nx = x + dx * step, ny = y + dy * step;
            if (nx < 0 || ny < 0 || nx >= board.width || ny >= board.height) return;
            if (open(board, ny * board.width + nx) !== joined) return;
            const other = roomAt(nx, ny);
            if (other !== undefined) { if (other !== room) out.set(other, run); return; }
            run.push(ny * board.width + nx);
        }
    };
    for (let y = y0 + 1; y < y1; y += 1) { walk(x1, y, 1, 0); walk(x0, y, -1, 0); }
    for (let x = x0 + 1; x < x1; x += 1) { walk(x, y1, 0, 1); walk(x, y0, 0, -1); }
    return out;
}

describe('Catacombs floor routes', () => {
    it('draws the same floor for the same seed', () => {
        assert.deepEqual(catacombsBoard('routes-same', 3), catacombsBoard('routes-same', 3));
    });

    it('opens every doorway of a room a member arrives in, unless its passage would cut across another', () => {
        for (const seed of SEEDS) for (let floor = 1; floor <= CATACOMBS_FLOOR_DEPTH; floor += 1) {
            const board = catacombsBoard(seed, floor);
            const plain = generateSeededHollowGateBoard(floor, floor >= CATACOMBS_FLOOR_DEPTH, HOLLOW_GATE_CRYPT_DIMS, seed, false, false, 'auto');
            const arrivals = new Set<number>([board.tiles[board.playerY * board.width + board.playerX].roomId!]);
            board.tiles.forEach((tile) => { if (tile.kind === 'exit' && tile.roomId != null) arrivals.add(tile.roomId); });
            for (const room of arrivals) {
                const ways = waysOut(board, room), faces = neighbours(plain, room);
                for (const other of ways) assert.ok(faces.has(other), `${seed} floor ${floor}: room ${room} reaches ${other}, which it does not face`);
                for (const [other, run] of faces) {
                    assert.ok(ways.has(other) || run.some((index) => open(board, index)), `${seed} floor ${floor}: room ${room} is still walled off from ${other}`);
                }
            }
        }
    });

    it('gives far more ways out of the first room than the Hollow Gate layout it starts from', () => {
        let before = 0, after = 0, single = 0;
        for (const seed of SEEDS) for (let floor = 1; floor <= CATACOMBS_FLOOR_DEPTH; floor += 1) {
            const plain = generateSeededHollowGateBoard(floor, floor >= CATACOMBS_FLOOR_DEPTH, HOLLOW_GATE_CRYPT_DIMS, seed, false, false, 'auto');
            const board = catacombsBoard(seed, floor);
            const room = board.tiles[board.playerY * board.width + board.playerX].roomId!;
            before += waysOut(plain, room).size;
            const ways = waysOut(board, room).size;
            after += ways;
            if (ways < 2) single += 1;
        }
        assert.ok(after >= before * 1.4, `${before} ways before, ${after} after`);
        assert.ok(single <= SEEDS.length * CATACOMBS_FLOOR_DEPTH * 0.06, `${single} first rooms still have one way out`);
    });

    it('only opens rock: every tile that was floor is still floor, and no stair or room moved', () => {
        for (const seed of SEEDS.slice(0, 10)) for (let floor = 1; floor <= CATACOMBS_FLOOR_DEPTH; floor += 1) {
            const plain = generateSeededHollowGateBoard(floor, floor >= CATACOMBS_FLOOR_DEPTH, HOLLOW_GATE_CRYPT_DIMS, seed, false, false, 'auto');
            const board = catacombsBoard(seed, floor);
            plain.tiles.forEach((tile, index) => {
                if (!open(plain, index)) return;
                assert.ok(open(board, index), `${seed} floor ${floor} tile ${index}`);
                assert.equal(board.tiles[index].roomId, tile.roomId);
            });
            // Every open tile can be walked to from the arrival point.
            const start = board.playerY * board.width + board.playerX;
            const seen = new Set([start]), queue = [start];
            while (queue.length) for (const next of around(board, queue.shift()!)) if (open(board, next) && !seen.has(next)) { seen.add(next); queue.push(next); }
            board.tiles.forEach((_, index) => { if (open(board, index)) assert.ok(seen.has(index), `${seed} floor ${floor} tile ${index} is cut off`); });
        }
    });
});
