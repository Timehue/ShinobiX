import { expect, test, type Page } from "@playwright/test";
import type { TavernMessage } from "../src/types/pvp-ui";
import { installUiAuditRuntime, expectUiAuditBoot, uiAuditSave } from "./helpers/ui-audit-runtime";

async function expectProfileHeading(page: Page, selector: string) {
    const summary = page.locator(selector);
    await expect(summary).toBeInViewport();
    await expect.poll(() => summary.evaluate(node => {
        const tabs = document.querySelector(".profile-mobile-tabs")?.getBoundingClientRect();
        return !tabs?.height || node.getBoundingClientRect().top >= tabs.bottom - 1;
    }), { message: "sticky tabs leave the section heading visible" }).toBe(true);
}

const village = "Stormveil Village";
const longTitle = "Chronicler of the Sunken Court";
const lines = [
    { author: "AuditNinja", text: "I'll meet you there.", ts: 1770000000000, customTitle: "Old title", avatarBanner: "daybreak" },
    { author: "World Herald", text: "The gates have opened.", ts: 1770000005000, system: true },
    { author: "Reed", text: "Take the river path.", ts: 1770000015000, level: 75, rank: "Special Jonin",
        customTitle: longTitle, customTitleStyle: "frost", avatarBanner: "fang", legacyStage: 4 },
];

async function start(page: Page, messages: TavernMessage[] = lines, avatarImage?: string) {
    const save = uiAuditSave();
    Object.assign(save.character!, {
        customTitle: "Stormbreaker", serverTitles: ["Pactbound", "Stormbreaker", longTitle], fateShards: 32, customTitleIcon: "🌙",
        avatarImage, storyProgress: 9, avatarBanner: "", rankedSeasonsWon: 0, weeklyBossKills: { "2026-W42": "guardian" },
    });
    const runtime = await installUiAuditRuntime(page, save);
    await page.route("**/api/player/account-status*", route => route.fulfill({
        json: { ok: true, account: { name: "AuditNinja", guest: false, google: false, hasPassword: true, socialLocked: false } },
    }));
    await page.route("**/api/village/kage?*", route => route.fulfill({ json: { seatedKage: "Reed" } }));
    const sent: { village: string | null; text: string; replyTo?: unknown }[] = [];
    await page.route("**/api/village/chat?*", route => {
        if (route.request().method() === "POST") {
            const { author, text, replyTo } = route.request().postDataJSON();
            const room = new URL(route.request().url()).searchParams.get("village");
            sent.push({ village: room, text, replyTo });
            if (room === village) return route.fulfill({ status: 429, json: { error: "Try again shortly." } });
            return route.fulfill({ json: [...messages, { author, text, replyTo, ts: 1770000020000 }] });
        }
        return route.fulfill({
            headers: { "X-Message-Count": String(messages.length), "X-Last-Ts": String(messages.at(-1)?.ts ?? 0) },
            json: messages,
        });
    });
    await expectUiAuditBoot(page, runtime, "tavern");
    await expect(page.locator(".tavern-message")).toHaveCount(messages.length);
    return { runtime, sent };
}

test("all eight saved title icons draw distinct emblems in tavern ribbons", async ({ page }) => {
    const saved = ["\u2694\uFE0F", "\u{1F319}", "\u{1F525}", "\u2744\uFE0F", "\u{1F343}", "\u{1F451}", "\u{1F43A}", "\u2B50"];
    await start(page, saved.map((customTitleIcon, i) => ({
        author: "Wind" + i, text: "See you at the gate.", ts: 1771000000000 + i * 5000,
        customTitle: "Wind Warden", customTitleIcon,
    })));
    const ribbons = page.locator(".tavern-message .player-title");
    await expect(ribbons).toHaveText(saved.map(() => "Wind Warden"));
    await expect.poll(() => ribbons.locator("use").evaluateAll(nodes =>
        nodes.filter(node => {
            const box = (node as SVGGraphicsElement).getBBox();
            return box.width > 14 && box.height > 14;
        }).map(node => node.getAttribute("href")?.split("#").pop()).reverse()
    )).toEqual(["title-swords", "title-moon", "title-fire", "title-snow", "title-leaf", "title-crown", "title-wolf", "title-star"]);
});

