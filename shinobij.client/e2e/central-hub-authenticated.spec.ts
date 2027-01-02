import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type Route, type TestInfo } from "@playwright/test";
import { visiblePageSize } from "./helpers/visible-page-size";
import { PUBLIC_CAPABILITY_IDS } from "../../shared/public-capabilities";
import { LATEST_PATCH_NOTE } from "../src/data/patch-notes";

async function checkWorkshop(dialog: Locator, name: string) {
    if (name === "Awakening Stone") {
        const meters = dialog.getByRole("meter");
        await expect(meters).toHaveCount(3);
        await expect(dialog.getByRole("meter", { name: "Bone Charms" })).toHaveAttribute("aria-valuemin", "0");
        expect(await meters.evaluateAll(nodes => nodes.every(node =>
            Number(node.getAttribute("aria-valuemax")) > 0
            && node.getAttribute("aria-valuenow") === node.getAttribute("aria-valuemax"),
        ))).toBe(true);
    }
    if (name === "Crafter") {
        const summary = dialog.locator(".cf-mats-head");
        await summary.click();
        await expect(dialog.locator(".cf-mats[open] .cf-mat-grid")).toBeVisible();
        const materials = dialog.locator(".cf-mats");
        expect(await materials.evaluate(panel =>
            panel.clientHeight >= panel.scrollHeight - 1
            && panel.getBoundingClientRect().bottom <= panel.parentElement!.querySelector(".cf-special-grid")!.getBoundingClientRect().top,
        )).toBe(true);
        await summary.click();
        await expect(dialog.locator(".cf-mats[open]")).toHaveCount(0);
        for (const kind of ["Weapon", "Armor"]) {
            const tab = dialog.getByRole("button", { name: kind === "Weapon" ? "Weapons" : "Armor", exact: true });
            await tab.click();
            await expect(tab).toHaveAttribute("aria-pressed", "true");
            for (const label of [`${kind} Name`, "Flavor Text", `${kind} Image`]) {
                await expect(dialog.getByLabel(label, { exact: true })).toBeVisible();
            }
            if (kind === "Armor") {
                await expect(dialog.getByRole("combobox", { name: "Armor Slot" })).toBeVisible();
            }
            // A schematic's numbers are rolled, so its card explains them in the odds list.
            const cards = dialog.getByTestId(`schematic-forge-${kind.toLowerCase()}`).locator(".cf-card");
            const odds = cards.locator(".sf-odds > summary");
            await expect(odds).toHaveCount(await cards.count());
            await expect(odds.first()).toBeVisible();
            expect(await odds.evaluateAll(nodes => (nodes as HTMLElement[]).every(node =>
                node.offsetHeight >= 44 && node.offsetWidth >= 44,
            ))).toBe(true);
            await odds.first().click();
            await expect(cards.first().getByRole("row").filter({ hasText: kind === "Armor" ? "Protection" : "Offense" })).toContainText(/\d+(\.\d+)?%/);
            await odds.first().click();
            await expect(cards.first().getByRole("table")).toHaveCount(0);
        }
        await dialog.getByRole("button", { name: "Supplies", exact: true }).click();
    }
}

type SavePayload = {
    character?: Record<string, unknown>;
    [key: string]: unknown;
};

function json(route: Route, body: unknown, status = 200) {
    return route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
    });
}

