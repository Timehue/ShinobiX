import { expect, test } from "@playwright/test";
import { expectUiAuditBoot, installUiAuditRuntime } from "./helpers/ui-audit-runtime";

test("a saved route retains the painted wordmark and requests only its destination backdrop", async ({ page }) => {
    await installUiAuditRuntime(page);
    const requests: string[] = [];
    page.on("request", req => {
        if (req.resourceType() === "image") requests.push(new URL(req.url()).pathname);
    });
    let release!: () => void;
    const resume = new Promise<void>(resolve => { release = resolve; });
    await page.route(/\/api\/save\/auditninja(?:\?|$)/i, async route => {
        await resume;
        await route.fallback();
    });

    try {
        await page.goto("/#/profile", { waitUntil: "domcontentloaded" });
        const restoring = page.locator(".session-restore");
        await expect(restoring.getByRole("status")).toContainText("Restoring AuditNinja");
        await expect(restoring.getByRole("img", { name: "Shinobi Journey" })).toBeInViewport();
        await expect.poll(() => restoring.evaluate(view => {
            const bounds = view.getBoundingClientRect();
            const logo = view.querySelector("img")!.getBoundingClientRect();
            const status = view.querySelector('[role="status"]')!.getBoundingClientRect();
            const height = document.documentElement.clientHeight;
            return bounds.top <= 1 && bounds.bottom >= height - 1
                && Math.abs((logo.top + status.bottom - height) / 2) <= 2;
        })).toBe(true);
        await expect(page.locator(".app-background")).toHaveCSS("background-image", "none");
    } finally {
        release();
    }
    const profile = page.locator('.app-shell[data-screen="profile"]');
    await expect(profile.locator(".profile-page-card")).toBeVisible();
    await expect(profile.locator(".app-background")).toHaveCSS("background-image", /backdrop-archive\.webp/);
    await expect.poll(() => requests.some(url => url.endsWith("/backdrop-archive.webp"))).toBe(true);
    expect(requests.filter(url => /\/background-image-[\w-]+\.webp$/.test(url))).toEqual([]);
});

test("the tavern header and its dim backdrop request a single painting", async ({ page }) => {
    const runtime = await installUiAuditRuntime(page);
    const requested = new Set<string>();
    page.on("request", req => {
        if (req.resourceType() === "image") requested.add(req.url());
    });
    await expectUiAuditBoot(page, runtime, "tavern");
    await expect(page.locator(".facility-hero--tavern")).toBeVisible();

    const art = await page.evaluate(() => {
        const background = document.querySelector<HTMLElement>(".app-background")!;
        const masthead = document.querySelector<HTMLElement>(".facility-hero--tavern")!;
        const url = (css: string) => {
            const image = css.match(/url\(["']?([^"')]+)["']?\)/)?.[1];
            return image ? new URL(image, location.href).href : "";
        };
        return {
            backdrop: url(getComputedStyle(background).backgroundImage),
            hero: url(getComputedStyle(masthead, "::before").backgroundImage),
            full: url(background.style.backgroundImage),
            small: new URL("/ui/menu-v1/tavern.webp", location.href).href,
            compact: matchMedia("(max-width: 820px), (max-width: 1380px) and (max-resolution: 1.1dppx)").matches,
        };
    });
    const chosen = art.compact ? art.small : art.full;
    expect(art.full).toBeTruthy();
    expect(art.full).not.toBe(art.small);
    expect(art.backdrop).toBe(chosen);
    expect(art.hero).toBe(chosen);
    await expect.poll(() => requested.has(chosen)).toBe(true);
    expect(requested.has(art.compact ? art.full : art.small)).toBe(false);
});

test("a missing Tavern painting falls back to the full readable village heading", async ({ page }) => {
    const runtime = await installUiAuditRuntime(page);
    let requested = false;
    await page.route("**/ui/ink/tavern.webp", async route => {
        requested = true;
        await route.fulfill({ status: 404, body: "" });
    });
    await expectUiAuditBoot(page, runtime, "tavern");

    const hero = page.locator(".facility-hero--tavern");
    const heading = hero.getByRole("heading", { name: /.+ Tavern$/ });
    await expect(heading).toBeVisible();
    await expect.poll(() => requested).toBe(true);
    await expect(heading.locator("img, .ink-lettering-text")).toHaveCount(0);
    await expect(heading).toHaveText(/.+ Tavern$/);
    await expect(page.getByRole("tab", { name: "Village", exact: true })).toBeVisible();
});

test("the storage notice leaves all footer links reachable and the gallery fits its frame", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const home = page.locator("#landing-home");
    const notice = page.getByRole("region", { name: "Data storage notice" });
    await expect(notice).toBeVisible();
    const skip = home.locator(".landing-skip");
    await skip.focus();
    await expect(skip).toBeInViewport();
    const image = home.locator(".landing-gallery-image img").first();
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((node: HTMLImageElement) => {
        const frame = node.parentElement!.getBoundingClientRect();
        const art = node.getBoundingClientRect();
        return node.naturalWidth > 0 && art.width > 0 && art.height > 0
            && art.left >= frame.left - 1 && art.right <= frame.right + 1
            && art.top >= frame.top - 1 && art.bottom <= frame.bottom + 1;
    })).toBe(true);
    const links = home.locator(".landing-footer-policy-links a");
    await expect(links.last()).toBeVisible();
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
    await expect.poll(() => links.evaluateAll(nodes => nodes.length > 0 && nodes.every(link => {
        const r = link.getBoundingClientRect();
        return r.width >= 48 && r.height >= 48
            && link.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }))).toBe(true);
    await expect(notice).toBeVisible();
});

test("the splash and navigation share a logo and both landing buttons paint the right density", async ({ page }) => {
    const smallLogos = new Set<string>();
    const textures = new Set<string>();
    page.on("request", request => {
        if (request.resourceType() !== "image") return;
        const url = new URL(request.url());
        if (url.pathname === "/landing/logo-small.webp") smallLogos.add(url.href);
        if (/\/(?:brush|button)-(?:ink|gold)\.webp$/.test(url.pathname)) textures.add(url.pathname);
    });
    await page.addInitScript(() => localStorage.setItem("shinobix:storage-notice-ack", "1"));
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const home = page.locator("#landing-home");
    await expect(home).toBeVisible();
    const logo = home.locator(".landing-logo--nav img");
    await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    expect([...smallLogos]).toEqual([await logo.evaluate((img: HTMLImageElement) => img.currentSrc)]);

    const highDensity = await page.evaluate(() => matchMedia("(min-resolution: 2.01dppx)").matches);
    const prefix = highDensity ? "/landing/button-" : "/ui/menu-v1/brush-";
    for (const [variant, color] of [["primary", "gold"], ["ghost", "ink"]]) {
        const button = home.locator(`.landing-cta--${variant}:visible`).first();
        await expect(button).toBeVisible();
        await expect.poll(() => button.evaluate(element => getComputedStyle(element).borderImageSource))
            .toContain(`${prefix}${color}.webp`);
    }
    await expect.poll(() => [...textures].sort()).toEqual([`${prefix}gold.webp`, `${prefix}ink.webp`]);
});
