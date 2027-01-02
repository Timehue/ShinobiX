import { expect, test, type Locator, type Page } from "@playwright/test";
import { openLandingLogin } from "./helpers/landing-navigation";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

const portrait = { width: 320, height: 568 };
const landscape = { width: 568, height: 320 };

async function openMenu(page: Page, screen: string, size = portrait) {
    await page.setViewportSize(size);
    await page.addInitScript(() => localStorage.setItem("menuSize.v1", "full"));
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    if (screen === "battleArena") {
        // Battle Arena can be restored but has no shareable route.
        await page.addInitScript(() => localStorage.setItem("lastScreen.v1", "battleArena"));
        await page.goto("/", { waitUntil: "domcontentloaded" });
        await page.locator('.app-shell[data-screen="battleArena"]').waitFor();
    } else {
        await expectUiAuditBoot(page, runtime, screen);
    }
    await page.evaluate(() => document.fonts.ready);
}

// An element can intersect the viewport yet be underneath fixed navigation,
// sticky tabs or a dialog edge. Check real hit targets after keyboard travel.
async function expectExposed(control: Locator) {
    await expect(control).toBeFocused();
    await expect.poll(() => control.evaluate(el => {
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        return el.matches(":focus-visible") && [
            [x, y], [x, r.top + 5], [x, r.bottom - 5], [r.left + 5, y], [r.right - 5, y],
        ].every(([a, b]) => el.contains(document.elementFromPoint(a, b)));
    })).toBe(true);
}

async function tabFrom(previous: Locator) {
    await previous.focus();
    await previous.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await previous.press("Tab");
}