async function installAuthenticatedApi(page: Page, characterOverrides: Record<string, unknown> = {}) {
    let save: SavePayload | null = null;
    let saveVersion = 0;
    let failNextAwakeningSave = false;
    let ignoreNextAwakeningSave = false;
    const materialBalances = { boneCharms: 500, auraStones: 500, mythicSeals: 500 };

    await page.addInitScript(() => {
        for (let index = localStorage.length - 1; index >= 0; index -= 1) {
            const key = localStorage.key(index);
            if (key?.startsWith("ninjav-save-conflict-v1:")) localStorage.removeItem(key);
        }
        localStorage.setItem("shinobix:storage-notice-ack", "1");
        localStorage.setItem("villageView.v1", "menu");
    });

    await page.route("**/api/**", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname;

        if (path === "/api/perf-beacon") return route.fulfill({ status: 204 });
        if (path === "/api/player/capabilities") {
            return json(route, {
                ok: true,
                capabilities: Object.fromEntries(PUBLIC_CAPABILITY_IDS.map((id) => [
                    id,
                    { state: "available", reason: "available" },
                ])),
            });
        }
        if (path === "/api/player-auth") return json(route, { ok: true, token: "e2e-session-token" });

        if (path.toLowerCase() === "/api/save/auditninja") {
            if (request.method() === "GET") {
                return save ? json(route, { ...save, _saveVersion: saveVersion }) : json(route, { error: "Not found" }, 404);
            }
            if (request.method() === "POST") {
                const incoming = request.postDataJSON() as SavePayload;
                const incomingBloodlineCount = Array.isArray(incoming.savedBloodlines) ? incoming.savedBloodlines.length : 0;
                const savedBloodlineCount = Array.isArray(save?.savedBloodlines) ? save.savedBloodlines.length : 0;
                // Forge acknowledgements can schedule an unrelated background
                // autosave. Fail only the ownership-expanding Awakening write so
                // that autosave cannot consume this one-shot regression fixture.
                if (failNextAwakeningSave && incomingBloodlineCount > savedBloodlineCount) {
                    failNextAwakeningSave = false;
                    return json(route, { error: "Injected persistence failure" }, 500);
                }
                if (ignoreNextAwakeningSave && incomingBloodlineCount > savedBloodlineCount) {
                    ignoreNextAwakeningSave = false;
                    saveVersion += 1;
                    const retained = (save?.savedBloodlines as Array<{ id: string; rank: string }> | undefined) ?? [];
                    return json(route, { ok: true, _saveVersion: saveVersion,
                        savedBloodlineIds: retained.map((bloodline) => bloodline.id),
                        savedBloodlineRanks: Object.fromEntries(retained.map((bloodline) => [bloodline.id, bloodline.rank])),
                        equippedBloodlineId: save?.character?.equippedBloodlineId ?? null });
                }
                saveVersion += 1;
                save = {
                    ...incoming,
                    currentSector: 0,
                    character: {
                        ...(incoming.character ?? {}),
                        onboardingStep: "done",
                        ryo: 1_000_000,
                        fateShards: 500,
                        ...materialBalances,
                        element: "Water",
                        elements: ["Water", "Wind"],
                        inventory: [
                            ...((incoming.character?.inventory as string[] | undefined) ?? []),
                            "dungeon-key",
                        ],
                        ...characterOverrides,
                    },
                };
                const retained = (save.savedBloodlines as Array<{ id: string; rank: string }> | undefined) ?? [];
                return json(route, { ok: true, _saveVersion: saveVersion,
                    ...(request.headers()["x-bloodline-equip-intent"] ? {
                        savedBloodlineIds: retained.map((bloodline) => bloodline.id),
                        savedBloodlineRanks: Object.fromEntries(retained.map((bloodline) => [bloodline.id, bloodline.rank])),
                        equippedBloodlineId: save.character?.equippedBloodlineId ?? null,
                    } : {}) });
            }
        }

        if (path === "/api/battle-lock") return json(route, { lock: null });
        if (path === "/api/world-state") return json(route, { territories: [], wars: [], standings: [] });
        if (path === "/api/clan/war/list") return json(route, { wars: [] });
        if (path === "/api/game-state") return json(route, { villageStates: {}, arenaActiveFights: [] });
        if (path === "/api/world-boss-event") return json(route, { ok: true, serverNow: Date.now(), event: null });
        if (path === "/api/weekly-boss") return json(route, { boss: null, fightEnabled: true });
        if (path === "/api/ranked-season") return json(route, { current: null, lastSeason: null });
        if (path === "/api/legacy/status") return json(route, { enabled: false });
        if (path === "/api/towers/floors") return json(route, { floors: [] });

        return json(route, {
            ok: true,
            players: [],
            images: {},
            categories: {},
            ladder: [],
            leaderboard: [],
            announcements: [],
            eras: [],
            entries: [],
        });
    });

    return {
        hasSave: () => save !== null,
        getSave: () => save,
        getSaveVersion: () => saveVersion,
        failNextAwakeningSave: () => { failNextAwakeningSave = true; },
        ignoreNextAwakeningSave: () => { ignoreNextAwakeningSave = true; },
        setMaterialBalance: (currency: keyof typeof materialBalances, balance: number) => {
            materialBalances[currency] = balance;
            if (save?.character) save.character[currency] = balance;
        },
    };
}

