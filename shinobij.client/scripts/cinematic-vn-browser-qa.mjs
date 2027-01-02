import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { chromium } from "playwright";
import { tsImport } from "tsx/esm/api";

const { CINEMATIC_ACTOR_ASSET_REVISION } = await tsImport("../src/lib/vn-presentation.ts", import.meta.url);

const baseUrl = process.argv[2] ?? process.env.CINEMATIC_VN_BASE_URL ?? "https://vite.dev.localhost:4173";
const outputDir = path.resolve("tmp", "imagegen", "vn-improvements", "browser-qa");
await mkdir(outputDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const reports = [];

const expectedBackdrop = {
    stormveil: {
        standard: "stormveil-civic.webp",
        crisis: "stormveil-blackout.webp",
        aftermath: "stormveil-aftermath.webp",
    },
    ashen: {
        standard: "ashen-civic.webp",
        crisis: "ashen-ashfall.webp",
        aftermath: "ashen-aftermath.webp",
    },
    frostfang: {
        standard: "frostfang-civic.webp",
        crisis: "frostfang-whiteout.webp",
        aftermath: "frostfang-aftermath.webp",
    },
    moonshadow: {
        standard: "moonshadow-civic.webp",
        crisis: "moonshadow-blackout.webp",
        aftermath: "moonshadow-aftermath.webp",
    },
};

const expectedDialogue = {
    standard: "The civic hall keeps its composure",
    crisis: "Alarm bells answer a blackout",
    aftermath: "After the battle, recovery crews",
};

async function openPreview({
    name,
    width,
    height,
    village,
    state,
    reducedMotion = false,
    textSize = "default",
    hollow = false,
    expectedActor,
    expectedBackground,
    expectedDialogueText,
    expectedActorCount = 2,
    chapter,
    playerAvatar,
}) {
    const page = await browser.newPage({
        ignoreHTTPSErrors: true,
        viewport: { width, height },
        reducedMotion: reducedMotion ? "reduce" : "no-preference",
    });
    const consoleErrors = [];
    page.on("console", (message) => {
        if (message.type() === "error") consoleErrors.push(message.text());
    });
    await page.addInitScript((size) => {
        if (!localStorage.getItem("vnTextSize.v1")) localStorage.setItem("vnTextSize.v1", size);
        window.localStorage.setItem("vnTextSpeed.v1", "instant");
        if (!window.localStorage.getItem("vnReaderMode.v1")) window.localStorage.setItem("vnReaderMode.v1", "cinematic");
        if (localStorage.getItem("audioMuted") === null) localStorage.setItem("audioMuted", "0");
        window.localStorage.setItem("vnAutoRead.v1", "0");
        const NativeAudio = window.Audio;
        window.__vnQaAudio = [];
        window.Audio = function (...args) {
            const element = new NativeAudio(...args);
            window.__vnQaAudio.push(element);
            return element;
        };
        window.Audio.prototype = NativeAudio.prototype;
    }, textSize);
    const url = new URL(baseUrl);
    url.searchParams.set("preview", "vn");
    url.searchParams.set("village", village);
    url.searchParams.set("state", state);
    if (chapter) url.searchParams.set("chapter", chapter);
    if (hollow) url.searchParams.set("hollow", "1");
    if (playerAvatar) url.searchParams.set("avatar", playerAvatar);
    // Vite keeps its HMR transport open in development, so DOM readiness plus
    // explicit stage/image waits is a more deterministic contract than the
    // browser-wide network-idle heuristic.
    const response = await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 90_000 });
    assert.equal(response?.status(), 200, `${name}: preview did not load`);
    await page.locator(".cvn-root").waitFor({ state: "visible" });
    await page.waitForFunction(() => Array.from(document.images).every((image) => image.complete));
    await page.waitForTimeout(800);

    const metrics = await page.evaluate(() => {
        const visible = (element) => {
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
        };
        const buttons = Array.from(document.querySelectorAll("button"))
            .filter(visible)
            .map((button) => {
                const rect = button.getBoundingClientRect();
                return {
                    label: button.getAttribute("aria-label") || button.textContent?.trim() || "button",
                    width: Math.round(rect.width),
                    height: Math.round(rect.height),
                };
            });
        const box = (selector) => {
            const element = document.querySelector(selector);
            if (!element || !visible(element)) return null;
            const rect = element.getBoundingClientRect();
            return {
                left: rect.left,
                right: rect.right,
                top: rect.top,
                bottom: rect.bottom,
                width: rect.width,
                height: rect.height,
            };
        };
        return {
            overlay: Boolean(document.querySelector("[data-nextjs-dialog], .vite-error-overlay, #webpack-dev-server-client-overlay")),
            horizontalOverflow: document.documentElement.scrollWidth - window.innerWidth,
            actorImages: Array.from(document.querySelectorAll(".cvn-actor img")).map((image) => ({
                src: image.getAttribute("src"),
                decoded: image.complete && image.naturalWidth > 0,
                width: image.naturalWidth,
                height: image.naturalHeight,
                className: image.className,
            })),
            buttons,
            reducedClass: document.querySelector(".cvn-root")?.classList.contains("is-reduced") ?? false,
            atmosphereCount: document.querySelectorAll(".cvn-atmosphere").length,
            rootClass: document.querySelector(".cvn-root")?.className ?? "",
            background: document.querySelector(".cvn-root")?.style.getPropertyValue("--cvn-background") ?? "",
            dialogueText: document.querySelector(".cvn-dialogue-text")?.textContent?.trim() ?? "",
            sceneLabel: document.querySelector(".cvn-root")?.getAttribute("aria-label"),
            chapterTitle: document.querySelector(".cvn-chapter-mark strong")?.textContent?.trim(),
            announcement: document.querySelector(".cvn-dialogue-shell [aria-live]")?.textContent?.trim(),
            speaker: document.querySelector(".cvn-speaker")?.textContent?.trim(),
            topActionsBox: box(".cvn-top-actions"),
            titleBox: box(".cvn-title-card"),
            dialogueBox: box(".cvn-dialogue-shell"),
            floatingSceneVisible: (() => {
                const element = document.querySelector(".cvn-scene-caption");
                return element ? visible(element) : false;
            })(),
            dialogueSceneVisible: (() => {
                const element = document.querySelector(".cvn-dialogue-scene");
                return element ? visible(element) : false;
            })(),
            actorBoxes: Array.from(document.querySelectorAll(".cvn-actor"))
                .filter(visible)
                .map((actor) => {
                    const rect = actor.getBoundingClientRect();
                    return {
                        className: actor.className,
                        left: rect.left,
                        right: rect.right,
                        top: rect.top,
                        bottom: rect.bottom,
                        width: rect.width,
                        height: rect.height,
                    };
                }),
            playerBox: (() => {
                const actor = document.querySelector(".cvn-actor.is-player");
                if (!actor) return null;
                const rect = actor.getBoundingClientRect();
                return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
            })(),
        };
    });

    assert.ok(metrics.rootClass.includes(`text-${textSize}`), `${name}: saved text size was ignored`);
    assert.equal(metrics.overlay, false, `${name}: framework error overlay`);
    assert.ok(metrics.horizontalOverflow <= 1, `${name}: ${metrics.horizontalOverflow}px horizontal overflow`);
    assert.equal(metrics.actorImages.length, expectedActorCount, `${name}: unexpected actor count`);
    assert.ok(metrics.actorImages.every((image) => image.decoded), `${name}: actor image failed to decode`);
    assert.ok(metrics.buttons.every((button) => button.width >= 44 && button.height >= 44), `${name}: undersized control ${JSON.stringify(metrics.buttons)}`);
    assert.ok(metrics.dialogueBox, `${name}: dialogue panel is missing`);
    assert.ok(metrics.dialogueBox.left >= 0 && metrics.dialogueBox.right <= width, `${name}: dialogue panel leaves the viewport`);
    assert.ok(metrics.dialogueBox.top > 0 && metrics.dialogueBox.bottom <= height, `${name}: dialogue panel is vertically clipped`);
    if (metrics.titleBox) {
        assert.ok(metrics.topActionsBox && metrics.titleBox.top >= metrics.topActionsBox.bottom + 24, `${name}: title card crowds the HUD`);
        assert.ok(metrics.titleBox.bottom <= metrics.dialogueBox.top - 24, `${name}: title card crowds the dialogue panel`);
        if (width >= 801 && metrics.rootClass.includes("focus-right") && metrics.rootClass.includes("has-right-actor")) {
            assert.ok(metrics.titleBox.right <= width * .68, `${name}: title card intrudes into the right actor lane`);
        }
        if (width >= 801 && metrics.rootClass.includes("focus-left") && metrics.rootClass.includes("has-left-actor")) {
            assert.ok(metrics.titleBox.left >= width * .32, `${name}: title card intrudes into the left actor lane`);
        }
    }
    if (width >= 801 && height >= 700) {
        for (const actor of metrics.actorBoxes) {
            assert.ok(actor.bottom >= metrics.dialogueBox.top - 30, `${name}: actor floats above the dialogue plane`);
            assert.ok(actor.bottom <= metrics.dialogueBox.top + 72, `${name}: actor is buried too deeply behind dialogue`);
        }
        const speakingActor = metrics.actorBoxes.find((actor) => actor.className.includes("is-speaking"));
        if (speakingActor && metrics.topActionsBox && speakingActor.right > metrics.topActionsBox.left) {
            assert.ok(speakingActor.top >= metrics.topActionsBox.bottom + 14, `${name}: speaking actor crowds the HUD controls`);
        }
    }
    const backdrop = expectedBackground ?? expectedBackdrop[village][state];
    assert.match(metrics.background, new RegExp(backdrop.replace(".", "\\.")), `${name}: expected backdrop was not routed`);
    assert.match(metrics.dialogueText, new RegExp(expectedDialogueText ?? expectedDialogue[state]), `${name}: dialogue line was not rendered`);
    if (width <= 800 && height > width) {
        assert.equal(metrics.floatingSceneVisible, false, `${name}: floating scene caption still covers mobile artwork`);
        assert.equal(metrics.dialogueSceneVisible, false, `${name}: setting caption displaced mobile dialogue`);
        assert.ok(metrics.chapterTitle && metrics.sceneLabel?.includes(metrics.chapterTitle), `${name}: scene title missing from dialog label`);
        assert.ok(metrics.speaker && metrics.announcement?.includes(metrics.speaker) && metrics.announcement.includes(metrics.dialogueText),
            `${name}: speaker or dialogue missing from the live announcement`);
        assert.ok(metrics.dialogueBox, `${name}: mobile dialogue card is missing`);
        assert.ok((metrics.dialogueBox?.left ?? -1) >= 0 && (metrics.dialogueBox?.right ?? width + 1) <= width, `${name}: dialogue card leaves the viewport`);
        assert.ok((metrics.dialogueBox?.bottom ?? height + 1) <= height, `${name}: dialogue card falls below the viewport`);
        assert.ok(
            metrics.actorBoxes.every((actor) => actor.bottom <= (metrics.dialogueBox?.top ?? height) + 2),
            `${name}: mobile actor overlaps the dialogue card ${JSON.stringify({ actors: metrics.actorBoxes, dialogue: metrics.dialogueBox })}`,
        );
    }
    if (expectedActor) {
        assert.ok(
            metrics.actorImages.some((image) => image.src?.includes(expectedActor)),
            `${name}: authored actor ${expectedActor} was not rendered`,
        );
    }
    for (const image of metrics.actorImages.filter((candidate) => candidate.src?.startsWith("/portraits/cinematic/"))) {
        assert.equal(new URL(image.src, baseUrl).searchParams.get("v"), CINEMATIC_ACTOR_ASSET_REVISION, `${name}: cinematic actor URL is not release-versioned`);
    }
    if (playerAvatar) {
        assert.ok(metrics.playerBox, `${name}: player upload was not put on stage`);
        assert.ok(
            metrics.actorImages.some((image) => image.className.includes(`cvn-avatar-${playerAvatar}`)),
            `${name}: ${playerAvatar} upload did not receive aspect-aware framing`,
        );
        assert.ok(metrics.playerBox.left >= 0 && metrics.playerBox.right <= width, `${name}: player framing left the viewport`);
        assert.ok(metrics.playerBox.bottom <= metrics.dialogueBox.top, `${name}: player nameplate hidden by dialogue`);
        if (width >= 801 && metrics.titleBox) {
            assert.ok(metrics.playerBox.right <= metrics.titleBox.left || metrics.titleBox.right <= metrics.playerBox.left ||
                metrics.playerBox.top >= metrics.titleBox.bottom, `${name}: title overlaps the player portrait`);
        }
        assert.ok(metrics.playerBox.width <= (width >= 801 ? 320 : 220), `${name}: player dossier dominates the stage`);
    }
    assert.deepEqual(consoleErrors, [], `${name}: console errors`);
    if (reducedMotion) {
        assert.equal(metrics.reducedClass, true, `${name}: reduced-motion class missing`);
        assert.equal(metrics.atmosphereCount, 0, `${name}: atmosphere should be absent in reduced motion`);
    }

    await page.screenshot({ path: path.join(outputDir, `${name}.png`) });
    reports.push({ name, width, height, village, state, ...metrics });
    return page;
}

