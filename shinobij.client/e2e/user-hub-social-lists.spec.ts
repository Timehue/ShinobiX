import { expect, test, type Page } from "@playwright/test";
import { expectViewportSafe } from "./helpers/adaptive-assertions";
import { expectUiAuditBoot, installUiAuditRuntime } from "./helpers/ui-audit-runtime";

async function openUserHub(page: Page, runtime: Awaited<ReturnType<typeof installUiAuditRuntime>>) {
    await expectUiAuditBoot(page, runtime, "village");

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
    const edits: string[] = [];
    let friends: string[] = [];
    await page.route("**/api/player/friends**", async route => {
        const request = route.request();
        if (request.method() === "GET") return route.fulfill({ json: { friends, following: [] } });
        const { targetName, list } = request.postDataJSON();
        if (list === "friends") {
            edits.push(request.method());
            friends = request.method() === "POST" ? [targetName] : [];
            return route.fulfill({ json: { friends } });
        }
        edits.push("follow");
        return route.fulfill({ json: { following: [], notice: "No such player." } });
    });
    await openUserHub(page, runtime);

    const tabs = page.locator(".user-hub-tabs");
    await expect(tabs.getByRole("button", { name: "All", exact: true })).toBeVisible();
    await expect(tabs.getByRole("button", { name: /Following/ })).toBeVisible();

    const follow = page.getByRole("button", { name: "Follow", exact: true }).first();
    await follow.click();
    await expect(page.locator(".user-hub-list-notice")).toHaveText("No such player.");
    await expect(follow).toBeEnabled();
    await expect(page.getByRole("button", { name: "Unfollow", exact: true })).toHaveCount(0);

    await tabs.getByRole("button", { name: /Friends/ }).click();
    const friendName = page.getByLabel("Add a friend by player name");
    const addFriend = page.getByRole("button", { name: "Add friend" });
    await expect(friendName).toHaveAttribute("placeholder", "Enter exact player name…");
    await expect(addFriend).toBeDisabled();
    await friendName.fill("RivalNinja");
    await expect(addFriend).toBeEnabled();
    await addFriend.click();
    await expect(page.locator(".user-hub-list-notice")).toHaveText("RivalNinja was added to Friends.");
    const remove = page.getByRole("button", { name: "Remove", exact: true });
    await remove.click();
    await expect(page.locator(".user-hub-list-notice")).toHaveText("RivalNinja was removed from Friends.");
    await expect(remove).toHaveCount(0);
    expect(edits).toEqual(["follow", "POST", "DELETE"]);

    await tabs.getByRole("button", { name: /Blocked/ }).click();
    const blockedName = page.getByLabel("Block a player by name");
    const blockPlayer = page.getByRole("button", { name: "Block player" });
    await expect(blockedName).toHaveAttribute("placeholder", "Enter exact player name…");
    await expect(blockPlayer).toBeDisabled();
    await blockedName.fill("RivalNinja");
    await expect(blockPlayer).toBeEnabled();

    await expectViewportSafe(page, { horizontalScrollers: [".user-hub-tabs"] });
});

test("a lost block reply keeps the last list and a refresh restores the server decision", async ({ page }) => {
    const runtime = await installUiAuditRuntime(page);
    let blocked = ["reed"];
    await page.route("**/api/player/blocks", route => {
        const request = route.request();
        if (request.method() === "GET") return route.fulfill({ json: { blocked } });
        const { target, blocked: value } = request.postDataJSON();
        if (value) {
            blocked = [target.toLowerCase(), ...blocked];
            return route.fulfill({ json: { ok: true } });
        }
        blocked = blocked.filter(name => name !== target.toLowerCase());
        return route.fulfill({ json: { ok: true, blocked } });
    });
    await openUserHub(page, runtime);
    const tab = page.locator(".user-hub-tabs").getByRole("button", { name: /Blocked/ });
    await tab.click();
    const unblock = page.getByRole("button", { name: "Unblock", exact: true });
    await expect(unblock).toHaveCount(1);
    const field = page.getByLabel("Block a player by name");
    await field.fill("RivalNinja");
    await page.getByRole("button", { name: "Block player" }).click();
    await expect(page.getByText(/Could not confirm your block list/)).toBeVisible();
    await expect(field).toHaveValue("RivalNinja");
    await expect(unblock).toHaveCount(1);
    await page.getByRole("button", { name: "Retry block list" }).click();
    await expect(unblock).toHaveCount(2);
    await unblock.first().click();
    await expect(unblock).toHaveCount(1);
    await expect(page.getByText(/was unblocked\./)).toBeVisible();
});

test("spaced names keep their live profile in social lists and a failed refresh can be retried", async ({ page }, info) => {
    test.skip(!["chromium-desktop", "chromium-mobile"].includes(info.project.name), "Directory layout on desktop and phone");
    const runtime = await installUiAuditRuntime(page);
    await page.route("**/api/player/roster**", route => route.fulfill({ json: { players: [{
        name: "RiverMist", online: true, lastSeenAt: Date.now(), level: 40, village: "Ashen Leaf Village",
        character: { ...runtime.serverSave().character, name: "RiverMist", accountName: "Winter Willow", level: 40 },
    }] } }));
    let down = true;
    let followed = true;
    await page.route("**/api/player/friends**", route => {
        const req = route.request();
        if (down) return route.fulfill({ status: 503, json: { error: "Offline" } });
        if (req.method() === "DELETE") {
            expect(req.postDataJSON().targetName).toBe("RiverMist");
            followed = false;
        }
        return route.fulfill({ json: { friends: ["River Mist"], following: followed ? ["River Mist"] : [] } });
    });
    await openUserHub(page, runtime);
    const tab = (name: RegExp) => page.locator(".user-hub-tabs").getByRole("button", { name });
    const row = page.locator(".user-hub-row").filter({ hasText: "Winter Willow" });
    await expect(row).toBeVisible();
    await tab(/Friends/).click();
    const retry = page.getByRole("button", { name: "Retry social lists" });
    await expect(retry).toBeVisible();
    await expect(page.getByText(/Friends list is empty/)).toHaveCount(0);
    down = false;
    await retry.click();
    await expect(row).toContainText("Online");
    await expect(page.locator(".user-hub-row")).toHaveCount(1);
    await tab(/Following/).click();
    await expect(row).toContainText("Online");
    await row.getByRole("button", { name: "Unfollow" }).click();
    await expect.poll(() => followed).toBe(false);
    await expect(row).toHaveCount(0);
    await tab(/Friends/).click();
    await expect(row).toBeVisible();
    await expectViewportSafe(page, { horizontalScrollers: [".user-hub-tabs"] });
});
