import assert from "node:assert/strict";
import { test } from "node:test";
import { COAST_TILE_COUNT } from "../../../shared/coast-world-rules";
import { SECTOR_TILE_COUNT } from "../../../shared/sector-links";
import { requestWorldTravel } from "./player-travel";
import { coastTravel } from "./quest-lines-api";
import { TRAVEL_MASK_MS, TRAVEL_MASK_MAX_MS } from "./travel-mask";

const valid = { ok: true, destinationSector: 7, arrivalAt: 121, travelMs: 3_000, arrivalTile: 0 };
const read = (data: unknown, status = 200) =>
    requestWorldTravel({ destinationSector: 7 }, async () => Response.json(data, { status }));

test("travel requires a server-confirmed trip for the requested destination", async () => {
    for (const change of [
        { ok: false }, { ok: undefined }, { destinationSector: 0 }, { destinationSector: "7" },
        { destinationSector: undefined }, { arrivalAt: 0 }, { arrivalAt: -1 }, { arrivalAt: "soon" },
        { travelMs: "0" }, { travelMs: -1 }, { travelMs: 0.5 }, { arrivalTile: -1 },
        { arrivalTile: "13" }, { arrivalTile: SECTOR_TILE_COUNT }, { arrivalTile: 0.5 },
        { error: "A trip is already in progress." }, { error: { invalid: true } },
    ]) {
        const reply = await read({ ...valid, ...change });
        assert.equal(reply.ok, false, JSON.stringify(change));
        if (!reply.ok) assert.equal(typeof reply.error, "string");
    }
    assert.equal((await read(valid, 503)).ok, false);
    assert.equal((await read(null)).ok, false);
    assert.deepEqual(await read({ error: "Not at this dock." }, 409), { ok: false, error: "Not at this dock." });
    const reply = await requestWorldTravel({ destinationSector: 0 }, async () => new Response("<html>"));
    assert.equal(reply.ok, false);
});

test("duration uses the local clock and an instant crossing preserves tile zero", async () => {
    assert.deepEqual(await read(valid), { ok: true, travelMs: 3000, arrivalTile: 0 });
    assert.deepEqual(await read({ ...valid, travelMs: 0 }), { ok: true, travelMs: 0, arrivalTile: 0 });
    assert.deepEqual(await read({ ...valid, travelMs: undefined, arrivalTile: undefined }),
        { ok: true, travelMs: TRAVEL_MASK_MS, arrivalTile: undefined });
    const home = { ...valid, destinationSector: 0, travelMs: 60_000, arrivalTile: SECTOR_TILE_COUNT - 1 };
    assert.deepEqual(await requestWorldTravel({ destinationSector: 0 }, async () => Response.json(home)),
        { ok: true, travelMs: TRAVEL_MASK_MAX_MS, arrivalTile: SECTOR_TILE_COUNT - 1 });
});

test("the same order checks coastal tiles, forwards the exit and handles dropped replies", async t => {
    const order = { destinationSector: 102, mode: "edge" as const, originSector: 101, originTile: 11, exitId: "east" };
    let tile = COAST_TILE_COUNT;
    const calls: unknown[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
        calls.push([url, init.method, JSON.parse(String(init.body))]);
        if (tile < 0) throw new Error("offline");
        return Response.json({ ...valid, destinationSector: 102, travelMs: 0, arrivalTile: tile });
    });
    assert.equal((await coastTravel(order)).ok, false);
    tile--;
    assert.deepEqual(await coastTravel(order), { ok: true, travelMs: 0, arrivalTile: tile });
    tile = -1;
    assert.equal((await coastTravel(order)).ok, false);
    assert.deepEqual(calls, Array(3).fill(["/api/player/travel", "POST", order]));
});
