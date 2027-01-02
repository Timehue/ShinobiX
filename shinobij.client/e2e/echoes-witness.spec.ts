import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { CHRONICLE_FIXED_FALLBACK_DECK, createMatch, projectMatchForViewer } from "../../shared/chronicle-duel";
import { expectViewportSafe } from "./helpers/adaptive-assertions";
import {
  expectUiAuditBoot,
  installUiAuditRuntime,
  type UiAuditSave,
  uiAuditSave,
} from "./helpers/ui-audit-runtime";

const ACTIVE_PROJECTS = new Set(["chromium-desktop", "chromium-mobile"]);

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

function ageOneSave(options: { ayaPostSeen: boolean; witnessChoice?: string }): UiAuditSave {
  const save = uiAuditSave();
  save.character = {
    ...save.character,
    starterCardsClaimed: true,
    cardClashTutorialVersion: 999,
    chroniclePoints: 240,
    echoesOfWar: {
      "echoes-1-tovin": { wins: 1, firstClearAt: 101 },
      "echoes-2-vetta": { wins: 1, firstClearAt: 102 },
      "echoes-3-aya": {
        wins: 1,
        firstClearAt: 103,
        firstClearBattleBeat: "recovered-ground",
      },
    },
    echoesStorySeen: {
      "era:echoes-age-1": { pre: true },
      "echoes-1-tovin": { pre: true, post: true },
      "echoes-2-vetta": { pre: true, post: true },
      "echoes-3-aya": {
        pre: true,
        ...(options.ayaPostSeen ? { post: true } : {}),
      },
    },
    ...(options.witnessChoice
      ? { echoesWitnessChoices: { "echoes-age-1": options.witnessChoice } }
      : {}),
  };
  return save;
}

type EchoesAuthorityOptions = {
  failFirstWitnessAfterSeal?: boolean;
};

async function installEchoesAuthority(
  page: Page,
  initialSave: UiAuditSave,
  options: EchoesAuthorityOptions = {},
) {
  const runtime = await installUiAuditRuntime(page, initialSave);
  let save = structuredClone(initialSave);
  let version = 40;
  let witnessAttempts = 0;
  let showdownStarts = 0;
  const witnessBodies: Array<Record<string, unknown>> = [];

  // These narrow routes sit in front of the shared UI-audit fallback so this
  // spec can model the two server-owned Echoes mutations across a real reload.
  await page.route("**/api/save/**", async (route) => {
    const path = new URL(route.request().url()).pathname.toLowerCase();
    if (path !== "/api/save/auditninja") return route.fallback();
    if (route.request().method() === "GET") {
      return json(route, { ...save, _saveVersion: version });
    }

    const incoming = route.request().postDataJSON() as UiAuditSave & { _baseSaveVersion?: unknown };
    const baseVersion = Number(incoming._baseSaveVersion);
    if (!Number.isSafeInteger(baseVersion) || baseVersion !== version) {
      return json(route, { error: "Save conflict", currentVersion: version }, 409);
    }

    const persisted = { ...incoming };
    delete persisted._baseSaveVersion;
    delete persisted._saveVersion;
    delete persisted._saveAt;
    const authoritativeChoices = (save.character?.echoesWitnessChoices ?? {}) as Record<string, unknown>;
    save = {
      ...persisted,
      character: {
        ...(persisted.character ?? {}),
        ...(Object.keys(authoritativeChoices).length > 0
          ? { echoesWitnessChoices: authoritativeChoices }
          : {}),
      },
    };
    version += 1;
    return json(route, { ok: true, _saveVersion: version });
  });

  await page.route("**/api/card-clash/echoes-witness", async (route) => {
    witnessAttempts += 1;
    const body = route.request().postDataJSON() as Record<string, unknown>;
    witnessBodies.push(body);
    const character = (save.character ?? {}) as Record<string, unknown>;
    const currentChoices = (character.echoesWitnessChoices ?? {}) as Record<string, string>;
    const requestedChoice = String(body.choiceId ?? "");
    const sealedChoice = currentChoices["echoes-age-1"] ?? requestedChoice;
    const alreadySealed = Boolean(currentChoices["echoes-age-1"]);

    if (!alreadySealed) {
      save = {
        ...save,
        character: {
          ...character,
          echoesWitnessChoices: {
            ...currentChoices,
            "echoes-age-1": sealedChoice,
          },
        },
      };
      version += 1;
    }

    if (options.failFirstWitnessAfterSeal && witnessAttempts === 1) {
      return json(route, { error: "The connection closed after the entry was sealed." }, 503);
    }

    const choices = ((save.character ?? {}) as Record<string, unknown>)
      .echoesWitnessChoices as Record<string, string>;
    return json(route, {
      ok: true,
      eraId: "echoes-age-1",
      choiceId: choices["echoes-age-1"],
      choices,
      alreadySealed,
      character: save.character,
      _saveVersion: version,
    });
  });

  await page.route("**/api/card-clash/ai-start", async (route) => {
    showdownStarts += 1;
    return json(route, { error: "This test does not start a Showdown." }, 409);
  });

  return {
    runtime,
    witnessAttempts: () => witnessAttempts,
    witnessBodies: () => witnessBodies,
    showdownStarts: () => showdownStarts,
    serverSave: () => save,
  };
}

