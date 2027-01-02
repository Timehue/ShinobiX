import assert from "node:assert/strict";
import { test } from "node:test";
import { openHollowGateEncounter, sameGateEncounter } from "./hollow-gate-encounter-start";
import type { Character } from "../types/character";
import type { HollowGateEventModal } from "./hollow-gate-tile";

const active = { floor: 1, nodeId: "floor:1:tile:1", kind: "elite", mode: "pet", runId: "sealed" } as const;
type Context = Parameters<typeof openHollowGateEncounter>[0];

function fixture() {
    const visit = new AbortController();
    const calls: string[] = [];
    let modal: HollowGateEventModal = null;
    const ctx: Context = {
        run: { width: 3, height: 1, tiles: [], runToken: "room", floor: 1, completed: false,
            playerX: 1, playerY: 0, torch: 10, threat: 0, keys: 0 },
        character: { name: "Rill", activePetId: "p", pets: [{ id: "p", name: "Sky", unlockedForPve: true }] } as Character,
        signal: visit.signal,
        isCurrent: () => true,
        slot: { current: null },
        setBusy: value => calls.push(value ? "wait" : "done"),
        setEvent: event => { modal = event; calls.push(event?.title ?? "close"); },
        expired: () => calls.push("expired"),
        open: fight => calls.push(fight.runId),
    };
    return { ctx, calls, visit, event: () => modal };
}

test("an old encounter cannot replace a new fight at the same coordinates", () => {
    assert.ok(sameGateEncounter(undefined, undefined));
    assert.ok(sameGateEncounter({ ...active }, active));
    assert.ok(sameGateEncounter({ ...active, mode: undefined }, { ...active, mode: "pve" }));
    for (const change of [{ mode: "pve" as const }, { kind: "boss" as const }, { runId: "changed" }, { nodeId: "floor:1:tile:2" }, { floor: 2 }]) {
        assert.equal(sameGateEncounter(active, { ...active, ...change }), false);
    }
    assert.equal(sameGateEncounter(active, undefined), false);
});

test("one choice opens once, including two clicks during portrait loading", async t => {
    const f = fixture();
    let release!: () => void;
    const ready = new Promise<void>(resolve => { release = resolve; });
    f.ctx.presentation = async () => { await ready; return import("./hollow-gate-presentation"); };
    const requests: unknown[] = [];
    t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
        requests.push(JSON.parse(String(init.body)));
        return Response.json({ ok: true, combatMode: "pet", runId: active.runId });
    });
    const start = () => openHollowGateEncounter(f.ctx, { isElite: true, nodeId: active.nodeId });
    const attempt = start();
    await start();
    assert.deepEqual(f.calls, ["wait"]);
    release();
    await attempt;
    const event = f.event()!;
    assert.deepEqual(event.choices.map(c => c.label), ["Fight as shinobi", "Send Sky"]);
    event.choices[1].onSelect();
    event.choices[0].onSelect();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests, [{ playerName: "Rill", token: "room", kind: "elite", nodeId: active.nodeId, floor: 1, mode: "pet" }]);
    assert.deepEqual(f.calls.slice(-4), ["close", "wait", "sealed", "done"]);
    assert.equal(f.ctx.slot.current, null);
});

test("a paused encounter cannot reopen after the player leaves, even if the server completes", async t => {
    const f = fixture();
    f.ctx.run.activeCombat = active;
    let release!: () => void;
    const ready = new Promise<void>(resolve => { release = resolve; });
    t.mock.method(globalThis, "fetch", async () => {
        await ready;
        return Response.json({ ok: true, combatMode: "pet", runId: active.runId });
    });
    const attempt = openHollowGateEncounter(f.ctx, { resume: active });
    f.visit.abort();
    const next = f.ctx.slot.current = new AbortController();
    release();
    await attempt;
    assert.deepEqual(f.calls, ["wait"]);
    assert.equal(f.ctx.slot.current, next);
});

test("an interruption can be retried and an expired dive still releases the player", async t => {
    const f = fixture();
    f.ctx.run.activeCombat = active;
    let tries = 0;
    t.mock.method(globalThis, "fetch", async () => {
        if (!tries++) throw new TypeError("offline");
        return Response.json({ error: "Hollow Gate run has expired." }, { status: 409 });
    });
    await openHollowGateEncounter(f.ctx, { resume: active });
    const retry = f.event()!.choices[0];
    assert.equal(retry.label, "Retry encounter");
    retry.onSelect();
    retry.onSelect();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(tries, 2);
    assert.deepEqual(f.calls, ["wait", "Encounter interrupted", "done", "close", "wait", "expired", "done"]);
});
