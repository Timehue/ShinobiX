import assert from "node:assert/strict";
import { test } from "node:test";
import { startHollowGateServerRun, chooseHollowGateAugment, requestHollowGateServerConsumable } from "./hollow-gate-server";
import { fetchHollowGateResume } from "./hollow-gate-recovery";
import { descendHollowGateStair } from "./hollow-gate-combat-api";
import { befriendHollowGatePetServer } from "./hollow-gate-locked-door-api";
import { sealHollowGateFloor, resolveHollowGateServerEvent } from "./hollow-gate-event-api";
import { sealHollowGateStep } from "./hollow-gate-step-api";
import type { HollowGateShrineRun } from "../types/character";

const playerName = "Glade", token = "reconnect", nodeId = "floor:1:tile:1";
const step = { playerName, token, floor: 1, fromX: 0, fromY: 0, toX: 1, toY: 0, requestId: "ui-step-428" };

test("a lost service answer cannot leave the shrine interaction permanently pending", async t => {
    const deadlines: number[] = [], signals: boolean[] = [], starts: string[] = [];
    t.mock.method(AbortSignal, "timeout", (ms: number) => {
        deadlines.push(ms);
        return AbortSignal.abort(new DOMException("offline", "TimeoutError"));
    });
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
        signals.push(init.signal?.aborted === true);
        if (url.endsWith("/start")) starts.push(JSON.parse(String(init.body)).requestId);
        throw new Error("lost network");
    });
    assert.equal(await startHollowGateServerRun(playerName, 5), null);
    assert.equal(starts.length, 2);
    assert.equal(starts[1], starts[0]);
    assert.equal(await chooseHollowGateAugment(playerName, token, "keen-edge"), null);
    assert.equal(await requestHollowGateServerConsumable(playerName, token, "skeleton-key"), null);
    assert.equal((await fetchHollowGateResume(playerName)).kind, "error");
    assert.ok((await befriendHollowGatePetServer(playerName, token)).error);
    assert.equal((await sealHollowGateFloor(playerName, token, { floor: 1, tiles: [] } as unknown as HollowGateShrineRun)).ok, false);
    assert.equal((await resolveHollowGateServerEvent({ playerName, token, nodeId, action: "chest" })).ok, false);
    assert.equal((await sealHollowGateStep(step)).ok, false);
    await assert.rejects(descendHollowGateStair({ playerName, token, fromFloor: 1 }));
    assert.equal(signals.length, 10);
    assert.equal(signals.every(Boolean), true);
    assert.ok(deadlines.length >= 10 && deadlines.every(n => n > 0 && n <= 30000));
});

test("a move needs a complete reply for its own destination before its tile may open", async t => {
    const accepted = { ok: true, position: { x: 1, y: 0 }, torch: 5, threat: 22, wardSteps: 3, stepVersion: 8 };
    let reply: unknown = accepted;
    t.mock.method(globalThis, "fetch", async () => Response.json(reply));
    assert.deepEqual(await sealHollowGateStep(step), accepted);
    for (reply of [{ ok: true }, { ...accepted, ok: "yes" }, { ...accepted, torch: 12 },
        { ...accepted, position: { x: 1, y: 0.5 } }, { ...accepted, wardSteps: -2 },
        { ...accepted, threat: null }, { ...accepted, wanderers: [null] },
        { ...accepted, ambush: { nodeId: "floor:2:ambush:123", kind: "battle" } }]) {
        assert.equal((await sealHollowGateStep(step)).ok, false);
    }
    reply = { ...accepted, alreadyReported: true, position: { x: 2, y: 0 } };
    const moved = await sealHollowGateStep(step);
    assert.equal(moved.ok, false);
    assert.deepEqual(moved.position, { x: 2, y: 0 });
});
