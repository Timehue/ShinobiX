import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { previewRootFor, smokeE2ePort } from "../e2e-ports";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";
import { visibleViewport } from "./helpers/visible-viewport";

test.beforeEach(({ browserName }, testInfo) => {
    test.skip(browserName !== "chromium" || !["chromium-desktop", "chromium-mobile"].includes(testInfo.project.name), "download ownership runs on desktop and phone");
});

test("village restoration defers PvP until entering a combat gateway", async ({ page }) => {
    const manifest = JSON.parse(readFileSync(new URL(`../${previewRootFor(smokeE2ePort())}/.vite/manifest.json`, import.meta.url), "utf8"));
    const pvpPath = `/${manifest["src/screens/PvpBattleScreen.tsx"].file}`;
    const requests: string[] = [];
    page.on("request", request => requests.push(request.url()));
    const runtime = await installUiAuditRuntime(page);
    await expectUiAuditBoot(page, runtime, "village");
    // Cover the old 650ms post-restore timer, including a slow initial render.
    await page.waitForTimeout(1_500);
    const pvpRequests = () => requests.filter(url => new URL(url).pathname === pvpPath);
    expect(pvpRequests()).toEqual([]);
    await page.getByRole("button", { name: "Enter World Map", exact: true }).click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "worldMap");
    await page.waitForTimeout(1_500);
    expect(pvpRequests()).toEqual([]);
    await page.goto("/#/centralHub");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: /Arena District/ }).click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "arenaDistrict");
    await expect.poll(() => pvpRequests().length).toBeGreaterThan(0);
});

test("cinematic story styles load with the reader after a normal village visit", async ({ page }, info) => {
    const save = uiAuditSave();
    save.character = { ...save.character, storyProgress: 0, storyTraits: [] };
    const runtime = await installUiAuditRuntime(page, save);
    await page.addInitScript(() => {
        // Reader selection now belongs to Settings. Exercise the saved mode
        // when the next scene mounts, without an in-scene mode switch.
        localStorage.setItem("vnReaderMode.v1", "cinematic");
        localStorage.setItem("vnTextSpeed.v1", "instant");
        localStorage.setItem("vnAutoRead.v1", "0");
    });
    await expectUiAuditBoot(page, runtime, "village");
    const stage = page.locator(".cvn-root.is-immersive");
    await expect(stage).toBeVisible();
    await expect(stage).toHaveCSS("position", "fixed");
    await expect(stage).toHaveCSS("z-index", "1000000");
    await expect(stage).toHaveCSS("background-color", "rgb(7, 9, 12)");
    const bounds = await stage.boundingBox();
    const viewport = await visibleViewport(page);
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBe(viewport.left);
    expect(bounds!.y).toBe(viewport.top);
    // DOM bounds use CSS viewport pixels; viewport units round fractional edges outward.
    expect(bounds!.width).toBe(Math.ceil(viewport.width));
    expect(bounds!.height).toBe(Math.ceil(viewport.height));
    await info.attach("cinematic-viewport-bounds", { body: JSON.stringify({ bounds, viewport }), contentType: "application/json" });
    await page.screenshot({ path: info.outputPath("cinematic-viewport.png") });
});

test("sparring waits for the Team Arena tab before fetching the four-player board", async ({ page }) => {
    const manifest = JSON.parse(readFileSync(new URL(`../${previewRootFor(smokeE2ePort())}/.vite/manifest.json`, import.meta.url), "utf8"));
    const team = "/" + manifest["src/components/TeamArenaSection.tsx"].file;
    const ranked = "/" + manifest["src/components/Ranked2v2Panel.tsx"].file;
    const downloads = new Set<string>();
    page.on("request", request => downloads.add(new URL(request.url()).pathname));
    await page.addInitScript(() => localStorage.setItem("lastScreen.v1", "battleArena"));
    const runtime = await installUiAuditRuntime(page);
    await page.route("**/api/towers/pvp-queue?**", route => route.fulfill({
        json: { presence: { state: "idle", match: null, queuePosition: null } },
    }));
    await expectUiAuditBoot(page, runtime, "battleArena");
    await expect(page.getByRole("heading", { name: /Combat Spar/ })).toBeVisible();
    expect(downloads.has(team) || downloads.has(ranked)).toBe(false);
    await page.getByRole("button", { name: "Team Arena 2v2" }).click();
    await expect(page.getByRole("button", { name: "Find 2v2 match" })).toBeEnabled();
    expect(downloads.has(team)).toBe(true);
    expect(downloads.has(ranked)).toBe(false);
});

test("a stale team match opens its tab and releases the lock on an idle reply", async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.setItem("lastScreen.v1", "battleArena");
        localStorage.setItem("shinobix:towerRunId", "pvp:tpvp-11111111111111111111111111111111");
    });
    const runtime = await installUiAuditRuntime(page);
    await page.route("**/api/towers/pvp-queue?**", route => route.fulfill({
        json: { presence: { state: "idle", match: null, queuePosition: null } },
    }));
    await expectUiAuditBoot(page, runtime, "battleArena");
    await expect(page.getByRole("button", { name: "Find 2v2 match" })).toBeEnabled();
    await expect(page.locator(".tower-team-pvp-fight")).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("shinobix:towerRunId"))).toBeNull();
});
