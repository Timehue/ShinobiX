import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { IMAGE_GUARD_ATTRIBUTE } from "../src/lib/imageErrorGuard";
import { sectorFloorImage, sectorFloorThumb } from "../src/lib/sector-floor-layout";
import { writeFile } from "node:fs/promises";
import { expectNoLargeOverlap, expectViewportSafe } from "./helpers/adaptive-assertions";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

const NON_COMBAT_SCREENS = [
    "centralHub",
    "village",
    "profile",
    "inventory",
    "logbook",
    "training",
    "jutsuTraining",
    "missions",
    "bloodlineMaker",
    "clan",
    "worldMap",
    "townHall",
    "bank",
    "shop",
    "grandMarketplace",
    "hospital",
    "cafeteria",
    "storyHall",
    "sunscarFestival",
    "home",
    "pets",
    "petLadder",
    "hunting",
    "tavern",
    "hallOfLegends",
    "shinobiCouncil",
    "messages",
    "professions",
    "guides",
    "shinobiTiles",
    "echoesOfWar",
] as const;

type AuditMetrics = {
    brokenBackgrounds: string[];
    brokenImages: string[];
    clippedControls: string[];
    undersizedControls: string[];
    emptyMain: boolean;
    touchTargetDiagnostics: unknown;
};

