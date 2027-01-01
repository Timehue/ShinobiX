import { expect, test, type Page, type Route } from "@playwright/test";
import {
  CHRONICLE_FIXED_FALLBACK_DECK,
  applyAction,
  createMatch,
  projectMatchForViewer,
  type ChronicleActionIntent,
  type ChronicleFieldMonster,
} from "../../shared/chronicle-duel";
import { expectViewportSafe } from "./helpers/adaptive-assertions";
import { clickWithPendingDiagnostics } from "./helpers/pending-click-diagnostics";
import {
  expectUiAuditBoot,
  installUiAuditRuntime,
  uiAuditSave,
} from "./helpers/ui-audit-runtime";

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

test("Card Hall sends a ready player to the World Map without claiming the deck", async ({ page }) => {
  const save = uiAuditSave();
  save.character = { ...save.character, starterCardsClaimed: false };
  const runtime = await installUiAuditRuntime(page, save);
  await expectUiAuditBoot(page, runtime, "shinobiTiles");
  const invitation = page.getByRole("region", { name: "Card Hall", exact: true });
  await expect(invitation.getByRole("heading", { name: "Collect your first deck" })).toBeVisible();
  await expect(invitation).toContainText("Scribe Ihara");
  await expect(invitation).toContainText("sector 50");
  await expect(invitation.getByRole("button", { name: "Back" })).toBeVisible();
  await expect(page.locator(".chronicle-shell")).toHaveCount(0);
  await expectViewportSafe(page);
  await invitation.getByRole("button", { name: "Open the World Map" }).click();
  await expect(page.locator('.app-shell[data-screen="worldMap"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Find people", exact: true })).toBeVisible({ timeout: 45_000 });
  expect(runtime.serverSave().character?.starterCardsClaimed).toBe(false);
});

test("duel figures load on both sides and a missing back view uses the matching front", async ({ page }) => {
  const save = uiAuditSave();
  save.character = { ...save.character, starterCardsClaimed: true, cardClashTutorialVersion: 999 };
  const runtime = await installUiAuditRuntime(page, save);
  await page.addInitScript(() => localStorage.setItem("liteFx.v1", "0"));

  const deck = CHRONICLE_FIXED_FALLBACK_DECK;
  let duel = createMatch("AuditNinja", deck, "The Veiled Keeper", deck, () => 0);
  duel.turnNumber = 3;
  duel.activePlayer = "p1";
  duel.phase = "battle";
  const sage: ChronicleFieldMonster = {
    cardId: "story-wandering-sage", instanceId: "sage", owner: "p1", zoneIndex: 0,
    position: "attack", faceUp: true, summonedOnTurn: 1, lastPositionChangeTurn: 1,
    lastAttackTurn: 0, temporaryAttack: 0, temporaryDefense: 0,
  };
  duel.p1.monsterZones[0] = sage;
  duel.p1.monsterZones[1] = { ...sage, cardId: "legacy-first-steps", instanceId: "steps", zoneIndex: 1 };
  duel.p1.monsterZones[2] = { ...sage, cardId: "chronicle-kiln-door-keeper", instanceId: "kiln", zoneIndex: 2 };
  duel.p1.monsterZones[3] = { ...sage, cardId: "chronicle-crimson-weaver", instanceId: "weaver", zoneIndex: 3 };
  duel.p2.monsterZones[0] = { ...sage, cardId: "chronicle-shadow-double", instanceId: "double", owner: "p2" };
  duel.p2.monsterZones[1] = { ...sage, instanceId: "set", owner: "p2", zoneIndex: 1, faceUp: false, position: "defense" };
  duel.p2.monsterZones[2] = { ...sage, cardId: "tc-41", instanceId: "raccoon", owner: "p2", zoneIndex: 2 };
  duel.p2.monsterZones[3] = { ...sage, cardId: "chronicle-ripple-nautilus", instanceId: "nautilus", owner: "p2", zoneIndex: 3 };
  const matchId = "chronicle-figure-check";
  const session = () => ({ ...projectMatchForViewer(duel, "p1"), matchId, aiDifficulty: "medium" });
  await page.route("**/api/card-clash/sync-progression", route =>
    json(route, { granted: [], character: save.character, _saveVersion: runtime.currentVersion() }));
  await page.route("**/api/card-clash/ai-start", route =>
    json(route, { ok: true, matchId, session: session() }));
  await page.route("**/api/card-clash/ai-move", route => {
    const result = applyAction(duel, "p1", route.request().postDataJSON() as ChronicleActionIntent);
    if (!result.ok) return json(route, result, 400);
    duel = result.state;
    return json(route, { ok: true, matchId, session: session() });
  });
  await page.route("**/chronicle/figures/legacy-first-steps-painted-v2-back.webp", route => route.abort());

  await expectUiAuditBoot(page, runtime, "shinobiTiles");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Start Showdown vs AI" }).click();
  const owned = page.getByLabel("Your Monster Zones", { exact: true });
  const opposing = page.getByLabel("Opponent Monster Zones", { exact: true });
  for (const [row, file] of [
    [owned, "story-wandering-sage-painted-v2-back.webp"],
    [owned, "legacy-first-steps-painted-v2.webp"],
    [owned, "chronicle-kiln-door-keeper-painted-v2-back.webp"],
    [owned, "chronicle-crimson-weaver-painted-v2-back.webp"],
    [opposing, "chronicle-shadow-double-painted-v2.webp"],
    [opposing, "chronicle-ripple-nautilus-painted-v2.webp"],
  ] as const) {
    const sprite = `.chronicle-figure-wrap.loaded img[src="/chronicle/figures/${file}"]`;
    await expect(row.locator(sprite)).toBeVisible();
    const zone = row.locator(".monster-zone").filter({ has: page.locator(sprite) });
    await expect(zone.locator(".chronicle-card.compact")).toHaveCSS("opacity", "0");
  }
  await expect(opposing.locator(".defense-position .chronicle-card.compact")).toBeVisible();
  await expect(opposing.locator(".defense-position .chronicle-figure")).toHaveCount(0);
  const original = page.viewportSize();
  for (const [width, height] of [[1024, 650], [1366, 768], [901, 720], [390, 844], [844, 390], [769, 360]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.locator(".chronicle-playmat").evaluate(mat => {
      const bounds = (selector: string) => mat.querySelector(selector)!.getBoundingClientRect();
      const opponent = bounds(".opponent.backrow");
      const player = bounds(".player.backrow");
      const strip = bounds(".chronicle-field-divider");
      const board = mat.getBoundingClientRect();
      const overlaps: string[] = [];
      if (opponent.top < board.top - 1 || player.bottom > board.bottom + 1) overlaps.push("back row outside mat");
      // On touchscreens the full app can reserve a larger button than its grid track.
      // Check the actual hit areas as well as the art.
      for (const button of mat.querySelectorAll<HTMLElement>(".chronicle-zone-row .chronicle-zone")) {
        const row = button.closest(".chronicle-zone-row")!.getBoundingClientRect();
        const hit = button.getBoundingClientRect();
        if (hit.top < row.top - 1 || hit.bottom > row.bottom + 1)
          overlaps.push("zone extends past its row " + button.getAttribute("aria-label"));
      }
      if (document.querySelector<HTMLElement>(".screen-hint-shinobiTiles")?.offsetWidth)
        overlaps.push("Hall tip covers duel actions");
      const figures = mat.querySelectorAll<HTMLImageElement>(".chronicle-figure-wrap.loaded img.chronicle-figure");
      if (figures.length < 6) overlaps.push("figures missing");
      for (const img of figures) {
        const mine = img.closest(".chronicle-zone-row")?.classList.contains("player");
        const top = mine ? strip.bottom : opponent.bottom;
        const bottom = mine ? player.top : strip.top;
        const rect = img.getBoundingClientRect();
        if (rect.height <= 0 || rect.top < top - 3 || rect.bottom > bottom + 3)
          overlaps.push(img.src + " at " + rect.top + "–" + rect.bottom + " outside " + top + "–" + bottom);
      }
      return overlaps;
    }), { message: `${width}x${height} standing figures must leave both back rows and the field readable` }).toEqual([]);
  }
  if (original) await page.setViewportSize(original);
  await page.getByRole("button", { name: /Choose attacker in your Monster Zone 2/ }).click();
  await Promise.all([
    owned.locator('.chronicle-card-ghost.figure.destroyed[style*="legacy-first-steps-painted-v2.webp"]').waitFor({ state: "attached" }),
    page.getByRole("button", { name: /Attack opponent Monster Zone 3/ }).click(),
  ]);
  expect(duel.p1.monsterZones[1]).toBeNull();
});

test("Reanimation and Guardian's Reversal resolve from their duel controls", async ({ page }) => {
  // This flow boots the client, opens a modal, then sends several duel moves.
  // On desktop WebKit under the full suite, that can exceed the default 45s.
  test.setTimeout(90_000);
  const save = uiAuditSave();
  save.character = { ...save.character, starterCardsClaimed: true, cardClashTutorialVersion: 999 };
  const runtime = await installUiAuditRuntime(page, save);
  const deck = CHRONICLE_FIXED_FALLBACK_DECK;
  const matchId = "chronicle-expansion-playtest";
  let duel = createMatch("AuditNinja", deck, "The Veiled Keeper", deck, () => 0);
  duel.turnNumber = 3;
  duel.activePlayer = "p1";
  duel.phase = "main1";
  duel.p1.hand = ["chronicle-reanimation-jutsu"];
  duel.p1.graveyard = ["chronicle-recon-scroll", "tc-41"];
  duel.p1.monsterZones[0] = {
    instanceId: "expansion-attacker", cardId: "chronicle-cindercrest-quail",
    owner: "p1", zoneIndex: 0, position: "attack", faceUp: true,
    summonedOnTurn: 1, lastPositionChangeTurn: 1, lastAttackTurn: 0,
    temporaryAttack: 0, temporaryDefense: 0,
  };
  duel.p1.magicTrapZones[0] = {
    instanceId: "expansion-protector", cardId: "chronicle-guardians-reversal",
    owner: "p1", zoneIndex: 0, faceUp: false, setOnTurn: 1,
  };
  duel.p2.magicTrapZones[0] = {
    instanceId: "expansion-targeting-snare", cardId: "chronicle-explosive-tag",
    owner: "p2", zoneIndex: 0, faceUp: false, setOnTurn: 1,
  };

  const session = () => ({ ...projectMatchForViewer(duel, "p1"), matchId, aiDifficulty: "medium" });
  await page.route("**/api/card-clash/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/card-clash/sync-progression") {
      return json(route, { granted: [], character: save.character, _saveVersion: runtime.currentVersion() });
    }
    if (path === "/api/card-clash/ai-start") return json(route, { ok: true, matchId, session: session() });
    if (path === "/api/card-clash/ai-move") {
      const intent = route.request().postDataJSON() as ChronicleActionIntent;
      const result = applyAction(duel, "p1", intent);
      if (!result.ok) return json(route, { ok: false, error: result.error }, 400);
      duel = result.state;
      if (duel.responseWindow?.responder === "p2") {
        const response = applyAction(duel, "p2", { action: "activate-trap", zoneIndex: 0 });
        if (!response.ok) return json(route, { ok: false, error: response.error }, 400);
        duel = response.state;
      }
      return json(route, { ok: true, matchId, session: session() });
    }
    return json(route, { ok: false, error: "Unexpected Chronicle playtest route." }, 404);
  });

  await expectUiAuditBoot(page, runtime, "shinobiTiles");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Start Showdown vs AI" }).click();
  await page.getByRole("button", { name: /^Reanimation Jutsu\./ }).click();
  const activate = page.getByRole("button", { name: "Activate Jutsu", exact: true });
  await expect(activate).toBeDisabled();
  await page.getByRole("button", { name: /^Open (your )?Graveyard/ }).first().click();
  await page.getByRole("button", { name: "Choose Blue Blade Raccoon", exact: true }).click();
  await expect(activate).toBeEnabled();
  await activate.click();
  await expect.poll(() => duel.p1.monsterZones[1]?.cardId, { timeout: 20_000 }).toBe("tc-41");
  await page.getByRole("button", { name: "Start attacking" }).click();
  await page.getByRole("button", { name: /Choose attacker in your Monster Zone 1/ }).click();
  await page.getByRole("button", { name: /^Direct attack/ }).click();

  const response = page.getByRole("group", { name: "Snare response" });
  await expect(response).toContainText("A Snare targets your Monster");
  await response.getByRole("button", { name: "Activate Guardian's Reversal" }).click();
  await expect(response).toBeHidden();
  expect(duel.responseWindow).toBeNull();
  expect(duel.p1.monsterZones[0]?.cardId).toBe("chronicle-cindercrest-quail");
  expect(duel.p2.lifePoints).toBe(8_900);
});