async function createAccount(page: Page) {
    await page.goto("/", { waitUntil: "networkidle" });
    await page.getByTestId("start-create").click();
    await page.locator(".cc-village-card").first().click();
    await page.getByRole("button", { name: "Choose bloodline" }).click();
    await page.locator(".cc-bloodline-card").first().click();
    await page.getByRole("button", { name: "Choose avatar" }).click();
    await page.locator(".cc-avatar-card").first().click();
    await page.getByRole("button", { name: "Preview Shinobi" }).click();
    await page.getByRole("button", { name: "Name and password" }).click();
    await page.getByLabel("Name").fill("AuditNinja");
    await page.locator("#cc-password").fill("Audit!Pass1234");
    await page.locator("#cc-confirm-password").fill("Audit!Pass1234");
    await page.locator("#cc-birth-year").selectOption("1995");
    await page.getByRole("button", { name: "Enter the World" }).click();
}

test("a new character saves the preset while the shared portrait is still uploading", async ({ page }, info) => {
    test.skip(info.project.name !== "chromium-desktop", "exercise the creation order on one authenticated browser");
    test.setTimeout(120_000);
    const api = await installAuthenticatedApi(page);
    let release!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    let uploading = false;
    await page.route("**/api/images", async route => {
        if (route.request().method() !== "POST" || !String(route.request().postDataJSON()?.id).startsWith("avatar:")) {
            return route.fallback();
        }
        uploading = true;
        await hold;
        await json(route, { ok: true });
    });
    try {
        await createAccount(page);
        await expect.poll(() => uploading, { timeout: 30_000 }).toBe(true);
        await expect.poll(api.hasSave, { timeout: 7_000 }).toBe(true);
        expect(api.getSave()?.character?.avatarImage).toMatch(/^\/starter-avatar-/);
    } finally {
        release();
    }
});

async function returnToCentral(page: Page) {
    await page.goto("/#/centralHub");
    // Hash-only navigation does not reload the SPA, and this app intentionally
    // restores bookmarked screens only during boot.
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /Central\s*The Thousand Gates/i })).toBeVisible();
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
    await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true, animations: "disabled" });
}

