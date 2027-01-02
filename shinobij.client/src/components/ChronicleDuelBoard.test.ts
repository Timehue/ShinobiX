import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CHRONICLE_CARD_CATALOG,
  CHRONICLE_FIXED_FALLBACK_DECK,
  createMatch,
  projectMatchForViewer,
  type ChronicleDisplayCard,
} from "../lib/chronicle-duel";
import { ChronicleDuelBoard } from "./ChronicleDuelBoard";
import { ChronicleElementGuide } from "./ChronicleElementHelp";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

test("duel board exposes mirrored zones, Health Points, and the active Field Card", () => {
  const state = createMatch(
    "Akari",
    CHRONICLE_FIXED_FALLBACK_DECK,
    "Ren",
    CHRONICLE_FIXED_FALLBACK_DECK,
    () => 0,
    1_000,
  );
  state.phase = "main1";
  state.activeField = {
    cardId: "chronicle-field-volcano",
    fieldId: "volcano",
    owner: "p1",
  };
  const projection = projectMatchForViewer(state, "p1");
  const cardsById = Object.fromEntries(
    CHRONICLE_CARD_CATALOG.map((card) => [card.id, card]),
  ) as Record<string, ChronicleDisplayCard>;

  const html = renderToStaticMarkup(
    React.createElement(ChronicleDuelBoard, {
      state: projection,
      cardsById,
      playerAvatar: "/avatars/akari.webp",
      opponentAvatar: "/avatars/ren.webp",
      onAction: () => undefined,
    }),
  );

  assert.match(html, /Shinobi Journey Chronicle Showdown board/);
  assert.match(html, /OPPONENT FIELD/);
  assert.match(html, /YOUR FIELD/);
  assert.match(html, /OPPONENT DECK/);
  assert.match(html, /YOUR GRAVEYARD/);
  assert.match(html, /FIELD ZONE/);
  assert.match(html, /Volcano/);
  assert.match(html, /Fire \+300 ATK \| Wind -200 ATK/);
  assert.match(html, /chronicle\/fields\/volcano\.webp/);
  assert.match(html, /10,000 <small>HP<\/small>/);
  assert.match(html, /Akari portrait/);
  assert.match(html, /Ren portrait/);
  assert.match(html, /data-field="volcano"/);
  assert.match(html, /chronicle-atmosphere/);
  assert.match(html, /aria-label="How elements work"/);
  // The reader is now a contextual drawer instead of a permanently occupied
  // desktop column. The Field card itself remains the inspect trigger.
  assert.doesNotMatch(html, /chronicle-card-detail-panel open/);
  assert.doesNotMatch(html, /Life Points|>LP</);
  assert.equal((html.match(/Face-down Shinobi Journey card/g) ?? []).length, 5);
});

test("the element guide lists every matchup and says which rule is live", () => {
  const text = (activeFieldId?: "volcano") =>
    renderToStaticMarkup(React.createElement(ChronicleElementGuide, { activeFieldId }))
      .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const neutral = text();
  for (const pair of ["Fire beats Wind", "Wind beats Lightning", "Lightning beats Earth", "Earth beats Water", "Water beats Fire"])
    assert.ok(neutral.includes(pair), pair);
  assert.match(neutral, /the element wheel is on/);
  assert.match(neutral, /gets \+200 for that battle/);
  assert.match(neutral, /Volcano Fire \+300 ATK Wind -200 ATK/);
  assert.match(text("volcano"), /Volcano is active\. Fire Monsters have \+300 ATK and Wind Monsters have -200 ATK\. The element wheel is off/);
});

test("both Graveyard piles are buttons that open the pile reader", () => {
  const state = createMatch(
    "Akari",
    CHRONICLE_FIXED_FALLBACK_DECK,
    "Ren",
    CHRONICLE_FIXED_FALLBACK_DECK,
    () => 0,
    1_000,
  );
  state.phase = "main1";
  state.p1.graveyard.push(
    ...CHRONICLE_CARD_CATALOG.slice(0, 3).map((card) => card.id),
  );
  const cardsById = Object.fromEntries(
    CHRONICLE_CARD_CATALOG.map((card) => [card.id, card]),
  ) as Record<string, ChronicleDisplayCard>;

  const html = renderToStaticMarkup(
    React.createElement(ChronicleDuelBoard, {
      state: projectMatchForViewer(state, "p1"),
      cardsById,
      playerAvatar: "",
      opponentAvatar: "",
      onAction: () => undefined,
    }),
  );

  // Piles must be real buttons, not decorative divs — clicking one is the only
  // way to read what has been sent there.
  assert.match(
    html,
    /<button[^>]*aria-label="Open your Graveyard, 3 cards"/,
  );
  assert.match(
    html,
    /<button[^>]*aria-label="Open the opponent Graveyard, 0 cards"/,
  );
  // Singular/plural on the count, and the pile stays closed until clicked.
  state.p1.graveyard.length = 1;
  const singular = renderToStaticMarkup(
    React.createElement(ChronicleDuelBoard, {
      state: projectMatchForViewer(state, "p1"),
      cardsById,
      playerAvatar: "",
      opponentAvatar: "",
      onAction: () => undefined,
    }),
  );
  assert.match(singular, /aria-label="Open your Graveyard, 1 card"/);
  assert.doesNotMatch(singular, /chronicle-graveyard-modal/);
});