async function openAgeOne(page: Page) {
  await page.getByRole("button", { name: /^Age I\b/ }).click();
  await expect(page.getByRole("heading", { name: "The Unheard" })).toBeVisible();
}

async function expectHeadingInView(page: Page, heading: Locator) {
  await expect(heading).toBeVisible();
  const [box, viewport, visibleInsets] = await Promise.all([
    heading.boundingBox(),
    Promise.resolve(page.viewportSize()),
    page.evaluate(() => {
      const hud = document.querySelector<HTMLElement>(".mobile-top-hud");
      const content = document.querySelector<HTMLElement>("main.center-game");
      return {
        contentTop: content?.getBoundingClientRect().top ?? 0,
        hudBottom: hud && getComputedStyle(hud).display !== "none" ? hud.getBoundingClientRect().bottom : 0,
      };
    }),
  ]);
  expect(box).not.toBeNull();
  expect(viewport).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(Math.max(0, visibleInsets.contentTop, visibleInsets.hudBottom));
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height);
}

async function visualNovelState(page: Page): Promise<string> {
  const cinematic = page.locator(".cvn-root");
  if (await cinematic.count()) {
    return cinematic.evaluate((root) => JSON.stringify({
      progress: root.querySelector(".cvn-progress")?.getAttribute("aria-label") ?? "",
      spoken: root.querySelector(".ui-sr-only")?.textContent ?? "",
      displayed: root.querySelector(".cvn-dialogue-text")?.textContent ?? "",
      conclusion: root.querySelector(".vn-conclusion-text")?.textContent ?? "",
      typing: Boolean(root.querySelector(".cvn-tap-hint")),
      controls: Array.from(root.querySelectorAll("button")).map((button) => button.textContent?.trim() ?? ""),
    }));
  }
  const classic = page.locator(".visual-novel.admin-vn-play");
  if (await classic.count()) {
    return classic.evaluate((root) => JSON.stringify({
      progress: root.querySelector(".vn-progress")?.textContent ?? "",
      spoken: root.querySelector(".vn-dialogue > p")?.textContent ?? "",
      conclusion: root.querySelector(".vn-conclusion-text")?.textContent ?? "",
      controls: Array.from(root.querySelectorAll("button")).map((button) => button.textContent?.trim() ?? ""),
    }));
  }
  return "closed";
}

async function finishVisualNovel(page: Page) {
  // The action count is NOT a page count. The cinematic reader auto-advances a
  // line once its typing completes and ignores a second advance for 240ms after
  // a reveal, so how many reveal taps a run needs is a race between the reader's
  // typing and this loop's polling: a fast machine finishes lines before the
  // poll sees the hint, a loaded CI runner needs a reveal for nearly every line
  // plus the Continue for the completion panel. The old cap of 24 sat one or two
  // actions under what chromium-mobile on CI actually needed (main, 2026-09-06,
  // twice), so the same tree failed and passed on alternate runs. The cap is a
  // runaway guard only: no slot can hide a no-op, because every action below
  // asserts that reader state changed before the next step is allowed.
  for (let step = 0; step < 60; step += 1) {
    await expect.poll(async () => {
      if (await visualNovelState(page) === "closed") return true;
      return await page.locator(".cvn-tap-hint").isVisible().catch(() => false)
        || await page.getByRole("button", { name: "Next", exact: true }).isVisible().catch(() => false)
        || await page.getByRole("button", { name: "Continue", exact: true }).isVisible().catch(() => false);
    }).toBe(true);
    if (await visualNovelState(page) === "closed") return;
    const tapHint = page.locator(".cvn-tap-hint");
    if (await tapHint.isVisible().catch(() => false)) {
      await page.locator(".cvn-dialogue-shell").click();
      await expect(tapHint).toBeHidden();
      // The cinematic reader deliberately ignores a second advance for 240ms
      // after revealing a line, so wait for that guard before reading controls.
      await page.waitForTimeout(250);
      continue;
    }
    const next = page.getByRole("button", { name: "Next", exact: true });
    if (await next.isVisible().catch(() => false)) {
      const before = await visualNovelState(page);
      await next.click();
      await expect.poll(() => visualNovelState(page)).not.toBe(before);
      continue;
    }
    const continueButton = page.getByRole("button", { name: "Continue", exact: true });
    if (await continueButton.isVisible().catch(() => false)) {
      const before = await visualNovelState(page);
      await continueButton.click();
      await expect.poll(() => visualNovelState(page)).not.toBe(before);
      continue;
    }
    throw new Error("Echoes conclusion had no forward visual-novel control.");
  }
  if (await visualNovelState(page) === "closed") return;
  throw new Error("Echoes conclusion did not finish within its authored page budget.");
}

