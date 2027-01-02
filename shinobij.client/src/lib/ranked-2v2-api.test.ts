import assert from "node:assert/strict";
import test from "node:test";
import { ranked2v2, settleRanked2v2 } from "./ranked-2v2-api";

const matchId = "tpvp-11111111111111111111111111111111";

test("a bad status response cannot replace a confirmed ranked queue with an empty lobby", async t => {
    const fetch = t.mock.method(globalThis, "fetch");
    for (const value of [null, {}, { queue: { state: "other" } }, { queue: { state: "idle" }, duo: {} },
        { queue: { state: "matched", matchId }, match: { status: "ready", matchId } }]) {
        fetch.mock.mockImplementationOnce(async () => Response.json(value));
        await assert.rejects(ranked2v2("status", "Rin"), /confirm/i);
    }
    fetch.mock.mockImplementationOnce(async () => new Response("<html>Trying again</html>"));
    await assert.rejects(ranked2v2("queue", "Rin"), /confirm/i);
    const idle = { queue: { state: "idle" }, duo: null, match: null };
    fetch.mock.mockImplementationOnce(async () => Response.json(idle));
    assert.deepEqual(await ranked2v2("status", "Rin"), idle);
});

test("a ranked result needs a receipt for the current match before the board can close", async t => {
    const fetch = t.mock.method(globalThis, "fetch");
    const settle = settleRanked2v2("Rin");
    const receipt = { settled: true, rating: [], mine: null, duo: null, match: { matchId, status: "cancelled" } };
    for (const value of [{}, { ...receipt, settled: false }, { ...receipt, match: { matchId: "other" } }]) {
        fetch.mock.mockImplementationOnce(async () => Response.json(value));
        await assert.rejects(settle(matchId, "Rin"), /confirm/i);
    }
    fetch.mock.mockImplementationOnce(async () => Response.json(receipt));
    assert.deepEqual(await settle(matchId, "Rin"), receipt);
    assert.ok(fetch.mock.calls.every(call => JSON.parse(String(call.arguments[1]?.body)).matchId === matchId));
});
