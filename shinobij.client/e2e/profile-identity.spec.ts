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
    // Check the strip before a click can scroll Legacy into view.
    const compact = await page.evaluate(() => matchMedia("(max-width: 420px)").matches);
    const sections = ["Profile", "Stats", "Jutsu", "Achievements", "Battles", "Legacy"];
    await expect.poll(() => tabs.evaluate(async nav => {
        await document.fonts.ready;
        const bounds = nav.getBoundingClientRect();
        const rows: string[][] = [];
        const clipped: string[] = [];
        let rowTop = -Infinity;
        let row: string[] = [];
        for (const button of nav.querySelectorAll("button")) {
            const rect = button.getBoundingClientRect();
            const name = button.textContent?.trim() ?? "";
            if (Math.abs(rect.top - rowTop) > 1) {
                row = [];
                rows.push(row);
                rowTop = rect.top;
            }
            row.push(name);
            if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1
                || rect.top < bounds.top - 1 || rect.bottom > bounds.bottom + 1
                || button.scrollWidth > button.clientWidth) clipped.push(name);
        }
        return { rows, clipped, fits: nav.scrollWidth - nav.clientWidth <= 1 };
    })).toEqual({
        rows: compact ? [sections.slice(0, 3), sections.slice(3)] : [sections],
        clipped: [],
        fits: true,
    });
    await tabs.getByRole("button", { name: "Legacy", exact: true }).click();
    await expect(tabs.locator('[aria-current="page"]')).toHaveText("Legacy");
    await tabs.getByRole("button", { name: "Profile", exact: true }).click();
    await expect(page.locator(".banner-collection")).toBeVisible();
});