test.beforeEach(async ({ page: _page }, testInfo) => {
  test.skip(!ACTIVE_PROJECTS.has(testInfo.project.name), "bounded to Chromium desktop and mobile");
});

test("a failed witness response retries to the first server-sealed answer and survives review and reload", async ({ page }, testInfo) => {
  const authority = await installEchoesAuthority(
    page,
    ageOneSave({ ayaPostSeen: true }),
    { failFirstWitnessAfterSeal: true },
  );
  await expectUiAuditBoot(page, authority.runtime, "echoesOfWar");
  await openAgeOne(page);

  await page.getByRole("button", { name: "Record this age", exact: true }).click();
  await expectHeadingInView(page, page.getByRole("heading", { name: "The First Record" }));
  await expectViewportSafe(page);

  await page.getByRole("button", { name: /Record the warnings/ }).click();
  await expect(page.getByRole("alert")).toHaveText("The connection closed after the entry was sealed.");
  await expect(page.getByRole("button", { name: /Keep their names first/ })).toBeEnabled();

  // The player may reasonably try another answer after an uncertain response.
  // The server must return the first sealed answer instead of replacing it.
  await page.getByRole("button", { name: /Keep their names first/ }).click();
  await expectHeadingInView(page, page.getByRole("heading", { name: "Record sealed" }));
  await expect(page.getByText("Sealed entry · Record the warnings", { exact: true })).toBeVisible();
  await expect(page.getByText(/The record begins with the cut rope/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Keep their names first/ })).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath("witness-sealed.png"),
    fullPage: true,
  });
  expect(authority.witnessAttempts()).toBe(2);
  expect(authority.witnessBodies().map((body) => body.choiceId)).toEqual([
    "warnings-first",
    "names-first",
  ]);

  await page.locator(".echoes-witness-shell .back-btn").click();
  await page.getByRole("button", { name: "Review Witness Record", exact: true }).click();
  await expect(page.getByText("Sealed entry · Record the warnings", { exact: true })).toBeVisible();

  await page.reload({ waitUntil: "networkidle" });
  await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "echoesOfWar");
  await openAgeOne(page);
  await page.getByRole("button", { name: "Review Witness Record", exact: true }).click();
  await expect(page.getByText("Sealed entry · Record the warnings", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Leave the cause open/ })).toHaveCount(0);
});