test("face-up opponent cards are inspectable and the acting indicator renders", () => {
  const state = createMatch(
    "Akari",
    CHRONICLE_FIXED_FALLBACK_DECK,
    "Ren",
    CHRONICLE_FIXED_FALLBACK_DECK,
    () => 0,
    1_000,
  );
  state.phase = "main1";
  const monsterId = CHRONICLE_CARD_CATALOG.find(
    (card) => card.cardClass === "monster",
  )!.id;
  state.p2.monsterZones[1] = {
    instanceId: "foe-m1",
    cardId: monsterId,
    owner: "p2",
    zoneIndex: 1,
    position: "attack",
    faceUp: true,
    summonedOnTurn: 1,
    lastPositionChangeTurn: 0,
    lastAttackTurn: 0,
    temporaryAttack: 0,
    temporaryDefense: 0,
  };
  const projection = projectMatchForViewer(state, "p1");
  const cardsById = Object.fromEntries(
    CHRONICLE_CARD_CATALOG.map((card) => [card.id, card]),
  ) as Record<string, ChronicleDisplayCard>;
  const html = renderToStaticMarkup(
    React.createElement(ChronicleDuelBoard, {
      state: projection,
      cardsById,
      aiActing: true,
      onAction: () => undefined,
    }),
  );
  // The Keeper's face-up monster renders as a clickable, inspectable zone.
  assert.match(html, /inspectable/);
  // Pacing indicator: opponent-is-acting chip pulses during the AI replay.
  assert.match(html, /chronicle-ai-acting/);
  assert.match(html, /Ren is acting/);
});

test("turn countdown renders only for timed PvP duels; forfeit requires arming", () => {
  const state = createMatch(
    "Akari",
    CHRONICLE_FIXED_FALLBACK_DECK,
    "Ren",
    CHRONICLE_FIXED_FALLBACK_DECK,
    () => 0,
    1_000,
  );
  state.phase = "main1";
  state.activePlayer = "p1";
  const projection = projectMatchForViewer(state, "p1");
  const cardsById = Object.fromEntries(
    CHRONICLE_CARD_CATALOG.map((card) => [card.id, card]),
  ) as Record<string, ChronicleDisplayCard>;
  const render = (timedTurns?: boolean) =>
    renderToStaticMarkup(
      React.createElement(ChronicleDuelBoard, {
        state: projection,
        cardsById,
        timedTurns,
        onAction: () => undefined,
      }),
    );
  const untimed = render();
  // AI duels have no enforced deadline, so no countdown pressure clock.
  assert.doesNotMatch(untimed, /\|\s*\d+s/);
  // First forfeit click only arms; the initial render never shows the confirm.
  assert.match(untimed, />Forfeit</);
  assert.doesNotMatch(untimed, /Confirm forfeit/);
  assert.match(untimed, /aria-label="Match options"/);
  assert.match(untimed, /Smart Phase Assist: Off/);
  assert.match(untimed, /chronicle-player-console/);
  assert.match(untimed, /chronicle-command-context/);
  // The rail reports phase state; players no longer select phases from it.
  assert.doesNotMatch(untimed, /chronicle-phase-jump/);
  assert.match(untimed, />Start attacking</);
  assert.match(untimed, />End turn</);
  const timed = render(true);
  assert.match(timed, /\|\s*\d+s/);
});

