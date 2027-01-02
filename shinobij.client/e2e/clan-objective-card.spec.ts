import { expect, test, type Route } from "@playwright/test";
import { expectViewportSafe } from "./helpers/adaptive-assertions";
import { installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

/*
 * The clan objective card on the Clan Hall Overview (docs/clan-objectives-plan.md):
 * leadership picks from the board, members see three bars with their share and
 * the contributor board, and a full set of bars opens the finale lobby. The API
 * is mocked; the server rules have their own node tests (api/clan/_objective*.test.ts).
 */

function json(route: Route, body: unknown) {
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
}

const clan = {
    name: "Shadow Cell", village: "Stormveil Village", founderName: "AuditNinja",
    createdAt: Date.now() - 86_400_000, level: 8, xp: 300,
    treasury: { ryo: 25_000, fateShards: 0, boneCharms: 0, auraStones: 0, mythicSeals: 0, warSupply: 0, items: [] },
    members: [
        { name: "AuditNinja", village: "Stormveil Village", level: 85, specialty: "Ninjutsu", battleContrib: 2, eventContrib: 1, missionContrib: 1, isFounder: true, month: "2026-12" },
        { name: "ContributorWithAVeryLongName", village: "Stormveil Village", level: 45, specialty: "Taijutsu", battleContrib: 1, eventContrib: 1, missionContrib: 1, isFounder: false, month: "2026-12" },
    ],
    roleOverrides: {}, joinRequests: [], notices: [], warHistory: [],
};
const board = [
    { id: "festival", name: "Clan Festival", tagline: "Throw the clan a party, then defend it from bandits.", payoffText: "1.5× stat growth for 24 hours.", locked: false },
    { id: "training-grounds", name: "Hidden Training Grounds", tagline: "Build a secret dojo in the mountains.", payoffText: "+25% stat training for 7 days.", locked: false },
];
function runView(full: boolean) {
    const total = full ? 120 : 86;
    return {
        serverNow: Date.now(), clan: "Shadow Cell", canPick: true, board,
        names: { auditninja: "AuditNinja", contributorwithaverylongname: "ContributorWithAVeryLongName" },
        run: {
            runId: "cobj-e2e", objectiveId: "festival", clan: "Shadow Cell", startedAt: Date.now(), pickedBy: "auditninja",
            countedMembers: 6, barSize: 120, memberCap: 40, status: "filling",
            name: "Clan Festival", tagline: "Throw the clan a party, then defend it from bandits.",
            finaleText: "Bandits crash the festival. The party must defeat every bandit.", payoffText: "1.5× stat growth for 24 hours.", takesDonations: true,
            bars: [
                { key: "ingredients", label: "Ingredients", hint: "Gather herbs or catch fish, or donate them here.", total, size: 120, mine: 10 },
                { key: "deliveries", label: "Deliveries", hint: "Finish Sunscar caravan contracts.", total: 120, size: 120, mine: 15 },
                { key: "peace", label: "Keep the peace", hint: "Win battles or finish missions.", total: full ? 120 : 45, size: 120, mine: 4 },
            ],
            contributors: [
                { name: "contributorwithaverylongname", points: 88, tier: "elite" },
                { name: "auditninja", points: 29, tier: "field" },
            ],
            me: { name: "auditninja", points: 29, rank: 2 },
            finaleOpen: full,
        },
        finale: full ? { ready: ["contributorwithaverylongname"], imReady: false, active: null, last: null } : null,
    };
}

test("leadership picks an objective, members fill the bars, and full bars open the finale lobby", async ({ page }, testInfo) => {
    test.skip(!["chromium-desktop", "chromium-mobile"].includes(testInfo.project.name), "desktop and mobile Chromium cover the card's layout");
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const save = uiAuditSave();
    save.character = { ...save.character, clan: "Shadow Cell", clanFounder: true };
    await installUiAuditRuntime(page, save);

    let view: Record<string, unknown> = { serverNow: Date.now(), clan: "Shadow Cell", canPick: true, board, names: {}, run: null, finale: null };
    const posts: Array<Record<string, unknown>> = [];
    await page.route("**/api/save/clan-shadowcell", (route) => json(route, clan));
    await page.route("**/api/clan/objective", async (route) => {
        if (route.request().method() === "POST") {
            const body = route.request().postDataJSON() as Record<string, unknown>;
            posts.push(body);
            if (body.action === "pick") view = runView(false);
            if (body.action === "finale-ready") view = { ...runView(true), finale: { ready: ["contributorwithaverylongname", "auditninja"], imReady: true, active: null, last: null } };
            return json(route, { view });
        }
        return json(route, { view });
    });

    await page.goto("/#/clan", { waitUntil: "domcontentloaded" });
    const card = page.getByRole("region", { name: "Clan objective" });
    await expect(card.getByRole("heading", { name: "Choose this week’s objective" })).toBeVisible();
    await card.getByRole("listitem").filter({ hasText: "Clan Festival" }).getByRole("button", { name: "Pick" }).click();
    expect(posts.at(-1)).toMatchObject({ action: "pick", objectiveId: "festival" });

    await expect(card.getByRole("heading", { name: "Clan Festival" })).toBeVisible();
    await expect(card.getByRole("progressbar", { name: "Ingredients progress" })).toBeVisible();
    await expect(card.getByText("Finale: locked until all 3 bars are full.")).toBeVisible();
    await expect(card.getByText("Your share 10 / 40")).toBeVisible();
    // Members appear under the names they chose, not their account slugs.
    await expect(card.getByText("ContributorWithAVeryLongName", { exact: true })).toBeVisible();
    await expect(card.getByRole("img", { name: "Fortified Dojo" })).toBeVisible();
    await expect(card.getByRole("button", { name: /Donate/ })).toBeVisible();
    await expectViewportSafe(page, { horizontalScrollers: [".clan-tabs"] });

    // All three bars fill: the lobby opens.
    view = runView(true);
    await card.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(card.getByText(/^Finale ready: Bandits crash the festival/)).toBeVisible();
    await card.getByRole("button", { name: "I’m ready" }).click();
    expect(posts.at(-1)).toMatchObject({ action: "finale-ready" });
    await expect(card.getByRole("button", { name: "Not ready" })).toBeVisible();
    await expect(card.getByRole("button", { name: "Start with 2" })).toBeVisible();
    await expectViewportSafe(page, { horizontalScrollers: [".clan-tabs"] });
    await card.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: testInfo.outputPath("clan-objective-card.png"), fullPage: false });
    expect(errors).toEqual([]);
});

