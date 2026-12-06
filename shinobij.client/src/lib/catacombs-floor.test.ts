import { existsSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { CATACOMBS_ART_THEME, catacombsFloorRun, catacombsKnown, catacombsSight } from "./catacombs-floor";
import { cryptPassageArt, cryptRoomArt, hollowGatePassageArt, hollowGateRoomArt, HOLLOW_GATE_ART_THEME } from "./hollow-gate-presentation";
import { CATACOMBS_FLOOR_DEPTH, catacombsFloor, catacombsMarkVisited } from "../../../shared/catacombs";

const SEED = "catacombs-client-test";

test("the browser draws the floor the server checks steps against", () => {
    for (let floor = 1; floor <= CATACOMBS_FLOOR_DEPTH; floor += 1) {
        const run = catacombsFloorRun(SEED, floor, CATACOMBS_FLOOR_DEPTH);
        const server = catacombsFloor(SEED, floor);
        assert.equal(run.floor, floor);
        assert.deepEqual([run.width, run.height, run.playerX, run.playerY], [server.width, server.height, server.spawn.x, server.spawn.y]);
        run.tiles.forEach((tile, index) => {
            assert.equal(tile.kind !== "wall" && tile.terrain !== "wall", server.walkable[index] === "1", `floor ${floor} tile ${index}`);
        });
        const stairs = (kind: string) => run.tiles.flatMap((tile, index) => tile.kind === kind ? [index] : []);
        assert.deepEqual(stairs("exit"), server.ups);
        assert.deepEqual(stairs("descend"), server.downs);
    }
});

test("a Catacombs floor keeps only walls and stairs from the Hollow Gate board, plus its own chests and Keeper", () => {
    const run = catacombsFloorRun(SEED, 2, CATACOMBS_FLOOR_DEPTH);
    const kinds = new Set(run.tiles.map((tile) => tile.kind));
    for (const kind of kinds) assert.ok(["wall", "empty", "descend", "exit", "chest", "npc"].includes(kind), `unexpected ${kind} tile`);
    // The chests and the Keeper are the Catacombs' own picks (2 chests, at most 1 Keeper), not the Hollow Gate's.
    assert.equal(run.tiles.filter((tile) => tile.kind === "chest").length, 2);
    assert.ok(run.tiles.filter((tile) => tile.kind === "npc").length <= 1);
    assert.ok(run.tiles.every((tile) => tile.resolved));
});

test("the fog opens a whole room once a member stands in it, and nothing before", () => {
    const run = catacombsFloorRun(SEED, 1, CATACOMBS_FLOOR_DEPTH);
    assert.equal(catacombsKnown(run, undefined).size, 0);
    const start = run.playerY * run.width + run.playerX;
    const room = run.tiles[start].roomId;
    assert.notEqual(room, undefined);
    const known = catacombsKnown(run, catacombsMarkVisited(undefined, run.tiles.length, start));
    run.tiles.forEach((tile, index) => { if (tile.roomId === room) assert.ok(known.has(index)); });
    const elsewhere = run.tiles.findIndex((tile) => tile.roomId != null && tile.roomId !== room && tile.kind !== "wall");
    assert.ok(elsewhere >= 0);
    // A room across the floor stays dark unless it touches this one.
    const far = run.tiles.map((tile, index) => ({ tile, index }))
        .filter(({ tile }) => tile.roomId != null && tile.roomId !== room).filter(({ index }) => !known.has(index));
    assert.ok(far.length > 0, "some other room is still fogged");
    assert.ok(catacombsSight(run, run.playerX, run.playerY).has(start));
});

test("the room map is a theme: the Hollow Gate keeps its art and the Catacombs has its own, all on disk", () => {
    const run = catacombsFloorRun(SEED, 3, CATACOMBS_FLOOR_DEPTH);
    assert.deepEqual(cryptRoomArt(HOLLOW_GATE_ART_THEME, 3, false, run.roomPrefabs), hollowGateRoomArt(3, false, run.roomPrefabs, false));
    assert.equal(cryptPassageArt(HOLLOW_GATE_ART_THEME, 3), hollowGatePassageArt(3, false));
    assert.equal(cryptRoomArt(CATACOMBS_ART_THEME, 3, false, undefined), undefined);
    const palettes = ["gallery", "gallery", "charnel", "charnel", "deep"];
    for (let floor = 1; floor <= CATACOMBS_FLOOR_DEPTH; floor += 1) {
        const rooms = Object.values(cryptRoomArt(CATACOMBS_ART_THEME, floor, floor === CATACOMBS_FLOOR_DEPTH, catacombsFloorRun(SEED, floor, CATACOMBS_FLOOR_DEPTH).roomPrefabs)!);
        assert.ok(rooms.length > 0);
        for (const art of [...rooms, ...rooms.map((room) => room.replace(/-v1\.webp$/, "-v1-sealed.webp")), cryptPassageArt(CATACOMBS_ART_THEME, floor)]) {
            assert.ok(art.startsWith(`/underground/catacombs-${palettes[floor - 1]}-`), `floor ${floor}: ${art}`);
            assert.ok(existsSync(`shinobij.client/public${art}`), `${art} is on disk`);
        }
    }
});
