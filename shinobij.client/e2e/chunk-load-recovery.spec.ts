import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { previewRootFor, smokeE2ePort } from "../e2e-ports";
import { expectUiAuditBoot, installUiAuditRuntime } from "./helpers/ui-audit-runtime";

// A lazy screen whose chunk will not load gets ONE automatic page reload (the
// stale-deploy fix), then the "Part of the game didn’t load" card. The guard used
// to be cleared by the root boundary's mount on every boot, which comes before
// any lazy chunk loads, so a chunk that failed every time reloaded the page
// forever: every ~4.4 s in Chromium, 8 times in 35 s (measured 2026-09-13).
// See src/lib/chunk-load-recovery.ts.
//
// This exercises the error boundaries and each engine's dynamic-import
// failure, not layout, so it runs once per engine at the desktop viewport.
const ENGINE_PROJECTS = new Set(["chromium-desktop", "firefox-desktop", "webkit-desktop"]);

test.beforeEach(async ({ page: _page }, testInfo) => {
    test.skip(!ENGINE_PROJECTS.has(testInfo.project.name), "one run per browser engine");
    // Collection runs before webServer creates its immutable snapshot.
    const manifest = JSON.parse(readFileSync(new URL(`../${previewRootFor(smokeE2ePort())}/.vite/manifest.json`, import.meta.url), "utf8"));
    worldBossesHubChunk = `/${manifest["src/screens/WorldBossesHub.tsx"].file}`;
    worldBossesHubStyle = `/${manifest["src/screens/WorldBossesHub.tsx"].css[0]}`;
});

// Weekly and world bosses now share the lazy-loaded hub chunk; keep this stale-
// chunk recovery check aligned with the route that actually loads both tabs.
let worldBossesHubChunk: string;
let worldBossesHubStyle: string;
const LOAD_ERROR_CARD = { name: "Part of the game didn’t load" } as const;

function countDocumentLoads(page: Page): () => number {
    let loads = 0;
    page.on("request", (request) => {
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads += 1;
    });
    return () => loads;
}

async function openWorldBossesFromCentralHub(page: Page) {
    const runtime = await installUiAuditRuntime(page);
    await expectUiAuditBoot(page, runtime, "centralHub");
    await page.locator(".central-card").filter({ hasText: "World Bosses" }).click();
}

const reloadStamp = (page: Page) => page.evaluate(() => sessionStorage.getItem("__sj_chunk_reloaded"));

test("a chunk that never loads reloads once, then stays on the recovery card", async ({ page }) => {
    test.setTimeout(90_000);
    const documentLoads = countDocumentLoads(page);
    await page.route((url) => url.pathname === worldBossesHubChunk, (route) => route.abort("failed"));

    await openWorldBossesFromCentralHub(page);
    // lazyWithRetry spends ~3.6 s retrying before the boundary sees the error.
    await expect.poll(documentLoads, { timeout: 30_000 }).toBe(2);

    // The reload restores #/worldBosses, whose chunk fails again. The boundary
    // renders its card even on the way to a reload, so the card alone proves
    // nothing; it has to still be there, with no third load, after the moment
    // the old guard would have reloaded (immediately after the card rendered).
    const card = page.getByRole("heading", LOAD_ERROR_CARD);
    await expect(card).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(4_000);
    await expect(card).toBeVisible();
    await expect(page.getByText(/Check your connection, then reload.*last autosave may be lost/)).toBeVisible();
    expect(documentLoads(), "page reloads after the first automatic one").toBe(2);
    expect(await reloadStamp(page)).toMatch(/^\d+$/);
});

test("a stale deploy's missing chunk reloads once, then the new build's chunk loads", async ({ page }) => {
    test.setTimeout(90_000);
    const documentLoads = countDocumentLoads(page);
    // A deploy changes the chunk's URL. The running build asks for the old one,
    // which server.ts answers with a no-store 404.
    await page.route(
        (url) => url.pathname === worldBossesHubChunk && url.search === "",
        (route) => route.fulfill({
            status: 404,
            contentType: "text/plain",
            headers: { "cache-control": "no-store" },
            body: "Static asset not found",
        }),
    );
    // The reloaded document stands in for the new build: an import map moves the
    // chunk to a new URL, as its new hash would. Reloading onto the SAME URL is
    // not a deploy, and WebKit replays a failed module URL to later reloads
    // without re-requesting it (still failing 100 s later, measured 2026-09-13).
    let documentsServed = 0;
    await page.route(
        (url) => url.pathname === "/",
        async (route) => {
            if (!route.request().isNavigationRequest()) return route.continue();
            documentsServed += 1;
            if (documentsServed === 1) return route.continue();
            const response = await route.fetch();
            const importMap = JSON.stringify({ imports: { [worldBossesHubChunk]: `${worldBossesHubChunk}?build=next` } });
            const html = (await response.text()).replace("<head>", `<head><script type="importmap">${importMap}</script>`);
            return route.fulfill({ response, body: html });
        },
    );

    await openWorldBossesFromCentralHub(page);
    await expect.poll(documentLoads, { timeout: 30_000 }).toBe(2);

    // The World Bosses hub renders under the weeklyBoss screen id (App.tsx).
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "weeklyBoss");
    await expect(page.locator(".weekly-boss-screen").filter({ hasText: "Weekly Boss" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("heading", LOAD_ERROR_CARD)).toHaveCount(0);
    expect(documentLoads()).toBe(2);
    expect(await reloadStamp(page)).toMatch(/^\d+$/);
});

test("refreshing while a screen stylesheet is pending leaves the next recovery available", async ({ page }) => {
    test.setTimeout(120_000);
    const documentLoads = countDocumentLoads(page);
    // Hold a real stylesheet and control the event order. Some engines tear
    // down the old document before reporting that its download was canceled.
    let cancel: (() => Promise<void>) | undefined;
    await page.route(url => url.pathname === worldBossesHubStyle, route => {
        cancel = () => route.abort("aborted");
    }, { times: 1 });
    await openWorldBossesFromCentralHub(page);
    await expect.poll(() => !!cancel, { timeout: 30_000 }).toBe(true);
    await page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
    await cancel!();
    await expect(page.getByRole("heading", LOAD_ERROR_CARD)).toBeVisible({ timeout: 30_000 });
    expect(await reloadStamp(page)).toBeNull();
    expect(documentLoads()).toBe(1);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator(".weekly-boss-screen").filter({ hasText: "Weekly Boss" })).toBeVisible({ timeout: 30_000 });
    expect(documentLoads()).toBe(2);
    expect(await reloadStamp(page)).toBeNull();
});