test("the clan blade shows its holder, and the leader renames it and picks its picture", async ({ page }, testInfo) => {
    test.skip(!["chromium-desktop", "chromium-mobile"].includes(testInfo.project.name), "desktop and mobile Chromium cover the card's layout");
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const save = uiAuditSave();
    save.character = { ...save.character, clan: "Shadow Cell", clanFounder: true };
    await installUiAuditRuntime(page, save);
    const blade = (name: string, art: string) => ({
        name, art, holder: "contributorwithaverylongname", holderUntil: Date.UTC(2026, 11, 9, 12),
        tags: [{ name: "Bleed", percent: 34 }, { name: "Armor Break", percent: 22 }],
    });
    let view: Record<string, unknown> = { ...runView(false), blade: blade("Shadow Cell Blade", "/items/shop-ashen-dragon-katana-v1.webp"), canStyleBlade: true };
    const posts: Array<Record<string, unknown>> = [];
    await page.route("**/api/save/clan-shadowcell", (route) => json(route, clan));
    await page.route("**/api/clan/objective", async (route) => {
        if (route.request().method() === "POST") {
            const body = route.request().postDataJSON() as Record<string, unknown>;
            posts.push(body);
            if (body.action === "blade-style") view = { ...view, blade: blade(String(body.bladeName), "/items/shop-frostfang-oathblade-v1.webp") };
        }
        return json(route, { view });
    });

    await page.goto("/#/clan", { waitUntil: "domcontentloaded" });
    const card = page.getByRole("region", { name: "Clan objective" });
    await expect(card.getByRole("heading", { name: "Shadow Cell Blade" })).toBeVisible();
    await expect(card.getByText("Bleed 34%")).toBeVisible();
    await expect(card.getByText(/Wielded by ContributorWithAVeryLongName until/)).toBeVisible();
    await card.getByText("Name the blade").click();
    await card.getByLabel("Name").fill("Moonfall Edge");
    await card.getByRole("radio", { name: "Frostfang Oathblade" }).click();
    await card.getByRole("button", { name: "Save" }).click();
    expect(posts.at(-1)).toMatchObject({ action: "blade-style", bladeName: "Moonfall Edge", bladeArt: "frostfang" });
    await expect(card.getByRole("heading", { name: "Moonfall Edge" })).toBeVisible();
    await expectViewportSafe(page, { horizontalScrollers: [".clan-tabs"] });
    await card.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: testInfo.outputPath("clan-blade.png"), fullPage: false });
    expect(errors).toEqual([]);
});