test("a tavern portrait leads to free banner previews, versioned equip and removal", async ({ page }, info) => {
    await page.route("**/portraits/missing-test.webp", route =>
        route.fulfill({ contentType: "image/webp", body: "" }));
    const { runtime } = await start(page, lines, "/portraits/missing-test.webp");
    const calls: string[] = [];
    await page.route("**/api/player/profile-title", route => {
        const { playerName, action, value } = route.request().postDataJSON();
        expect(playerName).toBe("AuditNinja");
        expect(action).toBe("banner");
        calls.push(value);
        const character = { ...runtime.serverSave().character, avatarImage: "/portraits/aya.webp", avatarBanner: value };
        const version = runtime.currentVersion() + 1;
        if (calls.length === 1) {
            // An unrelated receipt must not equip a different frame or advance
            // the local version past the next genuine server update.
            return route.fulfill({ json: { ok: true, cost: 0, _saveVersion: version + 50,
                character: { ...character, avatarBanner: "lantern" } } });
        }
        runtime.commitServerCharacter(character, version);
        return route.fulfill({ json: { ok: true, character, _saveVersion: version, cost: 0 } });
    });
    // A current explicit clear must win over a banner on an older message.
    await expect(page.locator(".tavern-mine .avatar-banner")).toHaveCount(0);
    await expect(page.locator(".tavern-mine .player-title")).toHaveText("Stormbreaker");
    await page.getByRole("button", { name: "Titles & banners" }).click();
    const gallery = page.locator(".banner-collection");
    await expectProfileHeading(page, ".banner-collection > summary");
    const portrait = page.locator(".sic-avatar");
    await expect(portrait.locator(".portrait-initials")).toHaveText("AU");
    await expect(portrait.locator(".portrait-initials")).toBeVisible();
    await expect(gallery.locator(".banner-choice")).toHaveCount(10);
    await gallery.getByRole("button", { name: "Winter Hunt · Locked" }).click();
    await expect(gallery.locator(".banner-preview")).toContainText("1 / 5");
    await expect(gallery.locator(".banner-equip")).toBeDisabled();
    expect(calls).toEqual([]);
    await gallery.getByRole("button", { name: "Ninefold Dawn · Earned" }).click();
    await expect(gallery.locator(".banner-preview")).toContainText("9 / 9");
    // Check that every painted fitting actually loads.
    await expect.poll(() => gallery.locator(".banner-choice .avatar-banner-trim img").evaluateAll(nodes =>
        nodes.filter(node => (node as HTMLImageElement).complete && (node as HTMLImageElement).naturalWidth >= 256).length)).toBe(10);
    const equip = gallery.getByRole("button", { name: "Equip banner" });
    await equip.click();
    await expect(page.getByRole("alertdialog")).toContainText("may not have gone through");
    await page.getByRole("alertdialog").getByRole("button", { name: "OK" }).click();
    await expect(page.locator(".sic-avatar-stack .avatar-banner")).toHaveCount(0);
    await expect(gallery.locator("summary")).toContainText("No banner worn");
    await expect(equip).toBeEnabled();
    await equip.click();
    await expect(gallery.getByRole("status")).toHaveText("Now wearing Ninefold Dawn.");
    await expect(page.locator(".sic-avatar-stack [data-banner=daybreak]")).toHaveCount(1);
    await expect(portrait.locator("img[data-ready]")).toHaveAttribute("src", "/portraits/aya.webp");
    await expect(portrait.locator(".portrait-initials")).toBeHidden();
    await page.screenshot({ path: info.outputPath("banner-picker.png") });
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator(".sic-avatar-stack [data-banner=daybreak]")).toBeVisible();
    await gallery.locator("summary").click();
    await gallery.getByRole("button", { name: "Remove banner" }).click();
    await expect(gallery.getByRole("status")).toHaveText("Banner removed.");
    await expect(page.locator(".sic-avatar-stack .avatar-banner")).toHaveCount(0);
    expect(calls).toEqual(["daybreak", "daybreak", ""]);
    expect(runtime.serverSave().character?.customTitle).toBe("Stormbreaker");
    expect(runtime.saveConflictCount()).toBe(0);
});