type Rect = {
  top: number;
  right: number;
  bottom: number;
  left: number;
  width: number;
  height: number;
};

type DuelLayout = {
  viewport: { width: number; height: number };
  document: { width: number; height: number; scrollWidth: number; scrollHeight: number };
  table: Rect;
  playmat: Rect;
  console: Rect;
  hand: Rect;
  dock: Rect;
  logToggle: Rect;
  firstAction: Rect;
  firstHandCard: Rect;
  firstZone: Rect;
  roomBanner: Rect;
  roomAction: Rect;
  diagnostics: Record<string, unknown>;
};

async function measureDuel(page: Page): Promise<DuelLayout> {
  return page.locator(".chronicle-table").evaluate((table) => {
    const required = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector);
      if (!element) throw new Error(`Missing duel surface: ${selector}`);
      return element;
    };
    const rect = (element: Element): Rect => {
      const value = element.getBoundingClientRect();
      return {
        top: value.top,
        right: value.right,
        bottom: value.bottom,
        left: value.left,
        width: value.width,
        height: value.height,
      };
    };
    const shell = required(".chronicle-shell--duel-active");
    const center = required(".center-game");
    const tableStyle = getComputedStyle(table);
    const shellStyle = getComputedStyle(shell);
    const centerStyle = getComputedStyle(center);
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      document: {
        width: document.documentElement.clientWidth,
        height: document.documentElement.clientHeight,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
      },
      table: rect(table),
      playmat: rect(required(".chronicle-playmat")),
      console: rect(required(".chronicle-player-console")),
      hand: rect(required(".chronicle-hand")),
      dock: rect(required(".chronicle-command-dock")),
      logToggle: rect(required(".chronicle-log summary")),
      firstAction: rect(required(".chronicle-command-dock button")),
      firstHandCard: rect(required(".chronicle-hand .chronicle-card")),
      firstZone: rect(required(".chronicle-playmat .chronicle-zone")),
      roomBanner: rect(required(".chronicle-room-banner")),
      roomAction: rect(required(".chronicle-room-banner__actions button")),
      diagnostics: {
        shellRect: rect(shell),
        centerRect: rect(center),
        tableHeight: tableStyle.height,
        tableMinHeight: tableStyle.minHeight,
        tableMaxHeight: tableStyle.maxHeight,
        tableGridRows: tableStyle.gridTemplateRows,
        shellHeight: shellStyle.height,
        shellPadding: shellStyle.padding,
        shellDisplay: shellStyle.display,
        centerHeight: centerStyle.height,
        centerPadding: centerStyle.padding,
        centerOverflow: centerStyle.overflow,
      },
    };
  });
}