test("Smart Phase Assist never removes the manual battle-phase escape hatch", () => {
  const state = createMatch(
    "Akari",
    CHRONICLE_FIXED_FALLBACK_DECK,
    "Ren",
    CHRONICLE_FIXED_FALLBACK_DECK,
    () => 0,
    1_000,
  );
  state.phase = "battle";
  state.activePlayer = "p1";
  const cardsById = Object.fromEntries(
    CHRONICLE_CARD_CATALOG.map((card) => [card.id, card]),
  ) as Record<string, ChronicleDisplayCard>;
  const browserGlobal = globalThis as typeof globalThis & {
    window?: {
      localStorage: {
        getItem(key: string): string | null;
        setItem(key: string, value: string): void;
      };
    };
  };
  const originalWindow = browserGlobal.window;
  browserGlobal.window = {
    localStorage: {
      getItem: () => "on",
      setItem: () => undefined,
    },
  };
  try {
    const html = renderToStaticMarkup(
      React.createElement(ChronicleDuelBoard, {
        state: projectMatchForViewer(state, "p1"),
        cardsById,
        onAction: () => undefined,
      }),
    );
    assert.match(html, /Smart Phase Assist is opening Main Phase 2/);
    assert.match(
      html,
      /<button class="secondary">Finish attacking<\/button>/,
    );
  } finally {
    if (originalWindow === undefined) delete browserGlobal.window;
    else browserGlobal.window = originalWindow;
  }
});

test("a fresh duel opens with the Showdown splash; a resumed board does not", () => {
  const state = createMatch(
    "Akari",
    CHRONICLE_FIXED_FALLBACK_DECK,
    "Ren",
    CHRONICLE_FIXED_FALLBACK_DECK,
    () => 0,
    1_000,
  );
  const cardsById = Object.fromEntries(
    CHRONICLE_CARD_CATALOG.map((card) => [card.id, card]),
  ) as Record<string, ChronicleDisplayCard>;
  const render = () =>
    renderToStaticMarkup(
      React.createElement(ChronicleDuelBoard, {
        state: projectMatchForViewer(state, "p1"),
        cardsById,
        onAction: () => undefined,
      }),
    );
  const fresh = render();
  assert.match(fresh, /chronicle-splash intro/);
  assert.match(fresh, /takes the first turn/);
  // Animated HP readout still renders the full formatted value.
  assert.match(fresh, /10,000 <small>HP<\/small>/);
  state.turnNumber = 5;
  const resumed = render();
  assert.doesNotMatch(resumed, /chronicle-splash/);
});

test("structured events render a readable match timeline", () => {
  const state = createMatch(
    "Akari",
    CHRONICLE_FIXED_FALLBACK_DECK,
    "Ren",
    CHRONICLE_FIXED_FALLBACK_DECK,
    () => 0,
    1_000,
  );
  state.events?.push({
    id: "event-test",
    kind: "magic-activated",
    turnNumber: 1,
    at: 1_100,
    actor: "p1",
    cardId: "chronicle-medical-salve",
  });
  const cardsById = Object.fromEntries(
    CHRONICLE_CARD_CATALOG.map((card) => [card.id, card]),
  ) as Record<string, ChronicleDisplayCard>;
  const html = renderToStaticMarkup(
    React.createElement(ChronicleDuelBoard, {
      state: projectMatchForViewer(state, "p1"),
      cardsById,
      onAction: () => undefined,
    }),
  );
  assert.match(html, /Match timeline/);
  assert.match(html, /Akari activated Field Medicine/);
  assert.match(html, /Rules transcript/);
});

test("a timed board warns the duelist one missed turn from forfeiting, and tells their opponent", () => {
  // Two turns in a row left to run out forfeit a PvP duel
  // (shared/chronicle-duel.ts advanceExpiredChronicleTurn).
  const state = createMatch(
    "Akari",
    CHRONICLE_FIXED_FALLBACK_DECK,
    "Ren",
    CHRONICLE_FIXED_FALLBACK_DECK,
    () => 0,
    1_000,
  );
  state.phase = "main1";
  state.activePlayer = "p1";
  state.afkStrikes = { p1: 1 };
  const cardsById = Object.fromEntries(
    CHRONICLE_CARD_CATALOG.map((card) => [card.id, card]),
  ) as Record<string, ChronicleDisplayCard>;
  const render = (viewer: "p1" | "p2", timedTurns = true) =>
    renderToStaticMarkup(
      React.createElement(ChronicleDuelBoard, {
        state: projectMatchForViewer(state, viewer),
        cardsById,
        timedTurns,
        onAction: () => undefined,
      }),
    );
  assert.match(render("p1"), /You missed your last turn\. Miss this one too and you forfeit\./);
  assert.match(render("p2"), /Akari missed their last turn\. If they miss this one too, you win\./);
  assert.doesNotMatch(render("p1", false), /missed your last turn/, "an untimed (AI) board has no clock to warn about");
  state.afkStrikes = { p1: 0 };
  assert.doesNotMatch(render("p1"), /missed your last turn/, "acting cleared the streak");
});