async function auditVisibleScreen(page: Page, rootSelector = ".center-game"): Promise<AuditMetrics> {
    const metrics = await page.locator(rootSelector).evaluate(async (main, guardAttribute) => {
        const viewportWidth = window.innerWidth;
        const minimumTouchTarget = navigator.maxTouchPoints > 0
            || window.matchMedia("(pointer: coarse)").matches
            ? 48
            : 24;
        const visible = (element: Element) => {
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            return style.display !== "none"
                && style.visibility !== "hidden"
                && Number(style.opacity || 1) > 0
                && rect.width > 0
                && rect.height > 0;
        };
        const label = (element: Element) => {
            const text = (element.getAttribute("aria-label") || element.textContent || element.tagName).trim();
            return text.replace(/\s+/g, " ").slice(0, 80);
        };
        const controls = Array.from(main.querySelectorAll("button, a[href], input, select, textarea")).filter(visible);
        const touchControls = Array.from(main.querySelectorAll("button, [role='button'], input:not([type='hidden']), select, textarea")).filter(visible);
        // Native checkbox/radio labels activate their associated input. Measure
        // that real pointer target while retaining compact painted controls.
        // An absent, hidden, pointer-disabled or undersized label cannot exempt
        // an undersized input from the same viewport minimum.
        const touchTarget = (control: Element): Element => {
            if (!(control instanceof HTMLInputElement) || !["checkbox", "radio"].includes(control.type)) return control;
            return [control, ...Array.from(control.labels ?? [])
                .filter((candidate) => visible(candidate) && getComputedStyle(candidate).pointerEvents !== "none")]
                .reduce((largest, candidate) => {
                    const a = largest.getBoundingClientRect();
                    const b = candidate.getBoundingClientRect();
                    return Math.min(b.width, b.height) > Math.min(a.width, a.height) ? candidate : largest;
                });
        };
        const backgroundElements = [document.querySelector(".app-background"), main, ...Array.from(main.querySelectorAll("*"))]
            .filter((element): element is Element => Boolean(element) && visible(element as Element));
        const backgroundUrls = Array.from(new Set(backgroundElements.flatMap((element) => {
            const values = [
                getComputedStyle(element).backgroundImage,
                getComputedStyle(element, "::before").backgroundImage,
                getComputedStyle(element, "::after").backgroundImage,
            ];
            return values.flatMap((value) => Array.from(value.matchAll(/url\((['"]?)(.*?)\1\)/g), (match) => match[2]));
        })));
        const brokenBackgrounds = (await Promise.all(backgroundUrls.map((url) => new Promise<string | null>((resolve) => {
            const image = new Image();
            const timeout = window.setTimeout(() => resolve(url), 5_000);
            image.onload = () => {
                window.clearTimeout(timeout);
                resolve(null);
            };
            image.onerror = () => {
                window.clearTimeout(timeout);
                resolve(url);
            };
            image.src = new URL(url, document.baseURI).href;
        })))).filter((url): url is string => Boolean(url));

        // The image guard (src/lib/imageErrorGuard.ts) hides a failed <img> and
        // retries it. visible() skips a hidden element, so a permanently broken
        // image used to pass this audit with the artwork missing from the screen.
        // The guard marks what it hid: count a marked image when its container is
        // on screen, and judge it by the mark rather than by its load state.
        const guardMark = (img: HTMLImageElement) => img.getAttribute(guardAttribute);
        const containerShown = (img: HTMLImageElement) => {
            // A display:contents wrapper has no box, so checkVisibility() is
            // always false for it; ask the nearest ancestor that has one.
            let container = img.parentElement;
            while (container && getComputedStyle(container).display === "contents") container = container.parentElement;
            return Boolean(container?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
        };
        const images = (Array.from(main.querySelectorAll("img")) as HTMLImageElement[])
            .filter((img) => (guardMark(img) ? containerShown(img) : visible(img)));
        const verdict = (img: HTMLImageElement): "ok" | "broken" | "pending" => {
            if (guardMark(img) === "failed") return "broken";
            if (guardMark(img) === "retrying") return "pending";
            if (img.complete) return img.naturalWidth === 0 ? "broken" : "ok";
            return img.loading === "lazy" ? "ok" : "pending";
        };
        // An image still downloading, or waiting on a guard retry, is late, not
        // broken. Judging it from a snapshot reported healthy artwork as broken
        // whenever the preview server was slow: the Archives modal requests its
        // bloodline art on open and was audited ~150ms later, before the bytes
        // arrived. Give pending images the same 5s budget as the background probe.
        const deadline = performance.now() + 5_000;
        while (performance.now() < deadline && images.some((img) => img.isConnected && verdict(img) === "pending")) {
            await new Promise((resolve) => window.setTimeout(resolve, 50));
        }
        const brokenImages = images
            // A re-render can detach an element mid-wait; it is no longer on screen.
            .filter((img) => img.isConnected && verdict(img) !== "ok")
            .map((img) => {
                const url = new URL(img.currentSrc || img.src, document.baseURI);
                url.searchParams.delete("__img_retry");
                const guarded = Boolean(guardMark(img));
                const reason = verdict(img) === "pending"
                    ? ` (still ${guarded ? "retrying" : "loading"} after 5s)`
                    : guarded ? " (failed to load; the image guard hid it)" : "";
                return `${url.href}${reason}`;
            });

        const targetSnapshot = touchControls
            .filter((control) => !control.matches(".atlas-sector, .atlas-hollowGate"))
            .map((control) => {
                const target = touchTarget(control);
                const box = target.getBoundingClientRect();
                const minimum = minimumTouchTarget;
                const style = getComputedStyle(target);
                const ancestors = [];
                for (let node: Element | null = control; node; node = node.parentElement) {
                    const computed = getComputedStyle(node);
                    ancestors.push({
                        tag: node.tagName,
                        className: node.getAttribute("class"),
                        transform: computed.transform,
                        scale: computed.scale,
                        zoom: computed.zoom,
                        animationName: computed.animationName,
                        animationDuration: computed.animationDuration,
                        animations: node.getAnimations().map((animation) => ({
                            name: "animationName" in animation ? animation.animationName : "",
                            state: animation.playState,
                            currentTime: animation.currentTime,
                            timing: animation.effect?.getComputedTiming(),
                        })),
                    });
                }
                return {
                    label: label(control),
                    targetTag: target.tagName,
                    rect: { x: box.x, y: box.y, width: box.width, height: box.height },
                    minimum,
                    undersized: Math.min(box.width, box.height) < minimum,
                    minInlineSize: style.minInlineSize,
                    minBlockSize: style.minBlockSize,
                    width: style.width,
                    height: style.height,
                    boxSizing: style.boxSizing,
                    ancestors,
                };
            });
        return {
            brokenBackgrounds,
            brokenImages,
            clippedControls: controls
                .filter((control) => {
                    const rect = touchTarget(control).getBoundingClientRect();
                    const ownsHorizontalScroll = Boolean(control.closest(
                        ".table-scroll, .ui-tabs, .admin-tabs, .profile-mobile-tabs, .chronicle-hand, .world-map-scroll, .hol-tabs, .council-tabs, .town-tabs, .clan-tabs, .user-hub-tabs, .expanded-tabs, .pet-home-tabs, .pet-arena-mode-toggle, .pet-pick-strip, .guides-filters",
                    ));
                    return !ownsHorizontalScroll && (rect.right > viewportWidth + 1 || rect.left < -1);
                })
                .map(label),
            undersizedControls: touchControls
                // Overview pins intentionally keep a compact painted box; their
                // ::after ring owns the real 44px pointer target and is asserted
                // separately in the World Map route check below.
                .filter((control) => !control.matches(".atlas-sector, .atlas-hollowGate"))
                // The sector board is a coordinate surface, not chrome: a figure's
                // size states where it stands and how big it is relative to every
                // other figure (lib/sector-marker draws them all at 0.72 tiles), and
                // its 144 tiles are ~27.8px cells on a phone. Neither can be 44px —
                // 144 of them do not fit in one 352px square, and inflating the
                // clickable figures is exactly what made wanderers paint 2.2x the
                // player on mobile while desktop drew them correctly. Same deal as
                // the pins above: the painted box stays map-sized while a ::after
                // pad owns the 44px pointer target. That pad is asserted in
                // src/styles/mobile-noncombat-aaa.test.ts (node:test, runs on every
                // `npm test`) rather than here, because the audit's worldMap route
                // lands on the atlas overview and does not always have a sector
                // board mounted to measure.
                .filter((control) => !control.matches(".sector-avatar-figure, .scene-tile"))
                .filter((control) => {
                    const rect = touchTarget(control).getBoundingClientRect();
                    const minimum = minimumTouchTarget;
                    return Math.min(rect.width, rect.height) < minimum;
                })
                .map(label),
            emptyMain: !(main.textContent || "").trim() && main.querySelectorAll("img, canvas, video").length === 0,
            touchTargetDiagnostics: {
                capturedAt: new Date().toISOString(),
                viewport: { width: viewportWidth, height: window.innerHeight, devicePixelRatio: window.devicePixelRatio },
                visualViewport: { scale: window.visualViewport?.scale, width: window.visualViewport?.width, height: window.visualViewport?.height },
                observedReducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
                coarsePointer: window.matchMedia("(pointer: coarse)").matches,
                bodyClass: document.body.className,
                htmlClass: document.documentElement.className,
                fontsStatus: document.fonts.status,
                stylesheets: Array.from(document.styleSheets).map((sheet) => sheet.href ? new URL(sheet.href).pathname : "inline"),
                targets: targetSnapshot,
            },
        };
    }, IMAGE_GUARD_ATTRIBUTE);
    if (metrics.undersizedControls.length || process.env.UI_AUDIT_TOUCH_DIAGNOSTICS === "1") {
        const path = test.info().outputPath("touch-target-diagnostics.json");
        await writeFile(path, `${JSON.stringify({
            ...metrics.touchTargetDiagnostics,
            configuredReducedMotion: test.info().project.use.contextOptions?.reducedMotion,
        }, null, 2)}\n`);
        await test.info().attach("touch-target-diagnostics", { path, contentType: "application/json" });
    }
    return metrics;
}

async function capture(page: Page, testInfo: TestInfo, screen: string) {
    if (process.env.UI_AUDIT_CAPTURE !== "1") return;
    await page.screenshot({
        path: testInfo.outputPath(`${String(testInfo.project.use.viewport?.width ?? 0)}-${screen}.png`),
        animations: "disabled",
        fullPage: false,
    });
}

test("touch audit measures active native labels and rejects ineffective label targets", async ({ page }) => {
    for (const type of ["checkbox", "radio"]) {
        // Match the game's standards-mode viewport. Safari auto-zooms a bare
        // fixture and reports a 48px label as 47.999996px, a false audit failure.
        await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main class="center-game">
            <input id="choice" type="${type}" aria-label="Compact choice" style="width:18px;height:18px;margin:0">
            <label for="choice" style="display:inline-flex;width:120px;height:48px;align-items:center">Choose</label>
        </main>`);
        const choice = page.getByRole(type === "checkbox" ? "checkbox" : "radio");
        const target = page.locator('label[for="choice"]');
        expect((await auditVisibleScreen(page)).undersizedControls).toEqual([]);
        await target.click({ position: { x: 100, y: 24 } });
        await expect(choice).toBeChecked();
        for (const style of [
            "display:inline-flex;width:18px;height:18px",
            "display:none;width:120px;height:44px",
            "display:inline-flex;width:120px;height:44px;pointer-events:none",
        ]) {
            await target.evaluate((element, value) => element.setAttribute("style", value), style);
            expect((await auditVisibleScreen(page)).undersizedControls).toEqual(["Compact choice"]);
        }
        await target.evaluate((element) => element.remove());
        expect((await auditVisibleScreen(page)).undersizedControls).toEqual(["Compact choice"]);
    }
});

function collectRuntimeErrors(page: Page): string[] {
    const errors: string[] = [];
    page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("response", (response) => {
        if (response.status() === 404) errors.push(`404 ${response.url()}`);
    });
    return errors;
}

const CENTRAL_MODAL_CARDS = [
    { card: "Ancient Archives", dialog: "Ancient Archives", capture: "central-ancient-archives" },
    { card: "Awakening Stone", dialog: "Awakening Stone", capture: "ca-stone" },
    { card: "Crafter", dialog: "Crafter", capture: "central-crafter" },
    { card: "Relic Dungeons", dialog: "Relic Dungeons", capture: "central-relic-dungeons" },
    { card: "Celestial Tower", dialog: "Celestial Tower", capture: "central-celestial-tower" },
] as const;

const CENTRAL_ROUTE_CARDS = [
    { card: "Arena District", screen: "arenaDistrict", capture: "central-arena-district", ready: '[data-central-district="true"]', readyText: "Arena District" },
    // The Central card is "World Bosses" now; the hub still renders under the weeklyBoss screen id.
    { card: "World Bosses", screen: "weeklyBoss", capture: "central-weekly-boss", ready: ".weekly-boss-screen", readyText: "Weekly Boss" },
] as const;

for (const destination of CENTRAL_MODAL_CARDS) {
    test(`Central ${destination.card} modal is production-sized and artwork-safe`, async ({ page }, testInfo) => {
        const runtimeErrors = collectRuntimeErrors(page);
        const runtime = await installUiAuditRuntime(page);
        await expectUiAuditBoot(page, runtime, "centralHub");
        await page.locator(".central-card").filter({ hasText: destination.card }).click();
        const dialog = page.getByRole("dialog", { name: destination.dialog });
        await expect(dialog).toBeVisible();
        await expectViewportSafe(page);
        // The modal's 160ms entrance scale can still make a 44px control read
        // 43.9998px at 150ms. Measure after the dialog itself finishes entering;
        // decorative subtree animations do not determine its layout readiness.
        await dialog.evaluate(async (element) => {
            await Promise.all(element.getAnimations()
                .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
                .map((animation) => animation.finished.catch(() => undefined)));
        });
        const metrics = await auditVisibleScreen(page, `[role="dialog"][aria-label="${destination.dialog}"]`);
        expect(metrics.emptyMain, `${destination.card} rendered no meaningful content`).toBe(false);
        expect(metrics.brokenBackgrounds, `${destination.card} has broken visible background artwork`).toEqual([]);
        expect(metrics.brokenImages, `${destination.card} has broken visible artwork`).toEqual([]);
        expect(metrics.clippedControls, `${destination.card} has controls clipped by the viewport`).toEqual([]);
        expect(metrics.undersizedControls, `${destination.card} has controls below the viewport touch-target minimum`).toEqual([]);
        expect(runtimeErrors, `${destination.card} emitted runtime errors`).toEqual([]);
        await capture(page, testInfo, destination.capture);
        if (destination.screen === "arenaDistrict" && (page.viewportSize()?.width ?? 0) <= 600) {
            const activityTabs = page.locator('.arena-lobby fieldset[aria-label="Arena activities"]');
            await expect(page.locator(".arena-mode-scroll-hint")).toHaveText("Swipe to explore arena modes →");
            const hasHiddenModes = await activityTabs.evaluate((element) => element.scrollWidth > element.clientWidth);
            expect(hasHiddenModes, "phone layout should scroll its full mode list").toBe(true);
            const lastMode = activityTabs.getByRole("button", { name: "Ranked Pet Battles" });
            await page.mouse.move(400, 326);
            await page.mouse.wheel(0, 320);
            await expect.poll(() => activityTabs.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
            await expect(lastMode).toBeInViewport();
            const fullyReachable = await lastMode.evaluate((element) => {
                const rect = element.getBoundingClientRect();
                const container = element.parentElement!.getBoundingClientRect();
                return rect.left >= container.left && rect.right <= container.right;
            });
            expect(fullyReachable, "last arena mode should be fully visible after a horizontal swipe/scroll").toBe(true);
        }
    });
}

for (const destination of CENTRAL_ROUTE_CARDS) {
    test(`Central ${destination.card} route is production-sized and artwork-safe`, async ({ page }, testInfo) => {
        const runtimeErrors = collectRuntimeErrors(page);
        const runtime = await installUiAuditRuntime(page);
        await expectUiAuditBoot(page, runtime, "centralHub");
        await page.locator(".central-card").filter({ hasText: destination.card }).click();
        await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", destination.screen);
        await expect(page.locator(".center-game")).toBeVisible();
        await expect(page.locator(destination.ready).filter({ hasText: destination.readyText })).toBeVisible();
        await expect(page.locator(".lazy-screen-fallback")).toHaveCount(0);
        await expectViewportSafe(page, {
            horizontalScrollers: [".clan-tabs", ".pet-home-tabs", ".pet-arena-mode-toggle", ".pet-pick-strip"],
        });
        await page.waitForTimeout(150);
        const metrics = await auditVisibleScreen(page);
        expect(metrics.emptyMain, `${destination.card} rendered no meaningful content`).toBe(false);
        expect(metrics.brokenBackgrounds, `${destination.card} has broken visible background artwork`).toEqual([]);
        expect(metrics.brokenImages, `${destination.card} has broken visible artwork`).toEqual([]);
        expect(metrics.clippedControls, `${destination.card} has controls clipped by the viewport`).toEqual([]);
        expect(metrics.undersizedControls, `${destination.card} has controls below the viewport touch-target minimum`).toEqual([]);
        expect(runtimeErrors, `${destination.card} emitted runtime errors`).toEqual([]);
        await capture(page, testInfo, destination.capture);
    });
}

// Leaving a modal by navigating (one handler doing setShowPanel(false) + setScreen())
// unmounts the modal's owner while its portal is still attached. The background-inert
// sync used to see that dying backdrop, re-mark #root inert, and never take it back
// off — leaving the whole app scrollable but click-dead, which reads as a hard freeze.
const CELESTIAL_DESTINATIONS = [
    // The Endless Tower opens from the Battle Towers lobby (owner ruling 2026-12-04).
    { option: "Battle Towers", screen: "battleTowers" },
    { option: "Echoes of War", screen: "echoesOfWar" },
] as const;

for (const destination of CELESTIAL_DESTINATIONS) {
    test(`navigating to ${destination.screen} from the Celestial modal leaves the app interactive`, async ({ page }) => {
        const runtime = await installUiAuditRuntime(page);
        await expectUiAuditBoot(page, runtime, "centralHub");
        await page.locator(".central-card").filter({ hasText: "Celestial Tower" }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await page.getByRole("button", { name: new RegExp(destination.option) }).click();
        await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", destination.screen);

        const blocked = await page.evaluate(() => [...document.body.children]
            .filter(el => (el as HTMLElement).inert === true || el.getAttribute("aria-hidden") === "true")
            .map(el => `${el.tagName.toLowerCase()}#${(el as HTMLElement).id || "?"}`));
        expect(blocked, "the modal left body children inert/aria-hidden after navigating away").toEqual([]);

        // Inert leaves the page scrollable and painted, so the only proof of
        // interactivity is that a control still accepts input. An inert subtree
        // cannot take focus, which is deterministic regardless of scroll position.
        await expect(page.locator(".lazy-screen-fallback")).toHaveCount(0);
        // Must be an ENABLED control: a disabled button refuses focus for its own
        // reasons, which would mask (or fake) the inert failure this guards.
        const button = page.locator(".center-game button:not([disabled])").first();
        await expect(button).toBeVisible();
        const focusable = await button.evaluate((element: HTMLElement) => {
            element.focus();
            return document.activeElement === element
                ? true
                : `focus refused (activeElement=${document.activeElement?.tagName.toLowerCase() ?? "none"})`;
        });
        expect(focusable, "the destination screen's controls did not accept input").toBe(true);
    });
}

test("Central Pet Colosseum card is wired to the combat destination", async ({ page }) => {
    const runtimeErrors = collectRuntimeErrors(page);
    const runtime = await installUiAuditRuntime(page);
    await expectUiAuditBoot(page, runtime, "centralHub");
    await page.locator(".central-card").filter({ hasText: "Pet Colosseum" }).click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "petArena");
    await expect(page.locator(".pet-arena-screen")).toContainText("Pet Colosseum");
    await expect(page.locator(".lazy-screen-fallback")).toHaveCount(0);
    expect(runtimeErrors, "Pet Colosseum navigation emitted runtime errors").toEqual([]);
});

for (const screen of NON_COMBAT_SCREENS) {
    test(`${screen} is production-sized and artwork-safe`, async ({ page }, testInfo) => {
        const runtimeErrors = collectRuntimeErrors(page);
        const runtime = await installUiAuditRuntime(page);
        await expectUiAuditBoot(page, runtime, screen);
        // Pet Home is a lazy screen. The shell can be visible while its route
        // still shows "Loading Screen", which used to yield false-green artwork
        // checks and screenshots of the loader instead of the player's roster.
        if (screen === "pets") {
            await expect(page.getByRole("heading", { name: "Pet Yard", exact: true })).toBeVisible();
        }
        if (screen === "home") {
            await expect(page.locator(".pet-home-screen")).toBeVisible();
            await expect(page.getByRole("heading", { name: "Your Companions", exact: true })).toBeVisible();
            await expectNoLargeOverlap(page.locator(".pet-home-hero-copy"), page.locator(".pet-home-hero-ledger"));
        }
        if (screen === "inventory") {
            await expect(page.locator(".inventory-page")).toBeVisible();
        }
        if (screen === "shop") {
            await expect(page.locator(".shop-screen")).toBeVisible();
        }
        if (screen === "worldMap") {
            // The route is lazy-loaded. A visible app shell and a non-empty
            // Suspense card are not proof that the atlas itself is playable.
            await expect(page.locator(".world-map-scroll")).toBeVisible();
            await expect(page.locator(".atlas-sector").first()).toBeVisible();
        }
        // A mounted shell can still contain the shared lazy-screen loader.
        // Check every route before auditing its artwork and controls so a fast
        // screenshot cannot certify an incomplete screen as production-ready.
        await expect(page.locator(".lazy-screen-fallback")).toHaveCount(0);
        await expect(page.locator(".center-game")).toBeVisible();
        await expect(page.locator(".app-background")).toHaveAttribute("style", /background-image:\s*url\(.+\)/);
        await expectViewportSafe(page, {
            horizontalScrollers: [
                ".table-scroll",
                ".ui-tabs",
                ".admin-tabs",
                ".profile-mobile-tabs",
                ".chronicle-hand",
                ".hol-tabs",
                ".council-tabs",
                ".expanded-tabs",
                ".town-tabs",
                ".clan-tabs",
                ".user-hub-tabs",
                ".pet-home-tabs",
                ".pet-arena-mode-toggle",
                ".guides-filters",
            ],
            logicalStages: [".world-map-scroll"],
        });
        await page.waitForTimeout(150);
        const metrics = await auditVisibleScreen(page);
        expect(metrics.emptyMain, `${screen} rendered no meaningful main content`).toBe(false);
        expect(metrics.brokenBackgrounds, `${screen} has broken visible background artwork`).toEqual([]);
        expect(metrics.brokenImages, `${screen} has broken visible artwork`).toEqual([]);
        expect(metrics.clippedControls, `${screen} has controls clipped by the viewport`).toEqual([]);
        expect(metrics.undersizedControls, `${screen} has controls below the viewport touch-target minimum`).toEqual([]);
        if (screen === "centralHub") {
            const districtLayout = await page.locator(".central-directory").evaluate((directory) => {
                const grid = directory.querySelector<HTMLElement>(".central-grid");
                const firstCardCopy = grid?.querySelector<HTMLElement>(".central-card-content");
                return {
                    width: directory.getBoundingClientRect().width,
                    columns: grid ? getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length : 0,
                    copyWidth: firstCardCopy?.getBoundingClientRect().width ?? 0,
                };
            });
            if (districtLayout.width <= 620) {
                expect(districtLayout.columns, "narrow Central content should stack district cards").toBe(1);
                expect(districtLayout.copyWidth, "stacked Central cards should keep readable copy width").toBeGreaterThanOrEqual(180);
            }
        }
        if (screen === "worldMap" && (page.viewportSize()?.width ?? 0) <= 979) {
            const markerTargets = await page.locator(".atlas-sector, .atlas-hollowGate").evaluateAll((markers) => markers.map((marker) => {
                const rect = marker.getBoundingClientRect();
                const hitRing = getComputedStyle(marker, "::after");
                const left = Number.parseFloat(hitRing.left) || 0;
                const right = Number.parseFloat(hitRing.right) || 0;
                const top = Number.parseFloat(hitRing.top) || 0;
                const bottom = Number.parseFloat(hitRing.bottom) || 0;
                return {
                    label: marker.getAttribute("aria-label") ?? marker.textContent ?? "map marker",
                    width: rect.width - left - right,
                    height: rect.height - top - bottom,
                };
            }));
            expect(
                markerTargets.filter((target) => Math.min(target.width, target.height) < 48),
                "World Map overview markers need a 48px pseudo-element hit ring",
            ).toEqual([]);
        }
        expect(runtimeErrors, `${screen} emitted runtime errors`).toEqual([]);
        await capture(page, testInfo, screen);
    });
}

test("Jutsu Training opens mobile technique details with a training action", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-mobile", "mobile jutsu interaction regression");
    const runtimeErrors = collectRuntimeErrors(page);
    const runtime = await installUiAuditRuntime(page);
    await expectUiAuditBoot(page, runtime, "jutsuTraining");

    const slot = page.locator(".jutsu-library .technique-card-slot").nth(1);
    const technique = slot.locator(".technique-card");
    const techniqueName = (await technique.locator(".technique-name").textContent())?.trim() ?? "";
    const dialog = page.locator(".jutsu-mobile-info-modal");

    // Players found the automatic popup intrusive: a card tap only selects it.
    await technique.click();
    await expect(technique).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#jutsu-plan-title")).toHaveText(techniqueName);
    await page.waitForTimeout(300);
    await expect(dialog).toBeHidden();

    // The small "?" in the card's corner opens the details.
    await slot.getByRole("button", { name: `${techniqueName} info` }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: techniqueName })).toBeVisible();
    await expect(dialog.locator(".jutsu-detail-description")).not.toBeEmpty();
    await expect(dialog.getByRole("button", { name: /unlock|train|battle training|another lesson/i })).toBeVisible();
    // The modal enters with a short scale animation. Audit the settled target
    // boxes so a transient sub-pixel transform cannot turn 44px into 43.99px.
    await page.waitForTimeout(150);
    await expectViewportSafe(page);

    const metrics = await auditVisibleScreen(page, ".jutsu-mobile-info-modal");
    expect(metrics.clippedControls, "the mobile jutsu dialog has controls clipped by the viewport").toEqual([]);
    expect(metrics.undersizedControls, "the mobile jutsu dialog has undersized touch targets").toEqual([]);
    expect(runtimeErrors, "the mobile jutsu dialog emitted runtime errors").toEqual([]);
    await capture(page, testInfo, "jutsu-training-info");
});

const PROFESSION_HUB_VARIANTS = [
    { id: "healer", className: "profession-hub-healer", rank: 5, xp: 3_000, capture: "professions-healer" },
    { id: "vanguard", className: "profession-hub-vanguard", rank: 5, xp: 2_500, capture: "professions-vanguard" },
    { id: "petTamer", className: "profession-hub-pet-tamer", rank: 5, xp: 2_500, capture: "professions-pet-tamer" },
] as const;

for (const profession of PROFESSION_HUB_VARIANTS) {
    test(`${profession.id} profession hub has a mobile command-center hierarchy`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== "chromium-mobile", "profession variants are a focused mobile visual pass");
        const runtimeErrors = collectRuntimeErrors(page);
        const initialSave = uiAuditSave();
        initialSave.character = {
            ...initialSave.character,
            profession: profession.id,
            professionRank: profession.rank,
            professionXp: profession.xp,
            honorSeals: 27,
            dailyHonorSealsEarned: 18,
            professionRespecUsed: false,
        };
        const runtime = await installUiAuditRuntime(page, initialSave);
        await expectUiAuditBoot(page, runtime, "professions");

        const hub = page.locator(`.${profession.className}`);
        await expect(hub).toBeVisible();
        await expect(hub.locator(".profession-hero")).toBeVisible();
        await expect(hub.locator(".profession-rank-card")).toBeVisible();
        await expect(hub.locator(".profession-progress-track").first()).toHaveAttribute("role", "progressbar");
        expect((await hub.locator(".profession-rank-card").innerText())).not.toMatch(/-\d/);
        await expectViewportSafe(page, { horizontalScrollers: [".profession-rank-ladder"] });

        const metrics = await auditVisibleScreen(page);
        expect(metrics.emptyMain, `${profession.id} rendered no meaningful main content`).toBe(false);
        expect(metrics.brokenBackgrounds, `${profession.id} has broken visible background artwork`).toEqual([]);
        expect(metrics.brokenImages, `${profession.id} has broken visible artwork`).toEqual([]);
        expect(metrics.clippedControls, `${profession.id} has controls clipped by the viewport`).toEqual([]);
        expect(metrics.undersizedControls, `${profession.id} has controls below the viewport touch-target minimum`).toEqual([]);
        expect(runtimeErrors, `${profession.id} emitted runtime errors`).toEqual([]);
        await capture(page, testInfo, profession.capture);
    });
}

test("mobile shell uses five anchors and a compact keyboard-safe destination catalog", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-mobile", "the persistent navigation is mobile-only");
    const runtime = await installUiAuditRuntime(page);
    await expectUiAuditBoot(page, runtime, "village");

    const shell = page.locator(".app-shell");
    await expect(shell).toHaveAttribute("data-ui-mode", "noncombat");
    const nav = page.getByRole("navigation", { name: "Primary game navigation" });
    await expect(nav.getByRole("button")).toHaveCount(5);
    await expect(nav.getByRole("button", { name: "Village" })).toHaveAttribute("aria-current", "page");

    const menuTrigger = nav.getByRole("button", { name: /Menu/ });
    await menuTrigger.click();
    const dialog = page.getByRole("dialog", { name: "Shinobi menu" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Close menu" })).toBeFocused();
    await expect(dialog.getByRole("searchbox")).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Training", exact: true })).toHaveCount(1);
    await expect(dialog.getByRole("button", { name: "Travel", exact: true })).toHaveCount(1);
    await expectViewportSafe(page);
    await capture(page, testInfo, "mobile-menu-catalog");

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(menuTrigger).toBeFocused();
});

test("open Fold landing uses compact navigation and keeps both entry actions clear", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "the open-Fold WebView size is checked once");
    await page.setViewportSize({ width: 852, height: 795 });
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const utility = page.locator(".landing-utility");
    const navigation = page.getByRole("navigation", { name: "Primary navigation" });
    const menu = page.getByRole("button", { name: "Open navigation" });
    const notice = page.getByRole("region", { name: "Data storage notice" });
    const enter = page.getByTestId("start-create");
    const explore = page.getByRole("button", { name: /See gameplay/i });
    await expect(utility).toBeHidden();
    await expect(menu).toBeVisible();
    await expect(navigation).toBeHidden();
    await expect(notice).toBeVisible();
    await expect(enter).toBeVisible();
    await expect(explore).toBeVisible();

    const layout = await page.evaluate(() => {
        const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().toJSON();
        return {
            overflow: document.documentElement.scrollWidth > innerWidth + 1,
            enter: rect('[data-testid="start-create"]'),
            explore: rect('.landing-hero-actions .landing-cta--ghost'),
            notice: rect('.storage-notice'),
        };
    });
    expect(layout.overflow).toBe(false);
    expect(layout.enter.bottom).toBeLessThan(layout.notice.top);
    expect(layout.explore.bottom).toBeLessThan(layout.notice.top);
    await testInfo.attach("open-fold-landing-layout", { body: JSON.stringify(layout, null, 2), contentType: "application/json" });
    await page.screenshot({ path: testInfo.outputPath("open-fold-landing.png") });

    await menu.click();
    await expect(navigation).toBeVisible();
    await expect(navigation.getByRole("button", { name: "The world" })).toBeVisible();
    await expect(page.locator(".landing-nav-actions").getByRole("button", { name: "Log in" })).toBeVisible(); // Log in sits beside Play for free in the top bar at every width
});

