/**
 * How hard is each Elemental Relic Dungeon's Card guardian, next to the Medium
 * deck that guarded the seal before?
 *
 * Both sides are piloted by the real server Keeper AI, as in
 * `chronicle-ai-balance-sim.ts`: the starter deck (the deck every player owns)
 * plays each guardian deck and the Medium deck over the same seeds. The guardian
 * is piloted at Medium, as in the dungeon. The `p1` turn is played on a
 * side-swapped copy of the match, because the Keeper only pilots `p2`.
 *
 *   node --import tsx scripts/dungeon-guardian-deck-audit.ts [games] [seed] [pilot]
 *
 * `_dungeon-guardian-decks.test.ts` runs a smaller version of this as a gate.
 */
import { pathToFileURL } from "node:url";
import {
  CHRONICLE_STARTER_GRANT_IDS,
  createMatch,
  type ChronicleAiDifficulty,
  type ChronicleMatch,
} from "../shared/chronicle-duel.js";
import { CHRONICLE_AI_DECKS, advanceAi, type AiMatchSession } from "../api/card-clash/_ai-engine.js";
import { DUNGEON_GUARDIAN_DECKS } from "../api/card-clash/_dungeon-guardian-decks.js";
import { DUNGEON_ELEMENTS } from "../shared/elemental-dungeons.js";

const NOW = 1_000;

function lcg(seed: number): () => number {
  let s = (Math.floor(seed) * 2654435761 + 12345) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const flip = <T>(key: T): T => (key === "p1" ? "p2" : key === "p2" ? "p1" : key) as T;

function swapSides(state: ChronicleMatch): ChronicleMatch {
  const next = structuredClone(state);
  [next.p1, next.p2] = [next.p2, next.p1];
  next.activePlayer = flip(next.activePlayer);
  next.firstPlayer = flip(next.firstPlayer);
  if (next.winner) next.winner = flip(next.winner);
  if (next.responseWindow) {
    next.responseWindow.responder = flip(next.responseWindow.responder);
    next.responseWindow.pendingAction.actor = flip(next.responseWindow.pendingAction.actor);
    if (next.responseWindow.pendingAction.targetSide)
      next.responseWindow.pendingAction.targetSide = flip(next.responseWindow.pendingAction.targetSide);
  }
  if (next.activeField) next.activeField.owner = flip(next.activeField.owner);
  for (const side of [next.p1, next.p2]) {
    for (const monster of side.monsterZones) if (monster) monster.owner = flip(monster.owner);
    for (const zone of side.magicTrapZones) if (zone) zone.owner = flip(zone.owner);
  }
  if (next.afkStrikes) next.afkStrikes = { p1: next.afkStrikes.p2, p2: next.afkStrikes.p1 };
  return next;
}

/** One AI-vs-AI duel. Returns "A" when deck A (in p1) wins. */
export function playGuardianDuel(
  deckA: readonly string[],
  deckB: readonly string[],
  pilotA: ChronicleAiDifficulty,
  pilotB: ChronicleAiDifficulty,
  seed: number,
): "A" | "B" | "draw" | "stalled" {
  let state = createMatch("A", deckA, "B", deckB, lcg(seed), NOW);
  const session: AiMatchSession = {
    matchId: `guardian-${seed}`, playerName: "A", createdAt: NOW, rulesVersion: state.rulesVersion,
    difficulty: pilotB, state, status: "active",
  };
  for (let guard = 0; guard < 600 && state.status === "active"; guard++) {
    if (state.turnNumber > 80) break;
    const needs = state.responseWindow ? state.responseWindow.responder : state.activePlayer;
    const before = `${state.turnNumber}/${state.phase}/${state.activePlayer}/${state.responseWindow?.id ?? ""}/${state.iidCounter}`;
    const swapped = needs === "p1";
    session.state = swapped ? swapSides(state) : state;
    session.status = "active";
    session.difficulty = swapped ? pilotA : pilotB;
    advanceAi(session, NOW);
    state = swapped ? swapSides(session.state) : session.state;
    if (state.log.length > 12) state.log.splice(0, state.log.length - 12);
    if (state.events && state.events.length > 12) state.events.splice(0, state.events.length - 12);
    const after = `${state.turnNumber}/${state.phase}/${state.activePlayer}/${state.responseWindow?.id ?? ""}/${state.iidCounter}`;
    if (after === before) break;
  }
  if (state.status !== "complete") return "stalled";
  return state.winner === "p1" ? "A" : state.winner === "p2" ? "B" : "draw";
}

export interface GuardianDeckRow {
  label: string;
  /** The starter deck's share of decided games, 0-100. */
  starterWinPct: number;
  decided: number;
  stalled: number;
}

/** The starter deck against one opponent deck, piloted at Medium. */
export function starterVersus(label: string, deck: readonly string[], games: number, seed: number, pilot: ChronicleAiDifficulty): GuardianDeckRow {
  let wins = 0, decided = 0, stalled = 0;
  for (let s = seed; s < seed + games; s++) {
    const out = playGuardianDuel(CHRONICLE_STARTER_GRANT_IDS, deck, pilot, "medium", s);
    if (out === "stalled") stalled++;
    if (out === "A" || out === "B") decided++;
    if (out === "A") wins++;
  }
  return { label, starterWinPct: decided ? (wins / decided) * 100 : 0, decided, stalled };
}

/** The Medium deck first, then every guardian, over the same seeds. */
export function guardianDeckComparison(games: number, seed = 1, pilot: ChronicleAiDifficulty = "medium"): GuardianDeckRow[] {
  return [
    starterVersus("Medium (old seal)", CHRONICLE_AI_DECKS.medium, games, seed, pilot),
    ...DUNGEON_ELEMENTS.map((element) => starterVersus(element, DUNGEON_GUARDIAN_DECKS[element].deck, games, seed, pilot)),
  ];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const games = Math.max(1, Number(process.argv[2] ?? 200));
  const seed = Number(process.argv[3] ?? 1);
  const pilot = (process.argv[4] ?? "medium") as ChronicleAiDifficulty;
  const started = Date.now();
  const rows = guardianDeckComparison(games, seed, pilot);
  const base = rows[0].starterWinPct;
  for (const row of rows)
    console.log(`${row.label.padEnd(18)} starter wins ${row.starterWinPct.toFixed(1).padStart(5)}%  (${row.decided} decided, ${row.stalled} stalled)  ${row === rows[0] ? "" : `change ${(row.starterWinPct - base >= 0 ? "+" : "") + (row.starterWinPct - base).toFixed(1)}`}`);
  console.log(`(${((Date.now() - started) / 1000).toFixed(1)}s, ${games} games each, ${pilot} starter pilot)`);
}
