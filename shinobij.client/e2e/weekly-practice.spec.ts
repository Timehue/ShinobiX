import { expect, test } from "@playwright/test";
import { expectUiAuditBoot, installUiAuditRuntime } from "./helpers/ui-audit-runtime";

test("weekly practice shows phase tells, supports a ready check and keeps solo attempts intact", async ({ page }) => {
    const runtime = await installUiAuditRuntime(page);
    const now = Date.now();
    const spawnId = "weekly-test-spawn";
    const boss = { spawnId, aiId: "ashen-dragon", bossName: "Ashen Dragon", startedAt: now - 60000,
        weekKey: "2026-W50", expiresAt: now + 3600000, damageByPlayer: {} };
    await page.route("**/api/weekly-boss", route => route.fulfill({ json: { boss } }));
    let created = false;
    let ready = false;
    let stale = true;
    await page.route("**/api/weekly-boss-party", async route => {
        const request = route.request();
        if (request.method() === "POST") {
            const input = request.postDataJSON();
            expect(input.spawnId).toBe(spawnId);
            if (input.action === "create") created = true;
            if (input.action === "leave") created = false;
            if (input.action === "ready") {
                if (stale) {
                    stale = false;
                    return route.fulfill({ json: { me: "auditninja", spawnId: "old-spawn", party: null, invitations: [] } });
                }
                ready = true;
            }
        }
        await route.fulfill({ json: { me: "auditninja", spawnId, invitations: [], party: created ? {
            id: "test-party", version: 3, host: "auditninja", invited: [], status: "forming",
            members: [{ slug: "auditninja", displayName: "AuditNinja", ready }, { slug: "leaf", displayName: "Leaf", ready: true }],
        } : null } });
    });
    await expectUiAuditBoot(page, runtime, "centralHub");
    await page.locator(".central-card").filter({ hasText: "World Bosses" }).click();
    const panel = page.getByRole("region", { name: "Weekly boss tactics and practice" });
    await expect(panel).toContainText("Cinder Breath");
    await expect(panel).toContainText("Round 14");
    await panel.getByRole("button", { name: /Open co-op/ }).click();
    await panel.getByRole("button", { name: "Create room" }).click();
    await expect(panel.getByRole("textbox", { name: "Invite a player" })).toBeVisible();
    await expect(panel.getByText("Practice squad · 2/3")).toBeVisible();
    const start = panel.getByRole("button", { name: "Start practice" });
    await expect(start).toBeDisabled();
    const confirm = panel.getByRole("button", { name: "Ready up" });
    await confirm.click();
    await expect(panel.getByRole("alert")).toContainText("weekly boss changed");
    await expect(start).toBeDisabled();
    await confirm.click();
    await expect(start).toBeEnabled();
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await panel.getByRole("button", { name: "Leave room" }).click();
    await expect(panel.getByRole("button", { name: "Create room" })).toBeVisible();
    await expect(page.locator(".weekly-boss-screen")).toContainText("0/3");
});