test("an open game menu stays usable through split-window resize and rotation", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-mobile", "window continuity is exercised once in the touch-enabled project");
    const runtimeErrors = collectRuntimeErrors(page);
    const runtime = await installUiAuditRuntime(page);
    await expectUiAuditBoot(page, runtime, "village");

    const shell = page.locator(".app-shell");
    const dialog = page.getByRole("dialog", { name: "Shinobi menu" });
    await page.getByRole("navigation", { name: "Primary game navigation" })
        .getByRole("button", { name: /Menu/ }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Close menu" })).toBeFocused();

    // Google's large-screen guide asks games to test one-third, one-half, and
    // two-thirds split-window widths. Use a 1920px host display so those widths
    // are exact, alongside narrow panes and a short landscape posture. Resizing
    // the same page preserves route and open menu.
    const windows = [
        { width: 640, height: 1080 },
        { width: 960, height: 1080 },
        { width: 1280, height: 1080 },
        { width: 390, height: 844 },
        { width: 700, height: 900 },
        { width: 844, height: 390 },
        { width: 432, height: 1008 },
    ];
    for (const viewport of windows) {
        await page.setViewportSize(viewport);
        await page.evaluate(() => new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }));
        await expect(shell).toHaveAttribute("data-screen", "village");
        await expectViewportSafe(page);

        if (viewport.width <= 979) {
            // The adaptive shell uses the mobile menu through 979px. Returning
            // from a desktop-width pane remounts mobile navigation closed, so
            // reopen it before checking its touch targets and scroll bounds.
            if (!(await dialog.isVisible())) {
                await page.getByRole("navigation", { name: "Primary game navigation" })
                    .getByRole("button", { name: /Menu/ }).click();
            }
            await expect(dialog).toBeVisible();
            await expect(dialog.getByRole("button", { name: "Close menu" })).toBeFocused();

            const metrics = await auditVisibleScreen(page, '[role="dialog"][aria-label="Shinobi menu"]');
            expect(metrics.clippedControls, `menu controls escaped ${viewport.width}x${viewport.height}`).toEqual([]);
            expect(metrics.undersizedControls, `menu touch targets shrank at ${viewport.width}x${viewport.height}`).toEqual([]);
        } else {
            // At desktop widths the mobile dialog is intentionally replaced by
            // the desktop right rail; keep navigation available after the
            // adaptive breakpoint instead of requiring a mobile-only modal.
            await expect(dialog).toBeHidden();
            await expect(page.locator(".right-menu-panel")).toBeVisible();
            const metrics = await auditVisibleScreen(page, ".right-menu-panel");
            expect(metrics.clippedControls, `desktop navigation escaped ${viewport.width}x${viewport.height}`).toEqual([]);
            expect(metrics.undersizedControls, `desktop navigation targets shrank at ${viewport.width}x${viewport.height}`).toEqual([]);
        }
    }

    expect(runtimeErrors, "resizing the open game menu emitted runtime errors").toEqual([]);
    await capture(page, testInfo, "mobile-menu-resize-continuity");
});

