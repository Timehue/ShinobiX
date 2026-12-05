import { expect, test, type Page } from "@playwright/test";
import { installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

/*
 * The week's Clan Boss stands in its operation sector, like the world boss.
 * A clan member standing there sees it and opens their clan's Boss lobby by
 * tapping it; a player with no clan never sees it.
 */
const SECTOR = 40; // Ancient Stone Golem (api/clan-boss/_storage.ts)
const SCENE_TIME = Date.UTC(2026, 11, 2, 12);

const GOLEM = { id: "stone-golem", name: "Ancient Stone Golem", icon: "🗿", flavor: "", mechanic: "bulwark", sectorId: SECTOR };
type BossCard = typeof GOLEM;

function clanBossView(inClan: boolean, boss: BossCard = GOLEM) {
    return {
        ok: true, active: true, weekId: "2026-W49", endsAt: SCENE_TIME + 3 * 86_400_000,
        boss,
        inClan,
        myClan: inClan ? {
            clanName: "Leaf", pool: 4_000_000, poolMax: 5_000_000, killed: false, damageDealt: 1_000_000,
            participants: 3, attemptsPerMember: 3, myAttemptsLeft: 3, rank: 2, score: 1_000_000,
        } : null,
        standings: [], lastWeek: null,
    };
}

async function bootInSector(page: Page, clan: string | undefined, boss: BossCard = GOLEM) {
    await page.clock.setFixedTime(SCENE_TIME);
    const save = { ...uiAuditSave(), currentSector: SECTOR };
    const bucket = Math.floor(SCENE_TIME / (6 * 60 * 60 * 1000));
    const wandererCooldowns: Record<string, number> = {};
    for (const offset of [-1, 0, 1]) {
        for (const index of [0, 1, 2]) wandererCooldowns[`w-${SECTOR}-${bucket + offset}-${index}`] = SCENE_TIME + 30 * 86_400_000;
    }
    save.character = { ...save.character, wandererCooldowns, ...(clan ? { clan } : {}) };
    await installUiAuditRuntime(page, save);
    await page.route("**/api/clan-boss/get**", route => route.fulfill({
        status: 200, contentType: "application/json", body: JSON.stringify(clanBossView(Boolean(clan), boss)),
    }));
    await page.goto("/#/worldMap", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "worldMap", { timeout: 45_000 });
    await expect.poll(async () => await page.locator(".generated-world-map").count() > 0
        || await page.locator(".sector-hud").isVisible(), { timeout: 45_000 }).toBe(true);
    if (await page.locator(".generated-world-map").count() > 0) {
        await page.getByRole("button", { name: new RegExp(`Return to Sector ${SECTOR}$`) }).click();
    }
    await expect(page.locator(".sector-hud")).toBeVisible({ timeout: 30_000 });
}

test("a clan member finds the Clan Boss in its sector and opens the clan's Boss lobby", async ({ page }) => {
    test.setTimeout(120_000);
    await bootInSector(page, "Leaf");
    const boss = page.getByRole("button", { name: /Ancient Stone Golem, Clan Boss/ });
    await expect(boss).toBeAttached({ timeout: 30_000 });
    await expect(page.locator(".sector-world-boss-name.is-clan-boss")).toContainText("Clan Boss");
    // It holds one spot on the board; a phone's camera may need to bring it in.
    await boss.scrollIntoViewIfNeeded();
    await boss.click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "clan", { timeout: 30_000 });
});

test("in a beast week the clan's tailed beast stands there in its painted walk sheet", async ({ page }) => {
    test.setTimeout(120_000);
    await bootInSector(page, "Leaf", { id: "eclipse-wolf", name: "Eclipsefang", icon: "🐾", flavor: "", mechanic: "regen", sectorId: SECTOR });
    const beast = page.getByRole("button", { name: /Eclipsefang, Clan Boss/ });
    await expect(beast).toBeAttached({ timeout: 30_000 });
    await expect(beast).toHaveClass(/has-walk-sheet/);
    await expect(beast.locator(".sector-world-boss-sprite")).toHaveAttribute("style", /\/clan-boss\/eclipse-wolf-walk-v1\.webp/);
    const loaded = await page.evaluate(() => new Promise<boolean>((resolve) => {
        const image = new Image();
        image.onload = () => resolve(image.naturalWidth === 2160);
        image.onerror = () => resolve(false);
        image.src = "/clan-boss/eclipse-wolf-walk-v1.webp";
    }));
    expect(loaded, "the walk sheet is served").toBe(true);
});

test("a player with no clan never sees the Clan Boss", async ({ page }) => {
    test.setTimeout(120_000);
    await bootInSector(page, undefined);
    await expect(page.locator(".sector-hud")).toBeVisible();
    await page.waitForTimeout(1_500);
    await expect(page.locator(".sector-world-boss.is-clan-boss")).toHaveCount(0);
});
