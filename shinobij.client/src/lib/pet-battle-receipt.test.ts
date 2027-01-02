import assert from "node:assert/strict";
import test from "node:test";
import { PetSettlementRetryError, postPetBattleReceipt } from "./pet-battle-receipt";

test("a stalled receipt times out and retries the same sealed battle", async () => {
    const originalFetch = globalThis.fetch;
    const requests: string[] = [];
    const response = { ok: true, replayed: true, reason: "already-recorded", character: { name: "Ember", pets: [] }, _saveVersion: 8 };
    const body = { playerName: "Ember", battleToken: "same-seal", reportKey: "23:tactical", warfrontPlan: { formation: [0, 1, 2, 3] } };
    // AbortSignal's Node timer is unref'd; keep this test alive until it fires.
    const keepAlive = setInterval(() => {}, 1000);
    globalThis.fetch = (async (_url, init) => {
        requests.push(String(init?.body));
        if (requests.length > 1) return Response.json(response);
        return new Promise<Response>((_resolve, reject) => {
            init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason), { once: true });
        });
    }) as typeof fetch;
    try {
        await assert.rejects(postPetBattleReceipt(body, 10), { name: "TimeoutError" });
        assert.deepEqual(await postPetBattleReceipt(body), response);
        assert.deepEqual(requests, [JSON.stringify(body), JSON.stringify(body)]);
    } finally {
        clearInterval(keepAlive);
        globalThis.fetch = originalFetch;
    }
});

test("the server's settlement wait remains retryable without changing its duration", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => Response.json({ error: "Still playing", retryAfterMs: 7800 }, { status: 425 });
    try {
        await assert.rejects(postPetBattleReceipt({}), (error: unknown) => {
            assert.ok(error instanceof PetSettlementRetryError);
            assert.equal(error.retryAfterMs, 7800);
            return true;
        });
    } finally { globalThis.fetch = originalFetch; }
});

test("a paced 429 resend waits and resends instead of failing the settlement", async () => {
    // A 425 retry landing inside the 5s settlement burst window used to come
    // back 429 and was treated as a failed battle: a manual Retry behind a
    // locked Leave button.
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => Response.json({ error: "Rate limit exceeded.", retryAfterMs: 3200 }, { status: 429 });
    try {
        await assert.rejects(postPetBattleReceipt({}), (error: unknown) => {
            assert.ok(error instanceof PetSettlementRetryError);
            assert.equal(error.retryAfterMs, 3200);
            return true;
        });
        // A 429 with no stated wait is still an ordinary failure.
        globalThis.fetch = async () => Response.json({ error: "Rate limit exceeded." }, { status: 429 });
        await assert.rejects(postPetBattleReceipt({}), (error: unknown) => !(error instanceof PetSettlementRetryError));
    } finally { globalThis.fetch = originalFetch; }
});

test("failed or unreadable receipts never count as a recorded result", async () => {
    const originalFetch = globalThis.fetch;
    try {
        globalThis.fetch = async () => Response.json({ error: "Try again" }, { status: 503 });
        await assert.rejects(postPetBattleReceipt({}), /Try again/);
        globalThis.fetch = async () => new Response("broken json");
        await assert.rejects(postPetBattleReceipt({}), /unreadable/);
    } finally { globalThis.fetch = originalFetch; }
});

test("duel receipts keep the server's equipped items and reject unrelated or incomplete results", { concurrency: false }, async () => {
    const original = globalThis.fetch;
    const body = { playerName: "Fern", battleToken: "sprite", reportKey: "pet:sprite", outcome: "win" };
    const character = { name: "Fern", pets: [
        { id: "snow", name: "Snow", loadout: { consumable: "battle-tonic" }, chronicleArenaWins: 12 },
        { id: "leaf", name: "Leaf", loadout: { consumable: "fresh-tonic" }, happiness: 76 },
    ] };
    const receipt = { ok: true, outcome: "win", reward: 0, character, _saveVersion: 9 };
    try {
        for (const patch of [
            { ok: false }, { ok: undefined }, { error: "Not ready" }, { character: { ...character, name: "Another" } },
            { character: { name: "Fern" } }, { character: { ...character, pets: [null] } },
            { _saveVersion: -1 }, { _saveVersion: undefined }, { _saveVersion: 1.2 },
            { reward: -1 }, { outcome: "loss" }, { outcome: "draw" }, { outcome: undefined }, { replayed: "false" },
        ]) {
            globalThis.fetch = async () => Response.json({ ...receipt, ...patch });
            await assert.rejects(postPetBattleReceipt(body), Error, JSON.stringify(patch));
        }
        for (const accepted of [
            receipt,
            { ...receipt, outcome: undefined, replayed: true, reason: "already-recorded" },
            { ...receipt, outcome: undefined, reason: "invalid-or-spent-pet-battle-token" },
        ]) {
            globalThis.fetch = async () => Response.json(accepted);
            assert.deepEqual(await postPetBattleReceipt(body), JSON.parse(JSON.stringify(accepted)));
        }
        // The submitted Warfront plan is simulated by the server. Its verdict takes precedence.
        globalThis.fetch = async () => Response.json({ ...receipt, outcome: "loss" });
        assert.deepEqual(await postPetBattleReceipt({ ...body, warfrontPlan: {} }), { ...receipt, outcome: "loss" });
    } finally {
        globalThis.fetch = original;
    }
});