test("the Play app hardware-back stack returns across eligible routes", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-mobile", "mobile history integration is exercised once");
    await page.addInitScript(() => {
        window.sessionStorage.setItem("shinobix:surface.v1", "play-app");
    });
    const runtimeErrors = collectRuntimeErrors(page);
    const runtime = await installUiAuditRuntime(page);
    await expectUiAuditBoot(page, runtime, "village");

    const nav = page.getByRole("navigation", { name: "Primary game navigation" });
    await nav.getByRole("button", { name: /^(?:Travel|World Map)$/ }).click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "worldMap");
    await expect.poll(() => page.evaluate(() => window.location.hash)).toBe("#/worldMap");

    await page.goBack();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "village");
    await expect.poll(() => page.evaluate(() => window.location.hash)).toBe("#/village");

    await page.goForward();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "worldMap");
    await page.getByRole("button", { name: "Go back" }).click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "village");
    await expect.poll(() => page.evaluate(() => window.location.hash)).toBe("#/village");
    expect(runtimeErrors, "eligible Play app history emitted runtime errors").toEqual([]);
});

test("the Android shell's User-Agent token alone keeps the web checkout out of the app", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-mobile", "the shell is Android-only; one project is enough");
    // The Flutter WebView shell (mobile/) sends no android-app:// referrer and
    // has no Digital Goods API. Its User-Agent token is the only thing telling
    // the page it is inside a Play app, where a Tebex checkout breaks Play's
    // payments policy.
    await page.addInitScript(() => {
        const shellUserAgent = `${navigator.userAgent} ShinobiJourneyApp/1`;
        Object.defineProperty(Navigator.prototype, "userAgent", { configurable: true, get: () => shellUserAgent });
    });
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const runtime = await installUiAuditRuntime(page);
    await expectUiAuditBoot(page, runtime, "premiumShop");

    await expect(page.getByText("Fate Shard purchases are not available in this version of the app yet", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: /checkout|buy/i })).toHaveCount(0);
    // The same verdict turns on the Android back-button history.
    expect(await page.evaluate(() => window.sessionStorage.getItem("shinobix:surface.v1"))).toBe("play-app");
    expect(pageErrors, "the shell surface threw").toEqual([]);
});

