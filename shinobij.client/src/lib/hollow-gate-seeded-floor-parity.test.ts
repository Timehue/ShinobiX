import { test } from "node:test";
import assert from "node:assert/strict";
import { generateHollowGateShrineRun, HOLLOW_GATE_BOARD_GENERATIONS } from "./hollow-gate-dungeon";
import { generateSeededHollowGateBoard } from "../../../shared/hollow-gate-seeded-floor";
import { HOLLOW_GATE_SHRINE_W as SHARED_W, HOLLOW_GATE_SHRINE_H as SHARED_H } from "../../../shared/hollow-gate-board";
import { HOLLOW_GATE_SHRINE_W, HOLLOW_GATE_SHRINE_H } from "../constants/game";

// api/hollow-gate/floor-seal refuses a new floor unless it is the board the
// run's seed draws on the server. The browser must draw exactly that board,
// or every honest run would be refused at the door.

test("the client's shrine board size is the shared generator's", () => {
    assert.deepEqual([HOLLOW_GATE_SHRINE_W, HOLLOW_GATE_SHRINE_H], [SHARED_W, SHARED_H]);
});

const board = (tiles: Array<{ kind: string; terrain?: string }>) => tiles.map((tile) => `${tile.kind}/${tile.terrain}`);

test("the browser draws the same seeded floor the server checks", () => {
    const cases: Array<{ floor: number; variant?: Parameters<typeof generateHollowGateShrineRun>[1]; dims: { width: number; height: number } }> = [
        { floor: 1, dims: { width: 31, height: 21 } },
        { floor: 3, dims: { width: 31, height: 21 } },
        { floor: 5, dims: { width: 31, height: 21 } },
        { floor: 1, variant: { id: "rift-test", maxFloor: 1, width: 19, height: 15 }, dims: { width: 19, height: 15 } },
        { floor: 2, variant: { id: "event-test", maxFloor: 3, width: 25, height: 17 }, dims: { width: 25, height: 17 } },
    ];
    for (let seedIndex = 0; seedIndex < 12; seedIndex += 1) {
        const seed = `parity-seed-${seedIndex}`;
        for (const { floor, variant, dims } of cases) {
            const isFinal = floor >= (variant?.maxFloor ?? 5);
            for (const { secrets, layout } of HOLLOW_GATE_BOARD_GENERATIONS) {
                const client = generateHollowGateShrineRun(floor, variant, seed, false, secrets, layout, dims);
                const server = generateSeededHollowGateBoard(floor, isFinal, dims, seed, false, secrets, layout);
                const label = `${seed} floor ${floor} ${variant?.id ?? "standard"} ${layout}`;
                assert.deepEqual([client.width, client.height, client.playerX, client.playerY], [server.width, server.height, server.playerX, server.playerY], label);
                assert.deepEqual(board(client.tiles), board(server.tiles), label);
            }
        }
    }
});
