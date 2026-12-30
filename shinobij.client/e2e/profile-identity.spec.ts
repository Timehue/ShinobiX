import { expect, test } from "@playwright/test";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

test("a profile keeps Legacy on the section strip and shows honors without a world model", async ({ page }) => {
    const save = uiAuditSave();
    Object.assign(save.character!, { serverTitles: ["Pactbound", "Stormbreaker"], avatarBanner: "pact" });
    const runtime = await installUiAuditRuntime(page, save);
    await expectUiAuditBoot(page, runtime, "profile");
    const tabs = page.getByRole("navigation", { name: "Character sections" });
    const buttons = tabs.getByRole("button");
    await expect(buttons).toHaveCount(6);
    await expect(tabs.locator('[aria-current="page"]')).toHaveText("Profile");
    await expect(page.locator(".sic-avatar-stack [data-banner=pact]")).toBeVisible();
    const stats = page.locator(".sic-stat-grid > .sic-stat");
    await expect(stats).toHaveCount(8);
    await expect(stats.last()).toContainText("Badges");
    await expect(stats.last()).toContainText("titles recorded");
    await expect.poll(() => buttons.evaluateAll(nodes => {
        const y = nodes.map(node => node.getBoundingClientRect().top);
        return Math.max(...y) - Math.min(...y);
    })).toBeLessThanOrEqual(1);
    if ((page.viewportSize()?.width ?? 0) >= 981) {
        await expect.poll(() => tabs.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    }
    await tabs.getByRole("button", { name: "Legacy", exact: true }).click();
    await expect(tabs.locator('[aria-current="page"]')).toHaveText("Legacy");
    await tabs.getByRole("button", { name: "Profile", exact: true }).click();
    await expect(page.locator(".banner-collection")).toBeVisible();
});