test("the Premium Shop advertises Make Model only when creation is available", async ({ page }) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    let available = false;
    await page.route("**/api/world/sector-layout", route => route.fulfill({ json: {
        obstaclesEnabled: true, ...(available ? { worldModelCreationAvailable: true } : {}),
    } }));
    const worldModelPerk = page.getByText(/Create one custom world model per UTC month/);
    await expectUiAuditBoot(page, runtime, "premiumShop");
    await expect(page.getByRole("heading", { name: "Shinobi Supporter" })).toBeVisible();
    await expect(worldModelPerk).toHaveCount(0);
    available = true;
    await page.reload();
    await expect(worldModelPerk).toBeVisible();
    available = false;
    await page.reload();
    await expect(page.getByRole("heading", { name: "Shinobi Supporter" })).toBeVisible();
    await expect(worldModelPerk).toHaveCount(0);
});

test("Inventory and Jutsu tabs keep selection, focus, and panels in sync", async ({ page }) => {
    const initialSave = uiAuditSave();
    initialSave.character = {
        ...initialSave.character,
        equippedJutsuIds: ["ashen-eyes-blood-gaze"],
        jutsuMastery: [{ jutsuId: "ashen-eyes-blood-gaze", level: 10, xp: 0 }],
    };
    const runtime = await installUiAuditRuntime(page, initialSave);
    await expectUiAuditBoot(page, runtime, "inventory");

    const firstBackpackItem = page.locator(".backpack-item").first();
    await expect(firstBackpackItem).toBeVisible();
    const backpackLayout = await firstBackpackItem.evaluate((card) => {
        const art = card.querySelector(".backpack-item-art")?.getBoundingClientRect();
        const copy = card.querySelector(".backpack-item-copy")?.getBoundingClientRect();
        const action = card.querySelector(".backpack-item-action")?.getBoundingClientRect();
        return {
            viewportWidth: window.innerWidth,
            artHeight: art?.height ?? 0,
            artBottom: art?.bottom ?? 0,
            copyTop: copy?.top ?? 0,
            copyBottom: copy?.bottom ?? 0,
            actionTop: action?.top ?? 0,
        };
    });
    expect(backpackLayout.artBottom, "item artwork must end before its text begins").toBeLessThanOrEqual(backpackLayout.copyTop + 0.5);
    expect(backpackLayout.copyBottom, "item text must end before the action row begins").toBeLessThanOrEqual(backpackLayout.actionTop + 0.5);
    if (backpackLayout.viewportWidth <= 720) {
        expect(backpackLayout.artHeight, "phone artwork should use the compact 96px stage").toBeLessThanOrEqual(96.5);
    }

    const inventoryTabs = page.getByRole("tablist", { name: "Inventory sections" });
    const itemsTab = inventoryTabs.getByRole("tab", { name: "Items" });
    const cardsTab = inventoryTabs.getByRole("tab", { name: "Chronicle Showdown" });
    await expect(itemsTab).toHaveAttribute("aria-selected", "true");
    await expect(itemsTab).toHaveAttribute("tabindex", "0");
    await expect(cardsTab).toHaveAttribute("tabindex", "-1");
    await expect(itemsTab).toHaveAttribute("aria-controls", "inventory-panel-items");
    await expect(page.locator("#inventory-panel-items")).toHaveAttribute("aria-labelledby", "inventory-tab-items");
    await itemsTab.focus();
    await itemsTab.press("ArrowRight");
    await expect(cardsTab).toBeFocused();
    await expect(cardsTab).toHaveAttribute("aria-selected", "true");
    await expect(cardsTab).toHaveAttribute("aria-controls", "inventory-panel-tile-cards");
    await expect(page.locator("#inventory-panel-tile-cards"))
        .toHaveAttribute("aria-labelledby", "inventory-tab-tile-cards");
    await expect(page.locator("#inventory-panel-tile-cards")).toBeVisible();
    await cardsTab.press("ArrowLeft");
    await expect(itemsTab).toHaveAttribute("aria-selected", "true");

    const categoryTabs = page.getByRole("tablist", { name: "Backpack categories" });
    const allTab = categoryTabs.getByRole("tab", { name: /^All/ });
    const gearTab = categoryTabs.getByRole("tab", { name: /^Gear/ });
    await allTab.focus();
    await allTab.press("ArrowRight");
    await expect(gearTab).toBeFocused();
    await expect(gearTab).toHaveAttribute("aria-selected", "true");
    await expect(gearTab).toHaveAttribute("aria-controls", "inventory-backpack-panel");
    await expect(page.locator("#inventory-backpack-panel")).toHaveAttribute("aria-labelledby", "inventory-category-gear");

    await page.goto("/#/profile");
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "profile");
    if ((await page.viewportSize())!.width <= 979) {
        const dossierGrid = page.locator(".profile-dossier-grid");
        const buildSection = dossierGrid.locator(".profile-dossier-section").filter({ hasText: "Build" });
        await expect(buildSection).toBeVisible();
        const closedWidths = await dossierGrid.evaluate((grid) => ({
            grid: grid.getBoundingClientRect().width,
            sections: Array.from(grid.querySelectorAll(".profile-dossier-section"), (section) => section.getBoundingClientRect().width),
        }));
        expect(Math.min(...closedWidths.sections), "every mobile dossier accordion should fill its grid").toBeGreaterThanOrEqual(closedWidths.grid - 1);
        await buildSection.evaluate((section) => { (section as HTMLDetailsElement).open = false; });
        await buildSection.locator("summary").click();
        await expect(buildSection).toHaveAttribute("open", "");
        await expect(buildSection.locator(".profile-dossier-rows")).toBeVisible();
        const openWidths = await buildSection.evaluate((section) => ({
            content: section.clientWidth
                - Number.parseFloat(getComputedStyle(section).paddingLeft)
                - Number.parseFloat(getComputedStyle(section).paddingRight),
            rows: section.querySelector(".profile-dossier-rows")?.getBoundingClientRect().width ?? 0,
        }));
        expect(openWidths.rows, "opened Build content should fill its accordion content box").toBeGreaterThanOrEqual(openWidths.content - 0.5);
    }
    await page.locator(".profile-mobile-tabs").getByRole("button", { name: "Jutsu" }).click();
    const jutsuTabs = page.getByRole("tablist", { name: "Jutsu workspace" });
    const loadoutTab = jutsuTabs.getByRole("tab", { name: /^Loadout/ });
    const collectionTab = jutsuTabs.getByRole("tab", { name: /^Learned jutsu/ });
    await loadoutTab.focus();
    await loadoutTab.press("End");
    await expect(collectionTab).toBeFocused();
    await expect(collectionTab).toHaveAttribute("aria-selected", "true");
    await expect(collectionTab).toHaveAttribute("aria-controls", "jutsu-workspace-collection");
    await expect(page.locator("#jutsu-workspace-collection"))
        .toHaveAttribute("aria-labelledby", "jutsu-workspace-tab-collection");
    await expect(page.locator("#jutsu-workspace-collection")).toBeVisible();
    await collectionTab.press("Home");
    await expect(loadoutTab).toHaveAttribute("aria-selected", "true");
    await expect(loadoutTab).toHaveAttribute("aria-controls", "jutsu-workspace-loadout");
    await expect(page.locator("#jutsu-workspace-loadout"))
        .toHaveAttribute("aria-labelledby", "jutsu-workspace-tab-loadout");
    await expect(page.locator("#jutsu-workspace-loadout")).toBeVisible();
});