test("free honors stay separate from the paid editor on rejection, approval, reload and clear", async ({ page }) => {
    const { runtime } = await start(page);
    const calls: string[] = [];
    await page.route("**/api/player/profile-title", route => {
        const { playerName, action, value, earnedOnly } = route.request().postDataJSON();
        expect({ playerName, action, earnedOnly }).toEqual({ playerName: "AuditNinja", action: "title", earnedOnly: true });
        calls.push(value);
        if (calls.length === 1) return route.fulfill({ status: 403, json: { error: "Honor unavailable." } });
        const character = { ...runtime.serverSave().character, customTitle: value };
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(character, version);
        return route.fulfill({ json: { ok: true, character, _saveVersion: version, cost: 0 } });
    });
    await page.getByRole("button", { name: "Titles & banners" }).press("Enter");
    // Titles & banners opens Profile on the banner collection, which takes focus
    // one frame after it mounts. Wait for that before using the keyboard here:
    // otherwise Safari can move focus between Playwright's focus and its Enter,
    // so the Enter closes the banners and the Title Manager never opens.
    await expect(page.locator(".banner-collection > summary")).toBeFocused();
    const manager = page.locator(".profile-title-panel");
    const summary = manager.locator("summary");
    await summary.press("Enter");
    await expect(manager).toHaveAttribute("open", "");
    await summary.evaluate(el => el.scrollIntoView({ block: "start", behavior: "instant" }));
    await expectProfileHeading(page, ".profile-title-panel > summary");
    const editor = manager.getByRole("textbox", { name: "Custom title" });
    const reward = manager.getByRole("button", { name: new RegExp(longTitle) });
    await expect(editor).toHaveValue("");
    await reward.press("Enter");
    await expect(page.getByRole("alertdialog")).toContainText("Honor unavailable.");
    await page.getByRole("alertdialog").getByRole("button", { name: "OK" }).click();
    await expect(summary).toContainText("Stormbreaker");
    await expect(reward).toHaveAttribute("aria-pressed", "false");
    await reward.press("Enter");
    await expect(summary).toContainText(longTitle);
    await expect(reward).toHaveAttribute("aria-pressed", "true");
    await expect(editor).toHaveValue("");
    await expect(manager.locator(".profile-title-counter")).toHaveText("0/15");
    const setTitle = manager.getByRole("button", { name: /Set title/ });
    await expect(setTitle).toBeDisabled();
    await expect(setTitle).toHaveAccessibleName(/Set title 10 Fate Shards/i);
    await expect(setTitle).toContainText("10 Fate Shards");
    await expect(setTitle).toHaveCSS("opacity", "1");
    await expect(setTitle).toHaveCSS("cursor", "not-allowed");
    expect(await setTitle.evaluate(button => button.offsetHeight >= 44
        && button.scrollWidth <= button.clientWidth + 1 && button.scrollHeight <= button.clientHeight + 1)).toBe(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(summary).toContainText(longTitle);
    await summary.press("Enter");
    await expect(editor).toHaveValue("");
    await manager.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(summary).toContainText("No public title selected");
    expect(calls).toEqual([longTitle, longTitle, ""]);
    expect(runtime.serverSave().character?.fateShards).toBe(32);
    expect(runtime.saveConflictCount()).toBe(0);
});

test("long honors and Kage badges fit, drafts stay in their room and a rejected reply is restored", async ({ page }, info) => {
    const { sent } = await start(page);
    const row = page.locator(".tavern-message").first();
    await expect(row.locator(".player-title")).toHaveText(longTitle);
    await expect(row.locator(".tavern-kage")).toBeVisible();
    await expect(row.getByRole("img", { name: "Iron Fang avatar banner" })).toBeVisible();
    await expect(row.getByRole("button", { name: "Report Reed" })).toBeVisible();
    await expect(page.locator(".tavern-herald .tavern-avatar")).toBeVisible();
    await expect(page.locator(".tavern-herald, .tavern-mine").getByRole("button", { name: /^Report / })).toHaveCount(0);
    await expect(page.locator(".tavern-herald button.tavern-author")).toHaveCount(0);
    expect(await row.evaluate(el => {
        const title = el.querySelector(".player-title")!.getBoundingClientRect();
        const actions = el.querySelector(".tavern-actions")!.getBoundingClientRect();
        return el.scrollWidth <= el.clientWidth + 1 && title.right <= el.getBoundingClientRect().right + 1
            && (title.top >= actions.bottom - 1 || title.right <= actions.left + 1);
    })).toBe(true);
    await page.screenshot({ path: info.outputPath("tavern.png") });
    await row.getByRole("button", { name: "Reply to Reed" }).click();
    const input = page.locator(".tavern-input");
    await expect(input).toBeFocused();
    await input.fill("For our village");
    await page.getByRole("tab", { name: "Global" }).click();
    await expect(input).toHaveValue("");
    await expect(page.locator(".tavern-reply-banner")).toHaveCount(0);
    await expect(page.locator(".tavern-kage")).toHaveCount(0);
    await input.fill("For everyone");
    await input.press("Enter");
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ village: "Global", text: "For everyone", replyTo: undefined });
    await page.getByRole("tab", { name: "Village" }).click();
    await expect(input).toHaveValue("For our village");
    await input.press("Enter");
    await expect(page.locator(".tavern-send-error")).toHaveText("Try again shortly.");
    await expect(input).toHaveValue("For our village");
    await expect(page.locator(".tavern-reply-banner")).toContainText("Reed");
    expect(sent[1]).toEqual({ village, text: "For our village", replyTo: { author: "Reed", text: "Take the river path." } });
    await page.getByRole("button", { name: "Cancel reply" }).click();
    await expect(input).toBeFocused();
});