test("authenticated player can open every Central Hub system", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    test.skip(testInfo.project.name !== "chromium-desktop", "one full authenticated route certification is sufficient");
    const api = await installAuthenticatedApi(page);
    await createAccount(page);
    await expect.poll(api.hasSave).toBe(true);
    await expect.poll(() => page.evaluate(() => {
        const raw = localStorage.getItem("ninjav-admin-build-v1");
        return raw ? JSON.parse(raw).currentAccountName : "";
    })).toBe("AuditNinja");
    await returnToCentral(page);
    await capture(page, testInfo, "central-premium-desktop");

    const navigations = [
        { tile: "Arena District", heading: "Arena District" },
        { tile: "Shinobi Council Hall", heading: "Shinobi Council Hall" },
        { tile: "Grand Marketplace", heading: "Grand Marketplace" },
        { tile: "Shinobi Outpost", heading: /Shinobi Outpost/ },
        { tile: "Hall of Legends", heading: "Hall of Legends" },
        { tile: "Pet Colosseum", heading: "Pet Colosseum" },
        { tile: "World Bosses", heading: "Weekly Boss" },
    ] as const;

    for (const destination of navigations) {
        await page.locator(".central-card").filter({ hasText: destination.tile }).click();
        await expect(page.getByRole("heading", { name: destination.heading }).first()).toBeVisible();
        if (destination.tile === "Shinobi Outpost") {
            const rankUp = page.locator(".rank-up-btn");
            await expect(rankUp).toContainText(/^Rank up → /);
            await expect(rankUp).not.toContainText("?");
            await capture(page, testInfo, "hunter-guild-rank-up-desktop");
        }
        if (destination.tile === "Shinobi Council Hall") {
            await capture(page, testInfo, "council-hall-premium-desktop");
            await page.getByRole("button", { name: "Return to Central" }).click();
            await expect(page.getByRole("heading", { name: /Central\s*The Thousand Gates/i })).toBeVisible();
            continue;
        }
        if (destination.tile === "World Bosses") {
            const tabs = page.getByRole("navigation", { name: "World Boss tabs" });
            const weeklyTab = tabs.getByRole("button", { name: /Weekly Boss/ });
            const roamingBossTab = tabs.getByRole("button", { name: /Roaming Boss/ });
            await expect(weeklyTab).toHaveAttribute("aria-pressed", "true");
            await roamingBossTab.click();
            await expect(page.getByRole("heading", { name: "No active World Boss event" })).toBeVisible();
            await expect(roamingBossTab).toHaveAttribute("aria-pressed", "true");
            await weeklyTab.click();
            await expect(page.getByRole("heading", { name: "Weekly Boss" }).first()).toBeVisible();
            await capture(page, testInfo, "world-boss-tabs-desktop");
        }
        await returnToCentral(page);
    }

    for (const name of ["Ancient Archives", "Awakening Stone", "Crafter", "Relic Dungeons", "Celestial Tower"]) {
        const opener = page.locator(".central-card").filter({ hasText: name });
        await opener.click();
        const dialog = page.getByRole("dialog", { name });
        await expect(dialog).toBeVisible();
        if (name === "Ancient Archives" || name === "Celestial Tower") {
            const content = dialog.locator(name === "Ancient Archives" ? ".archives-panel" : ".celestial-panel");
            await expect.poll(() => content.evaluate(panel =>
                Math.abs(panel.parentElement!.clientWidth - panel.getBoundingClientRect().width),
            )).toBeLessThanOrEqual(1);
        }
        await checkWorkshop(dialog, name);
        if (name === "Awakening Stone") {
            const rerollButtons = dialog.locator(".aw-roll-row .aw-paid-btn");
            await expect(rerollButtons).toHaveCount(2);
            await expect(dialog.getByRole("button", { name: /^Reroll element 1 element/ })).toBeVisible();
            await expect(dialog.getByRole("button", { name: /^Reroll elements Both elements/ })).toBeVisible();
            // Paid random rolls publish their odds before purchase (shared/awakening-roll.ts).
            await expect(dialog.getByText(/^A single reroll gives .+, each with a [\d.]+% chance\./)).toBeVisible();
            await capture(page, testInfo, "awakening-stone-premium-desktop");
            const forge = dialog.getByRole("heading", { name: /Bloodline Awakening/i });
            await forge.scrollIntoViewIfNeeded();
            await expect(forge).toBeVisible();
            const sRankForge = dialog.locator(".aw-forge-card.rank-s");
            await sRankForge.scrollIntoViewIfNeeded();
            await expect(sRankForge).toBeVisible();
            await dialog.screenshot({ path: testInfo.outputPath("awakening-stone-forge-premium-desktop.png"), animations: "disabled" });
        }
        if (name === "Relic Dungeons") await capture(page, testInfo, "relic-dungeons-premium-desktop");
        await expect(dialog.locator(":focus")).toHaveCount(1);
        await expect.poll(() => page.evaluate(() => (document.querySelector("#root") as HTMLElement | null)?.inert)).toBe(true);
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
        await expect(opener).toBeFocused();
        await expect.poll(() => page.evaluate(() => (document.querySelector("#root") as HTMLElement | null)?.inert ?? false)).toBe(false);
    }

    const accessibility = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
    expect(accessibility.violations.filter((violation) =>
        ["serious", "critical"].includes(violation.impact ?? ""))).toEqual([]);
});

