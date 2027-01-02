import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { worldAdoptRequest, worldMovementRequest, worldRunRequest } from "./continuous-world-client";

// The socket module reads the bundler's environment. Here it is closed, so a step goes over HTTP.
registerHooks({
    resolve(specifier, context, next) {
        return /\/presence-socket$/.test(specifier)
            ? { url: "data:text/javascript,export const requestRealtime=()=>null", shortCircuit: true }
            : next(specifier, context);
    },
});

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

test("a step the server never judged keeps the walk and is sent again, while a judged one still corrects it", async t => {
    const unanswered = { ok: false, reason: "unanswered" };
    let answer: () => Response = () => Response.json({ error: "Too many requests." }, { status: 429 });
    t.mock.method(globalThis, "fetch", async () => answer());
    // No cursor: the controller drops nothing but this update, and re-sends it.
    assert.deepEqual(await worldMovementRequest(worldPosition, 0), unanswered);
    answer = () => new Response("<html>Bad gateway</html>", { status: 502 });
    assert.deepEqual(await worldMovementRequest(worldPosition, 0), unanswered);
    answer = () => { throw new TypeError("Failed to fetch"); };
    assert.deepEqual(await worldMovementRequest(worldPosition, 0), unanswered);
    answer = () => { throw new DOMException("The operation timed out.", "TimeoutError"); };
    assert.deepEqual(await worldMovementRequest(worldPosition, 0), unanswered);
    // Only a step is retried this way: the map's own reads and the run button still fail.
    await assert.rejects(worldMovementRequest());
    await assert.rejects(worldAdoptRequest());
    await assert.rejects(worldRunRequest("start-run", new AbortController().signal));
    // A refusal the server did decide still brings its cursor back.
    answer = () => Response.json({ ok: false, reason: "locked", ...cursor }, { status: 409 });
    assert.deepEqual(await worldMovementRequest(worldPosition, 0), { ok: false, reason: "locked", ...cursor });
    // A request it will never take, or an answer that cannot be trusted, still stops the walk.
    answer = () => Response.json({ error: "Player authentication required." }, { status: 401 });
    await assert.rejects(worldMovementRequest(worldPosition, 0));
    answer = () => Response.json({ ok: true, ...cursor, sequence: -1 });
    await assert.rejects(worldMovementRequest(worldPosition, 0));
    // Leaving the map mid-request is a cancellation, not a step to send again.
    const cancel = new AbortController();
    answer = () => { cancel.abort(); throw new DOMException("Aborted", "AbortError"); };
    await assert.rejects(worldMovementRequest(worldPosition, 0, cancel.signal), { name: "AbortError" });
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
