import { expect, test, type Route } from "@playwright/test";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";
import { CHRONICLE_FIXED_FALLBACK_DECK, createMatch, projectMatchForViewer } from "../../shared/chronicle-duel";
import type { KeeperPathRecord, KeeperRun } from "../../shared/keeper-path-contract";

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const opponent = (name: string) => ({ key: "ai:easy", name, title: "Keeper of the Path", deckName: "Founding Deck", difficulty: "easy" as const });
function freshRun(): KeeperRun {
  return {
    runId: "run-e2e", seed: 7, position: null, current: null, resolve: 2, boons: {}, boonOffer: null, status: "active",
    deck: [], wins: 1, battleProofs: [], startedAt: 1,
    nodes: [
      { id: "a0r0n0", act: 0, row: 0, index: 0, kind: "fight", opponent: opponent("Tovin"), links: ["a0r1n0", "a0r1n1"] },
      { id: "a0r1n0", act: 0, row: 1, index: 0, kind: "shrine", links: ["a0boss"] },
      { id: "a0r1n1", act: 0, row: 1, index: 1, kind: "elite", opponent: opponent("Ansel"), links: ["a0boss"] },
      { id: "a0boss", act: 0, row: 3, index: 0, kind: "boss", opponent: opponent("Sela"), links: [] },
    ],
  };
}