test("an unavailable room offers retry and never hides a healthy room with the same headers", async ({ page }) => {
    await start(page);
    let connected = false;
    await page.route("**/api/village/chat?*", route => {
        if (new URL(route.request().url()).searchParams.get("village") !== "Global") return route.fallback();
        return connected
            ? route.fulfill({ json: [{ author: "Wren", text: "The road is open.", ts: 1770000025000 }] })
            : route.fulfill({ status: 503, json: { error: "Unavailable" } });
    });
    const villageTab = page.getByRole("tab", { name: "Village" });
    const globalTab = page.getByRole("tab", { name: "Global" });
    const input = page.locator(".tavern-input");
    const retry = page.getByRole("button", { name: "Retry chat" });
    const transcript = page.locator(".tavern-log");
    await input.fill("Keep in the village");
    await globalTab.click();
    await expect(retry).toBeInViewport();
    await expect(transcript).not.toContainText("quiet");
    await expect(transcript.locator(".tavern-message")).toHaveCount(0);
    await villageTab.click();
    await expect(transcript.locator(".tavern-message")).toHaveCount(lines.length);
    await expect(transcript).toContainText("Take the river path.");
    await expect(input).toHaveValue("Keep in the village");
    await globalTab.click();
    await expect(retry).toBeVisible();
    await input.fill("Keep in Global");
    connected = true;
    await retry.click();
    await expect(transcript).toContainText("The road is open.");
    await expect(transcript.locator(".tavern-message")).toHaveCount(1);
    await expect(retry).toHaveCount(0);
    await expect(input).toHaveValue("Keep in Global");
});

test("a delayed room read cannot erase a confirmed post, and an unreadable receipt keeps the draft", async ({ page }) => {
    await start(page);
    const line = { author: "AuditNinja", text: "Meet me at dawn.", ts: 1770000025000 };
    let release!: () => void;
    const resume = new Promise<void>(resolve => { release = resolve; });
    const bodies: unknown[] = [];
    await page.route("**/api/village/chat?*", async route => {
        if (new URL(route.request().url()).searchParams.get("village") !== "Global") return route.fallback();
        if (route.request().method() === "POST") {
            bodies.push(route.request().postDataJSON());
            const receipt = bodies.length === 1 ? [line] : bodies.length === 2 ? [{ ...line, customTitle: {} }] : [];
            return route.fulfill({ json: receipt });
        }
        await resume;
        return route.fulfill({ json: [{ author: "Wren", text: "Older transcript.", ts: 1770000020000 }] });
    });
    const isGlobal = (url: URL) => url.pathname === "/api/village/chat" && url.searchParams.get("village") === "Global";
    const pending = page.waitForRequest(request => request.method() === "GET" && isGlobal(new URL(request.url())));
    const input = page.locator(".tavern-input");
    const transcript = page.locator(".tavern-log");
    try {
        await page.getByRole("tab", { name: "Global" }).click();
        await pending;
        await input.fill(line.text);
        await input.press("Enter");
        await expect(transcript).toContainText(line.text);
        expect(bodies).toEqual([{ author: line.author, text: line.text }]);
    } finally {
        release();
    }
    await (await (await pending).response())!.finished();
    await input.fill("Can anyone hear me?");
    await input.press("Enter");
    await expect(page.locator(".tavern-send-error")).toContainText("Check the room");
    await expect(input).toHaveValue("Can anyone hear me?");
    await expect(transcript).toContainText(line.text);
    await expect(transcript).not.toContainText("Older transcript.");
    expect(bodies).toHaveLength(2);
    await input.fill("Still waiting.");
    await input.press("Enter");
    await expect(page.locator(".tavern-send-error")).toContainText("Check the room");
    await expect(input).toHaveValue("Still waiting.");
    await expect(transcript).toContainText(line.text);
    expect(bodies).toHaveLength(3);
});

