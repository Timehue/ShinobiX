import assert from "node:assert/strict";
import test from "node:test";
import {
  CHRONICLE_FIXED_FALLBACK_DECK,
  TURN_TIMEOUT_MS,
  createMatch,
  projectMatchForViewer,
} from "../../../shared/chronicle-duel";
import {
  acceptChronicleResponse,
  beginChronicleRequest,
  chronicleNextStateRefreshMs,
  chronicleTableKind,
  createChronicleRequestOrder,
} from "./chronicle-pvp-refresh";

test("PvP refresh never sleeps past a turn or response deadline", () => {
  const now = 10_000;
  const state = createMatch(
    "Akari",
    CHRONICLE_FIXED_FALLBACK_DECK,
    "Ren",
    CHRONICLE_FIXED_FALLBACK_DECK,
    () => 0,
    now,
  );
  let view = projectMatchForViewer(state, "p1");
  assert.equal(chronicleNextStateRefreshMs(view, false, now), 2_000);

  view = {
    ...view,
    turnStartedAt: now - TURN_TIMEOUT_MS + 450,
  };
  assert.equal(chronicleNextStateRefreshMs(view, false, now), 550);

  view = {
    ...view,
    responseWindow: {
      id: "response-test",
      trigger: "onAttackDeclared",
      responder: "p1",
      expiresAt: now + 250,
    },
  };
  assert.equal(chronicleNextStateRefreshMs(view, false, now), 350);
  assert.equal(
    chronicleNextStateRefreshMs(
      { ...view, status: "complete" },
      false,
      now,
    ),
    null,
  );
});

test("PvP request ordering rejects a slow response after a newer action", () => {
  const order = createChronicleRequestOrder();
  const slowPoll = beginChronicleRequest(order);
  const playerAction = beginChronicleRequest(order);

  assert.equal(acceptChronicleResponse(order, playerAction), true);
  assert.equal(acceptChronicleResponse(order, slowPoll), false);

  const recoveredPoll = beginChronicleRequest(order);
  assert.equal(acceptChronicleResponse(order, recoveredPoll), true);
});

test("only recognized waits, completed tables and usable boards replace the duel", () => {
  const match = createMatch("Akari", CHRONICLE_FIXED_FALLBACK_DECK, "Ren", CHRONICLE_FIXED_FALLBACK_DECK, () => 0, 100);
  for (const seat of ["p1", "p2"] as const) {
    const board = projectMatchForViewer(match, seat);
    assert.equal(chronicleTableKind(board), "board");
    for (const winner of ["draw", "p1", "p2"]) {
      assert.equal(chronicleTableKind({ ...board, status: "complete", winner }), "board");
    }
    for (const bad of [null, false, {}, { status: "joining" }, { status: "active", p1: {} }, { ...board, status: "complete" },
      { ...board, p1: null }, { ...board, p2: {} }, { ...board, viewerSide: "p3" }, { ...board, winner: "p2" },
      { ...board, log: [null] }, { ...board, events: [null] }, { ...board, events: ["hit"] },
      { ...board, responseWindow: { responder: "p1", expiresAt: 1, eligibleZoneIndexes: 7 } },
      { ...board, turnStartedAt: undefined }, { ...board, responseWindow: {} }, { ...board, status: "awaiting-target" },
      { ...board, [seat]: { ...board[seat], hand: undefined } }]) assert.equal(chronicleTableKind(bad), null);
  }
  for (const status of ["awaiting-p2", "awaiting-opponent", "awaiting-attacker", "awaiting-defender", "awaiting-target"]) {
    assert.equal(chronicleTableKind({ status }), "waiting");
  }
  for (const status of ["done", "void"]) assert.equal(chronicleTableKind({ status }), "ended");
});