test("Mission Hall Field board follows D-to-S progression and is alphabetized within rank", async ({ page }, testInfo) => {
    const runtimeErrors = collectRuntimeErrors(page);
    const runtime = await installUiAuditRuntime(page);
    await expectUiAuditBoot(page, runtime, "missions");
    const missionTabs = page.locator(".mission-hall .expanded-tabs");
    await expect(missionTabs).toBeVisible();
    expect(await missionTabs.evaluate((tabs) => tabs.scrollWidth <= tabs.clientWidth + 1), "mobile mission tabs should fit without horizontal scrolling").toBe(true);
    const missionTabButtons = missionTabs.getByRole("tab");
    await expect(missionTabButtons).toHaveCount(5);
    const combatTab = page.locator('button[data-tab="combat"]');
    const fieldTab = page.locator('button[data-tab="field"]');
    await combatTab.click();
    await expect(combatTab).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#mission-tab-panel")).toHaveAttribute("aria-labelledby", "mission-tab-combat");

    if ((page.viewportSize()?.width ?? 0) <= 700) {
        const tabRects = await missionTabButtons.evaluateAll((tabs) => tabs.map((tab) => {
            const rect = tab.getBoundingClientRect();
            return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
        }));
        expect(Math.max(...tabRects.map((rect) => rect.top)) - Math.min(...tabRects.map((rect) => rect.top)), "mobile mission tabs should stay in one row").toBeLessThanOrEqual(1);
        expect(Math.max(...tabRects.map((rect) => rect.width)) - Math.min(...tabRects.map((rect) => rect.width)), "mobile mission tabs should have equal widths").toBeLessThanOrEqual(1);
        expect(tabRects.every((rect, index) => index === 0 || rect.left > tabRects[index - 1].left), "mobile mission tabs should preserve source order").toBe(true);
        expect(tabRects.every((rect) => rect.height >= 44), "mobile mission tabs should retain touch-safe heights").toBe(true);

        const firstCombatCard = page.locator(".mh-combat-card").first();
        await expect(firstCombatCard).toBeVisible();
        const compactMetrics = await firstCombatCard.evaluate((card) => {
            const cardRect = card.getBoundingClientRect();
            const actionRect = card.querySelector(".mh-combat-btn")?.getBoundingClientRect();
            return { cardHeight: cardRect.height, actionWidth: actionRect?.width ?? 0, actionHeight: actionRect?.height ?? 0 };
        });
        expect(compactMetrics.cardHeight, "mobile combat cards should remain compact").toBeLessThanOrEqual(110);
        expect(Math.min(compactMetrics.actionWidth, compactMetrics.actionHeight), "mobile combat actions should meet the 44px touch target").toBeGreaterThanOrEqual(44);
    }

    await combatTab.focus();
    await combatTab.press("ArrowRight");
    await expect(fieldTab).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#mission-tab-panel")).toHaveAttribute("aria-labelledby", "mission-tab-field");

    const fieldCards = page.locator(".mh-field-card");
    await expect(fieldCards.first()).toBeVisible();
    expect(await fieldCards.count()).toBeGreaterThan(0);

    if ((page.viewportSize()?.width ?? 0) <= 700) {
        const compactFieldMetrics = await fieldCards.first().evaluate((card) => {
            const cardRect = card.getBoundingClientRect();
            const rankRect = card.querySelector(".mh-field-rank")?.getBoundingClientRect();
            const artRect = card.querySelector(".mh-field-art img")?.getBoundingClientRect();
            const actionRect = card.querySelector(".mh-field-primary-action")?.getBoundingClientRect();
            return {
                cardHeight: cardRect.height,
                alignedTop: Math.max(rankRect?.top ?? 0, artRect?.top ?? 0, actionRect?.top ?? 0)
                    - Math.min(rankRect?.top ?? 0, artRect?.top ?? 0, actionRect?.top ?? 0),
                rankWidth: rankRect?.width ?? 0,
                artWidth: artRect?.width ?? 0,
                actionWidth: actionRect?.width ?? 0,
                actionHeight: actionRect?.height ?? 0,
            };
        });
        expect(
            compactFieldMetrics.cardHeight,
            "mobile field cards should match the compact combat-card rhythm",
        ).toBeLessThanOrEqual(110);
        expect(
            compactFieldMetrics.alignedTop,
            "mobile field card columns should share one row",
        ).toBeLessThanOrEqual(1);
        expect(
            compactFieldMetrics.rankWidth,
            "mobile field rank rail should match combat cards",
        ).toBeGreaterThanOrEqual(48);
        expect(
            compactFieldMetrics.artWidth,
            "mobile field art should match combat avatars",
        ).toBeGreaterThanOrEqual(68);
        expect(
            Math.min(compactFieldMetrics.actionWidth, compactFieldMetrics.actionHeight),
            "mobile field actions should meet the 44px touch target",
        ).toBeGreaterThanOrEqual(44);
    }

    const renderedOrder = await fieldCards.evaluateAll((cards) => cards.map((card) => ({
        rank: card.querySelector(".mh-field-rank")?.textContent?.trim() ?? "",
        name: card.querySelector(".mh-field-title-row h4")?.textContent?.trim() ?? "",
    })));
    const rankOrder = new Map([
        ["D Rank", 0],
        ["C Rank", 1],
        ["B Rank", 2],
        ["A Rank", 3],
        ["S Rank", 4],
    ]);
    const expectedOrder = [...renderedOrder].sort((left, right) =>
        (rankOrder.get(left.rank) ?? Number.MAX_SAFE_INTEGER) - (rankOrder.get(right.rank) ?? Number.MAX_SAFE_INTEGER)
        || left.name.localeCompare(right.name));
    expect(renderedOrder, "field missions are not ordered D, C, B, A, S and then alphabetically by name").toEqual(expectedOrder);

    await fieldCards.last().scrollIntoViewIfNeeded();
    const artwork = fieldCards.locator(".mh-field-art img");
    const territories = await fieldCards.locator(".mh-field-sector small").allTextContents();
    const expectedBoards = territories.map(text => {
        const sector = Number(/^Sector (\d+)/.exec(text)?.[1]);
        return [sectorFloorImage(sector), sectorFloorThumb(sector)];
    });
    await expect.poll(() => artwork.evaluateAll((images, boards) => images.length === boards.length && images.every((el, i) => {
        const image = el as HTMLImageElement;
        const url = new URL(image.currentSrc || image.src);
        return boards[i]?.includes(url.pathname + url.search) && image.naturalWidth > 0;
    }), expectedBoards)).toBe(true);

    await expectViewportSafe(page, { horizontalScrollers: [".expanded-tabs"] });
    expect(runtimeErrors, "the Field board emitted runtime errors").toEqual([]);
    await capture(page, testInfo, "missions-field");
});

