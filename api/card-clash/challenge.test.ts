import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";

process.env.NODE_ENV = "test";
process.env.SHINOBIX_QA_MEMORY_KV = "1";
process.env.SESSION_SECRET = "card-spar-challenge-test-secret-32-bytes";

type Handler = (req: never, res: never) => Promise<unknown>;
type Out = { statusCode: number; body?: Record<string, unknown> };

const ALICE = "sparalice";
const BOB = "sparbob";
let kv: typeof import("../_storage.js").kv;
let issuePlayerToken: typeof import("../_auth.js").issuePlayerToken;
let challenge: Handler;
let queue: Handler;

before(async () => {
  ({ kv } = await import("../_storage.js"));
  ({ issuePlayerToken } = await import("../_auth.js"));
  challenge = (await import("./challenge.js")).default as unknown as Handler;
  queue = (await import("./queue.js")).default as unknown as Handler;
});

beforeEach(async () => {
  const keys = await kv.keys("*");
  if (keys.length) await kv.del(...keys);
  await kv.set(`save:${ALICE}`, { character: { name: "Spar Alice", starterCardsClaimed: true } });
  await kv.set(`save:${BOB}`, { character: { name: "Spar Bob", starterCardsClaimed: true } });
});

after(async () => {
  const keys = await kv.keys("*");
  if (keys.length) await kv.del(...keys);
  delete process.env.SHINOBIX_QA_MEMORY_KV;
  delete process.env.SESSION_SECRET;
});

function response() {
  const out: Out = { statusCode: 200 };
  const res = {
    setHeader: () => res,
    status: (statusCode: number) => { out.statusCode = statusCode; return res; },
    json: (body: Record<string, unknown>) => { out.body = body; return res; },
    end: () => res,
  };
  return { out, res: res as never };
}

async function call(handler: Handler, name: string, body: Record<string, unknown>, authenticated = true): Promise<Out> {
  const { out, res } = response();
  await handler({
    method: "POST",
    body: { name, ...body },
    headers: authenticated ? { "x-player-name": name, "x-player-token": issuePlayerToken(name) ?? "" } : {},
    socket: { remoteAddress: "127.0.0.1" },
  } as never, res);
  return out;
}

test("accepted name-targeted spar is private, authenticated, and enters the normal card match flow", async () => {
  assert.equal((await call(challenge, ALICE, { action: "request", targetName: "Spar Bob" }, false)).statusCode, 401);

  await kv.set("card-clash:queue", [
    { name: ALICE, level: 20, joinedAt: Date.now(), lastSeen: Date.now() },
    { name: BOB, level: 21, joinedAt: Date.now(), lastSeen: Date.now() },
  ]);
  const requested = await call(challenge, ALICE, { action: "request", targetName: "Spar Bob" });
  assert.equal(requested.statusCode, 200, JSON.stringify(requested.body));
  const id = (requested.body?.challenge as { id?: string } | undefined)?.id;
  assert.match(id ?? "", /^[0-9a-f-]{36}$/i);

  const inbox = await call(challenge, BOB, { action: "inbox" });
  assert.equal(inbox.statusCode, 200);
  assert.deepEqual((inbox.body?.challenges as Array<Record<string, unknown>>).map(({ fromName }) => fromName), ["Spar Alice"]);

  const accepted = await call(challenge, BOB, { action: "respond", challengeId: id, decision: "accept" });
  assert.equal(accepted.statusCode, 200, JSON.stringify(accepted.body));
  const matchId = accepted.body?.matchId as string;
  assert.match(matchId, /^[0-9a-f-]{36}$/i);
  assert.deepEqual(await kv.get("card-clash:queue"), [], "accepted players are removed from random matchmaking");
  assert.ok(await kv.get(`cc-pair:${matchId}`));

  const aliceMatch = await call(queue, ALICE, { action: "poll" });
  const bobMatch = await call(queue, BOB, { action: "poll" });
  assert.equal((aliceMatch.body?.match as { matchId?: string })?.matchId, matchId);
  assert.equal((bobMatch.body?.match as { matchId?: string })?.matchId, matchId);
  assert.equal((await call(challenge, ALICE, { action: "status", challengeId: id })).body?.status, "accepted");
});

