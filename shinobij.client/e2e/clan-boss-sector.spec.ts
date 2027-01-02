import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";
import { returnToWorldAtlas } from "./helpers/sector-navigation";
import { weeklyBossRoamState } from "../src/lib/weekly-boss-roam";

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

async function bootInSector(page: Page, clan: string | undefined, boss: BossCard = GOLEM, company?: "world" | "weekly") {
    await page.clock.setFixedTime(SCENE_TIME);
    const save = { ...uiAuditSave(), currentSector: SECTOR };
    const bucket = Math.floor(SCENE_TIME / (6 * 60 * 60 * 1000));
    const wandererCooldowns: Record<string, number> = {};
    for (const offset of [-1, 0, 1]) {
        for (const index of [0, 1, 2]) wandererCooldowns[`w-${SECTOR}-${bucket + offset}-${index}`] = SCENE_TIME + 30 * 86_400_000;
    }
    save.character = { ...save.character, wandererCooldowns, ...(clan ? { clan } : {}) };
    const runtime = await installUiAuditRuntime(page, save);
    if (company === "world") {
        await page.route("**/api/world-boss-event**", route => route.fulfill({ json: {
            serverNow: SCENE_TIME,
            event: {
                eventId: "shared-sector", bossId: "hollow-maze-minotaur", bossName: "Donkaku",
                active: true, status: "roaming", currentSector: SECTOR, previousSector: 41, nextSector: 61,
                startedAt: SCENE_TIME - 20_000, endsAt: SCENE_TIME + 6_000_000, nextHopInMs: 760_000,
                hp: 900_000, hpMax: 1_000_000, participantCount: 0, movementPaused: false, minedCrystalNodeIds: [],
            },
        } }));
    }
    if (company === "weekly") {
        const weekly = { aiId: "ashen-dragon", bossName: "Ashen Dragon", startedAt: SCENE_TIME - 1_000,
            expiresAt: SCENE_TIME + 6_000_000, weekKey: "W61", attemptsByPlayer: { auditninja: 2 } };
        expect(weeklyBossRoamState(weekly, SCENE_TIME)?.currentSector).toBe(SECTOR);
        await page.route("**/api/weekly-boss**", route => route.fulfill({ json: { boss: weekly } }));
    }
    await page.route("**/api/clan-boss/get**", route => route.fulfill({
        status: 200, contentType: "application/json", body: JSON.stringify(clanBossView(Boolean(clan), boss)),
    }));
    await expectUiAuditBoot(page, runtime, "worldMap");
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
    // The camera clips the map on small screens and cannot be scrolled by focus.
    await openClanLobby(page, boss);
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "clan", { timeout: 30_000 });
});

async function openClanLobby(page: Page, boss: Locator) {
    await expect(page.locator(".continuous-world-map")).toHaveAttribute("aria-busy", "false");
    const shortcut = page.getByRole("button", { name: /Clan lobby for Ancient Stone Golem/ });
    // After an atlas jump the camera can retire the off-screen shortcut
    // between the visibility check and the click. A patrolling boss near the
    // screen edge also flips the off-screen beacon on and off as it crosses
    // half visibility. Use whichever is the current hit target at the tap.
    await expect(async () => {
        if (await page.locator('.app-shell[data-screen="clan"]').isVisible()) return;
        if (await shortcut.isVisible()) {
            await shortcut.click({ timeout: 3_000 });
            return;
        }
        await expect(boss).toBeAttached({ timeout: 3_000 });
        expect(await boss.evaluate(el => {
            const rect = el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
        })).toBe(true);
        await boss.click({ timeout: 3_000 });
    }).toPass({ timeout: 45_000 });
}

test("a shared sector keeps the clan lobby and world raid distinct", async ({ page }) => {
    test.setTimeout(120_000);
    await bootInSector(page, "Leaf", GOLEM, "world");
    await expect(page.locator(".sector-world-boss")).toHaveCount(2);
    await returnToWorldAtlas(page);
    const pin = page.locator(".atlas-sector-clan-boss.atlas-sector-world-boss");
    await expect(pin).toHaveAccessibleName(/clan boss Ancient Stone Golem.*Donkaku.*world boss event/i);
    await pin.click();
    await openClanLobby(page, page.getByRole("button", { name: /Ancient Stone Golem, Clan Boss/ }));
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "clan", { timeout: 30_000 });
});

test("the weekly boss hunts and challenges in the same painting", async ({ page }) => {
    test.setTimeout(120_000);
    await bootInSector(page, undefined, GOLEM, "weekly");
    const painting = page.locator(".sector-weekly-boss .weekly-boss-figure");
    await expect(painting).toBeAttached();
    const src = await painting.getAttribute("src");
    // The production bundle assigns opaque filenames to combat paintings.
    const expected = readFileSync("src/assets/combat-actors/creatures/apex-ai-ember-drake-idle.webp");
    const image = await page.request.get(src!);
    expect((await image.body()).equals(expected)).toBe(true);
    const dialog = page.getByRole("dialog", { name: /Ashen Dragon/ });
    await expect(dialog.getByRole("button", { name: "Stand & fight" })).toBeVisible({ timeout: 30_000 });
    const portrait = dialog.getByAltText("Ashen Dragon");
    await expect(portrait).toHaveAttribute("src", src!);
    await expect.poll(() => portrait.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(dialog).toContainText("Attempts used: 2/3");
    const charges: { fleeId: string; kind: string }[] = [];
    await page.route("**/api/sector/road-flee", route => {
        const charge = route.request().postDataJSON();
        charges.push(charge);
        return route.fulfill({ json: { ok: true, cost: { hp: 20, ryo: 15 }, fleeId: charge.fleeId,
            totals: charges.length === 1 ? {} : { hp: 20, ryo: 135 }, _saveVersion: 2 } });
    });
    const flee = dialog.getByRole("button", { name: "Flee" });
    await flee.click();
    await expect(dialog.getByRole("alert")).toContainText("try to run again");
    await flee.click();
    await expect(dialog).toHaveCount(0);
    await expect(painting).toHaveCount(0);
    expect(charges).toHaveLength(2);
    expect(charges[0].kind).toBe("road");
    expect(charges[0].fleeId).toBeTruthy();
    expect(charges[0]).toEqual(charges[1]);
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