test("Mission Hall accepted Field cards show directions without an Explore action", async ({ page }) => {
    const runtimeErrors = collectRuntimeErrors(page);
    const initialSave = uiAuditSave();
    initialSave.acceptedMissionIds = ["fetch-d-supply-trail", "fetch-c-border-scout"];
    initialSave.missionProgress = {
        "fetch-d-supply-trail": 1,
        "fetch-d-supply-trail:raids": 0,
        "fetch-c-border-scout": 0,
        "fetch-c-border-scout:raids": 0,
    };
    const runtime = await installUiAuditRuntime(page, initialSave);
    await expectUiAuditBoot(page, runtime, "missions");
    await page.locator('button[data-tab="field"]').click();

    const card = page.locator(".mh-field-card.mh-field-accepted").filter({ hasText: "D Rank Supply Trail Sweep" });
    await expect(card).toBeVisible();
    await expect(card.locator(".mh-fetch-progress-wrap")).toBeVisible();
    await expect(card).toContainText("World Map → Sector 18 → Explore.");
    await expect(card.getByRole("button", { name: "Explore Sector 18" })).toHaveCount(0);
    await expect(card.getByRole("button", { name: "Abandon" })).toBeVisible();
    const borderCard = page.locator(".mh-field-card.mh-field-accepted").filter({ hasText: "C Rank Border Scout Run" });
    await expect(borderCard).toContainText("World Map → Sector 32 → Explore.");
    await expect(borderCard.getByRole("button", { name: "Explore Sector 32" })).toHaveCount(0);

    if ((page.viewportSize()?.width ?? 0) <= 700) {
        const metrics = await card.evaluate((element) => {
            const cardRect = element.getBoundingClientRect();
            const secondaryRect = element.querySelector(".mh-field-secondary-action")?.getBoundingClientRect();
            const nextRect = element.querySelector(".mh-field-next-step-mobile")?.getBoundingClientRect();
            return {
                cardHeight: cardRect.height,
                hasPrimaryAction: Boolean(element.querySelector(".mh-field-primary-action")),
                secondaryWidth: secondaryRect?.width ?? 0,
                secondaryHeight: secondaryRect?.height ?? 0,
                nextStepBelowActions: Boolean(nextRect && secondaryRect && nextRect.top >= secondaryRect.bottom),
            };
        });
        // Measured 2026-09-25 with Inter and Marcellus loaded: 124.5 px in Chromium
        // mobile on Windows, 136.5 px in Linux CI (the same card, 12 px taller from
        // font rendering). The budget is set from CI, which gates merges; one more
        // wrapped line anywhere in the card still fails it.
        expect(metrics.cardHeight, "in-progress mobile Field cards should keep the next instruction compact").toBeLessThanOrEqual(140);
        expect(metrics.nextStepBelowActions, "the next instruction should not sit under Abandon").toBe(true);
        expect(metrics.hasPrimaryAction, "exploration directions must not render as an action rail").toBe(false);
        expect(metrics.secondaryWidth, "Abandon should remain readable beside progress").toBeGreaterThanOrEqual(60);
        expect(metrics.secondaryHeight, "Abandon should meet the audit's minimum control height").toBeGreaterThanOrEqual(24);
    }
    await expectViewportSafe(page, { horizontalScrollers: [".expanded-tabs"] });
    expect(runtimeErrors, "the accepted Field card emitted runtime errors").toEqual([]);
});

test("user directory routes into a production-safe public profile", async ({ page }, testInfo) => {
    const runtime = await installUiAuditRuntime(page);
    await expectUiAuditBoot(page, runtime, "village");
    // The desktop rail offers Users directly; the mobile shell keeps it inside
    // the Menu sheet. count() does not auto-wait, and the rail can mount up to
    // ~1.9s after expectUiAuditBoot resolves, so sampling it straight away used
    // to read zero on a slow boot and then wait out the test clicking a "Menu"
    // trigger the desktop shell never renders. Wait for whichever shell booted
    // before branching on it. Same fix as user-hub-social-lists.spec.ts.
    const users = page.getByRole("button", { name: "Users", exact: true }).filter({ visible: true });
    const menuTrigger = page.getByRole("button", { name: "Menu", exact: true }).filter({ visible: true });
    await expect(users.or(menuTrigger).first()).toBeVisible();
    if (await users.count() === 0) {
        await menuTrigger.click();
    }
    await users.click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "userHub");
    // <UserHub> owns .user-hub-tabs, which the mobile layer makes a horizontal
    // scroller on purpose ("section counts remain reachable without wrapping into
    // tiny pills" -- overflow-x:auto + scroll-snap + touch scrolling). A tab past
    // the inline viewport is therefore reachable, not escaped. This file already
    // says so twice -- the clipped-control filter in auditVisibleScreen and the
    // NON_COMBAT_SCREENS loop both list .user-hub-tabs -- and only this call left
    // it out, so the check flagged the last tab whenever layout settled wide. That
    // made the spec fail about one run in three with no product change behind it.
    await expectViewportSafe(page, { horizontalScrollers: [".user-hub-tabs"] });
    const directoryMetrics = await auditVisibleScreen(page);
    expect(directoryMetrics.emptyMain, "userHub rendered no meaningful main content").toBe(false);
    expect(directoryMetrics.brokenBackgrounds, "userHub has broken visible background artwork").toEqual([]);
    expect(directoryMetrics.brokenImages, "userHub has broken visible artwork").toEqual([]);
    expect(directoryMetrics.clippedControls, "userHub has controls clipped by the viewport").toEqual([]);
    expect(directoryMetrics.undersizedControls, "userHub has controls below the viewport touch-target minimum").toEqual([]);
    const rival = page.locator(".user-hub-row").filter({ hasText: "RivalNinja" }).first();
    await expect(rival).toBeVisible();
    await rival.locator(".user-hub-name").click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "userView");
    await expect(page.locator(".center-game")).toBeVisible();
    // Audit the loaded profile, not its "not yet loaded" placeholder. Measured
    // before the fetch landed, the screen had no tabs at all, so the audit
    // passed most runs and reported the phone tabs only when the data won.
    await expect(page.getByText("Viewing another shinobi's profile.", { exact: true })).toBeVisible();
    // Another player's picture is a rounded square like your own in the side panel, not a circle.
    const viewedAvatar = page.locator(".user-view-avatar");
    await expect(viewedAvatar).toBeVisible();
    await expect(viewedAvatar).toHaveCSS("border-top-left-radius", "12px");
    // Same gap one screen later: <UserView> owns .profile-mobile-tabs, also an
    // allowlisted horizontal scroller everywhere else in this file.
    await expectViewportSafe(page, { horizontalScrollers: [".profile-mobile-tabs"] });
    const metrics = await auditVisibleScreen(page);
    expect(metrics.emptyMain, "userView rendered no meaningful main content").toBe(false);
    expect(metrics.brokenBackgrounds, "userView has broken visible background artwork").toEqual([]);
    expect(metrics.brokenImages, "userView has broken visible artwork").toEqual([]);
    expect(metrics.clippedControls, "userView has controls clipped by the viewport").toEqual([]);
    expect(metrics.undersizedControls, "userView has controls below the viewport touch-target minimum").toEqual([]);
    await capture(page, testInfo, "userView");
});

