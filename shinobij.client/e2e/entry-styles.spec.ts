import { expect, test, type Page } from "@playwright/test";
import { installUiAuditRuntime } from "./helpers/ui-audit-runtime";

async function interruptShell(page: Page, failures: number) {
    await installUiAuditRuntime(page);
    const requests: string[] = [];
    let documents = 0;
    page.on("request", request => {
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents++;
    });
    await page.route(/\/assets\/index-[\w-]+\.css(?:\?retry=1)?$/, route => {
        requests.push(route.request().url());
        return requests.length <= failures ? route.abort("failed") : route.continue();
    });
    await page.goto("/#/profile", { waitUntil: "domcontentloaded" });
    return { requests, documents: () => documents };
}

async function expectStyledProfile(page: Page) {
    await expect(page.locator('.app-shell[data-screen="profile"] .profile-page-card').first()).toBeVisible();
    const style = page.locator('link[rel="stylesheet"][href^="/assets/index-"][href*=".css"]');
    const active = await style.evaluateAll(links => (links as HTMLLinkElement[])
        .filter(link => !link.disabled).map(link => Boolean(link.sheet?.cssRules.length)));
    expect(active).toEqual([true]);
    await expect(page.locator("#boot-splash")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
}

test("one interrupted entry stylesheet restores Profile without reloading", async ({ page }) => {
    const { requests, documents } = await interruptShell(page, 1);
    await expectStyledProfile(page);
    expect(requests).toHaveLength(2);
    expect(requests[1]).toBe(requests[0] + "?retry=1");
    expect(documents()).toBe(1);
});

test("two interrupted entry stylesheets keep a keyboard recovery action in place", async ({ page }) => {
    const { requests, documents } = await interruptShell(page, 2);
    const reload = page.locator("#boot-reload");
    await expect(page.locator('#boot-splash[data-boot-failure="asset"]')).toBeVisible();
    await expect(page.locator(".app-shell")).toHaveCount(0);
    await expect(reload).toBeFocused();
    expect(requests).toHaveLength(2);
    expect(documents()).toBe(1);
    await reload.press("Enter");
    await expectStyledProfile(page);
    expect(requests).toHaveLength(3);
    expect(documents()).toBe(2);
});