test("a repeated spar invitation or answer recovers the same duel without changing a decision", async () => {
  const first = await call(challenge, ALICE, { action: "request", targetName: "Spar Bob" });
  const second = await call(challenge, ALICE, { action: "request", targetName: "Spar Bob" });
  assert.equal(second.statusCode, 200);
  assert.deepEqual(second.body?.challenge, first.body?.challenge);
  const id = (first.body?.challenge as { id: string }).id;
  const inbox = await call(challenge, BOB, { action: "inbox" });
  assert.equal((inbox.body?.challenges as unknown[]).length, 1);
  const respond = (decision: string) => call(challenge, BOB, { action: "respond", challengeId: id, decision });
  assert.equal((await call(challenge, ALICE, { action: "respond", challengeId: id, decision: "accept" })).statusCode, 404);
  const accepted = await respond("accept");
  assert.equal(accepted.statusCode, 200);
  const matchId = accepted.body?.matchId;
  const firstRecord = await kv.get(`cc-pair:${matchId}`);
  const replay = await respond("accept");
  assert.equal(replay.statusCode, 200);
  assert.equal(replay.body?.matchId, matchId);
  assert.equal((await respond("decline")).statusCode, 409);
  for (const who of [BOB, ALICE]) {
    const returned = await call(challenge, who, { action: "inbox", includeMatch: true });
    assert.equal(returned.body?.matchId, matchId);
    assert.deepEqual(returned.body?.challenges, []);
  }
  assert.deepEqual(await kv.get(`cc-pair:${matchId}`), firstRecord);
  await call(queue, ALICE, { action: "leave" });
  assert.equal((await respond("accept")).statusCode, 410);
  assert.equal((await call(challenge, ALICE, { action: "status", challengeId: id })).body?.status, "expired");
  assert.equal((await call(challenge, BOB, { action: "inbox", includeMatch: true })).body?.matchId, undefined);
});

test("a decline can be retried without turning it into an acceptance", async () => {
  const offer = await call(challenge, ALICE, { action: "request", targetName: "Spar Bob" });
  const id = (offer.body?.challenge as { id: string }).id;
  for (let n = 0; n < 2; n++) {
    const response = await call(challenge, BOB, { action: "respond", challengeId: id, decision: "decline" });
    assert.equal(response.statusCode, 200);
    assert.equal(response.body?.status, "declined");
  }
  assert.equal((await call(challenge, BOB, { action: "respond", challengeId: id, decision: "accept" })).statusCode, 409);
  assert.equal(await kv.get("card-clash:queue:match:sparbob"), null);
});

test("live card sessions outlast their pair, but a finished or unrelated duel cannot be resumed", async () => {
  const offer = await call(challenge, ALICE, { action: "request", targetName: "Spar Bob" });
  const id = (offer.body?.challenge as { id: string }).id;
  const accept = () => call(challenge, BOB, { action: "respond", challengeId: id, decision: "accept" });
  const matchId = (await accept()).body?.matchId;
  const room = { matchId, p1Name: ALICE, p2Name: BOB, status: "active" };
  await kv.del(`cc-pair:${matchId}`);
  await kv.set(`cc-freeplay:${matchId}`, room);
  assert.equal((await accept()).body?.matchId, matchId);
  for (const closed of [{ ...room, status: "done" }, { ...room, p2Name: "differentplayer" }]) {
    await kv.set(`cc-freeplay:${matchId}`, closed);
    assert.equal((await accept()).statusCode, 410);
    assert.equal((await call(challenge, BOB, { action: "inbox", includeMatch: true })).body?.matchId, undefined);
  }
});

test("accepting a spar preserves unrelated live entries in the normal queue", async () => {
  const waiting = { name: "rainwatcher", level: 25, joinedAt: Date.now() - 110000, lastSeen: Date.now() - 97000 };
  await kv.set("card-clash:queue", [waiting]);
  const offer = await call(challenge, ALICE, { action: "request", targetName: "Spar Bob" });
  const id = (offer.body?.challenge as { id: string }).id;
  const done = await call(challenge, BOB, { action: "respond", challengeId: id, decision: "accept" });
  assert.equal(done.statusCode, 200);
  assert.deepEqual(await kv.get("card-clash:queue"), [waiting]);
});

async function acceptedWhileSearching() {
    for (const player of [ALICE, BOB]) assert.equal((await call(queue, player, { action: "join" })).statusCode, 200);
    const offer = await call(challenge, ALICE, { action: "request", targetName: "Spar Bob" });
    const id = (offer.body?.challenge as { id: string }).id;
    const accepted = await call(challenge, BOB, { action: "respond", challengeId: id, decision: "accept" });
    assert.equal(accepted.statusCode, 200);
    return { id, matchId: accepted.body!.matchId as string };
}

test("closing the old random search cannot cancel a spar that both players accepted", async () => {
    const { id, matchId } = await acceptedWhileSearching();
    const left = await call(queue, ALICE, { action: "leave", searchOnly: true });
    assert.equal(left.statusCode, 200);
    assert.equal(left.body?.canceledMatchId, undefined);
    assert.ok(await kv.get(`cc-pair:${matchId}`));
    for (const name of [ALICE, BOB]) {
        assert.equal((await call(challenge, name, { action: "inbox", includeMatch: true })).body?.matchId, matchId);
    }
    assert.equal((await call(challenge, ALICE, { action: "status", challengeId: id })).body?.matchId, matchId);
});