test("the Next Goal Awakening Stone button opens the stone on Central and shows the free roll's odds", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    test.skip(testInfo.project.name !== "chromium-desktop", "one route certification is sufficient");
    // The full Next Goal banner is the phone presentation (CSS hides it at >=981px).
    await page.setViewportSize({ width: 412, height: 915 });
    const api = await installAuthenticatedApi(page, {
        level: 10,
        element: "",
        elements: [],
        claimedAwakenings: [],
        academyChecklistClaimed: false,
    });
    // An established player also gets the latest What's New note, which covers Central.
    await page.addInitScript((version) => {
        localStorage.setItem("patchNotes.lastSeenVersion.v1", version);
    }, LATEST_PATCH_NOTE?.version ?? "");
    await createAccount(page);
    await expect.poll(api.hasSave).toBe(true);
    await page.goto("/#/centralHub");
    await page.reload({ waitUntil: "networkidle" });
    // A Lv 10 save queues its level-up story scenes; skip them to reach Central.
    const centralHeading = page.getByRole("heading", { name: /Central\s*The Thousand Gates/i });
    const skipScene = page.getByRole("button", { name: "Skip", exact: true });
    await expect.poll(async () => {
        if (await centralHeading.isVisible()) return true;
        if (await skipScene.isVisible()) await skipScene.click().catch(() => undefined);
        return false;
    }, { timeout: 30_000 }).toBe(true);

    // Before the fix this button navigated to Central, the screen already shown, and did nothing.
    const goal = page.locator(".next-goal-pin");
    await expect(goal).toContainText("Awaken your first element");
    await expect(goal).not.toContainText("Free roll at Level 2");
    await goal.getByRole("button", { name: /Awakening Stone/ }).click();

    const dialog = page.getByRole("dialog", { name: "Awakening Stone" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Awaken element/ })).toBeVisible();
    await expect(dialog.getByText("The stone gives Water, Wind, Earth, Lightning or Fire, each with a 20% chance.")).toBeVisible();
    await capture(page, testInfo, "next-goal-awakening-free-roll-odds-mobile");
});

// poisonCeiling mirrors POISON_CAP_BY_RANK (api/combat-core/formulas.ts): creator
// Poison resolves at the rank's Poison ceiling whatever strength is stored.
const bloodlineAwakeningContracts = [
    { rank: "B Rank", rankClass: "rank-b", currency: "boneCharms", jutsuCount: 4, pointBudget: 7, percentChoices: ["25%", "30%"], poisonCeiling: 12 },
    { rank: "A Rank", rankClass: "rank-a", currency: "auraStones", jutsuCount: 5, pointBudget: 10, percentChoices: ["25%", "30%"], poisonCeiling: 12 },
    { rank: "S Rank", rankClass: "rank-s", currency: "mythicSeals", jutsuCount: 5, pointBudget: 11, percentChoices: ["30%", "35%"], poisonCeiling: 14 },
] as const;