function expectContained(rect: Rect, viewport: { width: number; height: number }, label: string) {
  expect(rect.left, `${label} starts outside the viewport`).toBeGreaterThanOrEqual(-1);
  expect(rect.top, `${label} starts above the viewport`).toBeGreaterThanOrEqual(-1);
  expect(rect.right, `${label} ends outside the viewport`).toBeLessThanOrEqual(viewport.width + 1);
  expect(rect.bottom, `${label} ends below the viewport`).toBeLessThanOrEqual(viewport.height + 1);
}

async function checkMatchOptions(page: Page) {
  const trigger = page.getByRole("button", { name: "Match options", exact: true });
  const popup = page.locator("#chronicle-match-options");
  const assist = popup.getByRole("button", { name: /Smart Phase Assist/ });
  const forfeit = popup.getByRole("button", { name: "Forfeit", exact: true });
  await trigger.click();
  await expect(assist).toBeFocused();
  // The console scrolls separately on wide phones. A visible rectangle can
  // still be clipped there or covered by the fixed command bar.
  await expect.poll(() => popup.evaluate((menu) => {
    const box = menu.getBoundingClientRect();
    const dock = document.querySelector(".chronicle-command-dock")!.getBoundingClientRect();
    return box.top >= 0 && box.left >= 0 && box.right <= innerWidth && box.bottom <= dock.top &&
      [...menu.parentElement!.querySelectorAll("button")].every((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return width >= 48 && height >= 48 &&
          button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      });
  })).toBe(true);
  const initial = await assist.getAttribute("aria-pressed");
  await assist.click();
  await expect(assist).toHaveAttribute("aria-pressed", initial === "true" ? "false" : "true");
  await assist.click();
  await forfeit.click();
  await expect(popup.getByRole("button", { name: "Confirm forfeit?" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await expect(forfeit).toBeVisible();
  await trigger.click();
  await expect(popup).toBeHidden();
}

test("Card Hall AI showdown stays wired and comfortably sized across the device matrix", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const save = uiAuditSave();
  save.character = {
    ...save.character,
    starterCardsClaimed: true,
    cardClashTutorialVersion: 999,
  };
  const runtime = await installUiAuditRuntime(page, save);

  const matchId = "chronicle-layout-audit";
  let projection = {
    rulesVersion: 10,
    turnNumber: 1,
    firstPlayer: "p1",
    activePlayer: "p1",
    phase: "main1",
    normalSummonUsed: false,
    status: "active",
    winner: null,
    viewerSide: "p1",
    activeField: null,
    responseWindow: null,
    p1: {
      name: "AuditNinja",
      lifePoints: 8_000,
      deckCount: 34,
      handCount: 6,
      hand: ["tc-01", "tc-02", "tc-02", "tc-03", "tc-04", "tc-05"],
      monsterZones: [null, null, null, null, null],
      magicTrapZones: [null, null, null, null, null],
      graveyard: [],
    },
    p2: {
      name: "The Veiled Keeper",
      lifePoints: 8_000,
      deckCount: 35,
      handCount: 5,
      monsterZones: [null, null, null, null, null],
      magicTrapZones: [null, null, null, null, null],
      graveyard: [],
    },
    log: [
      "AuditNinja and The Veiled Keeper draw five cards.",
      "AuditNinja takes the first turn and enters Main Phase 1.",
    ],
    events: [],
    turnStartedAt: 1_800_000,
  };
  const startBodies: Array<Record<string, unknown>> = [];
  const moveBodies: Array<Record<string, unknown>> = [];
  const session = () => ({
    ...projection,
    matchId,
    aiDifficulty: "medium" as const,
    aiDeckName: "Veiled Keeper Founding Deck",
  });

  await page.route("**/api/card-clash/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/card-clash/sync-progression") {
      return json(route, {
        granted: [],
        character: save.character,
        _saveVersion: runtime.currentVersion(),
      });
    }
    if (path === "/api/card-clash/ai-start") {
      startBodies.push(route.request().postDataJSON() as Record<string, unknown>);
      return json(route, { ok: true, matchId, session: session() });
    }
    if (path === "/api/card-clash/ai-move") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      moveBodies.push(body);
      if (body.action === "enter-end-phase") {
        projection = { ...projection, phase: "end" };
      }
      return json(route, { ok: true, matchId, session: session() });
    }
    return json(route, { ok: false, error: "Unexpected Chronicle audit route." }, 404);
  });

  await expectUiAuditBoot(page, runtime, "shinobiTiles");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Start Showdown vs AI" }).click();

  const shell = page.locator(".chronicle-shell--duel-active");
  await expect(shell).toBeVisible();
  await expect(page.locator(".chronicle-table")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "End turn" })).toBeEnabled();
  expect(startBodies).toHaveLength(1);
  expect(startBodies[0]?.playerName).toBe("AuditNinja");
  expect(startBodies[0]?.difficulty).toBe("medium");
  expect(startBodies[0]?.deck).toEqual(expect.any(Array));
  expect((startBodies[0]?.deck as unknown[]).length).toBe(40);

  const matrix = [
    { width: 1366, height: 768 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 320, height: 568 },
    { width: 360, height: 640 },
    { width: 375, height: 667 },
    { width: 412, height: 915 },
    { width: 430, height: 932 },
    { width: 844, height: 390 },
    { width: 915, height: 412 },
  ];
  for (const viewport of matrix) {
    await page.setViewportSize(viewport);
    // Measure the SETTLED layout: every bound below runs inside the retry, not
    // once after it. Firefox/WebKit can expose the new viewport, and pass the
    // viewport-safety check, a frame before the table and hand finish
    // reflowing. Measured once, that read a 712px table at 1366x768 and 52.93px
    // hand cards at 390x844 (settled: 57.23px). It hit about 1 run in 3 on
    // Firefox with reduced motion. Each bound must still hold for the final,
    // settled layout.
    await expect(async () => {
      await expectViewportSafe(page, {
        horizontalScrollers: [".chronicle-hand"],
        overlays: [".chronicle-card-detail-panel"],
      });
      const layout = await measureDuel(page);
      expect(layout.document.scrollWidth).toBeLessThanOrEqual(layout.document.width + 1);
      expect(layout.document.scrollHeight).toBeLessThanOrEqual(layout.document.height + 1);
      expect(layout.table.height, JSON.stringify(layout.diagnostics, null, 2))
        .toBeGreaterThanOrEqual(viewport.height - 10);
      const phone = viewport.width <= 900 || (viewport.height <= 500 && viewport.width <= 960);
      if (!phone) {
        expectContained(layout.table, viewport, "duel table");
        expectContained(layout.playmat, viewport, "playmat");
        expectContained(layout.console, viewport, "player console");
        expectContained(layout.firstAction, viewport, "first command");
      }
      expectContained(layout.roomAction, viewport, "return-to-hall action");
      expect(layout.roomAction.top, "return-to-hall action starts above its banner")
        .toBeGreaterThanOrEqual(layout.roomBanner.top - 1);
      expect(layout.roomAction.bottom, "return-to-hall action ends below its banner")
        .toBeLessThanOrEqual(layout.roomBanner.bottom + 1);

      const compact = phone;
      expect(
        layout.firstHandCard.width,
        `${viewport.width}x${viewport.height} hand-card width`,
      ).toBeGreaterThanOrEqual(compact ? 88 : 62);
      expect(
        layout.firstZone.width,
        `${viewport.width}x${viewport.height} field-zone width`,
      ).toBeGreaterThanOrEqual(compact ? 44 : 60);
      expect(layout.firstAction.height).toBeGreaterThanOrEqual(compact ? 44 : 30);
      expect(layout.logToggle.height, "the whole log label is interactive").toBeGreaterThanOrEqual(compact ? 44 : 24);
      expect(layout.roomAction.height).toBeGreaterThanOrEqual(compact ? 48 : 22);
      expect(layout.hand.height).toBeGreaterThan(layout.firstHandCard.height * 0.8);
      expect(layout.dock.left).toBeLessThanOrEqual(layout.firstAction.left + 1);
    }).toPass({ timeout: 10_000 });
  }

  for (const [width, height] of [[1024, 720], [844, 390], [738, 320], [568, 320]]) {
    await page.setViewportSize({ width, height });
    await checkMatchOptions(page);
  }
  expect(moveBodies).toHaveLength(0);

  await page.setViewportSize({ width: 390, height: 844 });
  const log = page.locator(".chronicle-log summary");
  await log.focus();
  await expect.poll(() => log.evaluate(node => {
    const box = node.getBoundingClientRect();
    const dock = document.querySelector(".chronicle-command-dock")!.getBoundingClientRect();
    return box.bottom <= dock.top && node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + 12));
  })).toBe(true);
  await log.press("Enter");
  await expect(page.locator(".chronicle-log")).toHaveJSProperty("open", true);
  await log.press("Enter");
  await expect(page.locator(".chronicle-log")).toHaveJSProperty("open", false);

  for (const size of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    const elementHelp = page.getByRole("button", { name: "How elements work" });
    const elements = page.getByRole("dialog", { name: "How elements work" });
    await elementHelp.click();
    await expect(elements).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(elements).toHaveCount(0);
    // Safari never focuses a button on a mouse click, so only a keyboard open
    // has a place to return focus to.
    await elementHelp.focus();
    await elementHelp.press("Enter");
    await expect(elements).toContainText("the element wheel is on");
    await expectViewportSafe(page, { horizontalScrollers: [".chronicle-hand"], overlays: [".chronicle-card-detail-panel"] });
    await page.keyboard.press("Escape");
    await expect(elements).toHaveCount(0);
    await expect(elementHelp).toBeFocused();
  }

  const firstCard = page.locator(".chronicle-hand .chronicle-card").first();
  await firstCard.click();
  await expect(firstCard).toHaveAttribute("aria-pressed", "true");
  await firstCard.click();
  await expect(page.getByRole("dialog", { name: "Training Dummy card details" })).toBeVisible();
  await page.getByRole("button", { name: "Close card details" }).click();

  await page.setViewportSize({ width: 1366, height: 768 });
  await page.getByRole("button", { name: "End turn" }).click();
  await expect(page.locator(".chronicle-phase-rail [aria-current='step']")).toContainText("End");
  expect(moveBodies.at(-1)).toMatchObject({ matchId, action: "enter-end-phase" });
  expect(pageErrors).toEqual([]);
});