test("Keeper's Path opens in the Play tab, offers boons at a Shrine and asks the server for its duel", async ({ page }, testInfo) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" && /two children with the same key/.test(message.text())) pageErrors.push(message.text());
  });
  const save = uiAuditSave();
  save.character = { ...save.character, starterCardsClaimed: true, cardClashTutorialVersion: 999 };
  const runtime = await installUiAuditRuntime(page, save);

  let run: KeeperRun = { ...freshRun(), position: "a0r0n0" };
  const keeperBodies: Array<Record<string, unknown>> = [];
  const startBodies: Array<Record<string, unknown>> = [];
  await page.route("**/api/card-clash/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    if (path === "/api/card-clash/sync-progression") return json(route, { ok: true, granted: [], character: save.character, _saveVersion: runtime.currentVersion() });
    if (path === "/api/card-clash/keeper-run") {
      keeperBodies.push(body);
      if (body.action === "choose-node" && body.nodeId === "a0r1n0") run = { ...run, position: "a0r1n0", boonOffer: ["reserve", "insight", "pressure"] };
      if (body.action === "choose-boon") run = { ...run, boonOffer: null, boons: { [String(body.boonId)]: 1 } };
      if (body.action === "choose-node" && body.nodeId === "a0boss") run = { ...run, current: "a0boss" };
      const keeperPath = { clears: 0, best: 1, run };
      if (body.action === "state") return json(route, { ok: true, keeperPath });
      const character = { ...runtime.serverSave().character, keeperPath };
      const version = runtime.currentVersion() + 1;
      runtime.commitServerCharacter(character, version);
      return json(route, { ok: true, keeperPath, character, _saveVersion: version });
    }
    if (path === "/api/card-clash/ai-start") {
      startBodies.push(body);
      return json(route, { ok: false, error: "The Keeper is not seated in this audit." }, 409);
    }
    return json(route, { ok: false, error: "Unexpected Keeper's Path audit route." }, 404);
  });

  await expectUiAuditBoot(page, runtime, "shinobiTiles");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const entrance = page.getByRole("region", { name: "Keeper's Path", exact: true });
  await expect(entrance.getByRole("heading", { name: "Keeper's Path" })).toBeVisible();
  await expect(entrance.getByText("60 Chronicle Points")).toBeVisible();
  const artwork = entrance.getByRole("img");
  await expect(artwork).toBeVisible();
  await expect.poll(() => artwork.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await artwork.evaluate((img: HTMLImageElement) => img.decode());
  const showdown = page.getByRole("button", { name: "Start Showdown vs AI" });
  const showdownPanel = showdown.locator("..");
  const entranceBounds = await entrance.boundingBox();
  const showdownBounds = await showdownPanel.boundingBox();
  expect(entranceBounds!.y).toBeGreaterThanOrEqual(showdownBounds!.y + showdownBounds!.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  // Browsing the entrance must not start or mutate a run.
  expect(keeperBodies).toEqual([]);
  await expect(entrance.getByText("No run in progress")).toBeVisible();
  await expect(entrance.getByText("for your first full clear today.", { exact: false })).toBeVisible();
  await entrance.screenshot({ path: testInfo.outputPath("keeper-path-entrance.png") });
  await entrance.getByRole("button", { name: "Start a run" }).click();
  const path = page.getByRole("region", { name: "Keeper's Path", exact: true });
  await expect(path.getByText("Resolve 2 / 2")).toBeVisible();
  await expect(path.getByRole("heading", { name: "Keeper's Path" })).toBeFocused();
  await expect(path.getByRole("button", { name: /Elite duel Ansel/ })).toBeEnabled();
  await expect(path.getByRole("button", { name: /Keeper Sela/ })).toBeDisabled();
  const routes = path.locator(".kp-map svg line");
  await expect(routes).toHaveCount(4);
  await expect(path.locator(".kp-map svg line.on")).toHaveCount(2);

  await path.getByRole("button", { name: /Shrine/ }).click();
  const offer = path.getByRole("group", { name: "Choose a blessing" });
  await expect(offer.getByRole("button")).toHaveCount(3);
  await path.screenshot({ path: testInfo.outputPath("keeper-path-blessing-offer.png") });
  await offer.getByRole("button", { name: /Deep Reserve/ }).click();
  await expect(path.getByRole("list", { name: "Your blessings" })).toContainText("Deep Reserve");
  await expect(path.getByRole("button", { name: /Keeper Sela/ })).toHaveClass(/is-open/);
  await expect(routes).toHaveCount(4);
  const selectedRoute = path.locator(".kp-map svg line.on");
  await expect(selectedRoute).toHaveCount(1);
  await expect(selectedRoute).toHaveAttribute("x1", "25");
  await expect(selectedRoute).toHaveAttribute("x2", "50");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await path.screenshot({ path: testInfo.outputPath("keeper-path-map.png") });

  await path.getByRole("button", { name: /Keeper Sela/ }).click();
  await expect.poll(() => startBodies.length).toBe(1);
  expect(startBodies[0].keeperRun).toBe(true);
  expect(startBodies[0]).not.toHaveProperty("echoes");
  // Only ids leave the browser: no node, opponent or boon details.
  for (const body of keeperBodies) expect(Object.keys(body).sort()).toEqual(expect.arrayContaining(["action", "playerName"]));
  expect(keeperBodies.find(body => body.action === "choose-node")?.runId).toBe(run.runId);
  expect(keeperBodies.find(body => body.action === "choose-boon")).toMatchObject({ runId: run.runId, position: "a0r1n0", boonId: "reserve" });
  expect(pageErrors).toEqual([]);
});

