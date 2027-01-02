import assert from "node:assert/strict";
import { test } from "node:test";
import { setActivePlayer } from "../authFetch";
import { reportPveFightOutcome } from "./pve-outcome-api";

const stored = {
    ok: true, outcome: "loss", applied: true, replayed: false,
    character: { name: "Reed", hp: 0, hospitalized: true }, _saveVersion: 61,
};
const report = () => reportPveFightOutcome("solo-reed", "Reed");

test("physical outcome asks only about the fight and player and bounds the request", async t => {
    const bodies: unknown[] = [];
    const signals: unknown[] = [];
    let result: unknown = stored;
    t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
        signals.push(init?.signal);
        bodies.push(JSON.parse(String(init?.body)));
        return Response.json(result);
    });
    assert.deepEqual(await report(), stored);
    result = { ok: true, applied: false, outcome: "unknown", reason: "session-not-found" };
    assert.deepEqual(await report(), result);
    assert.deepEqual(bodies, Array(2).fill({ runId: "solo-reed", playerName: "Reed" }));
    assert.ok(signals.every(s => s instanceof AbortSignal));
});

test("only a confirmed outcome with the right versioned save can close a battle", async t => {
    let calls = 0;
    const responses = [
        { ok: true },
        { ...stored, _saveVersion: null },
        { ...stored, character: { name: "Another", hp: 0 } },
        { ...stored, replayed: true },
    ];
    t.mock.method(globalThis, "fetch", async () => Response.json(responses[calls++]));
    await assert.rejects(report(), /not be confirmed/);
    assert.equal(calls, 4);
});

test("a final refusal does not issue repeated requests to leave the fight", async t => {
    let calls = 0;
    t.mock.method(globalThis, "fetch", async () => {
        calls++;
        return Response.json({ error: "Use the dive exit" }, { status: 409 });
    });
    await assert.rejects(report(), /Use the dive exit/);
    assert.equal(calls, 1);
});

test("an interrupted or late result cannot follow the player into a new sign-in", async t => {
    let calls = 0;
    let lost = true;
    t.mock.method(globalThis, "fetch", async () => {
        calls++;
        setActivePlayer(null);
        if (lost) throw new TypeError("Reply lost");
        return Response.json(stored);
    });
    await assert.rejects(report());
    assert.equal(calls, 1);
    lost = false;
    await assert.rejects(report());
    assert.equal(calls, 2);
});

test("a retryable battle publication can still confirm the same run", async t => {
    let calls = 0;
    t.mock.method(globalThis, "fetch", async () => ++calls === 1
        ? Response.json({ retryable: true, error: "Result is pending" }, { status: 409 })
        : Response.json(stored));
    assert.deepEqual(await report(), stored);
    assert.equal(calls, 2);
});
