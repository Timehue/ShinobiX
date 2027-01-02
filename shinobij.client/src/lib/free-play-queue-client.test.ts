import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  advanceFreePlayQueueAuthority,
  FreePlayQueueError,
  freePlayQueueAuthorityIsCurrent,
  freePlayPollOutcome,
  requestFreePlayQueue,
} from "./free-play-queue-client";

describe("Free-Play queue client", () => {
  it("retires every captured queue request when the normalized account changes", () => {
    const empty = { accountKey: "", generation: 0 } as const;
    const alpha = advanceFreePlayQueueAuthority(empty, "  Alpha ");
    const sameAlpha = advanceFreePlayQueueAuthority(alpha, "ALPHA");
    const beta = advanceFreePlayQueueAuthority(sameAlpha, "Beta");

    assert.strictEqual(sameAlpha, alpha, "case and surrounding whitespace do not create a second lease");
    assert.equal(freePlayQueueAuthorityIsCurrent(beta, alpha), false);
    assert.equal(freePlayQueueAuthorityIsCurrent(beta, beta), true);
    assert.deepEqual(beta, { accountKey: "beta", generation: alpha.generation + 1 });
  });

  it("treats a pruned queue entry as expired instead of searching forever", () => {
    assert.deepEqual(freePlayPollOutcome({ inQueue: false, match: null }), { kind: "expired" });
    assert.deepEqual(freePlayPollOutcome({ inQueue: true, match: null }), { kind: "waiting" });
    assert.deepEqual(
      freePlayPollOutcome({ inQueue: false, match: { matchId: "match-1" } }),
      { kind: "matched", matchId: "match-1" },
      "a durable match handoff wins over the queue-membership flag",
    );
  });

  it("surfaces server and network failures as recoverable queue errors", async () => {
    const rejectedFetch = async () => new Response(JSON.stringify({ error: "chronicle-locked" }), {
      status: 409,
      headers: { "Content-Type": "application/json" },
    });
    await assert.rejects(
      requestFreePlayQueue("alpha", "join", {}, rejectedFetch as typeof fetch),
      (error: unknown) => error instanceof FreePlayQueueError && error.status === 409 && error.message === "chronicle-locked",
    );

    const offlineFetch = async () => { throw new TypeError("offline"); };
    await assert.rejects(
      requestFreePlayQueue("alpha", "poll", {}, offlineFetch as typeof fetch),
      (error: unknown) => error instanceof FreePlayQueueError && error.status === null && /connection/i.test(error.message),
    );
  });

  it("sends navigation cleanup as a keepalive leave request", async () => {
    let captured: RequestInit | undefined;
    const fakeFetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      captured = init;
      return new Response(JSON.stringify({ inQueue: false, match: null }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };
    await requestFreePlayQueue("alpha", "leave", { keepalive: true }, fakeFetch as typeof fetch);
    assert.equal(captured?.keepalive, true);
    assert.deepEqual(JSON.parse(String(captured?.body)), { name: "alpha", action: "leave" });
  });
});

it("a queue reply must confirm the current search, an exit or a complete match link", async () => {
  const reply = (value: unknown) => async () => Response.json(value);
  for (const raw of [null, {}, { inQueue: "true" }, { match: {} }, { inQueue: false, match: { matchId: " " } },
    { inQueue: false, match: { matchId: "bad-link" } }, { inQueue: true, error: "Refused" }]) {
    await assert.rejects(requestFreePlayQueue("Rill", "poll", {}, reply(raw)), FreePlayQueueError);
  }
  await assert.rejects(requestFreePlayQueue("Rill", "leave", {}, reply({ inQueue: true })), FreePlayQueueError);
  await assert.rejects(requestFreePlayQueue("Rill", "join", {}, reply({ inQueue: false })), FreePlayQueueError);
  const paired = { inQueue: false, match: { matchId: "6fd0a7b3-5663-4b5c-99d3-0646e851a170" } };
  assert.deepEqual(await requestFreePlayQueue("Rill", "join", {}, reply(paired)), paired);
});

it("queue cleanup is scoped to a random search and each attempt has its own deadline", async () => {
  const signals: AbortSignal[] = [];
  const controller = new AbortController();
  for (const action of ["join", "poll", "leave"] as const) {
    await requestFreePlayQueue("Rill", action, { searchOnly: true, signal: controller.signal }, async (_, init) => {
      assert.deepEqual(JSON.parse(String(init?.body)), { name: "Rill", action, ...(action === "leave" ? { searchOnly: true } : {}) });
      if (init?.signal) signals.push(init.signal);
      return Response.json({ inQueue: action !== "leave" });
    });
  }
  assert.equal(new Set(signals).size, 3);
  controller.abort();
  assert.ok(signals.every(signal => signal.aborted));
});
