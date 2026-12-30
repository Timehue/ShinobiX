import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { COMPACT_ENABLED } from "../../shared/compact-entry";
import { previewRootFor, smokeE2ePort } from "../e2e-ports";
import { expectUiAuditBoot, installUiAuditRuntime } from "./helpers/ui-audit-runtime";

test("a slow Compact entry leaves the next milestone in place", async ({ page }) => {
    const preview = previewRootFor(smokeE2ePort());
    const manifest = JSON.parse(readFileSync(new URL(`../${preview}/.vite/manifest.json`, import.meta.url), "utf8"));
    const entry = manifest["src/features/compact/CompactEntry.tsx"];
    test.skip(!COMPACT_ENABLED, "The Compact is disabled in this build");
    expect(entry?.file).toBeTruthy();
    const runtime = await installUiAuditRuntime(page);
    let release!: () => void;
    const delay = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/" + entry.file, async route => {
        await delay;
        await route.fallback();
    });
    const milestone = page.locator(".logbook-priority");
    const button = page.getByRole("button", { name: "Open case", exact: true });
    let before: number;
    try {
        await expectUiAuditBoot(page, runtime, "logbook");
        await expect(button).toBeDisabled();
        await page.evaluate(() => document.fonts.ready);
        before = await milestone.evaluate(el => el.getBoundingClientRect().top);
    } finally {
        release();
    }
    await expect(button).toBeEnabled();
    const after = await milestone.evaluate(el => el.getBoundingClientRect().top);
    expect(Math.abs(after - before)).toBeLessThanOrEqual(2);
});

test("the pet ladder reserves room while checking ranked matches and offers recovery", async ({ page }) => {
    const runtime = await installUiAuditRuntime(page);
    let release!: () => void;
    const delay = new Promise<void>(resolve => { release = resolve; });
    let attempts = 0;
    await page.route("**/api/pvp/pet-ranked-queue", async route => {
        if (++attempts === 1) {
            await delay;
            return route.fulfill({ status: 503, json: { error: "Interrupted match lookup" } });
        }
        return route.fulfill({ json: { state: "idle" } });
    });
    const pending = page.locator(".pl-queue-pending");
    try {
        await expectUiAuditBoot(page, runtime, "petLadder");
        await expect(pending).toContainText("Checking ranked Pet Arena matches");
        expect(await pending.evaluate(el => el.clientHeight)).toBeGreaterThanOrEqual(240);
    } finally {
        release();
    }
    const reconnect = pending.getByRole("button", { name: "Reconnect" });
    await expect(reconnect).toBeEnabled();
    await reconnect.click();
    await expect(page.locator(".pet-tactics")).toBeVisible();
    const help = page.locator(".pta-admission summary");
    await expect(help).toBeVisible();
    expect(await help.evaluate(item => item.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    await help.click();
    await expect(page.locator(".pta-admission details[open]")).toHaveCount(1);
    await expect(pending).toHaveCount(0);
    expect(attempts).toBeGreaterThanOrEqual(2);
});