test("Replay Memory recovers a missing first-clear conclusion with its sealed battle callback", async ({ page }) => {
  const authority = await installEchoesAuthority(
    page,
    ageOneSave({ ayaPostSeen: false }),
  );
  await expectUiAuditBoot(page, authority.runtime, "echoesOfWar");
  await openAgeOne(page);

  const aya = page.locator(".echoes-node").filter({ hasText: "Aya, The Courier" });
  await aya.getByRole("button", { name: "Rematch / story", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Aya, The Courier" })).toBeVisible();
  await page.getByRole("button", { name: "Replay memory", exact: true }).click();

  await expect(page.getByText("Good. That is the table he never had to face.", { exact: true })).toBeVisible();
  expect(authority.showdownStarts()).toBe(0);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("paragraph").filter({ hasText: /I thought the damage would keep you down\. You recovered and made me work for the next attack\./ })).toBeVisible();
  expect(authority.showdownStarts()).toBe(0);

  await finishVisualNovel(page);
  await expect(page.getByRole("heading", { name: "The First Record" })).toBeVisible();
  await expect.poll(() => {
    const character = authority.serverSave().character as Record<string, unknown> | undefined;
    const seen = character?.echoesStorySeen as Record<string, { post?: boolean }> | undefined;
    return seen?.["echoes-3-aya"]?.post;
  }).toBe(true);

  await page.locator(".echoes-witness-shell .back-btn").click();
  await expect(page.getByRole("button", { name: "Replay conclusion", exact: true })).toBeVisible();
  expect(authority.showdownStarts()).toBe(0);
});

async function openInterruptedFloor(page: Page) {
    const initial = ageOneSave({ ayaPostSeen: true });
    const deck = CHRONICLE_FIXED_FALLBACK_DECK;
    initial.character = { ...initial.character, tileCards: [...deck], cardClashDeck: [...deck] };
    const runtime = await installUiAuditRuntime(page, initial);
    const starts: string[] = [];
    const reads: string[] = [];
    const table = (matchId: string) => {
        const opponent = matchId === "echoes-1-tovin" ? "Tovin" : "Vetta";
        const match = createMatch("AuditNinja", deck, opponent, deck, () => 0);
        const session = { ...projectMatchForViewer(match, "p1"), matchId, aiDifficulty: "easy" };
        return { ok: true, matchId, session };
    };
    await page.route("**/api/card-clash/ai-start", route => {
        const { encounterId } = route.request().postDataJSON().echoes;
        if (starts.includes(encounterId)) return json(route, { error: "New table unavailable." }, 503);
        starts.push(encounterId);
        return json(route, table(encounterId));
    });
    await page.route("**/api/card-clash/ai-move", route => {
        const { matchId } = route.request().postDataJSON();
        reads.push(matchId);
        return json(route, table(matchId));
    });
    const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
    const floor = (name: string) => page.locator(".echoes-node").filter({ hasText: name })
        .getByRole("button", { name: "Rematch / story" }).click();
    const start = async (label: string) => {
        await click(label);
        await finishVisualNovel(page);
    };
    const playAndLeave = async (opponent: string) => {
        await floor(opponent);
        await start("Replay memory");
        await expect(page.locator(".chronicle-shell--duel-active")).toBeVisible();
        await click("Leave encounter");
        await expect(page.getByRole("button", { name: "Resume interrupted Showdown" })).toBeVisible();
    };
    await expectUiAuditBoot(page, runtime, "echoesOfWar");
    await openAgeOne(page);
    await playAndLeave("Tovin");
    return { starts, reads, click, floor, start, playAndLeave };
}

test("An interrupted Echoes floor survives an unsuccessful Start over", async ({ page }) => {
    const { start, click, starts, reads } = await openInterruptedFloor(page);
    await start("Start over");
    await expect(page.getByRole("alert")).toContainText("New table unavailable.");
    await click("Leave encounter");
    await expect(page.getByRole("button", { name: "Resume interrupted Showdown" })).toBeVisible();
    await click("Resume interrupted Showdown");
    await expect(page.locator(".chronicle-shell--duel-active")).toBeVisible();
    expect(reads).toEqual(["echoes-1-tovin"]);
    expect(starts).toEqual(["echoes-1-tovin"]);
});

test("Two interrupted Echoes floors can each be resumed after reload", async ({ page }) => {
    const { playAndLeave, click, floor, reads, starts } = await openInterruptedFloor(page);
    await click("← All floors");
    await playAndLeave("Vetta");
    await page.reload({ waitUntil: "domcontentloaded" });
    const pending = page.getByRole("region", { name: "Interrupted Showdowns" });
    await expect(pending.getByRole("button")).toHaveCount(2);
    await expect(pending.getByRole("button", { name: /Floor 2 · Vetta/ })).toBeVisible();
    await openAgeOne(page);
    await expect(pending.getByRole("button")).toHaveCount(2);
    for (const name of ["Tovin", "Vetta"]) {
        if (name === "Tovin") await pending.getByRole("button", { name: /Floor 1 · Tovin/ }).click();
        else await floor(name);
        await expect(page.getByRole("button", { name: "Resume interrupted Showdown" })).toBeVisible();
        await click("Resume interrupted Showdown");
        await expect(page.locator(".chronicle-shell--duel-active")).toContainText(name);
        await click("Leave encounter");
        await click("← All floors");
    }
    expect(reads).toEqual(["echoes-1-tovin", "echoes-2-vetta"]);
    expect(starts).toEqual(reads);
});

test("Repeat points reset across the open Echoes campaign at UTC midnight", async ({ page }) => {
    const initial = ageOneSave({ ayaPostSeen: true });
    const progress = initial.character!.echoesOfWar as Record<string, unknown>;
    progress._daily = { day: "2027-02-03", paid: 10 };
    progress["echoes-3-aya"] = { firstClearAt: 103 };
    await page.clock.install({ time: new Date("2027-02-03T23:57:00Z") });
    const runtime = await installUiAuditRuntime(page, initial);
    await expectUiAuditBoot(page, runtime, "echoesOfWar");
    await openAgeOne(page);
    const reward = (name: string) => page.locator(".echoes-node").filter({ hasText: name }).locator(".echoes-node-reward");
    await expect(reward("Tovin")).toContainText("no Chronicle Points left today");
    await expect(reward("Aya")).toContainText("no Chronicle Points left today");
    await page.clock.fastForward(181_000);
    await expect(reward("Tovin")).toContainText("50 Chronicle Points");
    await expect(reward("Vetta")).toContainText("10 left today");
    await expect(reward("Aya")).toContainText("50 Chronicle Points");
    await page.locator(".echoes-node").filter({ hasText: "Vetta" }).getByRole("button").click();
    await expect(page.locator(".echoes-facts")).toContainText("00:00 UTC");
});
