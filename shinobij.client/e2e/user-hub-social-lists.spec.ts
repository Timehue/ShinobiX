import { expect, test, type Page } from "@playwright/test";
import { expectViewportSafe } from "./helpers/adaptive-assertions";
import { expectUiAuditBoot, installUiAuditRuntime } from "./helpers/ui-audit-runtime";

async function openUsers(page: Page) {
    // The desktop rail offers Users directly; the mobile shell keeps it inside
    // the Menu sheet. count() does not auto-wait, and the rail can mount up to
    // ~1.9s after expectUiAuditBoot resolves, so sampling it straight away used
    // to read zero on a slow boot and then wait out the test clicking a "Menu"
    // trigger the desktop shell never renders. Wait for whichever shell booted
    // before branching on it.
    const users = page.getByRole("button", { name: "Users", exact: true }).filter({ visible: true });
    const menuTrigger = page.getByRole("button", { name: "Menu", exact: true }).filter({ visible: true });
    await expect(users.or(menuTrigger).first()).toBeVisible();
    if (await users.count() === 0) {
        await menuTrigger.click();
    }
    await users.click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "userHub");
}

test("User Hub exposes manageable Friends and Blocked lists", async ({ page }) => {
    const runtime = await installUiAuditRuntime(page);
    await expectUiAuditBoot(page, runtime, "village");

    await openUsers(page);

    const tabs = page.locator(".user-hub-tabs");
    await expect(tabs.getByRole("button", { name: "All", exact: true })).toBeVisible();
    await expect(tabs.getByRole("button", { name: /Following/ })).toBeVisible();

    await tabs.getByRole("button", { name: /Friends/ }).click();
    const friendName = page.getByLabel("Add a friend by player name");
    const addFriend = page.getByRole("button", { name: "Add friend" });
    await expect(friendName).toHaveAttribute("placeholder", "Enter exact player name…");
    await expect(addFriend).toBeDisabled();
    await friendName.fill("RivalNinja");
    await expect(addFriend).toBeEnabled();

    await tabs.getByRole("button", { name: /Blocked/ }).click();
    const blockedName = page.getByLabel("Block a player by name");
    const blockPlayer = page.getByRole("button", { name: "Block player" });
    await expect(blockedName).toHaveAttribute("placeholder", "Enter exact player name…");
    await expect(blockPlayer).toBeDisabled();
    await blockedName.fill("RivalNinja");
    await expect(blockPlayer).toBeEnabled();

    await expectViewportSafe(page, { horizontalScrollers: [".user-hub-tabs"] });
});

test("titles keep whole words and the rank line gets the card's full width", async ({ page }, info) => {
    const runtime = await installUiAuditRuntime(page);
    const player = (name: string, level: number, rankTitle: string, village: string, title: object = {}) => ({
        name, level, village, online: false, lastSeenAt: Date.now() - 28 * 60_000,
        character: { name, level, village, rankTitle, ...title },
    });
    await page.route("**/api/player/roster*", route => route.fulfill({ json: { players: [
        player("Dopey", 100, "Oathbreaker", "Stormveil Village", { customTitle: "Polyelementalist", avatarBanner: "fang" }),
        player("Nero", 100, "Special Jonin", "Moonshadow Village", { customTitle: "Centenarian", customTitleStyle: "frost", customTitleIcon: "\u2694" }),
        player("Reed", 75, "Genin", "Frostfang Village", { customTitle: "Chronicler of the Sunken Court" }),
        player("Ziminiar", 100, "Special Jonin", "Ashen Leaf Village"),
    ] } }));
    await expectUiAuditBoot(page, runtime, "village");
    await openUsers(page);
    const rows = page.locator(".user-hub-row");
    await expect(rows).toHaveCount(4);
    await page.evaluate(() => document.fonts.ready);
    for (const title of ["Polyelementalist", "Centenarian"]) {
        const lines = await rows.filter({ hasText: title }).locator(".player-title bdi").evaluate(el => el.getClientRects().length);
        expect(lines, title + " stays on one line").toBe(1);
    }
    for (const row of await rows.all()) {
        expect(await row.evaluate(el => {
            const box = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
            const name = box(".user-hub-name strong"), status = box(".user-hub-status"), sub = el.querySelector(".user-hub-sub")!;
            const title = el.querySelector(".player-title")?.getBoundingClientRect();
            return {
                sameLine: Math.abs((name.top + name.bottom) - (status.top + status.bottom)) <= 4 && name.right <= status.left,
                rankShown: sub.scrollWidth <= sub.clientWidth + 1 && el.scrollWidth <= el.clientWidth + 1,
                stacked: !title || (title.top >= name.bottom - 1 && title.bottom <= sub.getBoundingClientRect().top + 1),
            };
        })).toEqual({ sameLine: true, rankShown: true, stacked: true });
    }
    await page.screenshot({ path: info.outputPath("users.png") });
});
