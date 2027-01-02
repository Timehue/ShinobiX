import { expect, test, type Locator } from "@playwright/test";
import { shopThumbnail } from "../src/lib/shop-thumbnail";
import { expectUiAuditBoot, installUiAuditRuntime } from "./helpers/ui-audit-runtime";

async function decoded(image: Locator) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    return image.evaluate(async el => {
        const img = el as HTMLImageElement;
        await img.decode();
        return new URL(img.currentSrc).pathname;
    });
}

test("shop tiles use small paintings, recover the original and retain full detail", async ({ page }) => {
    const hood = "/items/shop-cloth-hood-v2.webp";
    const robe = "/items/shop-cloth-robe-v2.webp";
    const originalDownloads: string[] = [];
    const runtime = await installUiAuditRuntime(page);
    page.on("request", request => {
        if (new URL(request.url()).pathname === hood) originalDownloads.push(request.url());
    });
    let misses = 0;
    await page.route("**" + shopThumbnail(robe), route => {
        misses++;
        return route.abort("failed");
    });
    await expectUiAuditBoot(page, runtime, "shop");
    const hoodTile = page.locator(`.shop-item-thumb[src="${hood}"]`);
    expect(await decoded(hoodTile)).toBe(shopThumbnail(hood));
    expect(originalDownloads).toHaveLength(0);
    const robeTile = page.locator(`.shop-item-thumb[src="${robe}"]`);
    await robeTile.scrollIntoViewIfNeeded();
    await expect.poll(() => robeTile.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(320);
    expect(await decoded(robeTile)).toBe(robe);
    expect(misses).toBe(1);
    await page.locator(".shop-item-button").filter({ has: hoodTile }).click();
    const detail = page.locator(".item-popup-art-box .shop-item-thumb");
    expect(await decoded(detail)).toBe(hood);
    expect(originalDownloads).toHaveLength(1);
});

test("delayed and missing premium art keep shard counts and stable tile sizes", async ({ page }) => {
    const runtime = await installUiAuditRuntime(page);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/tebex/catalogue", async route => {
        await gate;
        await route.fulfill({ json: { prices: [
            { packageId: "shards-35", amount: 4.25, currency: "EUR" },
            { packageId: "shinobi-supporter", amount: 12.5, currency: "EUR" },
        ] } });
    });
    await page.route(/\/shards-35(?:-[\w-]+)?\.webp(?:\?.*)?$/, async route => {
        // The dev server also uses this URL for the module exporting the image path.
        if (route.request().resourceType() !== "image") return route.fallback();
        await gate;
        await route.fallback();
    });
    await page.route(/\/shards-155(?:-[\w-]+)?\.webp(?:\?.*)?$/, route =>
        route.request().resourceType() === "image" ? route.abort("failed") : route.fallback());

    const pack = page.getByRole("button", { name: /^Buy 35 Fate Shards/ });
    const supporter = page.getByRole("button", { name: /^Subscribe to Shinobi Supporter/ });
    const tile = pack.locator(".premium-offer-painting");
    const measure = () => tile.evaluate(el => {
        const { width, height } = el.getBoundingClientRect();
        return { width, height };
    });
    let before: Awaited<ReturnType<typeof measure>>;
    try {
        await expectUiAuditBoot(page, runtime, "premiumShop");
        await expect(page.locator(".central-destination-back")).toHaveAccessibleName("Back");
        for (const [button, title, suffix] of [
            [pack, "Buy 35 Fate Shards", ""],
            [supporter, "Subscribe to Shinobi Supporter", " per month"],
        ] as const) {
            const estimate = (await button.locator(":scope > span:last-child").innerText()).replace(" / month", "");
            expect(estimate).toMatch(/^about \$[\d.]+ USD$/);
            await expect(button).toHaveAccessibleName(`${title} for ${estimate}${suffix}`);
        }
        await tile.scrollIntoViewIfNeeded();
        await expect(tile).toContainText("35 Fate Shards");
        await expect.poll(() => tile.locator("img").evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(0);
        const failed = page.getByRole("button", { name: /^Buy 155 Fate Shards/ });
        await failed.scrollIntoViewIfNeeded();
        await expect(failed.locator("img[hidden]")).toHaveCount(1);
        await expect(failed.getByText("155 Fate Shards", { exact: true })).toBeVisible();
        before = await measure();
        expect(before.width).toBeGreaterThan(80);
        expect(Math.abs(before.height - before.width * 1.5)).toBeLessThanOrEqual(1);
    } finally {
        release();
    }
    await decoded(tile.locator("img"));
    const [packPrice, monthlyPrice] = await page.evaluate(() => {
        const format = new Intl.NumberFormat(undefined, { style: "currency", currency: "EUR" });
        return [format.format(4.25), format.format(12.5)];
    });
    await expect(pack).toHaveAccessibleName(`Buy 35 Fate Shards for ${packPrice}`);
    await expect(pack.locator(":scope > span:last-child")).toHaveText(packPrice);
    await expect(supporter).toHaveAccessibleName(`Subscribe to Shinobi Supporter for ${monthlyPrice} per month`);
    await expect(supporter.locator(":scope > span:last-child")).toHaveText(`${monthlyPrice} / month`);
    const after = await measure();
    expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(after.width - before.width)).toBeLessThanOrEqual(1);
    await expect(page.locator(".premium-offer-painting")).toHaveCount(5);
});