test("a cleared Oath opens the next one: the card shows it and a new run is sworn under the chosen Oath", async ({ page }) => {
  const save = uiAuditSave();
  const cleared: KeeperPathRecord = { clears: 3, best: 12, oath: 1, bestScore: 2_150, run: null };
  save.character = { ...save.character, starterCardsClaimed: true, cardClashTutorialVersion: 999, keeperPath: cleared,
    tileCards: [...CHRONICLE_FIXED_FALLBACK_DECK], cardClashDeck: [...CHRONICLE_FIXED_FALLBACK_DECK] };
  const runtime = await installUiAuditRuntime(page, save);
  const starts: Array<Record<string, unknown>> = [];
  await page.route("**/api/card-clash/**", async route => {
    const url = new URL(route.request().url()).pathname;
    const body = route.request().postDataJSON() as Record<string, unknown>;
    if (url.endsWith("/sync-progression")) return json(route, { ok: true, granted: [], character: runtime.serverSave().character, _saveVersion: runtime.currentVersion() });
    if (url.endsWith("/keeper-run")) {
      if (body.action === "start") {
        starts.push(body);
        const keeperPath = { ...cleared, run: { ...freshRun(), wins: 0, tier: Number(body.tier), score: 0 } };
        const character = { ...runtime.serverSave().character, keeperPath };
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(character, version);
        return json(route, { ok: true, keeperPath, character, _saveVersion: version });
      }
      return json(route, { ok: true, keeperPath: cleared });
    }
    return json(route, { error: "Unexpected Oath route." }, 404);
  });
  await expectUiAuditBoot(page, runtime, "shinobiTiles");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const entrance = page.getByRole("region", { name: "Keeper's Path", exact: true });
  await expect(entrance.getByText(/Oath 2 unlocked: Every opponent starts with 1,000 more life\./)).toBeVisible();
  await expect(entrance.getByText(/3 clears · Oath 1 cleared · best score 2150/)).toBeVisible();
  await entrance.getByRole("button", { name: "Start a run" }).click();
  const path = page.getByRole("region", { name: "Keeper's Path", exact: true });
  const oath = path.getByRole("combobox", { name: "Oath" });
  await expect(oath).toHaveValue("2");
  await expect(oath.locator("option")).toHaveText(["No Oath", "Oath 1", "Oath 2"]);
  await expect(path.getByRole("list", { name: "Oath 2 rules" }).getByRole("listitem")).toHaveCount(2);
  await oath.selectOption("1");
  await expect(path.getByRole("list", { name: "Oath 1 rules" }).getByRole("listitem")).toHaveCount(1);
  await path.getByRole("button", { name: "Begin a new run" }).click();
  await expect(path.getByText(/Oath 1 · score 0/)).toBeVisible();
  // The whole route is drawn up front, each act ending at its Keeper.
  const map = path.getByRole("list", { name: "The path" });
  await expect(map.getByRole("heading", { name: "Act 1" })).toBeVisible();
  await expect(map.getByRole("button", { name: /Keeper Sela/ })).toBeDisabled();
  await expect(map.getByRole("button", { name: /Duel Tovin/ })).toBeEnabled();
  expect(starts).toHaveLength(1);
  expect(starts[0].tier).toBe(1);
});

test("Keeper's Path refuses a stale character receipt before entering a duel and can refresh safely", async ({ page }) => {
  const save = uiAuditSave();
  save.character = { ...save.character, starterCardsClaimed: true, cardClashTutorialVersion: 999,
    tileCards: [...CHRONICLE_FIXED_FALLBACK_DECK], cardClashDeck: [...CHRONICLE_FIXED_FALLBACK_DECK] };
  const runtime = await installUiAuditRuntime(page, save);
  let record: KeeperPathRecord = { clears: 0, best: 0, run: null };
  let committedVersion = 0;
  let aiStarts = 0;
  await page.route("**/api/card-clash/**", async route => {
    const url = new URL(route.request().url()).pathname;
    const body = route.request().postDataJSON() as Record<string, unknown>;
    if (url.endsWith("/sync-progression")) return json(route, { ok: true, granted: [], character: runtime.serverSave().character, _saveVersion: runtime.currentVersion() });
    if (url.endsWith("/keeper-run")) {
      if (body.action === "start") {
        record = { ...record, run: freshRun() };
        committedVersion = runtime.currentVersion() + 2;
        const character = { ...runtime.serverSave().character, keeperPath: record };
        runtime.commitServerCharacter(character, committedVersion);
        return json(route, { ok: true, keeperPath: record, character, _saveVersion: committedVersion });
      }
      if (body.action === "choose-node") {
        const staleRecord = { ...record, run: { ...record.run!, current: String(body.nodeId) } };
        return json(route, { ok: true, keeperPath: staleRecord,
          character: { ...runtime.serverSave().character, ryo: 0, keeperPath: staleRecord }, _saveVersion: committedVersion - 1 });
      }
      return json(route, { ok: true, keeperPath: record });
    }
    if (url.endsWith("/ai-start")) aiStarts += 1;
    return json(route, { error: "A stale receipt must never open a duel." }, 409);
  });
  await expectUiAuditBoot(page, runtime, "shinobiTiles");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Start a run" }).click();
  const path = page.getByRole("region", { name: "Keeper's Path", exact: true });
  await path.getByRole("button", { name: "Begin a new run" }).click();
  await expect(path.getByText("Resolve 2 / 2")).toBeVisible();
  await path.getByRole("button", { name: /Duel Tovin/ }).click();
  await expect(path.getByRole("alert")).toContainText("Your character changed");
  expect(aiStarts).toBe(0);
  await path.getByRole("button", { name: "Refresh path" }).click();
  await expect(path.getByRole("alert")).toHaveCount(0);
  await expect(path.getByRole("button", { name: /Duel Tovin/ })).toBeEnabled();
  expect(runtime.serverSave().character?.ryo).toBe(save.character.ryo);
});

