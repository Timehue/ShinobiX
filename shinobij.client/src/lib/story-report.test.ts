import assert from "node:assert/strict";
import { test } from "node:test";
import { reportStoryInterlude } from "./story-trigger";
import { reportStoryRoadEvent } from "./story-road-events";
import type { Character } from "../types/character";

const name = "Maple";
const trait = "asked-the-price";
const character = { name } as Character;
const road = (signal?: AbortSignal) => reportStoryRoadEvent(name, "road-1", trait, signal);
const interlude = (signal?: AbortSignal) => reportStoryInterlude(character, "scene-1", trait, signal);

test("road and interlude receipts must confirm the chosen trait or identify a specific conflict", async t => {
    let answer: unknown = null, status = 200;
    const calls: unknown[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
        calls.push([url, init.method, JSON.parse(String(init.body)), !!init.signal]);
        return Response.json(answer, { status });
    });
    answer = { ok: true, trait, replayed: true };
    for (const send of [road, interlude]) assert.deepEqual(await send(), { ok: true, trait });
    assert.deepEqual(calls, [
        ["/api/story/road-event", "POST", { action: "complete", playerName: name, eventId: "road-1", trait }, true],
        ["/api/story/interlude", "POST", { action: "complete", playerName: name, interludeId: "scene-1", trait }, true],
    ]);
    for (const send of [road, interlude]) {
        for (answer of [null, { ok: true }, { ok: true, trait: "other" }, { ok: false, reason: "ok", recordedTrait: trait },
            { ok: false, reason: "conflict" }, { ok: false, reason: "conflict", recordedTrait: trait }]) {
            const reply = await send();
            assert.equal(reply.ok, false);
            assert.notEqual(reply.reason, "conflict");
        }
        answer = { ok: false, reason: "conflict", recordedTrait: "other:choice" };
        assert.deepEqual(await send(), answer);
        status = 503;
        assert.notEqual((await send()).reason, "conflict");
        status = 200;
    }
});

test("a retired player cannot send a delayed interlude retry or a new road choice", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const owner = new AbortController();
    let sends = 0;
    t.mock.method(globalThis, "fetch", async () => {
        sends++;
        return Response.json({ ok: false, reason: "level" });
    });
    const pending = interlude(owner.signal);
    await new Promise(resolve => setImmediate(resolve));
    owner.abort();
    t.mock.timers.tick(6000);
    assert.equal((await pending).ok, false);
    assert.equal((await road(owner.signal)).ok, false);
    assert.equal(sends, 1);
});

test("a late save can unlock the normal interlude retry", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let sends = 0;
    t.mock.method(globalThis, "fetch", async () => Response.json(++sends === 1
        ? { ok: false, reason: "progress" } : { ok: true, trait }));
    const pending = interlude();
    await new Promise(resolve => setImmediate(resolve));
    t.mock.timers.tick(5999);
    assert.equal(sends, 1);
    t.mock.timers.tick(1);
    assert.deepEqual(await pending, { ok: true, trait });
    assert.equal(sends, 2);
});
