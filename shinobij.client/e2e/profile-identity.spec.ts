import { expect, test } from "@playwright/test";
import { feedAuraSphere } from "../../api/aura/_feed";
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

test("a custom animated PNG keeps both frames and waits for upload confirmation", async ({ page }) => {
    const save = uiAuditSave();
    const initial = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
    Object.assign(save.character!, { patreon: { active: true }, avatarImage: initial });
    const runtime = await installUiAuditRuntime(page, save);
    // A one-pixel APNG with two frames, black then white.
    const source = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAABAAAAAQAAAAAAAAAAAAEAAgAAVGxhaAAAAA1JREFUeJxjYGBg+A8AAQQBAF/lw0sAAAAaZmNUTAAAAAEAAAABAAAAAQAAAAAAAAAAAAEAAgAAzx+LvAAAABFmZEFUAAAAAnicY/j///9/AAn7A/05ik3zAAAAAElFTkSuQmCC";
    const expected = "data:image/png;base64," + source;
    const posted: Array<{ id: string; image: string }> = [];
    let finish!: () => void;
    const ready = new Promise<void>(resolve => { finish = resolve; });
    await page.route(url => url.pathname === "/api/images", async route => {
        if (route.request().method() !== "POST") return route.fallback();
        posted.push(route.request().postDataJSON());
        await ready;
        await route.fulfill({ status: 200, body: "" });
    });
    await expectUiAuditBoot(page, runtime, "profile");
    const upload = page.getByLabel("Custom avatar image");
    const portrait = page.locator(".sic-avatar-stack img.small-portrait").first();
    await expect(portrait).toHaveAttribute("src", initial);
    try {
        await upload.setInputFiles({ name: "portrait.apng", mimeType: "image/apng", buffer: Buffer.from(source, "base64") });
        await expect.poll(() => posted.length).toBe(1);
        await expect(upload).toBeDisabled();
        await expect(portrait).toHaveAttribute("src", initial);
        expect(posted).toEqual([{ id: "avatar:auditninja", image: expected }]);
    } finally {
        finish();
    }
    await expect(upload).toBeEnabled();
    await expect(portrait).toHaveAttribute("src", expected);
    await expect.poll(() => portrait.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(1);
    expect(posted).toHaveLength(1);
});

test("the Aura Sphere explains the level 100 tradeoff before a feed and persists the result", async ({ page }) => {
    const save = uiAuditSave();
    Object.assign(save.character!, { equipment: { aura: "aura-sphere" }, auraSphereLevel: 99, auraDust: 1_000 });
    const runtime = await installUiAuditRuntime(page, save);
    const requests: string[] = [];
    await page.route(url => url.pathname === "/api/aura/feed", async route => {
        const { actionId } = route.request().postDataJSON();
        const feed = feedAuraSphere(runtime.serverSave().character!, actionId);
        if (!feed.ok) return route.fulfill({ status: 409, json: { error: feed.reason } });
        requests.push(actionId);
        const version = runtime.currentVersion() + (feed.alreadyApplied ? 0 : 1);
        runtime.commitServerCharacter(feed.character, version);
        await route.fulfill({ json: { ...feed, _saveVersion: version } });
    });
    await expectUiAuditBoot(page, runtime, "profile");
    const card = page.locator(".profile-dossier-aura");
    await expect(card).toContainText("Mission Rewards +2%");
    const feed = card.getByRole("button", { name: "Feed 259 Aura Dust" });
    await expect(feed).toHaveAccessibleDescription(/Level 100.*Regen.*\+2.*Mission Rewards.*\+1%/);
    const original = page.viewportSize();
    if (original && original.width < 500) {
        // The sticky section strip stays above the player while the dossier scrolls.
        await page.setViewportSize({ width: 480, height: 320 });
        await expect.poll(() => feed.evaluate(button => {
            button.scrollIntoView({ block: "center", behavior: "instant" });
            const notice = document.getElementById(button.getAttribute("aria-describedby")!);
            if (!notice) return false;
            const rect = notice.getBoundingClientRect();
            return [0.15, 0.5, 0.85].every(fraction => {
                const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + fraction * rect.height);
                return notice.contains(hit) || button.contains(hit);
            });
        })).toBe(true);
        await page.setViewportSize(original);
    }
    await feed.click();
    await expect(card).toContainText("Level 100/300");
    await expect(card).toContainText("Mission Rewards +1%");
    await expect(card).toContainText("Regen +2");
    await expect(card.getByRole("button")).not.toHaveAttribute("aria-describedby");
    expect(runtime.serverSave().character!.auraDust).toBe(741);
    await page.reload();
    await expect(card).toContainText("Level 100/300");
    expect(requests).toHaveLength(1);
});

test("the high level sphere reports training speed and stops asking for dust at the cap", async ({ page }) => {
    const save = uiAuditSave();
    Object.assign(save.character!, { equipment: { accessory: "aura-sphere" }, auraSphereLevel: 300, auraDust: 23 });
    const runtime = await installUiAuditRuntime(page, save);
    await expectUiAuditBoot(page, runtime, "profile");
    const card = page.locator(".profile-dossier-aura");
    await expect(card).toContainText("Jutsu Training +10%");
    await expect(card).not.toContainText("Jutsu XP");
    await expect(card).toContainText("PvE Damage +5%");
    await expect(card.locator(".aura-sphere-inline-level")).not.toContainText("23/");
    await expect(card.getByRole("button", { name: "Eternal Aura reached" })).toBeDisabled();
});