test("Keeper's Path retries a failed load, seals the deck, returns from a settled duel and resumes from the Hall", async ({ page }, testInfo) => {
  const save = uiAuditSave();
  save.character = { ...save.character, starterCardsClaimed: true, cardClashTutorialVersion: 999,
    tileCards: [...CHRONICLE_FIXED_FALLBACK_DECK], cardClashDeck: [...CHRONICLE_FIXED_FALLBACK_DECK] };
  const runtime = await installUiAuditRuntime(page, save);
  let record: KeeperPathRecord = { clears: 0, best: 0, run: null };
  const actions: string[] = [];
  const starts: Array<Record<string, unknown>> = [];
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  const mutation = (route: Route, extra: Record<string, unknown> = {}) => {
    const version = runtime.currentVersion() + 1;
    const character = { ...runtime.serverSave().character, keeperPath: record };
    runtime.commitServerCharacter(character, version);
    return json(route, { ok: true, keeperPath: record, character, _saveVersion: version, ...extra });
  };
  await page.route("**/api/card-clash/**", async route => {
    const url = new URL(route.request().url()).pathname;
    const body = route.request().postDataJSON() as Record<string, unknown>;
    if (url.endsWith("/sync-progression")) return json(route, { ok: true, granted: [], character: runtime.serverSave().character, _saveVersion: runtime.currentVersion() });
    if (url.endsWith("/keeper-run")) {
      actions.push(String(body.action));
      if (actions.length === 1) return json(route, { error: "The path is temporarily unavailable." }, 503);
      if (body.action === "start") {
        expect(body.deck).toEqual(CHRONICLE_FIXED_FALLBACK_DECK);
        record = { ...record, run: { ...freshRun(), wins: 0, deck: [...CHRONICLE_FIXED_FALLBACK_DECK] } };
        return mutation(route);
      }
      if (body.action === "choose-node") {
        record = { ...record, run: { ...record.run!, current: String(body.nodeId) } };
        return mutation(route);
      }
      return json(route, { ok: true, keeperPath: record });
    }
    if (url.endsWith("/ai-start")) {
      starts.push(body);
      record = { ...record, run: { ...record.run!, current: null, position: "a0r0n0", wins: 1 } };
      const match = createMatch("AuditNinja", CHRONICLE_FIXED_FALLBACK_DECK, "Tovin", CHRONICLE_FIXED_FALLBACK_DECK, () => 0);
      match.status = "complete";
      match.winner = "p1";
      return mutation(route, { matchId: "keeper-roundtrip", session: { ...projectMatchForViewer(match, "p1"),
        matchId: "keeper-roundtrip", aiDifficulty: "easy", aiDeckName: "Founding Deck" },
        reward: { result: "player", ryo: 0, dailyBonus: false, keeperPath: { result: "win", finished: false, chroniclePoints: 0 } } });
    }
    return json(route, { error: "Unexpected round-trip route." }, 404);
  });
  await expectUiAuditBoot(page, runtime, "shinobiTiles");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Start a run" }).click();
  const path = page.getByRole("region", { name: "Keeper's Path", exact: true });
  await expect(path.getByRole("alert")).toContainText("temporarily unavailable");
  await path.getByRole("button", { name: "Refresh path" }).click();
  await expect(path.getByRole("alert")).toHaveCount(0);
  await path.getByRole("button", { name: "Begin a new run" }).click();
  await expect(path.getByText("Resolve 2 / 2")).toBeVisible();
  await path.getByRole("button", { name: /Duel Tovin/ }).click();
  await expect(page.getByRole("heading", { name: "Victory", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back to the path" }).click();
  await expect(path.getByText(/duels won 1/)).toBeVisible();
  await expect(path.getByRole("heading", { name: "Keeper's Path" })).toBeFocused();
  // Character commits rerender CardHall; they must not trigger background state requests.
  expect(actions).toEqual(["state", "state", "start", "choose-node", "state"]);
  expect(starts).toHaveLength(1);
  expect(starts[0].keeperRun).toBe(true);
  await path.getByRole("button", { name: "Back to the Hall" }).click();
  // The run the server committed to the character now shows on the entrance.
  const entrance = page.getByRole("region", { name: "Keeper's Path", exact: true });
  const enter = entrance.getByRole("button", { name: "Continue run" });
  await expect(enter).toBeFocused();
  await expect(entrance.getByText("Run in progress")).toBeVisible();
  await expect(entrance.getByText(/Act 1 · Resolve 2 \/ 2 · 1 duel won/)).toBeVisible();
  await expect(entrance.getByText("You are here")).toBeVisible();
  await entrance.screenshot({ path: testInfo.outputPath("keeper-path-entrance-in-run.png") });
  await enter.press("Enter");
  await expect(path.getByText(/duels won 1/)).toBeVisible();
  await expect(path.getByRole("button", { name: "Begin a new run" })).toHaveCount(0);
  expect(actions.filter(action => action === "start")).toHaveLength(1);
  expect(pageErrors).toEqual([]);
});

test("Keeper's Path keeps its duel on a cancelled or failed withdrawal and retires it on success", async ({ page }) => {
  const save = uiAuditSave();
  save.character = { ...save.character, starterCardsClaimed: true, cardClashTutorialVersion: 999 };
  const runtime = await installUiAuditRuntime(page, save);
  let run: KeeperRun = { ...freshRun(), current: "a0r0n0" };
  const owner = `${save.character.name}:${run.runId}:${run.current}`;
  const withdrawals: unknown[] = [];
  await page.route("**/api/card-clash/**", async route => {
    const url = new URL(route.request().url()).pathname;
    if (url.endsWith("/sync-progression")) return json(route, { ok: true, granted: [], character: save.character, _saveVersion: runtime.currentVersion() });
    if (!url.endsWith("/keeper-run")) return route.fallback();
    const body = route.request().postDataJSON() as Record<string, unknown>;
    if (body.action === "abandon") {
      withdrawals.push(body.runId);
      if (withdrawals.length === 1) return json(route, { error: "Try again at the gate." }, 503);
      run = { ...run, status: "lost", current: null };
    }
    const keeperPath = { clears: 0, best: 1, run };
    if (body.action !== "abandon") return json(route, { ok: true, keeperPath });
    const character = { ...runtime.serverSave().character, keeperPath };
    const version = runtime.currentVersion() + 1;
    runtime.commitServerCharacter(character, version);
    return json(route, { ok: true, keeperPath, character, _saveVersion: version });
  });
  await expectUiAuditBoot(page, runtime, "shinobiTiles");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Start a run" }).click();
  const path = page.getByRole("region", { name: "Keeper's Path", exact: true });
  const abandon = path.getByRole("button", { name: "Abandon the run" });
  await abandon.waitFor();
  await page.evaluate(value => sessionStorage.setItem("keeperPathMatch.v2", JSON.stringify(value)),
    { owner, matchId: "return-to-duel" });
  const savedDuel = () => page.evaluate(() => sessionStorage.getItem("keeperPathMatch.v2"));
  page.once("dialog", dialog => dialog.dismiss());
  await abandon.click();
  expect(withdrawals).toEqual([]);
  expect(await savedDuel()).toContain("return-to-duel");
  page.once("dialog", dialog => dialog.accept());
  await abandon.click();
  await expect(path.getByRole("alert")).toContainText("Try again at the gate.");
  expect(await savedDuel()).toContain("return-to-duel");
  page.once("dialog", dialog => dialog.accept());
  await abandon.click();
  await expect(path.getByRole("button", { name: "Begin a new run" })).toBeEnabled();
  expect(withdrawals).toEqual([run.runId, run.runId]);
  expect(await savedDuel()).toBeNull();
});