for (const contract of bloodlineAwakeningContracts) {
    test(`${contract.rank} Awakening ritual opens its rank-specific builder`, async ({ page }, testInfo) => {
        test.setTimeout(90_000);
        const isDesktopContract = testInfo.project.name === "chromium-desktop";
        const isMobileSCertification = testInfo.project.name === "chromium-mobile" && contract.rank === "S Rank";
        test.skip(!isDesktopContract && !isMobileSCertification, "desktop covers every rank; mobile certifies the densest S Rank editor");
        const api = await installAuthenticatedApi(page);
        await createAccount(page);
        await expect.poll(api.hasSave).toBe(true);
        const preAwakeningCharacter = api.getSave()?.character as Record<string, unknown>;
        const preAwakeningEquipped = [...(preAwakeningCharacter.equippedJutsuIds as string[] ?? [])];
        const preAwakeningMastery = [...(preAwakeningCharacter.jutsuMastery as Array<{ jutsuId: string; level: number }> ?? [])];
        const preAwakeningBloodlines = structuredClone((api.getSave()?.savedBloodlines as unknown[] | undefined) ?? []);
        await returnToCentral(page);

        let requestedRank = "";
        await page.route("**/api/bloodlines/forge", async (route) => {
            const requestBody = route.request().postDataJSON() as { rank?: string };
            requestedRank = requestBody.rank ?? "";
            const currentSave = api.getSave();
            const currentCharacter = currentSave?.character ?? {};
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({
                    ok: true,
                    rank: contract.rank,
                    currency: contract.currency,
                    cost: 100,
                    balance: 400,
                    character: { ...currentCharacter, [contract.currency]: 400 },
                    _saveVersion: api.getSaveVersion() + 1,
                }),
            });
        });

        await page.locator(".central-card").filter({ hasText: "Awakening Stone" }).click();
        const dialog = page.getByRole("dialog", { name: "Awakening Stone" });
        await expect(dialog).toBeVisible();
        const ritualCard = dialog.locator(`.aw-forge-card.${contract.rankClass}`);
        const builderSpec = ritualCard.getByLabel(`${contract.rank} builder limits`);
        await expect(builderSpec).toContainText(`${contract.jutsuCount}Techniques`);
        await expect(builderSpec).toContainText(`${contract.pointBudget}Point cap`);
        await expect(builderSpec).toContainText(`${contract.percentChoices.join(" / ")}Tag power`);
        await ritualCard.locator(".aw-forge-btn").click();

        await expect.poll(() => requestedRank).toBe(contract.rank);
        await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "bloodlineMaker");
        await expect(page.getByRole("heading", { name: "Bloodline Awakening" })).toBeVisible();
        await expect(page.getByText("Ritual attuned")).toBeVisible();
        await expect(page.getByRole("button", { name: /Awakening Stone/ })).toBeVisible();

        const summary = page.getByLabel("Awakening summary");
        await expect(summary.locator("span").filter({ hasText: "Ritual grade" }).locator("strong")).toHaveText(contract.rank);
        await expect(summary.locator("span").filter({ hasText: "Techniques" }).locator("strong")).toHaveText(String(contract.jutsuCount));
        await expect(summary.locator("span").filter({ hasText: "Build budget" }).locator("strong")).toHaveText(`0/${contract.pointBudget}`);
        await expect(page.locator(".bloodline-rank-locked")).toContainText(contract.rank);
        await expect(page.locator(".bloodline-rank-locked")).toContainText("Locked");
        await expect(page.locator(".bloodline-wizard-step")).toHaveCount(contract.jutsuCount + 2);
        await expect(page.locator(".bloodline-awakening-build-meter b")).toHaveText(`0 / ${contract.pointBudget}`);

        await page.locator(".bloodline-wizard-step").filter({ hasText: "Jutsu 1" }).click();
        await expect(page.getByRole("heading", { name: `Jutsu 1 of ${contract.jutsuCount}` })).toBeVisible();
        const tagSelect = page.locator(".tag-picker select:not(.tag-percent-select)").first();

        // Poison's potency has its own rank ceiling in combat, so every creator
        // strength plays the same: the picker states that value instead of
        // offering a choice that changes nothing.
        await tagSelect.selectOption("Poison");
        await expect(page.locator(".tag-percent-select")).toHaveCount(0);
        const poisonHelp = page.locator(".tag-picker").first().locator(".tag-effect-help");
        await expect(poisonHelp).toContainText('Poisons the target for 2 rounds.');
        // Combat charges spent chakra/stamina × capped potency × 12 HP.
        await expect(poisonHelp).toContainText(`base HP damage equal to ${contract.poisonCeiling * 12}% of the amount spent`);
        await expect(poisonHelp).toContainText('free casts cause none');

        // Rank-specific tag power is certified on a tag whose strength really varies.
        await tagSelect.selectOption("Decrease Damage Given");
        const percentSelect = page.locator(".tag-percent-select").first();
        await expect(percentSelect).toBeVisible();
        await expect(percentSelect.locator("option")).toHaveText([...contract.percentChoices]);
        await expect(percentSelect).toHaveValue(contract.percentChoices.at(-1)!.replace("%", ""));
        // An amp/DR tag at the creator cap pays the at-cap price.
        await expect(page.locator(".bloodline-points-total")).toHaveText("Jutsu Points: 0.75");
        await expect(page.locator(".bloodline-awakening-build-meter b")).toHaveText(`0.75 / ${contract.pointBudget}`);
        await expect(page.getByLabel("Jutsu target")).toHaveValue("OPPONENT");
        await expect(page.getByLabel("Jutsu method")).toHaveValue("SINGLE");
        await expect(page.getByRole("button", { name: "40 AP utility" })).toBeVisible();
        await expect(page.getByRole("button", { name: "60 AP damage" })).toBeVisible();

        await page.screenshot({
            path: testInfo.outputPath(`bloodline-awakening-${contract.rank.charAt(0).toLowerCase()}-builder.png`),
            fullPage: false,
            animations: "disabled",
        });

        await page.locator(".inline-grid").scrollIntoViewIfNeeded();
        await page.screenshot({
            path: testInfo.outputPath(`bloodline-awakening-${contract.rank.charAt(0).toLowerCase()}-editor.png`),
            fullPage: false,
            animations: "disabled",
        });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

        await page.locator(".bloodline-wizard-step").filter({ hasText: "Details" }).click();
        await page.locator(".bloodline-wizard-panel > input").first().fill(`${contract.rank} Audit Legacy`);
        await page.locator(".bloodline-wizard-step").filter({ hasText: "Review" }).click();
        const saveButton = page.getByRole("button", { name: "Awaken bloodline" });
        await expect(saveButton).toBeEnabled();
        if (contract.rank === "B Rank") {
            api.failNextAwakeningSave();
            await saveButton.click();
            const failure = page.getByRole("alertdialog", { name: "Notice" });
            await expect(failure).toContainText("was not saved");
            await expect(failure).toContainText("current bloodline is unchanged");
            await failure.getByRole("button", { name: "OK" }).click();
            await expect(saveButton).toBeEnabled();
            expect(api.getSave()?.savedBloodlines).toEqual(preAwakeningBloodlines);
            expect((api.getSave()?.character as Record<string, unknown>).equippedBloodlineId).toBe(preAwakeningCharacter.equippedBloodlineId);
            api.ignoreNextAwakeningSave();
            await saveButton.click();
            const silentlyRejected = page.getByRole("alertdialog", { name: "Notice" });
            await expect(silentlyRejected).toContainText("was not saved");
            await silentlyRejected.getByRole("button", { name: "OK" }).click();
            expect(api.getSave()?.savedBloodlines).toEqual(preAwakeningBloodlines);
        }
        await saveButton.click();

        await expect.poll(() => {
            const bloodlines = api.getSave()?.savedBloodlines;
            return Array.isArray(bloodlines) ? (bloodlines[0] as Record<string, unknown> | undefined)?.rank : undefined;
        }).toBe(contract.rank);
        const savedBloodline = (api.getSave()?.savedBloodlines as Array<Record<string, unknown>>)[0]!;
        const savedJutsus = savedBloodline.jutsus as Array<Record<string, unknown>>;
        const savedTags = savedJutsus[0]!.tags as Array<Record<string, unknown>>;
        expect(savedBloodline.totalPoints).toBe(0.75);
        expect(savedJutsus).toHaveLength(contract.jutsuCount);
        expect(savedTags[0]).toMatchObject({ name: "Decrease Damage Given", percent: Number(contract.percentChoices.at(-1)!.replace("%", "")) });
        const savedCharacter = api.getSave()?.character as Record<string, unknown>;
        expect(savedCharacter.equippedBloodlineId).toBe(savedBloodline.id);
        // Awakening equips the new bloodline. The prior bloodline's techniques
        // leave the loadout while their mastery remains in the archive.
        expect(preAwakeningEquipped.length).toBeGreaterThan(0);
        expect(savedCharacter.equippedJutsuIds).toEqual([]);
        const savedMastery = savedCharacter.jutsuMastery as Array<{ jutsuId: string; level: number }>;
        for (const previous of preAwakeningMastery) {
            expect(savedMastery).toContainEqual(expect.objectContaining(previous));
        }
        for (const jutsu of savedJutsus) {
            expect(savedMastery).toContainEqual(expect.objectContaining({ jutsuId: jutsu.id, level: 1 }));
        }
    });
}