/* The layout matrix above only ever sees Main Phase 1. The three surfaces a
   duel actually turns on were never measured: the Snare response dock, attack
   targeting with its battle preview, and the result. */
for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 768 }]) {
  test(`Snare response, battle preview and result stay usable at ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.setViewportSize(viewport);
    const save = uiAuditSave();
    save.character = { ...save.character, starterCardsClaimed: true, cardClashTutorialVersion: 999 };
    const runtime = await installUiAuditRuntime(page, save);

    const matchId = "chronicle-turning-points";
    const monster = (owner: "p1" | "p2", cardId: string, attack: number, defense: number, level: number, canAttack = false) => ({
      instanceId: `${owner}-${cardId}`, owner, zoneIndex: 0, position: "attack", faceUp: true,
      cardId, attack, defense, level,
      ...(owner === "p1" ? { canAttack, canFlipSummon: false, canChangePosition: false, canTribute: true } : {}),
    });
    const side = (name: string, monsters: unknown[], extra: Record<string, unknown> = {}) => ({
      name, lifePoints: 8_000, deckCount: 30, handCount: 2,
      monsterZones: [...monsters, null, null, null, null].slice(0, 5),
      magicTrapZones: [null, null, null, null, null], graveyard: [], ...extra,
    });
    const base = {
      rulesVersion: 10, firstPlayer: "p1", normalSummonUsed: true, status: "active", winner: null,
      viewerSide: "p1", activeField: null, events: [], turnStartedAt: Date.now(),
      log: ["The Veiled Keeper declares an attack."],
    };
    // Stage 1: the Keeper attacks and our set Snare may answer.
    let projection: Record<string, unknown> = {
      ...base, turnNumber: 4, activePlayer: "p2", phase: "battle",
      responseWindow: { id: "rw-1", trigger: "onAttackDeclared", responder: "p1", expiresAt: Date.now() + 120_000, eligibleZoneIndexes: [0] },
      p1: side("AuditNinja", [monster("p1", "tc-03", 2000, 2100, 5)], {
        hand: ["tc-01", "tc-02"],
        magicTrapZones: [{ instanceId: "p1-snare", owner: "p1", zoneIndex: 0, faceUp: false, cardId: "chronicle-smoke-bomb" }, null, null, null, null],
      }),
      p2: side("The Veiled Keeper", [monster("p2", "tc-09", 2600, 2500, 7)]),
    };
    const moves: string[] = [];
    await page.route("**/api/card-clash/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/card-clash/sync-progression") {
        return json(route, { granted: [], character: save.character, _saveVersion: runtime.currentVersion() });
      }
      const session = () => ({ ...projection, matchId, aiDifficulty: "medium", aiDeckName: "Veiled Keeper Founding Deck" });
      if (path === "/api/card-clash/ai-start") return json(route, { ok: true, matchId, session: session() });
      if (path === "/api/card-clash/ai-move") {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        moves.push(String(body.action));
        if (body.action === "pass-response") {
          // Stage 2: our turn, Battle Phase, a weaker Monster across the field.
          projection = {
            ...base, turnNumber: 5, activePlayer: "p1", phase: "battle", responseWindow: null,
            log: ["AuditNinja enters the Battle Phase."],
            p1: side("AuditNinja", [monster("p1", "tc-03", 2000, 2100, 5, true)], { hand: ["tc-01", "tc-02"] }),
            p2: side("The Veiled Keeper", [monster("p2", "tc-01", 300, 800, 1)]),
          };
        } else if (body.action === "attack") {
          // Stage 3: the attack ends the duel. With no typed events the board
          // announces the result directly instead of waiting for a finishing
          // effect to play.
          projection = {
            ...(projection as object), status: "complete", winner: "p1", events: undefined,
            p2: { ...(projection.p2 as object), lifePoints: 0, monsterZones: [null, null, null, null, null] },
            log: ["Stone Turtle destroys Training Dummy.", "AuditNinja wins the Showdown."],
          };
        }
        return json(route, { ok: true, matchId, session: session() });
      }
      return json(route, { ok: false, error: "Unexpected Chronicle audit route." }, 404);
    });

    await expectUiAuditBoot(page, runtime, "shinobiTiles");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Start Showdown vs AI" }).click();

    const dock = page.getByRole("group", { name: "Snare response" });
    await expect(dock).toBeVisible({ timeout: 10_000 });
    await expect(dock.getByRole("button", { name: "Activate Smoke Bomb" })).toBeVisible();
    await expect(async () => {
      await expectViewportSafe(page, { horizontalScrollers: [".chronicle-hand"], overlays: [".chronicle-card-detail-panel"] });
      const box = await dock.boundingBox();
      expect(box).not.toBeNull();
      expectContained({ ...box!, top: box!.y, left: box!.x, right: box!.x + box!.width, bottom: box!.y + box!.height }, viewport, "Snare response dock");
    }).toPass({ timeout: 10_000 });
    await clickWithPendingDiagnostics(dock.getByRole("button", { name: "Pass · Continue" }), testInfo, {
      stage: "snare-pass", locatorDescription: "Snare response: Pass · Continue", moves,
    });

    await clickWithPendingDiagnostics(page.getByRole("button", { name: /Choose attacker in your Monster Zone 1/ }), testInfo, {
      stage: "choose-attacker", locatorDescription: "Choose attacker in your Monster Zone 1", moves,
    });
    const target = page.getByRole("button", { name: /Attack opponent Monster Zone 1: Training Dummy/ });
    await expect(target).toBeVisible();
    const preview = page.locator("#chronicle-target-preview-0");
    await expect(preview).toContainText("BREAK");
    await expect(async () => {
      await expectViewportSafe(page, { horizontalScrollers: [".chronicle-hand"], overlays: [".chronicle-card-detail-panel"] });
      const box = await preview.boundingBox();
      expect(box).not.toBeNull();
      expectContained({ ...box!, top: box!.y, left: box!.x, right: box!.x + box!.width, bottom: box!.y + box!.height }, viewport, "battle preview");
    }).toPass({ timeout: 10_000 });
    await clickWithPendingDiagnostics(target, testInfo, {
      stage: "attack-target", locatorDescription: "Attack opponent Monster Zone 1: Training Dummy", moves,
    });

    await expect(page.getByRole("heading", { name: "Victory" })).toBeVisible({ timeout: 15_000 });
    expect(moves).toEqual(["pass-response", "attack"]);
    expect(pageErrors).toEqual([]);
  });
}

test.describe("Card Clash motion", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  async function chooseMonster(page: Page) {
    test.setTimeout(90_000);
    const save = uiAuditSave();
    save.character = { ...save.character, starterCardsClaimed: true, cardClashTutorialVersion: 999 };
    const runtime = await installUiAuditRuntime(page, save);
    await page.addInitScript(() => localStorage.setItem("liteFx.v1", "0"));
    const deck = CHRONICLE_FIXED_FALLBACK_DECK;
    let duel = createMatch("AuditNinja", deck, "The Veiled Keeper", deck, () => 0);
    duel.turnNumber = 4;
    duel.activePlayer = "p1";
    duel.phase = "main1";
    duel.p1.hand = ["tc-01"];
    const session = () => ({ ...projectMatchForViewer(duel, "p1"), matchId: "motion-table", aiDifficulty: "medium" });
    await page.route("**/api/card-clash/**", async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/sync-progression")) return json(route, { granted: [], character: save.character, _saveVersion: runtime.currentVersion() });
      if (path.endsWith("/ai-start")) return json(route, { ok: true, session: session(), matchId: "motion-table" });
      if (path.endsWith("/ai-move")) {
        const result = applyAction(duel, "p1", route.request().postDataJSON() as ChronicleActionIntent);
        if (!result.ok) return json(route, result, 400);
        duel = result.state;
        return json(route, { ok: true, session: session(), aiSteps: [session()], matchId: "motion-table" });
      }
      return json(route, { ok: false }, 404);
    });
    await expectUiAuditBoot(page, runtime, "shinobiTiles");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.getByRole("button", { name: "Start Showdown vs AI" }).click();
    await page.locator(".chronicle-hand .chronicle-card").first().click();
    await page.locator(".monster-zone.placement-open").first().click();
  }

  test("a face-down Defense set shows only the traveling back and keeps the recap private", async ({ page }) => {
    await chooseMonster(page);
    const placement = page.evaluate(() => new Promise<string[]>((resolve) => {
      const events = new Set<string>();
      const forbidden = ".chronicle-summon-cut-in, .chronicle-effect-stage, .chronicle-wake, .chronicle-figure, .chronicle-zone.fx-arrive, .chronicle-zone.fx-summoned, .chronicle-zone.fx-awaiting, .chronicle-cinema:not([hidden]), .monster-zone .chronicle-card:not(.back)";
      const observer = new MutationObserver(records => {
        for (const record of records) for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          if (node.matches(forbidden) || node.querySelector(forbidden)) events.add("reveal");
          if (node.matches(".chronicle-card-flight.set")) {
            if (node.children.length || !getComputedStyle(node).backgroundImage.includes("card-back.webp"))
              events.add("face in flight");
            events.add("back");
          }
        }
        if (document.querySelector(forbidden)) events.add("reveal");
        if (events.has("back") && !document.querySelector(".chronicle-card-flight, [data-placing]")) {
          observer.disconnect();
          resolve([...events]);
        }
      });
      observer.observe(document.body, { attributes: true, childList: true, subtree: true });
      setTimeout(() => { observer.disconnect(); resolve(["unfinished"]); }, 10_000);
    }));
    await page.locator(".summon-defense").click();
    expect(await placement).toEqual(["back"]);
    const zone = page.locator(".monster-zone[data-face-down]").first();
    await expect(zone.locator(".chronicle-card.back")).toBeVisible();
    await expect(zone).toHaveAccessibleName(/face-down Monster/);
    const viewport = page.viewportSize()!;
    for (const size of [{ width: 769, height: 360 }, { width: 900, height: 718 }, viewport]) {
      await page.setViewportSize(size);
      await expect.poll(() => zone.evaluate(el => {
        const back = el.querySelector(".chronicle-card.back")!.getBoundingClientRect();
        const label = el.querySelector(":scope > small")!.getBoundingClientRect();
        const slot = el.getBoundingClientRect();
        const gap = label.top - back.bottom;
        return back.width > back.height && gap > 0 && gap < 11 &&
          Math.abs(back.left + back.width / 2 - slot.left - slot.width / 2) < 4;
      })).toBe(true);
    }
    await page.locator(".chronicle-recap-trigger").click();
    const recap = page.locator(".chronicle-recap-modal");
    await expect(recap).toContainText("set a Monster face-down");
    await expect(recap).not.toContainText("Training Dummy");
    await expect(recap.getByRole("button", { name: "Read card" })).toHaveCount(0);
  });

  test("a summon reserves a full second for the name and releases its zone", async ({ page }) => {
    await chooseMonster(page);
    const timing = page.evaluate(() => new Promise<number[]>((resolve) => {
      const observer = new MutationObserver(() => {
        const scene = document.querySelector(".chronicle-summon-cut-in");
        const name = scene?.querySelector("strong");
        if (!scene || !name) return;
        const enter = parseFloat(getComputedStyle(name).animationDuration) * 1000;
        const exit = parseFloat(getComputedStyle(scene).animationDelay) * 1000;
        observer.disconnect();
        const caption = name.getAttribute("data-caption");
        const canvas = document.querySelector<HTMLCanvasElement>(".chronicle-cinema");
        const safe = !canvas || (canvas.getAttribute("aria-hidden") === "true" && getComputedStyle(canvas).pointerEvents === "none");
        resolve([enter, Math.round(exit - enter), document.querySelectorAll(".chronicle-summon-cut-in").length,
          Number(caption?.includes("ATK")), Number(safe)]);
      });
      observer.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => { observer.disconnect(); resolve([]); }, 10_000);
    }));
    await page.locator(".summon-attack").click();
    expect(await timing).toEqual([200, 1000, 1, 1, 1]);
    await expect(page.locator(".chronicle-summon-cut-in")).toHaveCount(0);
    await expect(page.locator(".chronicle-zone.fx-awaiting")).toHaveCount(0);
    await expect(page.locator(".chronicle-table[data-cinema], .chronicle-cinema:not([hidden])")).toHaveCount(0);
  });
});
