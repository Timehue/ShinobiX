import { expect, test } from "@playwright/test";
import { SUBSCRIPTION_ID } from "../../shared/shard-packages";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

test("Supporter activation and a shard purchase wait for their own saved result", async ({ page }) => {
    test.setTimeout(150_000);
    const save = uiAuditSave();
    save.character = { ...save.character, fateShards: 12, patreon: { active: true, expiresAt: 1 } };
    const runtime = await installUiAuditRuntime(page, save);
    const baskets: string[] = [];
    await page.addInitScript(() => {
        // No real popup or provider connection. Block the first attempt.
        let blocked = true;
        window.open = () => {
            if (blocked) { blocked = false; return null; }
            return { location: { href: "about:blank" }, closed: false, close() {} } as unknown as Window;
        };
    });
    await page.route("**/api/tebex/catalogue", route => route.fulfill({ json: { prices: [] } }));
    await page.route("**/api/tebex/basket", route => {
        const { packageId } = route.request().postDataJSON();
        baskets.push(packageId);
        return route.fulfill({ json: { ok: true, packageId, checkoutUrl: "https://payments.invalid/basket" } });
    });
    await expectUiAuditBoot(page, runtime, "premiumShop");
    const shop = page.locator(".premium-offers");
    const status = shop.getByRole("status");
    const subscribe = shop.getByRole("button", { name: "Subscribe to Shinobi Supporter" });
    const check = shop.getByRole("button", { name: /check my/i });
    await expect(subscribe).toBeEnabled();
    await subscribe.click();
    await expect(status).toContainText("blocked");
    expect(baskets).toHaveLength(0);
    await subscribe.click();
    await expect(check).toBeVisible();
    expect(baskets).toEqual([SUBSCRIPTION_ID]);
    const publish = (fields: Record<string, unknown>) => {
        runtime.commitServerCharacter({ ...runtime.serverSave().character, ...fields }, runtime.currentVersion() + 1);
    };
    publish({ fateShards: 13 });
    await check.click();
    await expect(status).toContainText("not active yet");
    await expect(check).toBeVisible();
    publish({ patreon: { active: true } });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(status).toContainText("Shinobi Supporter is active");
    await expect(check).toHaveCount(0);
    await expect(shop.getByRole("button", { name: "Shinobi Supporter is already active" })).toBeDisabled();

    const pack = shop.getByRole("button", { name: /^Buy 35 Fate Shards/ });
    // No local quote: the tile shows the reference amount, marked as an estimate.
    await expect(pack).toContainText("about $5 USD");
    await pack.click();
    await expect(check).toBeVisible();
    expect(baskets).toEqual([SUBSCRIPTION_ID, "shards-35"]);
    const stale = { ...runtime.serverSave(), character: { ...runtime.serverSave().character, fateShards: 500 }, _saveVersion: 1 };
    await page.route("**/api/save/*", route =>
        route.request().method() === "GET" ? route.fulfill({ json: stale }) : route.fallback());
    await check.click();
    await expect(status).toContainText("could not be confirmed");
    await expect(check).toBeVisible();
    await expect(shop.locator(".premium-offers-balance strong")).toHaveText("13");
    await page.unroute("**/api/save/*");
    publish({ fateShards: 14 });
    await check.click();
    await expect(status).toContainText("full pack is not visible");
    await expect(check).toBeVisible();
    publish({ fateShards: 48 });
    await check.click();
    await expect(status).toContainText("35 Fate Shards added");
    await expect(shop.locator(".premium-offers-balance strong")).toHaveText("48");
    await expect(check).toHaveCount(0);
    expect(baskets).toHaveLength(2);
});