test("a late send receipt keeps a reply that arrived while visiting another room", async ({ page }) => {
    await start(page);
    const mine = { author: "AuditNinja", text: "Which road?", ts: 1770000025000 };
    const newer = { author: "Reed", text: "The bridge is clear.", ts: 1770000026000 };
    let release!: () => void;
    const waitForReply = new Promise<void>(resolve => { release = resolve; });
    let posted = false;
    await page.route("**/api/village/chat?*", async route => {
        if (new URL(route.request().url()).searchParams.get("village") !== "Global") return route.fallback();
        if (route.request().method() === "POST") {
            posted = true;
            await waitForReply;
            return route.fulfill({ json: [mine] });
        }
        return route.fulfill({ json: posted ? [mine, newer] : [] });
    });
    const global = page.getByRole("tab", { name: "Global" });
    const input = page.locator(".tavern-input");
    const log = page.locator(".tavern-log");
    try {
        await global.click();
        await expect(log).toContainText("quiet");
        await input.fill(mine.text);
        await input.press("Enter");
        await expect.poll(() => posted).toBe(true);
        await page.getByRole("tab", { name: "Village" }).click();
        await expect(log).toContainText("Take the river path.");
        await global.click();
        await expect(log).toContainText(newer.text);
    } finally {
        release();
    }
    await expect(page.locator(".tavern-send-btn")).toHaveText("→ Send");
    await expect(log).toContainText(newer.text);
    await expect(log.locator(".tavern-message")).toHaveCount(2);
    await expect(input).toHaveValue("");
});

test("the Celestial Tower previews both campaign rewards and opens the banner collection", async ({ page }) => {
    const save = uiAuditSave();
    save.character = { ...save.character, serverTitles: ["Pactbound"], avatarImage: "/portraits/aya.webp", avatarBanner: "lantern" };
    const runtime = await installUiAuditRuntime(page, save);
    await expectUiAuditBoot(page, runtime, "centralHub");
    await page.locator(".central-card").filter({ hasText: "Celestial Tower" }).click();
    const dialog = page.getByRole("dialog", { name: "Celestial Tower" });
    await expect(dialog).toBeVisible();
    const scenes = dialog.locator(".celestial-option-btn img.celestial-scene");
    await expect(scenes).toHaveCount(3);
    await expect.poll(() => scenes.evaluateAll(nodes => {
        const images = nodes as HTMLImageElement[];
        return new Set(images.filter(image => image.complete && image.naturalWidth
            && image.clientWidth > 40 && image.clientHeight > 40).map(image => image.currentSrc)).size;
    })).toBe(3);
    const layout = await dialog.locator(".celestial-panel").evaluate(panel => {
        const boxes = Array.from(panel.querySelectorAll(".celestial-option-btn"), button => button.getBoundingClientRect());
        return {
            gap: Math.abs(panel.parentElement!.clientWidth - panel.getBoundingClientRect().width),
            over: panel.scrollWidth - panel.clientWidth,
            rows: new Set(boxes.map(box => Math.round(box.y))).size,
            compact: matchMedia("(max-width: 720px)").matches,
        };
    });
    expect(layout.gap).toBeLessThanOrEqual(1);
    expect(layout.over).toBeLessThanOrEqual(1);
    expect(layout.rows).toBe(layout.compact ? 3 : 1);
    const rewards = dialog.getByRole("complementary", { name: "Avatar banner rewards" });
    await expect(rewards.locator('.banner-reward[data-earned="true"]')).toContainText("Shrine Keeper");
    await expect(rewards.locator('.banner-reward[data-earned="false"]')).toContainText("Sunken Court");
    await expect(rewards.locator(".avatar-banner-trim")).toHaveCount(2);
    const button = rewards.getByRole("button", { name: "Preview Sunken Court avatar banner · Locked" });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toHaveAccessibleDescription("Seal the fourth age in Echoes of War.");
    await expect(rewards.locator(".banner-token img[data-ready]")).toHaveCount(2);
    await expect.poll(async () => (await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await button.click();
    await expect(dialog).toBeHidden();
    const gallery = page.locator(".banner-collection");
    await expectProfileHeading(page, ".banner-collection > summary");
    await expect(gallery.getByRole("button", { name: "Shrine Keeper · Earned" })).toBeVisible();
    await expect(gallery.getByRole("button", { name: "Sunken Court · Locked" })).toBeVisible();
    await expect(gallery.locator(".banner-preview h3")).toHaveText("Sunken Court");
    await expect(gallery.locator(".banner-equip")).toBeDisabled();
    await expect(gallery.getByRole("button", { name: "Lantern Row · Wearing" })).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("profile.initialTab"))).toBeNull();
});

