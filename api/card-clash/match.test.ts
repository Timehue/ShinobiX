import { before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { CHRONICLE_AI_DECKS } from "./_ai-engine.js";
import {
  CHRONICLE_CARD_CATALOG,
  CHRONICLE_RULES_VERSION,
  CHRONICLE_STARTER_CORE_IDS,
  TURN_TIMEOUT_MS,
  createMatch,
  type ChronicleMatch,
  type ChronicleProjection,
} from "../../shared/chronicle-duel.js";

process.env.ADMIN_PASSWORD = "cc-match-test-admin";
process.env.SUPABASE_URL ??= "http://localhost:1";
process.env.SUPABASE_SERVICE_KEY ??= "x";
process.env.ENABLE_LEGACY = "1";

const store = new Map<string, unknown>();
let failLegacyWrites = 0;
const clone = (value: unknown) =>
  value === undefined || value === null ? null : structuredClone(value);

function fakeReq(body: unknown, authenticated = true) {
  return {
    method: "POST",
    query: {},
    body,
    headers: {
      ...(authenticated
        ? { "x-admin-password": "cc-match-test-admin" }
        : {}),
      "x-forwarded-for": "10.0.0.3",
    },
    socket: { remoteAddress: "10.0.0.3" },
  } as never;
}

function fakeRes() {
  const out = { statusCode: 200, body: undefined as unknown };
  const res = {
    setHeader: () => res,
    status: (code: number) => {
      out.statusCode = code;
      return res;
    },
    json: (body: unknown) => {
      out.body = body;
      return res;
    },
    end: () => res,
  };
  return { res: res as never, out };
}

type Handler = (req: never, res: never) => Promise<unknown>;
let match: Handler;
let resolveDeck: (
  playerName: string,
  requested: readonly string[],
) => Promise<string[] | null>;

before(async () => {
  const kv = (await import("../_storage.js")).kv as unknown as Record<
    string,
    unknown
  >;
  kv.get = async (key: string) => clone(store.get(key));
  kv.set = async (key: string, value: unknown, options?: { nx?: boolean }) => {
    if (key.startsWith("legacy:stats:") && failLegacyWrites > 0) {
      failLegacyWrites -= 1;
      throw new Error("injected Legacy write outage");
    }
    if (options?.nx && store.has(key)) return null;
    store.set(key, clone(value));
    return "OK";
  };
  kv.compareSet = async (key: string, expected: unknown | null, value: unknown) => {
    if (key.startsWith("legacy:stats:") && failLegacyWrites > 0) {
      failLegacyWrites -= 1;
      throw new Error("injected Legacy write outage");
    }
    const current = store.has(key) ? clone(store.get(key)) : null;
    if (!isDeepStrictEqual(current, expected)) return false;
    store.set(key, clone(value));
    return true;
  };
  kv.del = async (...keys: string[]) =>
    keys.reduce((count, key) => count + (store.delete(key) ? 1 : 0), 0);
  kv.delIfEqual = async (key: string, expected: string) => {
    if (store.get(key) !== expected) return false;
    store.delete(key);
    return true;
  };
  resolveDeck = (await import("./_deck.js")).resolveChronicleDeck;
  match = (await import("./match.js")).default as unknown as Handler;
});

async function call(body: unknown, authenticated = true) {
  const { res, out } = fakeRes();
  await match(fakeReq(body, authenticated), res);
  return out;
}

const MATCH_ID = "11111111-1111-4111-8111-111111111111";
const SESSION_KEY = `cc-freeplay:${MATCH_ID}`;
const PAIR_KEY = `cc-pair:${MATCH_ID}`;

test("Free-Play persists stopped attacks and attack counts through responses, polls, and rejected retries", async () => {
  store.clear();
  const now = Date.now();
  const state = createMatch("alpha", CHRONICLE_AI_DECKS.hard, "bravo", CHRONICLE_AI_DECKS.medium, () => 0, now);
  state.activePlayer = "p1";
  state.turnNumber = 3;
  state.phase = "battle";
  const water = CHRONICLE_CARD_CATALOG.find(card => card.cardClass === "monster" && card.element === "Water" && card.monsterType === "normal");
  assert.ok(water);
  for (const owner of ["p1", "p2"] as const) {
    for (let index = 0; index < 2; index++) {
      state[owner].monsterZones[index] = {
        instanceId: `${owner}-${index}`, cardId: water.id, owner, zoneIndex: index,
        position: owner === "p1" ? "attack" : "defense", faceUp: true,
        summonedOnTurn: 1, lastPositionChangeTurn: 1, lastAttackTurn: 0,
        temporaryAttack: 0, temporaryDefense: 0,
      };
    }
  }
  for (const [index, cardId] of ["chronicle-smoke-bomb", "chronicle-floodgate-mist"].entries()) {
    state.p2.magicTrapZones[index] = { instanceId: `snare-${index}`, cardId, owner: "p2", zoneIndex: index, faceUp: false, setOnTurn: 1 };
  }
  store.set(SESSION_KEY, {
    matchId: MATCH_ID, rulesVersion: CHRONICLE_RULES_VERSION,
    p1Name: "alpha", p2Name: "bravo", state, status: "active",
    createdAt: now, updatedAt: now,
  });
  const attack = { action: "attack", matchId: MATCH_ID, playerName: "alpha", attackerZoneIndex: 0, targetZoneIndex: 0 };
  assert.equal((await call(attack)).statusCode, 200);
  const answer = await call({ action: "activate-trap", matchId: MATCH_ID, playerName: "bravo", zoneIndex: 0 });
  assert.equal(answer.statusCode, 200);
  const poll = await call({ action: "state", matchId: MATCH_ID, playerName: "alpha" });
  assert.equal(poll.statusCode, 200);
  const projected = (poll.body as { session: ChronicleProjection }).session;
  assert.equal(projected.p1.monsterZones[0]?.canAttack, false);
  assert.equal(projected.p1.monsterZones[1]?.canAttack, true);
  assert.equal(projected.p2.lifePoints, state.p2.lifePoints);
  const saved = structuredClone(store.get(SESSION_KEY));
  const retry = await call(attack);
  assert.equal(retry.statusCode, 400);
  assert.match((retry.body as { error: string }).error, /already attacked/);
  assert.deepEqual(store.get(SESSION_KEY), saved);
  assert.equal((saved as { state: ChronicleMatch }).state.attacksDeclaredThisTurn, 1);
  assert.equal((await call({ ...attack, attackerZoneIndex: 1 })).statusCode, 200);
  const defenderPoll = await call({ action: "state", matchId: MATCH_ID, playerName: "bravo" });
  assert.deepEqual((defenderPoll.body as { session: ChronicleProjection }).session.responseWindow?.eligibleZoneIndexes, [1]);
  const ended = await call({ action: "activate-trap", matchId: MATCH_ID, playerName: "bravo", zoneIndex: 1 });
  assert.equal(ended.statusCode, 200);
  assert.equal((ended.body as { session: ChronicleProjection }).session.phase, "main2");
  assert.equal((store.get(SESSION_KEY) as { state: ChronicleMatch }).state.attacksDeclaredThisTurn, 2);
});

function installPlayer(name: string, savedDeck: readonly string[]) {
  store.set(`save:${name}`, {
    character: {
      name,
      tileCards: [...savedDeck],
      cardClashDeck: [...savedDeck],
    },
  });
}

function unownedReplacement(savedDeck: readonly string[]): string[] {
  const ownedAfterStarterGrant = new Set([
    ...savedDeck,
    ...CHRONICLE_STARTER_CORE_IDS,
  ]);
  const unowned = CHRONICLE_CARD_CATALOG.find(
    (card) => !ownedAfterStarterGrant.has(card.id),
  );
  assert.ok(unowned, "catalog must contain a card outside this test collection");
  return [unowned.id, ...savedDeck.slice(1)];
}

function installTerminalMatch(params: {
  matchId: string;
  winner: "p1" | "p2";
  p1Name?: string;
  p2Name?: string;
  qualified?: boolean;
}) {
  const now = Date.now();
  const p1Name = params.p1Name ?? "alpha";
  const p2Name = params.p2Name ?? "bravo";
  const state = createMatch(
    p1Name,
    [...CHRONICLE_AI_DECKS.hard],
    p2Name,
    [...CHRONICLE_AI_DECKS.medium],
    () => 0.5,
    now - 60_000,
  );
  state.status = "complete";
  state.winner = params.winner;
  state.turnNumber = 3;
  store.set(`cc-freeplay:${params.matchId}`, {
    matchId: params.matchId,
    rulesVersion: CHRONICLE_RULES_VERSION,
    p1Name,
    p2Name,
    state,
    status: "done",
    createdAt: now - 60_000,
    updatedAt: now,
    participation: {
      startedAt: now - 60_000,
      p1Actions: params.qualified === false ? 0 : 3,
      p2Actions: params.qualified === false ? 0 : 3,
      endedBy: params.qualified === false ? "forfeit" : "play",
    },
  });
}

test("Free-Play authenticates and rejects malformed or unknown match ids", async () => {
  store.clear();
  assert.equal(
    (await call({ action: "state", matchId: MATCH_ID }, false)).statusCode,
    401,
  );
  assert.equal(
    (await call({ action: "state", matchId: "../../save:admin" })).statusCode,
    400,
  );
  assert.equal(
    (await call({ action: "state", matchId: MATCH_ID })).statusCode,
    404,
  );
});

test("a valid current selection is persisted atomically before PvP uses it", async () => {
  store.clear();
  const savedDeck = CHRONICLE_AI_DECKS.hard;
  const selectedDeck = CHRONICLE_AI_DECKS.medium;
  store.set("save:selector", {
    character: {
      name: "selector",
      tileCards: [...savedDeck, ...selectedDeck],
      cardClashDeck: [...savedDeck],
    },
  });

  assert.deepEqual(await resolveDeck("selector", selectedDeck), selectedDeck);
  const saved = store.get("save:selector") as {
    character: { cardClashDeck: string[] };
  };
  assert.deepEqual(saved.character.cardClashDeck, selectedDeck);
});

test("Free-Play loads each persisted server deck and ignores a client replacement", async () => {
  store.clear();
  const alphaDeck = CHRONICLE_AI_DECKS.hard;
  const bravoDeck = CHRONICLE_AI_DECKS.medium;
  installPlayer("alpha", alphaDeck);
  installPlayer("bravo", bravoDeck);
  store.set(PAIR_KEY, {
    matchId: MATCH_ID,
    p1Name: "alpha",
    p2Name: "bravo",
    createdAt: Date.now(),
  });

  const alphaJoin = await call({
    action: "join",
    matchId: MATCH_ID,
    playerName: "alpha",
    deck: unownedReplacement(alphaDeck),
  });
  assert.equal(alphaJoin.statusCode, 200);
  assert.ok((alphaJoin.body as { _saveVersion: number })._saveVersion > 0);
  const waiting = store.get(SESSION_KEY) as { p1Deck: string[] };
  assert.deepEqual(waiting.p1Deck, alphaDeck);

  const bravoJoin = await call({
    action: "join",
    matchId: MATCH_ID,
    playerName: "bravo",
    deck: unownedReplacement(bravoDeck),
  });
  assert.equal(bravoJoin.statusCode, 200);

  const active = store.get(SESSION_KEY) as {
    p1Deck: string[];
    p2Deck: string[];
    state: {
      p1: { hand: string[]; deck: string[] };
      p2: { hand: string[]; deck: string[] };
    };
  };
  assert.deepEqual(active.p1Deck, alphaDeck);
  assert.deepEqual(active.p2Deck, bravoDeck);
  assert.deepEqual(
    [...active.state.p1.hand, ...active.state.p1.deck].sort(),
    [...alphaDeck].sort(),
  );
  assert.deepEqual(
    [...active.state.p2.hand, ...active.state.p2.deck].sort(),
    [...bravoDeck].sort(),
  );

  const projection = (bravoJoin.body as {
    session: { p1: { hand?: string[] }; p2: { hand?: string[] } };
  }).session;
  assert.equal(projection.p1.hand, undefined, "opponent hand stays private");
  assert.ok(projection.p2.hand?.length, "viewer receives only their own hand");

  // Pairing is only a short join handoff. The immutable participant names in
  // the established two-hour session must keep authorizing legitimate moves.
  store.delete(PAIR_KEY);
  const resumed = await call({
    action: "state",
    matchId: MATCH_ID,
    playerName: "alpha",
  });
  assert.equal(resumed.statusCode, 200);

  const outsider = await call({
    action: "state",
    matchId: MATCH_ID,
    playerName: "outsider",
  });
  assert.equal(outsider.statusCode, 403);
});

test("an immediate Free-Play forfeit settles but grants no Legacy progress", async () => {
  store.clear();
  installPlayer("alpha", CHRONICLE_AI_DECKS.hard);
  installPlayer("bravo", CHRONICLE_AI_DECKS.medium);
  store.set(PAIR_KEY, { matchId: MATCH_ID, p1Name: "alpha", p2Name: "bravo", createdAt: Date.now() });
  await call({ action: "join", matchId: MATCH_ID, playerName: "alpha", deck: CHRONICLE_AI_DECKS.hard });
  await call({ action: "join", matchId: MATCH_ID, playerName: "bravo", deck: CHRONICLE_AI_DECKS.medium });

  const forfeited = await call({ action: "forfeit", matchId: MATCH_ID, playerName: "bravo" });
  assert.equal(forfeited.statusCode, 200);
  const session = store.get(SESSION_KEY) as { state: { winner: string }; legacyCredit: { status: string; reason: string } };
  assert.equal(session.state.winner, "p1");
  assert.deepEqual(session.legacyCredit, {
    receiptId: `card-pvp:${MATCH_ID}`,
    winnerName: "alpha",
    targetName: "bravo",
    status: "skipped",
    reason: "participation",
  });
  assert.equal(store.get("legacy:stats:alpha"), undefined);
});

test("a Free-Play duelist who misses two turns in a row forfeits, and it earns no Legacy progress", async () => {
  store.clear();
  installPlayer("alpha", CHRONICLE_AI_DECKS.hard);
  installPlayer("bravo", CHRONICLE_AI_DECKS.medium);
  store.set(PAIR_KEY, { matchId: MATCH_ID, p1Name: "alpha", p2Name: "bravo", createdAt: Date.now() });
  await call({ action: "join", matchId: MATCH_ID, playerName: "alpha", deck: CHRONICLE_AI_DECKS.hard });
  await call({ action: "join", matchId: MATCH_ID, playerName: "bravo", deck: CHRONICLE_AI_DECKS.medium });

  type Stored = {
    p1Name: string; p2Name: string; status: string;
    state: { activePlayer: "p1" | "p2"; winner: string | null; status: string; turnStartedAt: number; actedThisTurn?: boolean; afkStrikes?: Record<string, number> };
    participation?: { endedBy?: string }; legacyCredit?: { status: string };
  };
  // The duelist on the clock has already missed one turn and has now let a
  // second one run out without acting.
  const seeded = store.get(SESSION_KEY) as Stored;
  const absent = seeded.state.activePlayer;
  const present = absent === "p1" ? "p2" : "p1";
  const presentName = present === "p1" ? seeded.p1Name : seeded.p2Name;
  seeded.state.afkStrikes = { [absent]: 1 };
  seeded.state.actedThisTurn = false;
  seeded.state.turnStartedAt = Date.now() - TURN_TIMEOUT_MS - 1_000;
  store.set(SESSION_KEY, seeded);

  // The player who stayed only has to keep the board open: their poll ends it.
  assert.equal((await call({ action: "state", matchId: MATCH_ID, playerName: presentName })).statusCode, 200);
  const session = store.get(SESSION_KEY) as Stored;
  assert.equal(session.status, "done");
  assert.equal(session.state.winner, present);
  assert.equal(session.participation?.endedBy, "timeout", "a walk-out is not a played match");
  assert.equal(session.legacyCredit?.status, "skipped");
  assert.equal(store.get(`legacy:stats:${presentName}`), undefined);
});

type ClockStored = {
  p1Name: string; p2Name: string; status: string;
  state: { activePlayer: "p1" | "p2"; winner: string | null; turnStartedAt: number; actedThisTurn?: boolean; afkStrikes?: Record<string, number> };
  participation?: { endedBy?: string }; legacyCredit?: { status: string };
};

/** A live Free-Play duel whose active duelist let this turn's clock run out
 *  without acting, having already missed `strikes` turns in a row. */
async function seedExpiredTurn(strikes: number) {
  store.clear();
  installPlayer("alpha", CHRONICLE_AI_DECKS.hard);
  installPlayer("bravo", CHRONICLE_AI_DECKS.medium);
  store.set(PAIR_KEY, { matchId: MATCH_ID, p1Name: "alpha", p2Name: "bravo", createdAt: Date.now() });
  await call({ action: "join", matchId: MATCH_ID, playerName: "alpha", deck: CHRONICLE_AI_DECKS.hard });
  await call({ action: "join", matchId: MATCH_ID, playerName: "bravo", deck: CHRONICLE_AI_DECKS.medium });
  const seeded = store.get(SESSION_KEY) as ClockStored;
  const absent = seeded.state.activePlayer;
  seeded.state.afkStrikes = { [absent]: strikes };
  seeded.state.actedThisTurn = false;
  seeded.state.turnStartedAt = Date.now() - TURN_TIMEOUT_MS - 1_000;
  store.set(SESSION_KEY, seeded);
  return {
    absent,
    present: absent === "p1" ? "p2" as const : "p1" as const,
    absentName: absent === "p1" ? seeded.p1Name : seeded.p2Name,
  };
}

test("a move refused after the second missed turn still records the forfeit at once", async () => {
  const { present, absentName } = await seedExpiredTurn(1);

  // The absent duelist comes back and tries to play on. The clock has already
  // ended the duel, so the move is refused, but the forfeit must not wait for
  // somebody's next poll to be written down.
  const late = await call({ action: "end-turn", matchId: MATCH_ID, playerName: absentName });
  assert.equal(late.statusCode, 400);
  assert.equal((late.body as { error?: string }).error, "The duel is over.");
  const session = store.get(SESSION_KEY) as ClockStored;
  assert.equal(session.status, "done");
  assert.equal(session.state.winner, present);
  assert.equal(session.participation?.endedBy, "timeout");
  assert.equal(session.legacyCredit?.status, "skipped", "a walk-out still earns no Legacy progress");
});

test("a move refused after a first missed turn still records the passed turn", async () => {
  const { absent, present, absentName } = await seedExpiredTurn(0);

  const late = await call({ action: "end-turn", matchId: MATCH_ID, playerName: absentName });
  assert.equal(late.statusCode, 400);
  assert.equal((late.body as { error?: string }).error, "It is not your turn.");
  const session = store.get(SESSION_KEY) as ClockStored;
  assert.equal(session.status, "active");
  assert.equal(session.state.activePlayer, present, "the clock passed the turn, and that is stored");
  assert.equal(session.state.afkStrikes?.[absent], 1, "with the strike it cost");
});

test("a sub-threshold natural finish remains progression-neutral", async () => {
  store.clear();
  installTerminalMatch({ matchId: MATCH_ID, winner: "p1" });
  const session = store.get(SESSION_KEY) as {
    updatedAt: number;
    participation: { startedAt: number; p1Actions: number; p2Actions: number; endedBy: string };
  };
  session.participation.startedAt = session.updatedAt - 44_999;
  store.set(SESSION_KEY, session);

  assert.equal((await call({ action: "state", matchId: MATCH_ID, playerName: "alpha" })).statusCode, 200);
  assert.deepEqual(
    (store.get(SESSION_KEY) as { legacyCredit: { status: string; reason: string } }).legacyCredit,
    {
      receiptId: `card-pvp:${MATCH_ID}`,
      winnerName: "alpha",
      targetName: "bravo",
      status: "skipped",
      reason: "participation",
    },
  );
  assert.equal(store.get("legacy:stats:alpha"), undefined);
});

test("qualifying sealed play grants one exact-once Legacy Card Clash win", async (t) => {
  // Legacy keys the repeat win to the UTC day of Date.now(), and the check
  // below rebuilds that day from a no-argument `new Date()`. A run that
  // straddles UTC midnight between the two would look the win up under the
  // next day's key and find nothing. Freeze Date (Date.now and new Date alike)
  // for the whole check.
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  store.clear();
  installTerminalMatch({ matchId: MATCH_ID, winner: "p1" });

  assert.equal((await call({ action: "state", matchId: MATCH_ID, playerName: "alpha" })).statusCode, 200);
  const granted = store.get("legacy:stats:alpha") as {
    cardClashWins?: number;
    repeatKills?: Record<string, number>;
  };
  assert.equal(granted.cardClashWins, 1);
  assert.equal(granted.repeatKills?.[`${new Date().toISOString().slice(0, 10)}:bravo`], 1, "the opponent account drives daily anti-farm decay");
  assert.equal((store.get(SESSION_KEY) as { legacyCredit: { status: string } }).legacyCredit.status, "done");

  await call({ action: "state", matchId: MATCH_ID, playerName: "alpha" });
  assert.equal((store.get("legacy:stats:alpha") as { cardClashWins?: number }).cardClashWins, 1);
});

test("same-account repeat wins decay to zero after four credited legs and renew the next UTC day", async (t) => {
  // Legacy keys each repeat win to the UTC day of Date.now(), and the check
  // below rebuilds that day from a no-argument `new Date()`. A run that
  // straddles UTC midnight would split the five legs across two days, so the
  // fifth leg would pay again. Freeze Date (Date.now and new Date alike), then
  // move the held clock a whole day for the renewal half.
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  store.clear();
  const matchIds = [
    "31111111-1111-4111-8111-111111111111",
    "41111111-1111-4111-8111-111111111111",
    "51111111-1111-4111-8111-111111111111",
    "61111111-1111-4111-8111-111111111111",
    "71111111-1111-4111-8111-111111111111",
  ];
  for (const matchId of matchIds) {
    installTerminalMatch({ matchId, winner: "p1" });
    assert.equal((await call({ action: "state", matchId, playerName: "alpha" })).statusCode, 200);
  }
  const stats = store.get("legacy:stats:alpha") as {
    cardClashWins?: number;
    repeatKills?: Record<string, number>;
  };
  assert.equal(stats.cardClashWins, 2.75, "weights are 1, 1, .5, .25, then 0");
  const day = new Date().toISOString().slice(0, 10);
  assert.equal(stats.repeatKills?.[`${day}:bravo`], 5);
  const tomorrow = Date.now() + 86_400_000;
  t.mock.timers.setTime(tomorrow);
  const nextMatchId = "81111111-1111-4111-8111-111111111111";
  installTerminalMatch({ matchId: nextMatchId, winner: "p1" });
  assert.equal((await call({ action: "state", matchId: nextMatchId, playerName: "alpha" })).statusCode, 200);
  const renewed = store.get("legacy:stats:alpha") as typeof stats;
  assert.equal(renewed.cardClashWins, 3.75, "the next UTC day starts with full credit");
  assert.equal(renewed.repeatKills?.[`${new Date(tomorrow).toISOString().slice(0, 10)}:bravo`], 1);
});

test("a reciprocal repeat is progression-neutral", async () => {
  store.clear();
  const reverseId = "22222222-2222-4222-8222-222222222222";
  installTerminalMatch({ matchId: MATCH_ID, winner: "p1" });
  await call({ action: "state", matchId: MATCH_ID, playerName: "alpha" });
  installTerminalMatch({ matchId: reverseId, winner: "p2" });

  await call({ action: "state", matchId: reverseId, playerName: "bravo" });
  assert.equal((store.get(`cc-freeplay:${reverseId}`) as { legacyCredit: { status: string; reason: string } }).legacyCredit.status, "skipped");
  assert.equal((store.get(`cc-freeplay:${reverseId}`) as { legacyCredit: { reason: string } }).legacyCredit.reason, "reciprocal");
  assert.equal((store.get("legacy:stats:bravo") as { cardClashWins?: number } | undefined)?.cardClashWins ?? 0, 0);
});

test("a failed Legacy delivery is repaired by polling and remains exact-once", async () => {
  store.clear();
  installTerminalMatch({ matchId: MATCH_ID, winner: "p1" });
  failLegacyWrites = 1;

  const terminalPoll = await call({ action: "state", matchId: MATCH_ID, playerName: "alpha" });
  assert.equal(terminalPoll.statusCode, 200);
  assert.equal((store.get(SESSION_KEY) as { legacyCredit: { status: string } }).legacyCredit.status, "pending");
  assert.equal(store.get("legacy:stats:alpha"), undefined);

  await call({ action: "state", matchId: MATCH_ID, playerName: "alpha" });
  assert.equal((store.get(SESSION_KEY) as { legacyCredit: { status: string } }).legacyCredit.status, "done");
  assert.equal((store.get("legacy:stats:alpha") as { cardClashWins?: number }).cardClashWins, 1);
  await call({ action: "state", matchId: MATCH_ID, playerName: "bravo" });
  assert.equal((store.get("legacy:stats:alpha") as { cardClashWins?: number }).cardClashWins, 1);
});

function installWaitingTable(params: { ageMs: number; p1Deck?: boolean; p2Deck?: boolean; tournament?: boolean }) {
  const now = Date.now();
  store.set(SESSION_KEY, {
    matchId: MATCH_ID, rulesVersion: CHRONICLE_RULES_VERSION,
    p1Name: "alpha", p2Name: "bravo", status: "awaiting-opponent",
    ...(params.p1Deck ? { p1Deck: [...CHRONICLE_AI_DECKS.hard] } : {}),
    ...(params.p2Deck ? { p2Deck: [...CHRONICLE_AI_DECKS.medium] } : {}),
    ...(params.tournament ? { tournament: { eventId: "e1", bracketMatchId: "b1" } } : {}),
    createdAt: now - params.ageMs, updatedAt: now - params.ageMs,
  });
}

test("the waiting reply names the join deadline", async () => {
  store.clear();
  installPlayer("alpha", CHRONICLE_AI_DECKS.hard);
  store.set(PAIR_KEY, { matchId: MATCH_ID, p1Name: "alpha", p2Name: "bravo", createdAt: Date.now() });
  const before = Date.now();
  const joined = await call({ action: "join", matchId: MATCH_ID, playerName: "alpha", deck: CHRONICLE_AI_DECKS.hard });
  assert.equal(joined.statusCode, 200);
  const view = (joined.body as { session: { status: string; joinBy: number } }).session;
  assert.equal(view.status, "awaiting-opponent");
  assert.ok(view.joinBy >= before + 90_000 && view.joinBy <= Date.now() + 90_000);
});

test("a no-show past 90 s loses: the present duelist wins, unpaid", async () => {
  store.clear();
  installWaitingTable({ ageMs: 95_000, p1Deck: true });
  const poll = await call({ action: "state", matchId: MATCH_ID, playerName: "alpha" });
  assert.equal(poll.statusCode, 200);
  const view = (poll.body as { session: Record<string, unknown> }).session;
  assert.equal(view.status, "done");
  assert.equal(view.terminalReason, "no-show");
  assert.equal(view.winner, "alpha");
  assert.equal(view.viewerWon, true);
  assert.equal(poll.body && (poll.body as Record<string, unknown>).chroniclePoints, undefined);
  const saved = store.get(SESSION_KEY) as Record<string, unknown>;
  assert.equal(saved.status, "done");
  assert.equal(saved.legacyCredit, undefined, "no Legacy credit");
  assert.equal(saved.cpCredit, undefined, "no Chronicle Points");
  assert.equal(store.get("legacy:stats:alpha"), undefined);
  // The late duelist cannot start the match against the one who left.
  const late = await call({ action: "join", matchId: MATCH_ID, playerName: "bravo", deck: CHRONICLE_AI_DECKS.medium });
  assert.equal(late.statusCode, 200);
  assert.equal((late.body as { session: { status: string; p1?: unknown } }).session.status, "done");
  assert.equal((store.get(SESSION_KEY) as { state?: unknown }).state, undefined);
});

test("a lapsed table nobody joined, or one left unwatched, is void", async () => {
  store.clear();
  installWaitingTable({ ageMs: 95_000 });
  const none = await call({ action: "state", matchId: MATCH_ID, playerName: "alpha" });
  assert.equal((none.body as { session: Record<string, unknown> }).session.terminalReason, "cancelled-unjoined");
  assert.equal((none.body as { session: Record<string, unknown> }).session.winner, undefined);
  store.clear();
  installWaitingTable({ ageMs: 90_000 + 61_000, p1Deck: true });
  const stale = await call({ action: "state", matchId: MATCH_ID, playerName: "bravo" });
  assert.equal((stale.body as { session: Record<string, unknown> }).session.terminalReason, "cancelled-unjoined");
});

test("inside the window the table keeps waiting; leaving calls it off", async () => {
  store.clear();
  installWaitingTable({ ageMs: 30_000, p2Deck: true });
  const poll = await call({ action: "state", matchId: MATCH_ID, playerName: "bravo" });
  assert.equal((poll.body as { session: { status: string } }).session.status, "awaiting-opponent");
  const cancelled = await call({ action: "cancel", matchId: MATCH_ID, playerName: "bravo" });
  assert.equal(cancelled.statusCode, 200);
  assert.equal((cancelled.body as { session: Record<string, unknown> }).session.terminalReason, "cancelled-unjoined");
  const late = await call({ action: "join", matchId: MATCH_ID, playerName: "alpha", deck: CHRONICLE_AI_DECKS.hard });
  assert.equal((late.body as { session: { status: string } }).session.status, "done");
  assert.equal((store.get(SESSION_KEY) as { state?: unknown }).state, undefined);
});

test("a cancel that loses the race to a live match changes nothing", async () => {
  store.clear();
  installPlayer("alpha", CHRONICLE_AI_DECKS.hard);
  installPlayer("bravo", CHRONICLE_AI_DECKS.medium);
  store.set(PAIR_KEY, { matchId: MATCH_ID, p1Name: "alpha", p2Name: "bravo", createdAt: Date.now() });
  await call({ action: "join", matchId: MATCH_ID, playerName: "alpha", deck: CHRONICLE_AI_DECKS.hard });
  await call({ action: "join", matchId: MATCH_ID, playerName: "bravo", deck: CHRONICLE_AI_DECKS.medium });
  const cancelled = await call({ action: "cancel", matchId: MATCH_ID, playerName: "alpha" });
  assert.equal(cancelled.statusCode, 200);
  assert.equal((store.get(SESSION_KEY) as { status: string }).status, "active");
});

test("a tournament round keeps its round-long wait", async () => {
  store.clear();
  installWaitingTable({ ageMs: 10 * 60_000, p1Deck: true, tournament: true });
  store.set("game:tournaments:current", { id: "e1", mode: "card", status: "live", round: 1,
    matches: [{ id: "b1", round: 1, status: "active", cardMatchId: MATCH_ID, endsAt: Date.now() + 60_000 }] });
  const poll = await call({ action: "state", matchId: MATCH_ID, playerName: "alpha" });
  assert.equal((poll.body as { session: { status: string } }).session.status, "awaiting-opponent");
  assert.equal((await call({ action: "cancel", matchId: MATCH_ID, playerName: "alpha" })).statusCode, 200);
  assert.equal((store.get(SESSION_KEY) as { status: string }).status, "awaiting-opponent");
});

test("Free-Play winner tracking has no external marker-before-write seam", () => {
  const source = readFileSync(resolve("api/card-clash/match.ts"), "utf8");
  assert.match(source, /persistTerminalAndRepair/);
  assert.doesNotMatch(source, /legacy:cc-tracked/);
});

test("rejoining an active duel leaves the sealed decks and the player's newer selection intact", async () => {
  store.clear();
  const opening = CHRONICLE_AI_DECKS.hard, newer = CHRONICLE_AI_DECKS.medium;
  installPlayer("alpha", opening);
  installPlayer("bravo", newer);
  store.set(PAIR_KEY, { matchId: MATCH_ID, p1Name: "alpha", p2Name: "bravo", createdAt: Date.now() });
  for (const playerName of ["alpha", "bravo"]) {
    const result = await call({ action: "join", matchId: MATCH_ID, playerName });
    assert.equal(result.statusCode, 200);
  }
  const saved = {
    _saveVersion: 32,
    character: { name: "alpha", tileCards: [...opening, ...newer], cardClashDeck: [...newer] },
  };
  store.set("save:alpha", clone(saved));
  const initial = clone(store.get(SESSION_KEY));
  for (const [action, deck] of [["join", opening], ["submit-deck", newer]] as const) {
    const reply = await call({ action, matchId: MATCH_ID, playerName: "alpha", deck });
    assert.equal(reply.statusCode, 200);
    const session = (reply.body as { session: { viewerSide: string; p2: { hand?: string[] } } }).session;
    assert.equal(session.viewerSide, "p1");
    assert.equal(session.p2.hand, undefined);
    assert.deepEqual(store.get("save:alpha"), saved);
    assert.deepEqual(store.get(SESSION_KEY), initial);
  }
});
