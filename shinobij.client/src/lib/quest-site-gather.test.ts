import assert from "node:assert/strict";
import { test } from "node:test";
import type { Character } from "../types/character";
import { finishQuestGather, questSiteGather, resumableQuestGather } from "./quest-lines-api";

const site = "saltstair-harvest-102";
const requestId = "coast-old-saved-attempt";
const attempt = (id: string) => ({ id, nodeId: site, mode: "relaxed", activity: "harvesting" });
const player = (id?: string) => ({
    name: "Willow", resourceGathering: { active: id ? attempt(id) : undefined },
} as unknown as Character);
const receipt = (id: string) => ({ id, outcome: "success", itemId: "quest-wrack-cord", count: 2 });
const resolved = (id: string) => ({ ok: true, receipt: receipt(id), character: player(), _saveVersion: 7 });
const wait = async () => {};

test("after reload a quest site's last paid attempt can be finished without spending a fourth", async t => {
    const requests: unknown[] = [];
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        requests.push(JSON.parse(String(init.body)));
        return Response.json(resolved(requestId));
    });
    assert.equal(resumableQuestGather(player(requestId), site), requestId);
    assert.equal(resumableQuestGather(player(requestId), "saltstair-mine-103"), undefined);
    const committed: unknown[] = [];
    const reply = await finishQuestGather(player(requestId), site, (_, version) => !!committed.push(version), wait);
    assert.deepEqual(requests, [{ action: "resolve", requestId }]);
    assert.deepEqual(committed, [7]);
    assert.equal(reply.receipt?.count, 2);
});

test("lost start and settlement replies use one attempt through both retries", async t => {
    const requests: { requestId: string; action: string }[] = [];
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        requests.push(body);
        if (requests.length === 1 || requests.length === 3) throw new Error("lost reply");
        if (body.action === "start") return Response.json({
            ok: true, character: player(body.requestId), attempt: attempt(body.requestId), _saveVersion: 6,
        });
        return Response.json(resolved(body.requestId));
    });
    const committed: unknown[] = [];
    const reply = await finishQuestGather(player(), site, (_, version) => !!committed.push(version), wait);
    assert.deepEqual(requests.map(r => r.action), ["start", "start", "resolve", "resolve"]);
    assert.equal(new Set(requests.map(r => r.requestId)).size, 1);
    assert.match(requests[0].requestId, /^[a-zA-Z0-9_-]{16,80}$/);
    assert.deepEqual(committed, [6, 7]);
    assert.equal(reply.receipt?.count, 2);
});

test("a replayed start with a receipt is complete and a refusal is never a success", async t => {
    const calls: string[] = [];
    let refused = false;
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        calls.push(body.requestId);
        return refused ? Response.json({ error: "The site must rest." }, { status: 409 })
            : Response.json({ ...resolved(body.requestId), replayed: true });
    });
    const paid = await finishQuestGather(player(), site, () => true, wait);
    assert.equal(paid.receipt?.count, 2);
    refused = true;
    const next = await finishQuestGather(player(), site, () => true, wait);
    assert.equal(next.ok, false);
    assert.equal(next.error, "The site must rest.");
    assert.equal(calls.length, 2);
    assert.notEqual(calls[0], calls[1]);
});

test("a bad reply cannot advance another player, site, attempt or reward", async t => {
    let packet: unknown;
    t.mock.method(globalThis, "fetch", async () => Response.json(packet));
    for (const override of [{ ok: false }, { _saveVersion: 0 }, { character: { name: "Pine" } },
        { receipt: { ...receipt(requestId), outcome: "unknown" } }, { receipt: receipt("other") },
        { receipt: { ...receipt(requestId), count: -1 } }, { receipt: undefined }]) {
        packet = { ...resolved(requestId), ...override };
        const reply = await questSiteGather({ action: "resolve", requestId }, "Willow");
        assert.equal(reply.ok, false);
        assert.equal(reply.character, undefined);
    }
    packet = { ok: true, character: player(requestId), _saveVersion: 9 };
    assert.equal((await questSiteGather({ action: "start", requestId, nodeId: "elsewhere", mode: "relaxed" }, "Willow")).ok, false);
});

test("gathering cannot dispatch or adopt an old command after a player switch", async t => {
    let current = false;
    let mode: "retry" | "refuse" | "pay" = "retry";
    const calls: string[] = [], saves: unknown[] = [];
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        calls.push(JSON.parse(String(init.body)).action);
        if (mode === "pay") {
            current = false;
            return Response.json(resolved(requestId));
        }
        return Response.json({ error: "No response." }, { status: mode === "refuse" ? 409 : 503 });
    });
    const run = (leaveAfter: number) => finishQuestGather(player(requestId), site, (_, v) => !!saves.push(v),
        async ms => { if (ms === leaveAfter) current = false; }, () => current);
    assert.equal((await run(0)).ok, false);
    current = true;
    assert.equal((await run(3_200)).retry, true);
    assert.deepEqual(calls, []);
    current = true;
    assert.equal((await run(900)).retry, true);
    assert.deepEqual(calls, ["resolve"]);
    mode = "refuse";
    current = true;
    assert.equal((await run(0)).retry, false);
    assert.deepEqual(calls, ["resolve", "resolve"]);
    mode = "pay";
    assert.equal((await run(0)).ok, false);
    assert.deepEqual(calls, ["resolve", "resolve", "resolve"]);
    assert.deepEqual(saves, []);
});
