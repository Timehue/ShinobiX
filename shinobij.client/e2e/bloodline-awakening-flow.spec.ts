import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { applyBloodlineForgePurchase, type BloodlineForgeRank, type PendingBloodlineForge } from "../../api/bloodlines/_forge";
import { BLOODLINE_FORGE_COSTS } from "../../shared/bloodline-forge-costs";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

// Keep the real ceremony and timers, but use the supported lightweight scenery
// setting so software-rendered CI browsers do not spend the interaction window
// drawing unrelated hub WebGL effects. Phase timing is covered in bloodline-ritual.
test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("liteFx.v1", "1"));
});

const ranks = [
    { rank: "B Rank", material: "boneCharms", count: 4, budget: 7 },
    { rank: "A Rank", material: "auraStones", count: 5, budget: 10 },
    { rank: "S Rank", material: "mythicSeals", count: 5, budget: 11 },
] as const;

for (const tier of ranks) {
    test(`${tier.rank}: confirmed purchase plays ritual then opens the locked builder`, async ({ page }) => {
        const runtimeErrors: string[] = [];
        const missingRitualAssets: string[] = [];
        page.on("pageerror", error => runtimeErrors.push(error.message));
        page.on("response", response => {
            const path = new URL(response.url()).pathname;
            if (response.status() >= 400 && (/awakening-(bone|aura|mythic)-altar/.test(path) || path.startsWith("/sfx/"))) {
                missingRitualAssets.push(path);
            }
        });
        const save = uiAuditSave();
        // Hold the rank's price plus 40, so the 40 left after the debit proves the server price was charged.
        const held = BLOODLINE_FORGE_COSTS[tier.rank].cost + 40;
        const character = { ...save.character, boneCharms: held, auraStones: held, mythicSeals: held, element: "Water", elements: ["Water", "Wind"] };
        save.character = character;
        const runtime = await installUiAuditRuntime(page, save);
        await page.addInitScript(() => localStorage.setItem("audioMuted", "0"));
        let requests = 0;
        let debit = 0;
        await page.route("**/api/bloodlines/forge", async route => {
            requests++;
            const body = route.request().postDataJSON();
            expect(body.rank).toBe(tier.rank);
            expect(body.resumeOnly).toBeUndefined();
            const result = applyBloodlineForgePurchase(character, [], body.rank, randomUUID(), Date.now());
            expect(result.ok).toBe(true);
            if (!result.ok) return route.abort();
            debit = result.cost;
            const version = runtime.currentVersion() + 1;
            runtime.commitServerCharacter(result.character, version);
            await route.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, rank: result.entitlement.rank,
                character: result.character, resumed: result.resumed, _saveVersion: version }) });
        });
        await expectUiAuditBoot(page, runtime, "centralHub");
        await page.locator(".central-card").filter({ hasText: "Awakening Stone" }).click();
        if (tier.rank === "B Rank") await expect(page.locator(".aw-forge-card.rank-b .aw-forge-material")).toContainText("100 Bone Charms");
        // Hold the real ceremony's exit while verifying the B/A shortcut paths.
        // S Rank still covers normal completion with real timers.
        if (tier.rank !== "S Rank") {
            const now = Date.now();
            await page.clock.install({ time: new Date(now) });
            await page.clock.pauseAt(new Date(now + 1000));
        }
        await page.locator(`.aw-forge-card.rank-${tier.rank[0].toLowerCase()} button`).click();
        const ritual = page.getByRole("dialog", { name: `${tier.rank} Attuned` });
        await expect(ritual).toBeVisible();
        await expect(page.locator('.app-shell[data-screen="centralHub"]')).toBeVisible();
        await expect(page.getByRole("dialog", { name: "Awakening Stone" })).toHaveCount(0);
        await expect.poll(() => ritual.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(768);
        if (tier.rank === "B Rank") await ritual.getByRole("button", { name: "Skip to builder" }).click();
        else if (tier.rank === "A Rank") await page.keyboard.press("Escape");
        if (tier.rank !== "S Rank") {
            await page.clock.fastForward(4500);
            await page.clock.resume();
        }
        await expect(page.locator('.app-shell[data-screen="bloodlineMaker"]')).toBeVisible();
        await expect(ritual).toHaveCount(0);
        expect(requests).toBe(1);
        expect(runtimeErrors).toEqual([]);
        expect(missingRitualAssets).toEqual([]);
        expect(debit).toBe(BLOODLINE_FORGE_COSTS[tier.rank].cost);
        const summary = page.getByLabel("Awakening summary");
        await expect(summary).toContainText(tier.rank);
        await expect(summary).toContainText("Water");
        await expect(page.locator(".bloodline-rank-locked")).toContainText(tier.rank);
        await expect(page.locator(".bloodline-awakening-hero-stats > span").nth(2)).toContainText(String(tier.count));
        await expect(page.locator(".bloodline-awakening-build-meter")).toContainText(`${tier.budget} points remaining`);
        await expect(page.locator("#root")).not.toHaveAttribute("inert");
        await expect(page.locator("body")).not.toHaveClass(/ui-scroll-locked/);
        // The next screen's Central control must actually respond after modal cleanup.
        await page.getByRole("button", { name: "Central", exact: false }).filter({ has: page.locator("span") }).first().click();
        await expect(page.locator('.app-shell[data-screen="centralHub"]')).toBeVisible();
        await page.locator(".central-card").filter({ hasText: "Awakening Stone" }).click();
        await expect(page.locator(`.aw-forge-card.rank-${tier.rank[0].toLowerCase()} .aw-forge-material`)).toContainText("40 held in inventory");
        expect(requests).toBe(1);
        expect(runtimeErrors).toEqual([]);
        expect(missingRitualAssets).toEqual([]);
    });
}