test.describe("Awakening Stone cinematic", () => {
    // The cinematic IS the motion: under reduced motion `.ca-cinematic` is
    // display:none (central-skin.css) and CentralAwakeningCinematic skips it.
    // Only contextOptions reaches the browser; the bare `reducedMotion` key this
    // used to set was silently ignored.
    test.use({ contextOptions: { reducedMotion: "no-preference" } });

    function expectAwakeningRuntimeClean(errors: string[], saveConflicts: number, label: string) {
        // A save captured before the server-owned roll may reach the stub after
        // its version advances. The 409 is the expected stale-save rejection;
        // keep every other runtime error visible to these cinematic checks.
        const conflictErrors = errors.filter((message) => /status of 409 \(Conflict\)/i.test(message));
        expect(conflictErrors.length, label).toBeLessThanOrEqual(saveConflicts);
        expect(errors.filter((message) => !/status of 409 \(Conflict\)/i.test(message)), label).toEqual([]);
    }

    test("reveals a newly awakened element returned by the server", async ({ page }) => {
        const runtimeErrors = collectRuntimeErrors(page);
        const initialSave = uiAuditSave();
        const initialCharacter = {
            ...(initialSave.character ?? {}),
            element: undefined,
            elements: [],
            claimedAwakenings: [],
        };
        initialSave.character = initialCharacter;
        const runtime = await installUiAuditRuntime(page, initialSave);
        let requestedKind = "";

        await page.route("**/api/awakening/roll", async (route) => {
            requestedKind = String((route.request().postDataJSON() as { kind?: string }).kind ?? "");
            const character = {
                ...initialCharacter,
                redeemedAwakeningActions: [route.request().postDataJSON().actionId],
                element: "Lightning",
                elements: ["Lightning"],
                claimedAwakenings: ["awakening-free-lv2"],
            };
            const saveVersion = runtime.currentVersion() + 1;
            runtime.commitServerCharacter(character, saveVersion);
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({
                    ok: true,
                    alreadyApplied: false,
                    character,
                    _saveVersion: saveVersion,
                }),
            });
        });

        await expectUiAuditBoot(page, runtime, "centralHub");
        await page.locator(".central-card").filter({ hasText: "Awakening Stone" }).click();
        await page.getByRole("button", { name: /Awaken element/ }).click();

        const cinematic = page.getByRole("dialog", { name: "Lightning Release" });
        await expect(cinematic).toBeVisible();
        await expect(cinematic).toHaveAttribute("data-mode", "awakening");
        await expect(cinematic).toHaveAttribute("data-element", "lightning");
        await expect(cinematic.locator("#central-awakening-result")).toHaveText("Lightning");
        await expect(cinematic.locator(".ca-sigil img")).toHaveAttribute(
            "src",
            "/assets/awakening-element-lightning-v1.webp",
        );
        expect(requestedKind).toBe("awakening-free-lv2");
        expectAwakeningRuntimeClean(runtimeErrors, runtime.saveConflictCount(), "Awakening reveal emitted runtime errors");

    });

    test("plays only after a successful reroll and reveals the committed element", async ({ page }, testInfo) => {
        const runtimeErrors = collectRuntimeErrors(page);
        const initialSave = uiAuditSave();
        const initialCharacter = {
            ...(initialSave.character ?? {}),
            element: "Water",
            elements: ["Water", "Wind"],
            claimedAwakenings: ["awakening-free-lv2", "awakening-free-lv20"],
        };
        initialSave.character = initialCharacter;
        const runtime = await installUiAuditRuntime(page, initialSave);
        let requestedKind = "";
        let requestedTarget = "";
        let requestCount = 0;

        await page.route("**/api/awakening/roll", async (route) => {
            requestCount += 1;
            const body = route.request().postDataJSON() as { kind?: string; target?: string };
            requestedKind = String(body.kind ?? "");
            requestedTarget = String(body.target ?? "");
            if (requestCount === 1) {
                await route.fulfill({
                    status: 400,
                    contentType: "application/json",
                    body: JSON.stringify({ error: "The stone rejected this reroll." }),
                });
                return;
            }
            const character = {
                ...initialCharacter,
                redeemedAwakeningActions: [route.request().postDataJSON().actionId],
                element: "Fire",
                elements: ["Fire", "Wind"],
                fateShards: Number(initialCharacter.fateShards) - 10,
            };
            const saveVersion = runtime.currentVersion() + 1;
            runtime.commitServerCharacter(character, saveVersion);
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({
                    ok: true,
                    alreadyApplied: false,
                    character,
                    _saveVersion: saveVersion,
                }),
            });
        });

        await expectUiAuditBoot(page, runtime, "centralHub");
        await expect(page.locator(".ca-cinematic")).toHaveCount(0);

        await page.locator(".central-card").filter({ hasText: "Awakening Stone" }).click();
        await expect(page.getByRole("dialog", { name: "Awakening Stone" })).toBeVisible();
        await expect(page.locator(".ca-cinematic")).toHaveCount(0);

        // With two elements the player first picks which one to replace, then a
        // paid reroll asks to confirm: it spends Fate Shards and the result is random.
        const pickAndConfirmReroll = async () => {
            const requestsBefore = requestCount;
            await page.getByRole("button", { name: /^Reroll element 1 element/ }).click();
            const picker = page.getByRole("group", { name: "Choose the element to reroll" });
            await expect(picker.getByRole("button", { name: "Reroll Wind" })).toBeVisible();
            await picker.getByRole("button", { name: "Reroll Water" }).click();
            expect(requestCount, "picking an element only asks to confirm").toBe(requestsBefore);
            const confirm = page.getByRole("alertdialog", { name: "Reroll element", exact: true });
            await expect(confirm).toContainText("10 Fate Shards");
            await expect(confirm).toContainText("your Wind element stays");
            await confirm.getByRole("button", { name: "Reroll", exact: true }).click();
        };
        await pickAndConfirmReroll();
        // The "Error:" prefix only colours the message; the player reads the sentence.
        await expect(page.locator(".aw-msg-error")).toHaveText("The stone rejected this reroll.");
        await expect(page.locator(".ca-cinematic")).toHaveCount(0);
        expect(
            runtimeErrors.filter((message) => !/status of 400/i.test(message)),
            "The simulated rejected reroll emitted an unexpected error",
        ).toEqual([]);
        runtimeErrors.length = 0;

        await pickAndConfirmReroll();
        const cinematic = page.getByRole("dialog", { name: "Fire Release" });
        await expect(cinematic).toBeVisible();
        await expect(cinematic).toHaveAttribute("data-element", "fire");
        await expect(cinematic.locator(".ca-sigil[data-element='fire']")).toHaveCount(1);
        await expect(cinematic.locator(".ca-sigil[data-element='water']")).toHaveCount(0);
        await expect(cinematic.locator("#central-awakening-result")).toHaveText("Fire");
        await expect(cinematic.locator(".ca-sigil img")).toHaveAttribute(
            "src",
            "/assets/awakening-element-fire-v1.webp",
        );
        await expect(cinematic.locator(".ca-backdrop")).toHaveCSS(
            "background-image",
            /awakening-stone-cinematic-v1\.webp/,
        );
        await expect(cinematic.locator(".ca-sigil img")).toHaveJSProperty("complete", true);
        expect(requestedKind).toBe("paid-single");
        expect(requestedTarget).toBe("Water");
        expectAwakeningRuntimeClean(runtimeErrors, runtime.saveConflictCount(), "Awakening reroll reveal emitted runtime errors");

        if (process.env.UI_AUDIT_CAPTURE === "1") {
            await page.waitForTimeout(1_350);
            await page.screenshot({
                path: testInfo.outputPath("awakening-stone-fire.png"),
                animations: "allow",
                fullPage: false,
            });
        }

    });

    test("rerolls both elements for 15 shards and reveals both committed natures", async ({ page }) => {
        const runtimeErrors = collectRuntimeErrors(page);
        const initialSave = uiAuditSave();
        const initialCharacter = {
            ...(initialSave.character ?? {}),
            element: "Water",
            elements: ["Water", "Wind"],
            claimedAwakenings: ["awakening-free-lv2", "awakening-free-lv20"],
        };
        initialSave.character = initialCharacter;
        const runtime = await installUiAuditRuntime(page, initialSave);
        let requestedKind = "";

        await page.route("**/api/awakening/roll", async (route) => {
            requestedKind = String((route.request().postDataJSON() as { kind?: string }).kind ?? "");
            const character = {
                ...initialCharacter,
                redeemedAwakeningActions: [route.request().postDataJSON().actionId],
                element: "Earth",
                elements: ["Earth", "Lightning"],
                fateShards: Number(initialCharacter.fateShards) - 15,
            };
            const saveVersion = runtime.currentVersion() + 1;
            runtime.commitServerCharacter(character, saveVersion);
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({
                    ok: true,
                    alreadyApplied: false,
                    character,
                    _saveVersion: saveVersion,
                }),
            });
        });

        await expectUiAuditBoot(page, runtime, "centralHub");
        await page.locator(".central-card").filter({ hasText: "Awakening Stone" }).click();
        await page.getByRole("button", { name: /Reroll elements/ }).click();
        const confirm = page.getByRole("alertdialog", { name: "Reroll both elements", exact: true });
        await expect(confirm).toContainText("Water and Wind");
        await confirm.getByRole("button", { name: "Reroll both", exact: true }).click();

        const cinematic = page.getByRole("dialog", { name: "Elemental Convergence" });
        await expect(cinematic).toBeVisible();
        await expect(cinematic).toHaveAttribute("data-mode", "reroll");
        await expect(cinematic).toHaveAttribute("data-element", "earth");
        await expect(cinematic.locator(".ca-sigil[data-element='earth']")).toHaveCount(1);
        await expect(cinematic.locator(".ca-sigil[data-element='lightning']")).toHaveCount(1);
        await expect(cinematic.locator("#central-awakening-result")).toHaveText("Earth · Lightning");
        expect(requestedKind).toBe("paid-both");
        expectAwakeningRuntimeClean(runtimeErrors, runtime.saveConflictCount(), "Two-element reroll reveal emitted runtime errors");
    });
});
