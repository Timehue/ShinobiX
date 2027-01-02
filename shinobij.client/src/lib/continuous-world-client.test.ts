import assert from "node:assert/strict";
import { test } from "node:test";
import { worldAdoptRequest, worldMovementRequest, worldRunRequest } from "./continuous-world-client";

const worldPosition = { layoutVersion: "test", from: "a", to: "a", progress: 0 };
const cursor = { sector: 3, tile: 0, sequence: 0, worldPosition };

test("a map request has its own deadline, honors cancellation and keeps a real refusal cursor", async t => {
    const cancel = new AbortController();
    const signals: AbortSignal[] = [];
    t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
        signals.push(init.signal!);
        return Response.json({ ok: false, reason: "busy", ...cursor }, { status: 409 });
    });
    assert.equal((await worldAdoptRequest(cancel.signal)).sequence, 0);
    assert.deepEqual((await worldMovementRequest(undefined, undefined, cancel.signal)).worldPosition, worldPosition);
    assert.ok(signals.every(s => s && s !== cancel.signal && !s.aborted));
    assert.notEqual(signals[0], signals[1]);
    cancel.abort();
    assert.ok(signals.every(s => s.aborted));
    await assert.rejects(worldMovementRequest(worldPosition, 0, cancel.signal), { name: "AbortError" });
    assert.equal(signals.length, 2);
});

test("a failed HTTP response or an incomplete cursor cannot confirm a walk", async t => {
    let data: unknown = { ok: true, adopted: true, ...cursor };
    let status = 200;
    t.mock.method(globalThis, "fetch", async () => Response.json(data, { status }));
    assert.equal((await worldAdoptRequest()).tile, 0);
    status = 503;
    await assert.rejects(worldAdoptRequest());
    status = 200;
    for (const partial of [{ sequence: undefined }, { sequence: -1 }, { tile: -1 }, { tile: 144 }, { sector: "3" }, { sector: 999 }]) {
        data = { ok: true, ...cursor, ...partial };
        await assert.rejects(worldMovementRequest());
    }
});

test("the run button receives a valid server window including a real cooldown refusal", async t => {
    const run = { serverTime: 1_000, endsAt: 31_000, readyAt: 41_000 };
    const signal = new AbortController().signal;
    let data: unknown = { ok: false, run };
    let status = 409;
    t.mock.method(globalThis, "fetch", async () => Response.json(data, { status }));
    assert.deepEqual((await worldRunRequest("start-run", signal)).run, run);
    status = 200;
    for (const broken of [undefined, { ...run, readyAt: 4 }, { ...run, endsAt: "31000" }, { ...run, serverTime: null }]) {
        data = { ok: true, run: broken };
        await assert.rejects(worldRunRequest("start-run", signal));
    }
    data = { ok: true, run };
    assert.deepEqual(await worldRunRequest("start-run", signal), data);
});