test("resume uses the paid entitlement without charging again", async ({ page }) => {
    const save = uiAuditSave();
    const character = { ...save.character, auraStones: 17, element: "Fire", elements: ["Fire"] };
    save.character = character;
    const runtime = await installUiAuditRuntime(page, save);
    const pending: PendingBloodlineForge[] = [{ id: randomUUID(), rank: "A Rank", issuedAt: Date.now() }];
    let requests = 0;
    await page.route("**/api/bloodlines/forge", async route => {
        requests++;
        const body = route.request().postDataJSON();
        expect(body.resumeOnly).toBe(true);
        const result = applyBloodlineForgePurchase(character, pending, body.rank, randomUUID(), Date.now(), true);
        expect(result.ok).toBe(true);
        if (!result.ok) return route.abort();
        expect(result.cost).toBe(0);
        expect(result.balance).toBe(17);
        runtime.commitServerCharacter(result.character, runtime.currentVersion());
        await route.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, rank: "A Rank", resumed: true,
            character: result.character, _saveVersion: runtime.currentVersion() }) });
    });
    await expectUiAuditBoot(page, runtime, "centralHub");
    await page.locator(".central-card").filter({ hasText: "Awakening Stone" }).click();
    await page.locator(".aw-forge-card.rank-a button").click();
    const ritual = page.getByRole("dialog", { name: "A Rank Rekindled" });
    await expect(ritual).toBeVisible();
    // This case verifies entitlement recovery, including normal completion.
    // Clicking Skip can race the real 3.5s ceremony and wait for a button that
    // has already left. Skip/Escape behavior is covered by bloodline-ritual.
    await expect(page.locator('.app-shell[data-screen="bloodlineMaker"]')).toBeVisible();
    await expect(ritual).toHaveCount(0);
    await expect(page.getByLabel("Awakening summary")).toContainText("Fire");
    await page.getByRole("button", { name: "Central", exact: false }).filter({ has: page.locator("span") }).first().click();
    await expect(page.locator('.app-shell[data-screen="centralHub"]')).toBeVisible();
    await page.locator(".central-card").filter({ hasText: "Awakening Stone" }).click();
    await expect(page.locator(".aw-forge-card.rank-a .aw-forge-material")).toContainText("17 held in inventory");
    expect(requests).toBe(1);
});