test("a paid ritual can be resumed after refresh with no materials left", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "one desktop recovery flow is sufficient");
    const api = await installAuthenticatedApi(page);
    await createAccount(page);
    await expect.poll(api.hasSave).toBe(true);
    api.setMaterialBalance("auraStones", 0);
    await returnToCentral(page);
    let resumeOnly = false;
    await page.route("**/api/bloodlines/forge", async (route) => {
        const body = route.request().postDataJSON() as { rank?: string; resumeOnly?: boolean };
        resumeOnly = body.rank === "A Rank" && body.resumeOnly === true;
        return json(route, { ok: true, rank: "A Rank", currency: "auraStones", cost: 0,
            balance: 0, resumed: true, character: api.getSave()?.character,
            _saveVersion: api.getSaveVersion() + 1 });
    });
    await page.locator(".central-card").filter({ hasText: "Awakening Stone" }).click();
    const card = page.getByRole("dialog", { name: "Awakening Stone" }).locator(".aw-forge-card.rank-a");
    const resume = card.locator(".aw-forge-btn");
    await expect(resume).toContainText("Resume paid ritual");
    await expect(resume).toBeEnabled();
    await resume.click();
    await expect.poll(() => resumeOnly).toBe(true);
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "bloodlineMaker");
    await expect(page.getByText("Ritual attuned")).toBeVisible();
});