try {
    const mobile = await openPreview({
        name: "moonshadow-crisis-390x844",
        width: 390,
        height: 844,
        village: "moonshadow",
        state: "crisis",
    });
    const settings = mobile.getByRole("button", { name: "Visual novel settings" });
    assert.equal(await settings.isVisible(), true, "mobile: settings button missing");
    assert.equal(await mobile.getByRole("button", { name: "Classic" }).isVisible().catch(() => false), false, "mobile: desktop Classic control should be hidden");
    // Master audio and reader mode are saved in Settings. The first gesture
    // lets an autoplay-restricted browser start its audio deck.
    await mobile.keyboard.press("Tab");
    await mobile.waitForFunction(() => window.__vnQaAudio?.some((audio) => audio.src.includes("/music/vn/moonshadow-name-under-glass.ogg")));
    const scoreBeforeAdvance = await mobile.evaluate(() => {
        const audio = window.__vnQaAudio.find((candidate) => candidate.src.includes("/music/vn/moonshadow-name-under-glass.ogg"));
        return audio ? { src: audio.src, currentTime: audio.currentTime, loop: audio.loop, volume: audio.volume, muted: audio.muted } : null;
    });
    assert.equal(scoreBeforeAdvance?.muted, false, "mobile: saved sound preference was ignored");
    assert.ok(scoreBeforeAdvance?.loop, "mobile: VN score did not use a looping audio deck");
    assert.ok((scoreBeforeAdvance?.volume ?? 1) <= 0.18, "mobile: VN score exceeded its dialogue-safe base volume");
    await mobile.locator(".cvn-root").focus();
    await mobile.keyboard.press("Shift+Tab");
    assert.equal(await mobile.evaluate(() => Boolean(document.querySelector(".cvn-root")?.contains(document.activeElement))), true, "mobile: reverse tab escaped the immersive dialog");
    await mobile.keyboard.press("Tab");
    assert.equal(await mobile.evaluate(() => Boolean(document.querySelector(".cvn-root")?.contains(document.activeElement))), true, "mobile: forward tab escaped the immersive dialog");
    await settings.click();
    const menu = mobile.locator(".cvn-settings-menu");
    await menu.waitFor({ state: "visible" });
    assert.match(await menu.innerText(), /Text: Instant/);
    assert.match(await menu.innerText(), /Text size: Default/);
    assert.match(await menu.innerText(), /Contrast: Standard/);
    assert.match(await menu.innerText(), /Auto-read: Off/);
    assert.match(await menu.innerText(), /Page 2\/3.*Line 1\/3/);
    const menuBox = await menu.boundingBox();
    assert.ok(menuBox && menuBox.x >= 0 && menuBox.x + menuBox.width <= 390, "mobile: settings menu leaves viewport");
    await mobile.screenshot({ path: path.join(outputDir, "moonshadow-settings-390x844.png") });
    await menu.getByRole("button", { name: "Text size: Default" }).click();
    assert.equal(await mobile.locator(".cvn-root").evaluate((root) => root.classList.contains("text-large")), true, "mobile: large-text setting was not applied");
    await menu.getByRole("button", { name: "Contrast: Standard" }).click();
    assert.equal(await mobile.locator(".cvn-root").evaluate((root) => root.classList.contains("contrast-high")), true, "mobile: high-contrast setting was not applied");
    await menu.getByRole("button", { name: "Auto-read: Off" }).click();
    assert.equal(await mobile.locator(".cvn-auto-status").isVisible(), true, "mobile: auto-read status/off control missing");
    await mobile.locator(".cvn-auto-status").click();
    assert.equal(await mobile.locator(".cvn-auto-status").count(), 0, "mobile: auto-read could not be disabled from the stage");
    assert.match(await mobile.locator(".cvn-dialogue-text").innerText(), /Alarm bells answer a blackout/);
    await settings.click();
    await menu.waitFor({ state: "visible" });
    await mobile.evaluate(() => localStorage.setItem("vnReaderMode.v1", "classic"));
    await mobile.reload({ waitUntil: "domcontentloaded" });
    await mobile.locator(".visual-novel.admin-vn-play").waitFor({ state: "visible" });
    assert.equal(await mobile.locator(".cvn-root").count(), 0, "mobile: cinematic stage remained mounted in Classic mode");
    await mobile.screenshot({ path: path.join(outputDir, "moonshadow-classic-390x844.png") });
    await mobile.evaluate(() => {
        localStorage.setItem("vnReaderMode.v1", "cinematic");
        localStorage.setItem("audioMuted", "1");
    });
    await mobile.reload({ waitUntil: "domcontentloaded" });
    await mobile.locator(".cvn-root").waitFor({ state: "visible" });
    await mobile.keyboard.press("Tab");
    assert.equal(await mobile.locator(".cvn-root").evaluate(root => root.classList.contains("text-large")), true, "mobile: saved text size did not survive a reader change");
    assert.ok(await mobile.evaluate(() => window.__vnQaAudio.every(audio => audio.muted || audio.paused)),
        "mobile: a muted story started playing after a reader change");
    await mobile.close();

    const scenarios = [
        { name: "ashen-large-1280x720", width: 1280, height: 720, village: "ashen", state: "crisis", textSize: "large" },
        { name: "moonshadow-xlarge-1366x768", width: 1366, height: 768, village: "moonshadow", state: "standard", textSize: "xlarge", playerAvatar: "square" },
        { name: "moonshadow-crisis-320x568", width: 320, height: 568, village: "moonshadow", state: "crisis" },
        { name: "stormveil-standard-430x932", width: 430, height: 932, village: "stormveil", state: "standard" },
        { name: "stormveil-player-square-430x932", width: 430, height: 932, village: "stormveil", state: "standard", playerAvatar: "square" },
        { name: "frostfang-aftermath-768x1024", width: 768, height: 1024, village: "frostfang", state: "aftermath" },
        { name: "ashen-crisis-1366x768", width: 1366, height: 768, village: "ashen", state: "crisis" },
        {
            name: "frostfang-pale-pack-one-bell-1366x768",
            width: 1366,
            height: 768,
            village: "frostfang",
            state: "standard",
            chapter: "pale-pack",
            playerAvatar: "square",
            expectedActor: "pale-pack-runner.webp",
            expectedBackground: "frostfang-pale-pack-cavern-mouth.webp",
            expectedDialogueText: "They've done this before",
        },
        {
            name: "frostfang-elder-sova-both-or-neither-1366x768",
            width: 1366,
            height: 768,
            village: "frostfang",
            state: "standard",
            chapter: "elder-sova",
            playerAvatar: "square",
            expectedActor: "elder-sova-canon.webp",
            expectedBackground: "frostfang-civic.webp",
            expectedDialogueText: "Read before you sign",
        },
        {
            name: "road-border-smoke-1366x768",
            width: 1366,
            height: 768,
            village: "stormveil",
            state: "standard",
            chapter: "road",
            playerAvatar: "square",
            expectedActor: "pell-marrow.webp",
            expectedBackground: "story-road-border-smoke.webp",
            expectedDialogueText: "Pell Marrow, courier",
        },
        {
            name: "rift-legacy-echo-1366x768",
            width: 1366,
            height: 768,
            village: "moonshadow",
            state: "standard",
            chapter: "rift",
            playerAvatar: "square",
            expectedActor: "senna-graveward.webp",
            expectedBackground: "rift-giver-legacy-echo.webp",
            expectedDialogueText: "Hold this brush",
        },
        {
            name: "chronicle-scribe-1366x768",
            width: 1366,
            height: 768,
            village: "stormveil",
            state: "standard",
            chapter: "scribe",
            playerAvatar: "square",
            expectedActor: "scribe-ihara.webp",
            expectedBackground: "chronicle-scribe.webp",
            expectedDialogueText: "I have your name on the academy list",
        },
        {
            name: "hidden-dungeon-1366x768",
            width: 1366,
            height: 768,
            village: "moonshadow",
            state: "standard",
            chapter: "dungeon",
            playerAvatar: "square",
            expectedActor: "dungeon-warden.webp",
            expectedBackground: "builtin-hidden-dungeon.webp",
            expectedDialogueText: "You must be level 50 or higher",
        },
        {
            name: "pet-encounter-1366x768",
            width: 1366,
            height: 768,
            village: "stormveil",
            state: "standard",
            chapter: "pet",
            expectedActorCount: 1,
            expectedActor: "generic-ai-pet-guardhound-idle.webp",
            expectedBackground: "sys-pet-encounter.webp",
            expectedDialogueText: "A branch snaps",
            completionAction: "Meet Companion",
        },
        {
            name: "ancient-chest-1366x768",
            width: 1366,
            height: 768,
            village: "ashen",
            state: "standard",
            chapter: "chest",
            expectedActorCount: 0,
            expectedBackground: "sys-ancient-chest.webp",
            expectedDialogueText: "You clear two loose stones",
            completionAction: "Open Chest",
        },
        {
            name: "stormveil-hollow-finale-1366x768",
            width: 1366,
            height: 768,
            village: "stormveil",
            state: "crisis",
            hollow: true,
            expectedActor: "kage-raiko-veyr-hollow.webp",
        },
        { name: "moonshadow-aftermath-1920x1080", width: 1920, height: 1080, village: "moonshadow", state: "aftermath" },
        { name: "moonshadow-player-wide-1920x1080", width: 1920, height: 1080, village: "moonshadow", state: "standard", playerAvatar: "wide" },
    ];
    for (const scenario of scenarios) {
        const page = await openPreview(scenario);
        if (scenario.hollow) {
            await page.keyboard.press("Tab");
            await page.waitForFunction(() => window.__vnQaAudio?.some((audio) => audio.src.includes("/music/vn/hollow-gate-four-debts.ogg")));
            const scoreBefore = await page.evaluate(() => {
                const audio = window.__vnQaAudio.find((candidate) => candidate.src.includes("/music/vn/hollow-gate-four-debts.ogg"));
                return audio ? { src: audio.src, currentTime: audio.currentTime } : null;
            });
            await page.getByRole("button", { name: "Next" }).click();
            await page.waitForFunction(() => document.querySelector(".cvn-actor.is-right")?.classList.contains("is-speaking"));
            assert.match(await page.locator(".cvn-dialogue-text").innerText(), /No one calls this victory/);
            await page.waitForTimeout(250);
            const scoreAfter = await page.evaluate(() => {
                const audio = window.__vnQaAudio.find((candidate) => candidate.src.includes("/music/vn/hollow-gate-four-debts.ogg"));
                return audio ? { src: audio.src, currentTime: audio.currentTime } : null;
            });
            assert.equal(scoreAfter?.src, scoreBefore?.src, `${scenario.name}: score route changed between lines`);
            assert.ok(
                (scoreAfter?.currentTime ?? 0) + 0.05 >= (scoreBefore?.currentTime ?? 0),
                `${scenario.name}: score restarted between lines`,
            );
            await page.screenshot({ path: path.join(outputDir, `${scenario.name}-speaking.png`) });
        }
        if (scenario.completionAction) {
            for (let step = 0; step < 20; step += 1) {
                const completion = page.getByRole("button", { name: scenario.completionAction });
                if (await completion.isVisible().catch(() => false)) break;
                const advance = page.getByRole("button", { name: /^(Next|Continue)$/ }).last();
                assert.equal(await advance.isVisible().catch(() => false), true, `${scenario.name}: story could not reach its completion handoff`);
                await advance.click();
                await page.waitForTimeout(50);
            }
            assert.equal(
                await page.getByRole("button", { name: scenario.completionAction }).isVisible().catch(() => false),
                true,
                `${scenario.name}: ${scenario.completionAction} handoff missing`,
            );
            // Let the finale's entrance transform settle before preserving the
            // visual artifact; an in-flight scale/slide is intentionally clipped
            // by the immersive viewport and is not the resting layout.
            await page.waitForTimeout(900);
            // Playwright scrolls the active control into view before clicking;
            // reset that test-only document scroll so fixed immersive framing is
            // captured from the same origin as a normal pointer interaction.
            await page.evaluate(() => window.scrollTo(0, 0));
            await page.waitForTimeout(100);
            await page.screenshot({ path: path.join(outputDir, `${scenario.name}-finale.png`) });
        }
        if (scenario.width >= 801) {
            assert.equal(await page.getByRole("button", { name: "Visual novel settings" }).isVisible().catch(() => false), false, `${scenario.name}: mobile settings should be hidden`);
            assert.equal(await page.getByRole("button", { name: "Classic" }).count(), 0, `${scenario.name}: reader selection belongs in Settings`);
            assert.equal(await page.getByRole("button", { name: "Text: Instant" }).isVisible(), true, `${scenario.name}: desktop text-speed control missing`);
        }
        await page.close();
    }

    const reduced = await openPreview({
        name: "moonshadow-reduced-430x932",
        width: 430,
        height: 932,
        village: "moonshadow",
        state: "aftermath",
        reducedMotion: true,
    });
    await reduced.close();
} finally {
    await browser.close();
}

console.log(JSON.stringify(reports, null, 2));