test("a late join recovers an accepted spar without entering a second queue", async () => {
    const { matchId } = await acceptedWhileSearching();
    const joined = await call(queue, BOB, { action: "join" });
    assert.equal(joined.statusCode, 200);
    assert.equal(joined.body?.inQueue, false);
    assert.equal((joined.body?.match as { matchId: string }).matchId, matchId);
    assert.deepEqual(await kv.get("card-clash:queue"), []);
    assert.equal((await call(challenge, BOB, { action: "inbox", includeMatch: true })).body?.matchId, matchId);
});

test("an old queue poll cannot reopen an already completed table", async () => {
    const { matchId } = await acceptedWhileSearching();
    await kv.set(`cc-freeplay:${matchId}`, { matchId, p1Name: ALICE, p2Name: BOB, status: "done" });
    const poll = await call(queue, ALICE, { action: "poll" });
    assert.equal(poll.body?.match, null);
    assert.equal((await call(queue, ALICE, { action: "join" })).body?.inQueue, true);
});

test("a continuing duel is recoverable after the five-minute pair and invitation handoffs expire", async () => {
    const { id, matchId } = await acceptedWhileSearching();
    const match = (await import("./match.js")).default as unknown as Handler;
    for (const name of [ALICE, BOB]) {
        const seat = await call(match, name, { action: "join", matchId });
        assert.equal(seat.statusCode, 200, JSON.stringify(seat.body?.error));
    }
    const roomKey = `cc-freeplay:${matchId}`;
    const session = await kv.get<Record<string, unknown>>(roomKey);
    assert.equal(session?.status, "active");
    // A long duel is still live when the transient invitation and pair are gone.
    await kv.del(`cc-pair:${matchId}`, `cc-challenge:${id}`,
        `card-clash:queue:match:${ALICE}`, `card-clash:queue:match:${BOB}`);
    for (const name of [ALICE, BOB]) {
        const inbox = await call(challenge, name, { action: "inbox", includeMatch: true });
        assert.equal(inbox.body?.matchId, matchId);
        const joined = await call(queue, name, { action: "join" });
        assert.equal(joined.body?.inQueue, false);
        assert.deepEqual(joined.body?.match, { matchId, opponent: name === ALICE ? BOB : ALICE, p1: name === ALICE });
    }
    const other = await call(challenge, ALICE, { action: "request", targetName: "Spar Bob" });
    const second = (other.body?.challenge as { id: string }).id;
    assert.equal((await call(challenge, BOB, { action: "respond", decision: "accept", challengeId: second })).statusCode, 409);
    assert.deepEqual(await kv.get("card-clash:queue"), []);
    assert.deepEqual(await kv.get(roomKey), session);
});

test("the Hall cannot recover expired, unrelated, stale or tournament sessions from presence", async () => {
    const { CHRONICLE_RULES_VERSION } = await import("../../shared/chronicle-duel.js");
    const { battleStateKey } = await import("../_realtime/battle-projection.js");
    const matchId = "fa5e8c25-002e-4959-9572-955c3dcacbc1";
    const now = Date.now();
    const sessionId = `cc-freeplay:${matchId}`;
    const room = { matchId, rulesVersion: CHRONICLE_RULES_VERSION, p1Name: ALICE, p2Name: BOB, status: "active", state: { status: "active", turnStartedAt: now } };
    const row = { version: 1, kind: "card-clash", sessionId, startedAt: now - 400000, expiresAt: now + 60000 };
    const find = async () => {
        const inbox = await call(challenge, ALICE, { action: "inbox", includeMatch: true });
        assert.equal(inbox.statusCode, 200);
        return inbox.body?.matchId;
    };
    await kv.set(sessionId, room);
    for (const change of [{ expiresAt: now - 1 }, { kind: "tower" }, { sessionId: `cw-tilecards:${matchId}` }]) {
        await kv.set(battleStateKey(ALICE), { ...row, ...change });
        assert.equal(await find(), undefined);
    }
    await kv.set(battleStateKey(ALICE), row);
    for (const change of [
        { rulesVersion: "old" }, { p1Name: "rain" }, { p2Name: ALICE }, { matchId: "different" }, { tournament: {} }, { status: "done" },
        { state: { status: "active", turnStartedAt: now - 3600000 } }, { state: null },
        { state: { status: "complete", turnStartedAt: now } },
    ]) {
        await kv.set(sessionId, { ...room, ...change });
        assert.equal(await find(), undefined);
    }
    await kv.set(sessionId, room);
    assert.equal(await find(), matchId);
    await kv.del(sessionId);
    assert.equal(await find(), undefined);
});