test("reduced motion reaches the real builder with the confirmed rank and element", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const save = uiAuditSave();
    const character = { ...save.character, mythicSeals: 140, element: "Lightning", elements: ["Lightning"] };
    save.character = character;
    const runtime = await installUiAuditRuntime(page, save);
    let requests = 0;
    await page.route("**/api/bloodlines/forge", async route => {
        requests++;
        const result = applyBloodlineForgePurchase(character, [], "S Rank", randomUUID(), Date.now());
        expect(result.ok).toBe(true);
        if (!result.ok) return route.abort();
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(result.character, version);
        await route.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, rank: "S Rank",
            character: result.character, _saveVersion: version }) });
    });
    await expectUiAuditBoot(page, runtime, "centralHub");
    await page.locator(".central-card").filter({ hasText: "Awakening Stone" }).click();
    await page.locator(".aw-forge-card.rank-s button").click();
    await expect(page.locator('.app-shell[data-screen="bloodlineMaker"]')).toBeVisible();
    await expect(page.locator(".bl-ritual")).toHaveCount(0);
    await expect(page.getByLabel("Awakening summary")).toContainText("Lightning");
    await expect(page.locator(".bloodline-rank-locked")).toContainText("S Rank");
    expect(requests).toBe(1);
});

for (const failure of ["rejected", "mismatched rank"] as const) {
    test(`${failure} response cannot reveal a rank or open the builder`, async ({ page }) => {
        const save = uiAuditSave();
        save.character = { ...save.character, mythicSeals: 140 };
        const runtime = await installUiAuditRuntime(page, save);
        await page.route("**/api/bloodlines/forge", route => route.fulfill({
            status: failure === "rejected" ? 409 : 200, contentType: "application/json",
            body: JSON.stringify(failure === "rejected" ? { ok: false, error: "No paid ritual is available." } : {
                ok: true, rank: failure === "mismatched rank" ? "A Rank" as BloodlineForgeRank : "S Rank",
                character: { ...save.character, mythicSeals: 40 },
                _saveVersion: runtime.currentVersion() + 1,
            }),
        }));
        await expectUiAuditBoot(page, runtime, "centralHub");
        await page.locator(".central-card").filter({ hasText: "Awakening Stone" }).click();
        await page.locator(".aw-forge-card.rank-s button").click();
        await expect(page.locator(".aw-forge-card.rank-s button")).toBeEnabled();
        await expect(page.getByRole("dialog", { name: "Awakening Stone" })).toBeVisible();
        await expect(page.locator(".bl-ritual")).toHaveCount(0);
        await expect(page.locator('.app-shell[data-screen="bloodlineMaker"]')).toHaveCount(0);
        await expect(page.locator(".aw-forge-card.rank-s .aw-forge-material")).toContainText("140 held in inventory");
    });
}

// The server stores a player's writes in order, but their replies can land in
// any order. A ritual whose reply carries an older version than the save already
// held is refused as stale, yet the server stored the purchase, so its builder
// opens. This case used to expect the opposite, from a fake reply the server
// had never stored.
test("a paid ritual whose reply is refused as stale still opens the builder", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const save = uiAuditSave();
    const character = { ...save.character, mythicSeals: 140, element: "Lightning", elements: ["Lightning"] };
    save.character = character;
    const runtime = await installUiAuditRuntime(page, save);
    // A real stale reply still carries a positive version, so hold one with room below it.
    runtime.commitServerCharacter(character, 40);
    let requests = 0;
    await page.route("**/api/bloodlines/forge", async route => {
        requests++;
        const result = applyBloodlineForgePurchase(character, [], "S Rank", randomUUID(), Date.now());
        expect(result.ok).toBe(true);
        if (!result.ok) return route.abort();
        const heldVersion = runtime.currentVersion();
        runtime.commitServerCharacter(result.character, heldVersion + 1);
        await route.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, rank: "S Rank",
            character: result.character, _saveVersion: heldVersion - 1 }) });
    });
    await expectUiAuditBoot(page, runtime, "centralHub");
    await page.locator(".central-card").filter({ hasText: "Awakening Stone" }).click();
    await page.locator(".aw-forge-card.rank-s button").click();
    await expect(page.locator('.app-shell[data-screen="bloodlineMaker"]')).toBeVisible();
    await expect(page.locator(".bloodline-rank-locked")).toContainText("S Rank");
    expect(requests).toBe(1);
});

