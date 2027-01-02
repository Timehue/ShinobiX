import assert from "node:assert/strict";
import test from "node:test";
import { CardSparChallengeError, requestCardSparChallenge } from "./card-spar-challenge-client.js";

const id = "4108bf79-ecb2-4b36-a41a-6b3b10822a73";
const matchId = "ba775820-b3a0-4d36-ba63-db5c2740cbf9";
const answer = (value: unknown, status = 200) => async () => Response.json(value, { status });

test("spar invitations, inbox and decisions require matching complete answers", async () => {
  const user = "Sky";
  const pending = { challenge: { id, toName: "Light", status: "pending" } };
  const sent = await requestCardSparChallenge(user, "request", { targetName: "Light" }, {}, answer(pending));
  assert.deepEqual(sent, pending);
  const invite = { id, fromName: "Light", createdAt: 7, expiresAt: 60007 };
  const inbox = { challenges: [invite], matchId };
  assert.deepEqual(await requestCardSparChallenge(user, "inbox", {}, {}, answer(inbox)), inbox);
  for (const reply of [null, {}, { challenges: [null] }, { challenges: [{ ...invite, id: "" }] },
    { challenges: [{ ...invite, expiresAt: 7 }] }, { challenges: [{ ...invite, id: "-".repeat(36) }] }, { challenges: [], matchId: "invalid" }]) {
    await assert.rejects(requestCardSparChallenge(user, "inbox", {}, {}, answer(reply)), CardSparChallengeError);
  }
  for (const reply of [null, {}, { challenge: { id } }, { error: "Unable to send." }]) {
    await assert.rejects(requestCardSparChallenge(user, "request", { targetName: "Light" }, {}, answer(reply)), CardSparChallengeError);
  }
  const accepted = { status: "accepted", matchId };
  const decision = { challengeId: id, decision: "accept" } as const;
  for (const reply of [null, {}, { status: "pending" }, { status: "declined" }, { status: "accepted" }]) {
    await assert.rejects(requestCardSparChallenge(user, "respond", decision, {}, answer(reply)), CardSparChallengeError);
  }
  await assert.rejects(requestCardSparChallenge(user, "status", { challengeId: id }, {}, answer({ status: "accepted" })), CardSparChallengeError);
  await assert.rejects(requestCardSparChallenge(user, "respond", decision, {}, answer(null, 503)), CardSparChallengeError);
  assert.deepEqual(await requestCardSparChallenge(user, "respond", decision, {}, answer(accepted)), accepted);
  assert.deepEqual(await requestCardSparChallenge(user, "status", { challengeId: id }, {}, answer(accepted)), accepted);
});

test("a lost decision retries the same challenge once and a refusal or abort stops immediately", async () => {
  const bodies: unknown[] = [];
  const accept = { challengeId: id, decision: "accept" } as const;
  const accepted = await requestCardSparChallenge("Sky", "respond", accept, {}, async (_url, init) => {
    bodies.push(JSON.parse(String(init?.body)));
    if (bodies.length === 1) throw new Error("Lost response");
    return Response.json({ status: "accepted", matchId });
  });
  assert.equal(accepted.matchId, matchId);
  assert.equal(bodies.length, 2);
  assert.deepEqual(bodies[0], bodies[1]);
  let attempts = 0;
  await assert.rejects(requestCardSparChallenge("Sky", "respond", accept, {}, async () => {
    attempts++;
    return Response.json({ error: "Refused." }, { status: 409 });
  }), /Refused/);
  assert.equal(attempts, 1);
  await assert.rejects(requestCardSparChallenge("Sky", "respond", accept, {}, async () => {
    attempts++;
    throw new DOMException("Canceled", "AbortError");
  }), { name: "AbortError" });
  assert.equal(attempts, 2);
});

test("spar retries have distinct deadlines and still respect cancellation", async () => {
  const signals: AbortSignal[] = [];
  const controller = new AbortController();
  await requestCardSparChallenge("Rill", "respond", { challengeId: id, decision: "decline" }, {
    signal: controller.signal,
  }, async (_, init) => {
    if (init?.signal) signals.push(init.signal);
    return signals.length === 1 ? Response.json({}, { status: 503 }) : Response.json({ status: "declined" });
  });
  assert.equal(new Set(signals).size, 2);
  controller.abort();
  assert.ok(signals.every(signal => signal.aborted));
});