test("Central premium destinations stay within the mobile viewport", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    test.skip(testInfo.project.name !== "chromium-mobile", "the phone layout needs one focused certification");
    const api = await installAuthenticatedApi(page);
    await createAccount(page);
    await expect.poll(api.hasSave).toBe(true);
    await returnToCentral(page);

    async function expectNoHorizontalOverflow() {
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    }

    await expectNoHorizontalOverflow();
    await capture(page, testInfo, "central-premium-mobile");

    for (const name of ["Awakening Stone", "Crafter", "Relic Dungeons"]) {
        await page.locator(".central-card").filter({ hasText: name }).click();
        const dialog = page.getByRole("dialog", { name });
        await expect(dialog).toBeVisible();
        await expectNoHorizontalOverflow();
        await capture(page, testInfo, `${name.toLowerCase().replaceAll(" ", "-")}-mobile`);
        await checkWorkshop(dialog, name);
        if (name === "Awakening Stone") {
            const rerollButtons = dialog.locator(".aw-roll-row .aw-paid-btn");
            await expect(rerollButtons).toHaveCount(2);
            const rerollMetrics = await rerollButtons.evaluateAll((buttons) => buttons.map((button) => {
                const rect = button.getBoundingClientRect();
                return { width: rect.width, height: rect.height, left: rect.left, right: rect.right };
            }));
            const viewportWidth = (await visiblePageSize(page)).width;
            expect(rerollMetrics.every((button) => button.width >= 250)).toBe(true);
            expect(rerollMetrics.every((button) => button.height >= 60)).toBe(true);
            expect(rerollMetrics.every((button) => button.left >= 0 && button.right <= viewportWidth)).toBe(true);
            const forge = dialog.getByRole("heading", { name: /Bloodline Awakening/i });
            await forge.scrollIntoViewIfNeeded();
            await expect(forge).toBeVisible();
            const sRankForge = dialog.locator(".aw-forge-card.rank-s");
            await sRankForge.scrollIntoViewIfNeeded();
            await expect(sRankForge).toBeVisible();
            await expectNoHorizontalOverflow();
            await dialog.screenshot({ path: testInfo.outputPath("awakening-stone-forge-mobile.png"), animations: "disabled" });
        }
        await page.keyboard.press("Escape");
    }

    await page.locator(".central-card").filter({ hasText: "Shinobi Council Hall" }).click();
    await expect(page.getByRole("heading", { name: "Shinobi Council Hall" })).toBeVisible();
    await expectNoHorizontalOverflow();
    await capture(page, testInfo, "council-hall-premium-mobile");
    await page.getByRole("button", { name: "Return to Central" }).click();
    await expect(page.getByRole("heading", { name: /Central\s*The Thousand Gates/i })).toBeVisible();
});