for (const pending of ["element", "bloodline"] as const) {
    test(`a pending ${pending} request blocks the other ritual`, async ({ page }) => {
        const save = uiAuditSave();
        save.character = { ...save.character, mythicSeals: 140, fateShards: 100, element: "Water", elements: ["Water", "Wind"],
            claimedAwakenings: ["awakening-free-lv2", "awakening-free-lv20"] };
        const runtime = await installUiAuditRuntime(page, save);
        const gate = Promise.withResolvers<void>();
        let requests = 0;
        await page.route(pending === "element" ? "**/api/awakening/roll" : "**/api/bloodlines/forge", async route => {
            requests++;
            await gate.promise;
            await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "Ritual interrupted for audit." }) });
        });
        await expectUiAuditBoot(page, runtime, "centralHub");
        await page.locator(".central-card").filter({ hasText: "Awakening Stone" }).click();
        const elementButton = page.getByRole("button", { name: /^Reroll element 1 element/ });
        const bloodlineButton = page.locator(".aw-forge-card.rank-s button");
        await (pending === "element" ? elementButton : bloodlineButton).click();
        // A paid element reroll picks which element, then asks; the request leaves on Reroll.
        if (pending === "element") {
            await page.getByRole("group", { name: "Choose the element to reroll" }).getByRole("button", { name: "Reroll Water" }).click();
            await page.getByRole("alertdialog", { name: "Reroll element", exact: true }).getByRole("button", { name: "Reroll", exact: true }).click();
        }
        try {
            await expect.poll(() => requests).toBe(1);
            await expect(pending === "element" ? bloodlineButton : elementButton).toBeDisabled({ timeout: 1500 });
        } finally { gate.resolve(); }
        await expect(page.locator(".aw-msg-error")).toContainText("Ritual interrupted for audit.");
        await expect(elementButton).toBeEnabled();
        await expect(bloodlineButton).toBeEnabled();
    });
}

test("an older awakening receipt cannot consume a free roll on a restored save", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const save = uiAuditSave();
    const character = { ...save.character, element: "Water", elements: ["Water"], claimedAwakenings: ["awakening-free-lv2"] };
    save.character = character;
    const runtime = await installUiAuditRuntime(page, save);
    runtime.commitServerCharacter(character, 40);
    const restored = "awakening-free-lv20";
    const kinds: string[] = [];
    await page.route("**/api/awakening/roll", async route => {
        kinds.push(route.request().postDataJSON().kind);
        const older = kinds.length === 1;
        const elements = ["Water", older ? "Wind" : "Fire"];
        const next = {
            ...character, elements, claimedAwakenings: [...character.claimedAwakenings, restored],
            redeemedAwakeningActions: older ? [] : [route.request().postDataJSON().actionId],
        };
        const version = older ? 39 : runtime.currentVersion() + 1;
        if (!older) runtime.commitServerCharacter(next, version);
        await route.fulfill({ json: { ok: true, character: next, _saveVersion: version, alreadyApplied: older } });
    });
    await expectUiAuditBoot(page, runtime, "centralHub");
    await page.locator(".central-card").filter({ hasText: "Awakening Stone" }).click();
    const free = page.getByRole("button", { name: /Awaken element.*Level 20/ });
    await free.click();
    await expect(page.locator(".aw-msg")).toBeVisible();
    await expect(free).toBeEnabled();
    await expect(page.locator(".aw-msg")).not.toContainText("Your elements are Water / Wind");
    await free.click();
    await expect(page.locator(".aw-msg")).toContainText("Fire");
    await expect(free).toHaveCount(0);
    expect(kinds).toEqual([restored, restored]);
    expect(runtime.serverSave().character?.elements).toEqual(["Water", "Fire"]);
});