test("the village gate shows sign-in choices and keeps both password fields reachable after a turn", async ({ page }) => {
    await page.setViewportSize(portrait);
    await installUiAuditRuntime(page, uiAuditSave());
    await page.addInitScript(() => {
        localStorage.clear();
        localStorage.setItem("shinobix:storage-notice-ack", "1");
        localStorage.setItem("menuSize.v1", "full");
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await openLandingLogin(page);
    const gate = page.locator(".login-gate");
    const passwordOption = gate.getByRole("button", { name: "Use a name and password" });
    await expect(passwordOption).toBeInViewport({ ratio: 1 });
    await passwordOption.click();
    const name = gate.getByRole("textbox", { name: "Name", exact: true });
    const password = gate.getByLabel("Password", { exact: true });
    await expect(name).toBeFocused();
    const eye = gate.locator(".start-eye-btn");
    const checkPassword = async () => {
        await expect(password).toBeFocused();
        await expect(password).toHaveAccessibleName("Password");
        await expect(password).toBeInViewport({ ratio: 1 });
        // The eye is an independent target inside the right padding. Test
        // both the editable part of the field and the whole toggle.
        await expect.poll(() => password.evaluate(el => {
            const box = el.getBoundingClientRect();
            const end = box.right - parseFloat(getComputedStyle(el).paddingRight);
            const y = box.top + box.height / 2;
            return el.matches(":focus-visible") && end > box.left + 48 && [
                [box.left + 5, y], [end - 5, y], [box.left + 24, box.top + 5], [box.left + 24, box.bottom - 5],
            ].every(([x, y]) => document.elementFromPoint(x, y) === el);
        })).toBe(true);
        await page.keyboard.press("Tab");
        await expectExposed(eye);
        await eye.press("Space");
        await expect(eye).toHaveAccessibleName("Hide password");
        await expect(password).toHaveAccessibleName("Password");
        await eye.press("Space");
        await expect(eye).toHaveAccessibleName("Show password");
        await page.keyboard.press("Shift+Tab");
        await expect(password).toBeFocused();
    };
    await page.keyboard.press("Tab");
    await checkPassword();
    await page.setViewportSize(landscape);
    await checkPassword();
    await expect(name).toBeInViewport({ ratio: 1 });
    await password.press("Enter");
    const missingName = gate.getByRole("alert");
    await expect(missingName).toHaveText("Enter your shinobi name.");
    await expect(missingName).toBeInViewport({ ratio: 1 });
    await expect(name).toBeFocused();
    await expect(name).toHaveAccessibleDescription("Enter your shinobi name.");
    await expect(gate.getByRole("button", { name: "Enter village" })).toBeInViewport({ ratio: 1 });
    await gate.getByRole("button", { name: "Forgotten your password?" }).click();
    const recoveryName = gate.getByPlaceholder("Your shinobi name");
    await expect(gate.getByRole("heading", { name: "Recover with a code" })).toBeFocused();
    await expect(recoveryName).toBeInViewport({ ratio: 1 });
    const reset = gate.getByRole("button", { name: "Reset password" });
    for (let attempt = 0; attempt < 2; attempt++) {
        await reset.click();
        await expect(recoveryName).toBeFocused();
        await expect(recoveryName).toHaveAccessibleDescription("Enter your shinobi name.");
        await expect(recoveryName).toBeInViewport({ ratio: 1 });
        await expect(gate.getByRole("alert")).toBeInViewport({ ratio: 1 });
    }
    await recoveryName.fill("Cedar");
    await reset.click();
    const code = gate.getByRole("textbox", { name: "Recovery code" });
    await expect(code).toBeFocused();
    await expect(code).toHaveAccessibleDescription(/20 characters/);
    await expect(code).toBeInViewport({ ratio: 1 });
    await expect(gate.getByRole("alert")).toBeInViewport({ ratio: 1 });
    await gate.getByRole("button", { name: "Back to sign in" }).click();
    await expect(name).toBeFocused();
    await expect(name).toBeInViewport({ ratio: 1 });
});

test("player search stays above the phone navigation and its label focuses the field", async ({ page }) => {
    await openMenu(page, "battleArena");
    const search = page.locator(".screen-battleArena input[placeholder*='challenge']");
    const level = page.getByRole("spinbutton", { name: "AI Level" });
    const start = page.getByRole("button", { name: "Start AI battle" });
    await start.focus();
    await page.keyboard.press("Shift+Tab");
    await expectExposed(level);
    // The focus ring extends beyond each target. Leave space for it on both sides.
    const field = (await level.boundingBox())!;
    const button = (await start.boundingBox())!;
    expect(button.x - field.x - field.width).toBeGreaterThanOrEqual(10);
    expect(Math.abs(button.y - field.y)).toBeLessThanOrEqual(1);
    expect(Math.min(field.height, button.height)).toBeGreaterThanOrEqual(44);
    await page.keyboard.press("Tab");
    await expectExposed(start);
    await search.evaluate(el => {
        const scroller = el.closest(".center-game")!;
        scroller.scrollTop += el.getBoundingClientRect().top - innerHeight + 60;
    });
    await page.keyboard.press("Tab");
    await expectExposed(search);
    await expect(search).toHaveAccessibleName("Search Player Name");
    await start.focus();
    await page.getByText("Search Player Name", { exact: true }).click();
    await expect(search).toBeFocused();
});

test("Crafter reveals the full Flavor Text field below the pinned tabs", async ({ page }) => {
    await openMenu(page, "centralHub");
    await page.locator(".central-card").filter({ hasText: "Crafter" }).click();
    const dialog = page.getByRole("dialog");
    for (const kind of ["Armor", "Weapons"]) {
        await dialog.locator(".cf-tabs").getByRole("button", { name: kind, exact: true }).click();
        const name = dialog.getByLabel(kind === "Armor" ? "Armor Name" : "Weapon Name", { exact: true });
        const tabs = dialog.locator(".cf-tabs button");
        await expect(tabs).toHaveCount(3);
        await expect.poll(() => tabs.evaluateAll(buttons => buttons.every(button => {
            const box = button.getBoundingClientRect();
            const label = document.createRange();
            label.selectNodeContents(button);
            const ink = label.getBoundingClientRect();
            return button.scrollWidth <= button.clientWidth && ink.left >= box.left + 4 && ink.right <= box.right - 4;
        }))).toBe(true);
        const flavor = dialog.getByLabel("Flavor Text", { exact: true });
        const checkField = async () => {
            await expectExposed(flavor);
            // After rotation Firefox can scroll again when the caret settles.
            // The field and its scroll margins must fit below the pinned tabs.
            await expect.poll(() => flavor.evaluate(async el => {
                await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
                const panel = el.closest(".cf-body")!;
                const box = el.getBoundingClientRect();
                const area = panel.getBoundingClientRect();
                const style = getComputedStyle(el);
                const space = parseFloat(style.scrollMarginTop) + parseFloat(style.scrollMarginBottom);
                return box.height + space <= panel.clientHeight
                    && box.top >= area.top + 4 && box.bottom <= area.bottom - 4;
            })).toBe(true);
            await expect(dialog.getByText("Flavor Text", { exact: true })).toBeInViewport({ ratio: 1 });
            await expect(dialog.getByRole("button", { name: /Close/ })).toBeInViewport({ ratio: 1 });
        };
        await tabFrom(name);
        await checkField();
        const draft = "Ash and silver";
        await page.keyboard.insertText(draft);
        // A turn of the phone must keep the edit in view without another Tab.
        await page.setViewportSize(landscape);
        await checkField();
        await expect(flavor).toHaveValue(draft);
        await tabFrom(name);
        await checkField();
        await page.setViewportSize(portrait);
        await checkField();
        await expect(flavor).toHaveValue(draft);
    }
});

test("shard amounts, bonuses and prices share a fully visible offer in either orientation", async ({ page }) => {
    await openMenu(page, "premiumShop");
    const cards = page.locator(".premium-offers button");
    await expect(cards).toHaveCount(5);
    for (const size of [portrait, landscape]) {
        await page.setViewportSize(size);
        for (let i = 1; i < 5; i++) {
            const card = cards.nth(i);
            await tabFrom(cards.nth(i - 1));
            await expectExposed(card);
            if (i === 4) continue;
            const bonus = card.getByText(/% extra$/);
            const art = card.locator(".premium-offer-painting");
            await expect(bonus).toBeVisible();
            const painting = (await art.boundingBox())!;
            const badge = (await bonus.boundingBox())!;
            expect(badge.x >= painting.x + painting.width || badge.y > painting.y + painting.height / 2).toBe(true);
        }
    }
});

test("landing gallery tabs lead directly to the screenshot in landscape", async ({ page }) => {
    await page.setViewportSize(landscape);
    await page.addInitScript(() => localStorage.setItem("shinobix:storage-notice-ack", "1"));
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const tabs = page.getByRole("tablist", { name: "Gameplay scenes" });
    const selected = tabs.getByRole("tab", { selected: true });
    await tabFrom(selected);
    const image = page.getByRole("tabpanel").getByRole("button", { name: /^Enlarge / }).first();
    await expectExposed(image);
    await image.press("Shift+Tab");
    await expect(selected).toBeFocused();
});

test("every jutsu library filter responds to its own label", async ({ page }) => {
    await openMenu(page, "jutsuTraining", { width: 1280, height: 800 });
    const filters = page.locator(".jutsu-training-screen .technique-filter-panel");
    const labels = filters.locator("label");
    await expect(labels.first()).toBeVisible();
    expect(await labels.count()).toBeGreaterThanOrEqual(4);
    for (const label of await labels.all()) {
        expect(await label.evaluate((el: HTMLLabelElement) =>
            !!el.control && el.control === el.nextElementSibling)).toBe(true);
    }
    await labels.first().click();
    await expect(filters.getByLabel("Name", { exact: true }).first()).toBeFocused();
});