test("a Weekly Boss card opens its earned preview without changing the worn banner", async ({ page }) => {
    const save = uiAuditSave();
    save.character = { ...save.character, weeklyBossKills: { "2026-W42": "guardian" }, avatarBanner: "lantern" };
    const runtime = await installUiAuditRuntime(page, save);
    let writes = 0;
    await page.route("**/api/player/profile-title", route => { writes++; return route.abort(); });
    await expectUiAuditBoot(page, runtime, "centralHub");
    await page.locator(".central-card").filter({ hasText: "World Bosses" }).click();
    await expect(page.getByRole("heading", { name: "Weekly Boss", exact: true }).first()).toBeVisible();
    const earned = page.getByRole("button", { name: "Preview Iron Fang avatar banner · Earned" });
    await expect(earned).toBeVisible();
    await earned.press("Enter");
    const gallery = page.locator(".banner-collection");
    await expectProfileHeading(page, ".banner-collection > summary");
    await expect(gallery.locator(".banner-preview h3")).toHaveText("Iron Fang");
    await expect(gallery.locator(".banner-equip")).toBeEnabled();
    await expect(gallery.getByRole("button", { name: "Lantern Row · Wearing" })).toBeVisible();
    expect(writes).toBe(0);
});

for (const { screen, reward, description, season } of [
    { screen: "arenaDistrict", reward: "Twin Blades", description: "Win a ranked 1v1 or 2v2 battle.", season: "Locked" },
    { screen: "petLadder", reward: "Wild Standard", description: "Win a ranked pet battle.", season: "Earned" },
] as const) {
    test(`the ranked ${screen} reward opens ${reward} and respects season credit`, async ({ page }) => {
        const save = uiAuditSave();
        save.character = {
            ...save.character, avatarBanner: "lantern", rankedWins: 0,
            ranked2v2Wins: screen === "arenaDistrict" ? 1 : 0,
            petRankedWins: screen === "petLadder" ? 1 : 0,
            rankedSeasonsWon: season === "Earned" ? 1 : 0,
        };
        const runtime = await installUiAuditRuntime(page, save);
        const writes: string[] = [];
        await page.route("**/api/player/profile-title", route => {
            writes.push(route.request().method());
            return route.abort();
        });
        // The district restores from a previous visit. A URL alone opens the village.
        if (screen === "arenaDistrict") {
            await page.addInitScript(() => localStorage.setItem("lastScreen.v1", "arenaDistrict"));
        }
        await expectUiAuditBoot(page, runtime, screen);
        if (screen === "arenaDistrict") await page.getByRole("button", { name: "Ranked", exact: true }).click();
        const rewards = page.getByRole("complementary", { name: "Avatar banner rewards" });
        const card = rewards.getByRole("button", { name: `Preview ${reward} avatar banner · Earned` });
        await expect(card).toHaveAccessibleDescription(description);
        await expect(rewards.getByRole("button", { name: `Preview Season Crown avatar banner · ${season}` })).toBeVisible();
        await card.click();
        const gallery = page.locator(".banner-collection");
        await expectProfileHeading(page, ".banner-collection > summary");
        await expect(gallery.locator(".banner-preview h3")).toHaveText(reward);
        await expect(gallery.locator(".banner-equip")).toBeEnabled();
        await expect(gallery.getByRole("button", { name: `Season Crown · ${season}` })).toBeVisible();
        await expect(gallery.getByRole("button", { name: "Lantern Row · Wearing" })).toBeVisible();
        expect(writes).toEqual([]);
    });
}