test("a sealed tailed beast shows its host on the card and lifts the built buildings", async ({ page }, testInfo) => {
    test.skip(!["chromium-desktop", "chromium-mobile"].includes(testInfo.project.name), "desktop and mobile Chromium cover the card's layout");
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const save = uiAuditSave();
    save.character = { ...save.character, clan: "Shadow Cell", clanFounder: true };
    await installUiAuditRuntime(page, save);
    const now = Date.now(), day = 86_400_000;
    const sealed = { ...clan, upgrades: { trainingGrounds: 5, warRoom: 0 },
        treasury: { ...clan.treasury, ryo: 75_000, warSupply: 200 },
        beastSeal: { tails: 3, beastId: "mirewing-heron", from: now - day, until: now + 27 * day, hosts: ["auditninja"] } };
    await page.route("**/api/save/clan-shadowcell", (route) => json(route, sealed));
    const offered: number[] = [];
    await page.route("**/api/clan/upgrade/purchase", route => {
        const body = route.request().postDataJSON();
        offered.push(body.expectedLevel);
        if (offered.length === 1) {
            // The other leader bought level six while our card was open.
            sealed.upgrades.trainingGrounds = 6;
            sealed.treasury.ryo -= 15_000;
            sealed.treasury.warSupply -= 30;
            return route.fulfill({ status: 409, json: { error: "The building level changed. Check the new price." } });
        }
        sealed.upgrades.trainingGrounds = 7;
        sealed.treasury.ryo -= 17_500;
        sealed.treasury.warSupply -= 35;
        return json(route, { ok: true, level: 7, upgrades: sealed.upgrades, treasury: sealed.treasury });
    });
    await page.route("**/api/clan/objective", (route) => json(route, { view: {
        ...runView(false), beast: { name: "Mirewing", tails: 3, until: now + 27 * day, host: "auditninja", hostUntil: now + 6 * day } } }));

    await page.goto("/#/clan", { waitUntil: "domcontentloaded" });
    const card = page.getByRole("region", { name: "Clan objective" });
    const line = card.locator(".cobj-f").filter({ hasText: "is sealed" });
    await expect(line).toContainText("Mirewing is sealed");
    await expect(line).toContainText("counts 3 levels higher for 27 more days");
    await expect(line).toContainText("Beast Host: AuditNinja (you)");
    await expect(line).toContainText("for 6 more days");
    await expectViewportSafe(page, { horizontalScrollers: [".clan-tabs"] });
    await card.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: testInfo.outputPath("clan-beast-seal.png"), fullPage: false });

    await page.locator(".clan-tabs").getByRole("button", { name: "Upgrades" }).click();
    const grounds = page.locator(".clan-upgrade-card").filter({ hasText: "Training Grounds" });
    await expect(grounds).toContainText("Level 5 / 50 · counts as 8 (sealed beast)");
    const unbuilt = page.locator(".clan-upgrade-card").filter({ hasText: "War Room" });
    await expect(unbuilt).not.toContainText("counts as", { timeout: 1000 });
    await expectViewportSafe(page, { horizontalScrollers: [".clan-tabs"] });
    await page.screenshot({ path: testInfo.outputPath("clan-beast-upgrades.png"), fullPage: false });
    const upgrade = grounds.getByRole("button", { name: "Upgrade", exact: true });
    await upgrade.click();
    await expect(page.getByText("The building level changed. Check the new price.")).toBeVisible();
    await page.locator(".game-alert-ok").click();
    await expect(grounds).toContainText("Level 6 / 50 · counts as 9");
    await expect(grounds).toContainText("17,500 Ryo + 35 War Supply");
    expect(offered).toEqual([5]);
    await upgrade.click();
    await expect(grounds).toContainText("Level 7 / 50 · counts as 10");
    await expect(page.locator(".clan-upgrade-intro")).toContainText("42,500 Ryo · 135 War Supply");
    expect(offered).toEqual([5, 6]);
    expect(errors).toEqual([]);
});

test("any activity that fills a bar shows one gold reward line", async ({ page }, testInfo) => {
    test.skip(!["chromium-desktop", "chromium-mobile"].includes(testInfo.project.name), "desktop and mobile Chromium cover the toast's layout");
    const save = uiAuditSave();
    save.character = { ...save.character, clan: "Shadow Cell" };
    await installUiAuditRuntime(page, save);
    await page.route("**/api/save/clan-shadowcell", (route) => json(route, clan));
    // A gather reply as the server sends it: the credit rides on the activity's own reply.
    await page.route("**/api/world/claim-gather", (route) => json(route, {
        ok: true, rewards: [], replayed: false,
        clanObjectiveCredit: { objectiveId: "festival", objectiveName: "Clan Festival",
            bars: [{ key: "ingredients", label: "Ingredients", added: 1 }, { key: "dojo", label: "Build the dojo", added: 1 }] },
    }));
    await page.route("**/api/world/explore", (route) => json(route, { ok: true, replayed: true }));
    await page.goto("/#/clan", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Shadow Cell" })).toBeVisible();

    await page.evaluate(() => fetch("/api/world/claim-gather", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }));
    const toast = page.locator(".game-toast-objective");
    await expect(toast).toHaveCount(1);
    await expect(toast).toContainText("Clan Festival");
    await expect(toast).toContainText("+1 Ingredients · +1 Build the dojo");
    // In CSS pixels: the phone layout scales its viewport (85%), so compare with innerWidth.
    const box = await toast.boundingBox();
    const layoutWidth = await page.evaluate(() => window.innerWidth);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(layoutWidth);
    await page.screenshot({ path: testInfo.outputPath("clan-objective-toast.png") });

    // A reply with no credit (here a replayed explore) adds no line.
    await page.evaluate(() => fetch("/api/world/explore", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }));
    await expect(toast).toHaveCount(1);
});
