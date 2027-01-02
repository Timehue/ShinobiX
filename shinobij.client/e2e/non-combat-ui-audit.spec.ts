import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { IMAGE_GUARD_ATTRIBUTE } from "../src/lib/imageErrorGuard";
import { DEEP_LINKABLE_SCREENS } from "../src/lib/screen-guards";
import { sectorFloorImage, sectorFloorThumb } from "../src/lib/sector-floor-layout";
import { writeFile } from "node:fs/promises";
import { expectNoLargeOverlap, expectViewportSafe } from "./helpers/adaptive-assertions";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

// Keep the screen walk in sync with every safe, directly addressable game menu.
const NON_COMBAT_SCREENS = DEEP_LINKABLE_SCREENS;

// A button can fit the screen while its label, price or warning is cut off.
async function expectLabelsToFit(page: Page, selector: string) {
    const labels = page.locator(selector).filter({ visible: true });
    await expect(labels.first()).toBeVisible();
    const clipped = await labels.evaluateAll(async elements => {
        await document.fonts.ready;
        return elements.filter(el => {
            const bounds = el.getBoundingClientRect();
            return el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1
                || bounds.left < -1 || bounds.right > innerWidth + 1;
        }).map(el => el.textContent?.trim());
    });
    expect(clipped, `The full text of ${selector} should be readable`).toEqual([]);
}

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

        // Lazy panels can replace controls while the artwork loads. Measure the
        // controls that are mounted now, including any that just appeared.
        if (!main.isConnected) throw new Error("The audited screen unmounted while loading artwork");
        const controls = Array.from(main.querySelectorAll("button, a[href], input, select, textarea, details > summary")).filter(visible);
        const touchControls = Array.from(main.querySelectorAll("button, [role='button'], input:not([type='hidden']), select, textarea, details > summary")).filter(visible);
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
                        ".table-scroll, .ui-tabs, .admin-tabs, .profile-mobile-tabs, .chronicle-hand, .world-map-scroll, .hol-tabs, .town-tabs, .clan-tabs, .expanded-tabs, .pet-home-tabs, .pet-arena-mode-toggle, .pet-pick-strip, .guides-filters",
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

test("touch audit measures native disclosures and rejects ineffective label targets", async ({ page }) => {
    await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main class="center-game">
        <details><summary style="height:20px">Practice rules</summary>Daily practice</details>
    </main>`);
    expect((await auditVisibleScreen(page)).undersizedControls).toEqual(["Practice rules"]);
    await page.locator("summary").evaluate((element) => { element.style.minHeight = "48px"; });
    expect((await auditVisibleScreen(page)).undersizedControls).toEqual([]);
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
        const opener = page.locator(".central-card").filter({ hasText: destination.card });
        await opener.click();
        const dialog = page.getByRole("dialog", { name: destination.dialog });
        await expect(dialog).toBeVisible();
        // A bottom sheet enters from below the viewport. Its 160ms scale can
        // also make a 44px control read 43.9998px. Wait for the dialog itself.
        // Decorative subtree animations do not determine its layout readiness.
        await dialog.evaluate(async (element) => {
            await Promise.all(element.getAnimations()
                .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
                .map((animation) => animation.finished.catch(() => undefined)));
        });
        await expectViewportSafe(page);
        const metrics = await auditVisibleScreen(page, `[role="dialog"][aria-label="${destination.dialog}"]`);
        expect(metrics.emptyMain, `${destination.card} rendered no meaningful content`).toBe(false);
        expect(metrics.brokenBackgrounds, `${destination.card} has broken visible background artwork`).toEqual([]);
        expect(metrics.brokenImages, `${destination.card} has broken visible artwork`).toEqual([]);
        expect(metrics.clippedControls, `${destination.card} has controls clipped by the viewport`).toEqual([]);
        expect(metrics.undersizedControls, `${destination.card} has controls below the viewport touch-target minimum`).toEqual([]);
        expect(runtimeErrors, `${destination.card} emitted runtime errors`).toEqual([]);
        await capture(page, testInfo, destination.capture);
        if (destination.card === "Ancient Archives") {
            const last = dialog.locator(".archives-jutsu-row").last();
            await last.evaluate(row => row.scrollIntoView({ block: "end", behavior: "instant" }));
            await expect(last).toBeInViewport({ ratio: 0.98 });
            const close = dialog.getByRole("button", { name: /Close/ });
            await expect(close).toBeInViewport({ ratio: 0.98 });
            await close.click();
        } else {
            await page.keyboard.press("Escape");
        }
        await expect(dialog).toBeHidden();
        await expect(opener).toBeFocused();
        await expect(opener).toBeInViewport();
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
        if (destination.screen === "arenaDistrict" && (page.viewportSize()?.width ?? 0) <= 600) {
            const activityTabs = page.getByRole("group", { name: "Arena activities" });
            const hint = page.locator(".arena-mode-scroll-hint");
            await expect(hint).toBeVisible();
            await expect(hint).toHaveText("Swipe to explore arena modes →");
            const lastMode = activityTabs.getByRole("button", { name: /ranked pet battles/i });
            const distance = await activityTabs.evaluate(el => el.scrollWidth - el.clientWidth);
            expect(distance, "phone layout should scroll its full mode list").toBeGreaterThan(0);
            await activityTabs.scrollIntoViewIfNeeded();
            // Exercise the wheel handler even on mobile WebKit, where the driver
            // cannot send a physical wheel event. The row should scroll itself.
            await activityTabs.dispatchEvent("wheel", { deltaY: distance, bubbles: true, cancelable: true });
            await expect.poll(() => activityTabs.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
            await expect(lastMode).toBeInViewport({ ratio: 0.99 });
            await expect.poll(() => lastMode.evaluate(el => {
                const rect = el.getBoundingClientRect();
                const row = el.parentElement!.getBoundingClientRect();
                return rect.left >= row.left - 1 && rect.right <= row.right + 1;
            }), { message: "last arena mode should be fully visible after a horizontal scroll" }).toBe(true);
        }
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
        if (destination.screen === "battleTowers") {
            await expectLabelsToFit(page, ".spire-tag, .spire-ascend");
            const spire = page.locator(".spire-ascend");
            await expect(spire).toBeVisible();
            expect(await spire.evaluate(node => node.getBoundingClientRect().height)).toBeGreaterThanOrEqual(48);
            await expectLabelsToFit(page, ".tower-route-option strong");
            const jumps = page.getByRole("navigation", { name: "Tower shortcuts" });
            const back = jumps.getByRole("button", { name: "Back", exact: true });
            await expect(back).toBeInViewport({ ratio: 1 });
            await expect(page.locator(".tower-floor-empty")).toBeVisible();
            await expect(jumps.getByRole("button", { name: "Story" })).toHaveCount(0);
            for (const [label, heading] of [["Solo", "Endless Tower"], ["Spire", "The Endless Spire"]]) {
                await jumps.getByRole("button", { name: label }).press("Enter");
                const destinationTitle = page.getByRole("heading", { name: heading, exact: true });
                await expect(destinationTitle).toBeFocused();
                await expect(destinationTitle).toBeInViewport({ ratio: 1 });
                await expect.poll(() => destinationTitle.evaluate(element => {
                    const rect = element.getBoundingClientRect();
                    const style = getComputedStyle(element);
                    const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
                    const space = Math.min(rect.top, rect.left, innerHeight - rect.bottom, innerWidth - rect.right);
                    return element.matches(":focus-visible") && ring > 0 && space >= ring;
                }), { message: `${heading} needs space for the entire keyboard outline` }).toBe(true);
            }
            await back.click();
            await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "centralHub");
        }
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
    const activities = page.getByRole("navigation", { name: "Pet Arena activities" });
    const locked = activities.getByRole("button", { name: /Beastbound Warfront/ });
    await expect(locked).toBeDisabled();
    await expect(locked.locator("small")).toBeVisible();
    await expect(locked.locator("small")).toContainText("0/4");
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const clipped = await page.locator([
        ".pet-arena-activity-nav strong", ".pet-arena-activity-nav small",
        ".pet-arena-readiness strong", ".pet-home-tab-detail", ".pet-arena-section-title h2",
    ].join(", ")).evaluateAll(elements => elements.filter(el => {
        if (!el.getClientRects().length) return false;
        if (el.clientWidth && el.scrollWidth > el.clientWidth + 1) return true;
        const button = el.closest("button");
        if (!button) return false;
        const bounds = button.getBoundingClientRect();
        const text = document.createRange();
        text.selectNodeContents(el);
        const label = text.getBoundingClientRect();
        return label.left < bounds.left - 1 || label.right > bounds.right + 1;
    }).map(el => el.textContent));
    expect(clipped, "Activity names, readiness and lock conditions should fit").toEqual([]);
    if (await page.evaluate(() => matchMedia("(max-width: 979px) and (orientation: landscape)").matches)) {
        const sections = page.getByRole("navigation", { name: "Companion Home sections" }).getByRole("button");
        await expect(sections).toHaveCount(5);
        await activities.locator("button:enabled").last().press("Tab");
        for (const tab of await sections.all()) {
            await expect(tab).toBeFocused();
            await expectClearOfFixedBars(tab);
            await tab.press("Tab");
        }
    }
    expect(runtimeErrors, "Pet Colosseum navigation emitted runtime errors").toEqual([]);
});

// Read the small print from the DOM even when a hidden label vanishes
// from the button's accessible name.
async function expectTileDetailsToFit(page: Page) {
    const details = page.locator(".center-game .location-button:visible small");
    await expect(details.first()).toBeVisible();
    const unreadable = await details.evaluateAll(labels => labels.filter(label => {
        const style = getComputedStyle(label);
        const box = label.getBoundingClientRect();
        const tile = label.closest(".location-button")?.getBoundingClientRect();
        const reason = label.closest(".cafe-recipe")?.querySelector(".cafe-recipe-reason");
        return !box.width || !box.height || style.visibility !== "visible" || Number(style.opacity) === 0
            || parseFloat(style.fontSize) < 12 || !tile || box.top < tile.top - 1 || box.left < tile.left - 1
            || box.bottom > tile.bottom + 1 || box.right > tile.right + 1
            || (reason && reason.getBoundingClientRect().top < box.bottom);
    }).map(label => label.textContent));
    expect(unreadable, "Costs, recipe details, stat actions and record progress should stay legible").toEqual([]);
}

for (const screen of NON_COMBAT_SCREENS) {
    test(`${screen} is production-sized and artwork-safe`, async ({ page }, testInfo) => {
        const runtimeErrors = collectRuntimeErrors(page);
        const save = uiAuditSave();
        if (screen === "cafeteria") {
            save.character = { ...save.character, inventory: ["gather-field-herb", "gather-timber", "hunt-beast-meat"] };
        }
        if (screen === "logbook") {
            save.character = { ...save.character, defeatedAiIds: ["ridge-patrol"], aiKills: { "ridge-patrol": 13 } };
        }
        const runtime = await installUiAuditRuntime(page, save);
        if (screen === "villageWarMap") {
            await page.route("**/api/village/war-map", route => route.fulfill({ json: { ok: true, enabled: true, villages: [], contests: [] } }));
            // The mercenary list is checked before the panel draws. The shared
            // fallback reply has none of the lists the server always sends.
            await page.route("**/api/village/war-merc", route => route.fulfill({ json: { ok: true, contexts: [], tiers: [], leases: [] } }));
        }
        if (screen === "catacombs") {
            await page.route("**/api/catacombs/state**", route => route.fulfill({ json: { run: null } }));
            await page.route("**/api/catacombs/party**", route => route.fulfill({ json: {
                party: null, invitations: [], entry: { slug: "auditninja", minLevel: 50, level: 85, eligible: true,
                    clan: "Ember Court", runsToday: 0, runsPerDay: 2, activeRunId: null, activeRunEndsAt: null, closed: false },
            } }));
        }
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
            await expect(page.getByRole("img", { name: /^\d+ of \d+ equipment slots filled$/ })).toBeVisible();
        }
        if (screen === "shop") {
            await expect(page.locator(".shop-screen")).toBeVisible();
            const tip = page.getByRole("button", { name: "Review Shop tip" });
            await expect(tip).toBeVisible();
            if (await page.evaluate(() => matchMedia("(min-width: 980px)").matches)) {
                const rail = page.locator(".right-menu-panel.open");
                const village = rail.locator(".realm-wayfinder");
                await expect(village).toBeVisible();
                const bounds = await tip.boundingBox();
                if (!bounds) throw new Error("The Shop tip has no visible target.");
                if (await page.evaluate(() => matchMedia("(pointer: coarse)").matches)) {
                    const notice = rail.locator(".launch-notice a");
                    await expect(notice).toBeVisible();
                    for (const target of [tip, village, notice]) {
                        await expect.poll(() => target.evaluate(el => {
                            const { width, height } = el.getBoundingClientRect();
                            return Math.min(width, height);
                        }), { message: "Wide touchscreens need 48 px menu targets" }).toBeGreaterThanOrEqual(48);
                    }
                }
                const clear = await rail.evaluate((panel, button) => {
                    const rect = panel.getBoundingClientRect();
                    const bottom = rect.top + panel.clientTop + panel.clientHeight;
                    const home = panel.querySelector(".realm-wayfinder")?.getBoundingClientRect();
                    if (!home) return false;
                    return bottom <= button.y && bottom <= home.top && home.right <= button.x;
                }, bounds);
                expect(clear, "Neither footer control may cover the scrollable shortcut list or its neighbor").toBe(true);
            } else {
                const hud = page.locator(".mobile-top-hud");
                await expect(hud).toBeVisible();
                await expectNoLargeOverlap(hud.locator(".mthd-resources"), tip);
                await expect.poll(() => tip.evaluate(el => {
                    const bar = document.querySelector(".mobile-top-hud")?.getBoundingClientRect();
                    const rect = el.getBoundingClientRect();
                    return !!bar && rect.top >= bar.top && rect.bottom <= bar.bottom
                        && rect.width >= 48 && rect.height >= 48;
                }), { message: "The tip belongs inside the header, clear of purchase controls" }).toBe(true);
            }
            await tip.click();
            const dialog = page.getByRole("dialog", { name: "Shop tip" });
            const accept = dialog.getByRole("button", { name: "Got it", exact: true });
            await expect(accept).toBeVisible();
            await expect(accept).toHaveCSS("border-image-source", await goldBrushForDisplay(page));
            await expect(accept).toHaveCSS("min-height", "48px");
            await page.keyboard.press("Escape");
            await expect(dialog).toBeHidden();
            await expect(tip).toBeFocused();
        }
        if (screen === "training") {
            const grounds = page.getByRole("region", { name: "Training Grounds", exact: true });
            const actions = grounds.locator(".jutsu-hall-actions");
            const tip = actions.getByRole("button", { name: "Review Training Grounds tip" });
            await expect(tip).toBeVisible();
            await expectNoLargeOverlap(actions.locator(".back-button"), tip);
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
                ".expanded-tabs",
                ".town-tabs",
                ".clan-tabs",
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
        if (screen === "storyHall") await expectLabelsToFit(page, ".story-archive-label strong");
        if (screen === "training" || screen === "cafeteria" || screen === "shop" || screen === "logbook") {
            await expectTileDetailsToFit(page);
        }
        if (screen === "hunting") {
            await expectLabelsToFit(page, ".hunter-board .central-destination-copy h2");
            await expectLabelsToFit(page, ".outpost-tabs > button");
            const tabs = page.getByRole("tablist", { name: "Outpost activities" });
            await expect(tabs.locator('[role="tab"][aria-controls="outpost-panel"]')).toHaveCount(5);
            await expect(page.locator("#outpost-panel")).toHaveAttribute("aria-labelledby", "outpost-tab-hunting");
        }
        if (screen === "shinobiCouncil") {
            await expect(page.locator(".council-tab")).toHaveCount(3);
            await expectLabelsToFit(page, ".council-tab");
            await expect(page.locator('.council-tab[aria-current="page"]')).toHaveCSS("text-decoration-line", "underline");
        }
        if (screen === "profile") await expectLabelsToFit(page, ".profile-dossier-row > span");
        if (screen === "bank" || screen === "cafeteria" || screen === "hospital" || screen === "townHall") {
            await expectLabelsToFit(page, ".facility-hero-metrics dd");
            const actions = page.locator(".facility-hero-actions");
            const tip = actions.getByRole("button", { name: /Review .+ tip/ });
            await expect(tip).toBeVisible();
            await expectNoLargeOverlap(actions.locator(".back-button"), tip);
            await expect(page.locator("body > .screen-hint-banner")).toHaveCount(0);
        }
        if (screen === "bank") {
            const shortcuts = page.getByRole("group", { name: "Quick amount choices" });
            await expect(shortcuts.getByRole("button")).toHaveCount(3);
            await expectLabelsToFit(page, ".bank-balance-rail strong, .bank-transfer-actions button, .bank-interest-copy strong");
            const balances = page.locator(".bank-balance-rail strong");
            await expect(balances).toHaveCount(2);
            const lines = await balances.evaluateAll(elements => elements.map(el => {
                const range = document.createRange();
                range.selectNodeContents(el);
                return range.getClientRects().length;
            }));
            expect(lines, "Each balance should be readable on one line").toEqual([1, 1]);
        }
        if (screen === "clan") {
            await expect(page.getByLabel("Clan Name", { exact: true })).toBeVisible();
            const doctrine = page.getByRole("group", { name: "Clan Doctrine" });
            await expect(doctrine.getByRole("button", { pressed: true })).toHaveCount(1);
            const refresh = page.locator(".clan-section-title button");
            await expect(refresh).toBeVisible();
            expect(await refresh.evaluate(el => el.scrollWidth - el.clientWidth), "The clan list action should fit").toBeLessThanOrEqual(1);
        }
        if (screen === "villageWarMap") {
            const title = page.locator(".vwm-mercs h2");
            await expect(title).toBeVisible();
            const inset = await title.evaluate(el => el.getBoundingClientRect().left - el.parentElement!.getBoundingClientRect().left);
            expect(inset, "The heading should have space inside its border").toBeGreaterThanOrEqual(8);
        }
        if (screen === "grandMarketplace" || screen === "logbook") {
            const category = screen === "grandMarketplace";
            const labels = page.locator(category ? ".grand-marketplace-screen > div > h3" : ".logbook-screen .hint");
            await expect(labels.first()).toBeVisible();
            const sizes = await labels.evaluateAll(elements => elements
                .filter(el => el.getClientRects().length > 0)
                .map(el => parseFloat(getComputedStyle(el).fontSize)));
            expect(sizes.length).toBeGreaterThan(0);
            expect(Math.min(...sizes), "All visible categories and guidance should be legible").toBeGreaterThanOrEqual(category ? 18 : 14);
        }
        if (screen === "jutsuTraining") {
            await expect(page.getByRole("group", { name: "Training hall status" })).toBeVisible();
            const library = page.getByRole("group", { name: "Library view" });
            await expect(library).toBeVisible();
            const clipped = await page.locator(".jutsu-hall-stats strong, .jutsu-library .technique-view-toggle")
                .evaluateAll((elements) => elements
                    .filter((element) => element.scrollWidth > element.clientWidth + 1)
                    .map((element) => element.getAttribute("aria-label") ?? element.textContent));
            expect(clipped, "Training values and both library view buttons should fit").toEqual([]);
        }
        if (screen === "centralHub") {
            await expectLabelsToFit(page, ".central-hero-title");
            const districtLayout = await page.getByRole("group", { name: "Central destinations" }).evaluate((directory) => {
                const grid = directory.querySelector<HTMLElement>(".central-grid");
                const firstCardCopy = grid?.querySelector<HTMLElement>(".central-card-content");
                return {
                    width: directory.getBoundingClientRect().width,
                    columns: grid ? getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length : 0,
                    copyWidth: firstCardCopy?.getBoundingClientRect().width ?? 0,
                    clippedBadges: Array.from(directory.querySelectorAll<HTMLElement>(".central-card-badge"))
                        .filter((badge) => badge.scrollWidth > badge.clientWidth + 1 || badge.scrollHeight > badge.clientHeight + 1)
                        .map((badge) => badge.textContent),
                };
            });
            expect(districtLayout.clippedBadges, "Central district status labels should fit in full").toEqual([]);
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
        if (screen === "cafeteria" && testInfo.project.use.browserName === "webkit") {
            // A recipe can wrap onto a fourth line before the wide preset changes.
            for (const width of [1440, 1400, 1399]) {
                await page.setViewportSize({ width, height: 900 });
                await expect(page.locator("html")).toHaveAttribute("data-vp", width < 1400 ? "lg" : "xl");
                await expectTileDetailsToFit(page);
            }
        }
        if (screen === "logbook") {
            const overview = page.locator(".logbook-board-overview");
            const summary = overview.locator("summary");
            await expect(summary).toHaveCSS("color", "rgb(23, 18, 14)");
            await summary.press("Enter");
            await expect(overview.locator("p")).toBeVisible();
            await summary.press("Enter");
            await expect(overview.locator("p")).toBeHidden();
        }
        if (screen === "training") {
            const stat = page.getByRole("button", { name: /Choose a timer/ }).first();
            await stat.press("Enter");
            const picker = page.getByRole("dialog", { name: /^Train / });
            const durations = picker.getByRole("button", { name: /^Start .*stamina/i });
            await expect(durations).toHaveCount(4);
            const sizes = await durations.locator("small").evaluateAll(labels =>
                labels.map(label => parseFloat(getComputedStyle(label).fontSize)));
            expect(sizes).toHaveLength(8);
            expect(Math.min(...sizes), "Training gains and costs should stay legible").toBeGreaterThanOrEqual(12);
            await page.keyboard.press("Escape");
            await expect(picker).toBeHidden();
            await expect(stat).toBeFocused();
        }
    });
}

for (const [screen, before, after] of [
    ["arena", "Team Arena 2v2", "Bounty Board"],
    ["arenaDistrict", "Ranked", "Spectate"],
] as const) {
    test(`${screen} reveals the full activity label on keyboard focus`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== "chromium-mobile", "the next activity starts partly outside the phone tab row");
        const runtime = await installUiAuditRuntime(page);
        await page.addInitScript((route) => localStorage.setItem("lastScreen.v1", route), screen);
        await expectUiAuditBoot(page, runtime, screen);
        const tabs = page.locator(".clan-tabs.expanded-tabs:visible");
        await tabs.getByRole("button", { name: before, exact: true }).focus();
        await page.keyboard.press("Tab");
        const destination = tabs.getByRole("button", { name: after, exact: true });
        await expect(destination).toBeFocused();
        await expect(destination).toBeInViewport({ ratio: 1 });
    });
}

test("Jutsu Training opens mobile technique details with a training action", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-mobile", "mobile jutsu interaction regression");
    const runtimeErrors = collectRuntimeErrors(page);
    const runtime = await installUiAuditRuntime(page);
    await expectUiAuditBoot(page, runtime, "jutsuTraining");

    const tip = page.getByRole("button", { name: "Review Jutsu Hall tip" });
    await expect(tip).toHaveCount(1);
    await expect(page.locator(".jutsu-hall-actions .screen-hint-docked")).toBeVisible();
    await expect(page.locator("body > .screen-hint-jutsuTraining")).toHaveCount(0);
    await tip.focus();
    await page.keyboard.press("Enter");
    const help = page.getByRole("dialog", { name: "Jutsu Hall tip", exact: true });
    await expect(help).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(help).toBeHidden();
    await expect(tip).toBeFocused();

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

test("the profile sheet returns keyboard focus to You after dismissal", async ({ page }, testInfo) => {
    test.skip((page.viewportSize()?.width ?? 0) >= 980, "the profile sheet is mobile-only");
    const save = uiAuditSave();
    save.character = { ...save.character, village: "Moonshadow Village", storyVillage: "Moonshadow Village" };
    // This player has already seen the interludes for this village.
    if (Array.isArray(save.triggeredEvents)) {
        save.triggeredEvents = save.triggeredEvents.map(id => id.replace("stormveil-village", "moonshadow-village"));
    }
    const runtime = await installUiAuditRuntime(page, save);
    await expectUiAuditBoot(page, runtime, "inventory");
    const you = page.getByRole("navigation", { name: "Primary game navigation" })
        .getByRole("button", { name: "You", exact: true });
    const sheet = page.getByRole("dialog", { name: "Your shinobi" });
    await you.focus();
    await page.keyboard.press("Enter");
    await expect(sheet.getByRole("button", { name: "Close", exact: true })).toBeFocused();
    await expect(sheet.locator(".mobile-profile-sheet-body")).toHaveCSS("background-image", /moonshadow\.webp/);
    await expect(sheet.locator("[data-vital]")).toHaveCount(3);
    await page.keyboard.press("Shift+Tab");
    await expect(sheet.locator(":focus")).toHaveCount(1);
    await capture(page, testInfo, "mobile-profile-sheet");
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(you).toBeFocused();
    await expect(you).toHaveAttribute("aria-expanded", "false");
    await page.locator(".mobile-nav-btn.menu-btn").click();
    await expect(page.locator(".mobile-char-card")).toHaveCSS("background-image", /moonshadow\.webp/);
});

test("desktop navigation discloses its state and keeps destination labels readable", async ({ page }, testInfo) => {
    test.skip((page.viewportSize()?.width ?? 0) < 980, "desktop navigation uses the right rail");
    const save = uiAuditSave();
    save.character = { ...save.character, profession: "petTamer" };
    const runtime = await installUiAuditRuntime(page, save);
    await expectUiAuditBoot(page, runtime, "inventory");
    await expect(page.getByRole("complementary", { name: "Player status" })).toBeVisible();
    const rail = page.getByRole("complementary", { name: "Game shortcuts" });
    await expect(rail.getByRole("heading", { name: "Main Menu", level: 2 })).toBeVisible();
    await expect(rail.getByRole("heading", { level: 3 })).toHaveCount(6);
    const toggle = rail.locator(".right-menu-header-row button");
    const menu = rail.getByRole("navigation", { name: "Main Menu" });
    await expect(menu).toBeVisible();
    await expect(menu.locator('button[aria-current="page"]')).toHaveAccessibleName("Inventory");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await page.evaluate(() => document.fonts.ready);
    const cutOff = await menu.locator(".right-menu-action-label").evaluateAll(labels =>
        labels.filter(label => label.scrollWidth > label.clientWidth + 1 || label.scrollHeight > label.clientHeight + 1)
            .map(label => label.textContent));
    expect(cutOff).toEqual([]);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(menu).toBeHidden();
    await capture(page, testInfo, "desktop-menu-folded");
    await toggle.click();
    await expect(menu).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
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
            landscape: matchMedia("(min-width: 500px) and (max-width: 979px) and (max-height: 480px)").matches,
            artRight: art?.right ?? 0,
            copyLeft: copy?.left ?? 0,
            actionLeft: action?.left ?? 0,
            artHeight: art?.height ?? 0,
            artBottom: art?.bottom ?? 0,
            copyTop: copy?.top ?? 0,
            copyBottom: copy?.bottom ?? 0,
            actionTop: action?.top ?? 0,
        };
    });
    if (backpackLayout.landscape) {
        expect(backpackLayout.artRight, "item artwork must stay beside the description and action")
            .toBeLessThanOrEqual(Math.min(backpackLayout.copyLeft, backpackLayout.actionLeft) + 0.5);
        await page.locator(".inventory-search-row input").press("Tab");
        await expect(firstBackpackItem).toBeFocused();
        await expectClearOfFixedBars(firstBackpackItem);
    } else {
        expect(backpackLayout.artBottom, "item artwork must end before its text begins").toBeLessThanOrEqual(backpackLayout.copyTop + 0.5);
    }
    expect(backpackLayout.copyBottom, "item text must end before the action row begins").toBeLessThanOrEqual(backpackLayout.actionTop + 0.5);
    if (backpackLayout.viewportWidth <= 720 || backpackLayout.landscape) {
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
    await expect(page.locator("#inventory-panel-tile-cards")).toHaveAttribute("hidden", "");
    await expect(page.locator("#inventory-panel-tile-cards")).toBeHidden();
    await itemsTab.focus();
    await itemsTab.press("ArrowRight");
    await expect(cardsTab).toBeFocused();
    await expect(cardsTab).toHaveAttribute("aria-selected", "true");
    await expect(cardsTab).toHaveAttribute("aria-controls", "inventory-panel-tile-cards");
    await expect(page.locator("#inventory-panel-tile-cards"))
        .toHaveAttribute("aria-labelledby", "inventory-tab-tile-cards");
    await expect(page.locator("#inventory-panel-tile-cards")).toBeVisible();
    await expect(page.locator("#inventory-panel-items")).toHaveAttribute("hidden", "");
    await expect(page.locator("#inventory-panel-items")).toBeHidden();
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
        const editor = page.getByRole("textbox", { name: "Nindo, your public shinobi creed" });
        await page.locator(".nindo-bg-option").last().press("Tab");
        await expect(editor).toBeFocused();
        await expectClearOfFixedBars(editor);
        await editor.fill("Guard the village.");
        await editor.press("Tab");
        const clear = page.locator(".nindo-editor-actions").getByRole("button", { name: "Clear", exact: true });
        await expect(clear).toBeFocused();
        await clear.press("Shift+Tab");
        await expect(editor).toBeFocused();
        await expectClearOfFixedBars(editor);
        await editor.fill("");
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
        await expectLabelsToFit(page, ".mh-combat-name, .mh-combat-enemy, .mh-combat-rewards");
        await expectMissionTextClearOfActions(page.locator(".mh-combat-card"));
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

    // The short missions are folded under the assignments and open with one press.
    const quickWork = page.locator(".mh-field-quick");
    await expect(quickWork.locator("summary")).toBeVisible();
    if (!(await quickWork.evaluate((element) => (element as HTMLDetailsElement).open))) await quickWork.locator("summary").click();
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
        await expectLabelsToFit(page, ".mh-field-mobile-sector, .mh-field-title-row h4, .mh-field-objectives, .mh-field-card .mh-fetch-rewards");
        await expectMissionTextClearOfActions(fieldCards);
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

    const artwork = fieldCards.locator(".mh-field-art img");
    // A short landscape viewport can skip the entire middle row when jumping
    // to the last contract. Visit each lazy painting and verify its real pixels.
    await expect(artwork).toHaveCount(renderedOrder.length);
    for (const image of await artwork.all()) {
        await image.scrollIntoViewIfNeeded();
        await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    }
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

test("Mission Hall shows a distinct opponent and a readable level requirement on locked assignments", async ({ page }) => {
    const initialSave = uiAuditSave();
    initialSave.character.level = 12;
    const runtime = await installUiAuditRuntime(page, initialSave);
    await expectUiAuditBoot(page, runtime, "missions");
    await page.locator('button[data-tab="combat"]').click();

    // The local roster has a mix of portrait uploads and bundled combat art.
    // A generic placeholder for several opponents would also pass a load check.
    const opponents = page.locator(".mh-combat-card .mh-combat-avatar img");
    await expect(opponents).toHaveCount(6);
    await expect.poll(() => opponents.evaluateAll(images => new Set(images.flatMap(element => {
        const image = element as HTMLImageElement;
        return image.naturalWidth > 0 ? [image.currentSrc] : [];
    })).size)).toBe(6);

    const compact = await page.evaluate(() => matchMedia("(max-width: 700px)").matches);
    async function expectLocked(card: Locator) {
        await expect(card).toHaveCSS("opacity", "1");
        const requirement = card.getByRole("button", { name: /(?:Lv|Level) 15 required/i });
        await expect(requirement).toBeDisabled();
        if (compact) await expect(requirement.locator("svg")).toBeVisible();
        else await expect(requirement).toHaveCSS("opacity", "1");
    }
    await expectLocked(page.locator(".mh-combat-card").filter({ hasText: "C-Rank Patrol" }));
    await page.locator('button[data-tab="field"]').click();
    await page.locator('.mh-field-quick > summary').click();
    await expectLocked(page.locator(".mh-field-card").filter({ hasText: "C Rank Border Scout Run" }));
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
        await expectLabelsToFit(page, ".mh-field-accepted :is(.mh-fetch-rewards, .mh-fetch-progress-label, .mh-field-secondary-action)");
        await expectMissionTextClearOfActions(page.locator(".mh-field-accepted"));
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
    } else if ((page.viewportSize()?.width ?? 0) > 1024) {
        // With both side menus open the board can lose a column. On the
        // way back, a taller briefing must push the buttons down with it.
        for (const width of [1080, 1081, 1240, 1280, 1260]) {
            await page.setViewportSize({ width, height: 768 });
            await expectLabelsToFit(page, ".mh-field-title-row h4, .mh-field-objectives, .mh-field-card button");
            const clipped = await page.locator(".mh-field-card").evaluateAll(cards => cards.flatMap(element => {
                const rect = element.getBoundingClientRect();
                const parts = element.querySelectorAll(".mh-field-status, .mh-field-objectives span, button");
                return Array.from(parts).filter(part => {
                    const box = part.getBoundingClientRect();
                    return box.left < rect.left - 1 || box.right > rect.right + 1 || box.bottom > rect.bottom + 1;
                }).map(part => part.textContent?.trim());
            }));
            expect(clipped, `Field objectives and actions must stay inside their card at ${width}px`).toEqual([]);
        }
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
    await expect(page.getByRole("group", { name: "Player lists" }).getByRole("button")).toHaveCount(4);
    await expectLabelsToFit(page, ".user-hub-tab");
    await expectViewportSafe(page);
    const directoryMetrics = await auditVisibleScreen(page);
    expect(directoryMetrics.emptyMain, "userHub rendered no meaningful main content").toBe(false);
    expect(directoryMetrics.brokenBackgrounds, "userHub has broken visible background artwork").toEqual([]);
    expect(directoryMetrics.brokenImages, "userHub has broken visible artwork").toEqual([]);
    expect(directoryMetrics.clippedControls, "userHub has controls clipped by the viewport").toEqual([]);
    expect(directoryMetrics.undersizedControls, "userHub has controls below the viewport touch-target minimum").toEqual([]);
    const rival = page.locator(".user-hub-row").filter({ hasText: "RivalNinja" }).first();
    await expect(rival.locator(".user-hub-sub")).toBeVisible();
    expect(await rival.locator(".user-hub-sub").evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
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

async function expectClearOfFixedBars(control: Locator) {
    await expect.poll(() => control.evaluate(el => {
        const box = el.getBoundingClientRect();
        const x = box.left + box.width / 2;
        return [box.top + 3, box.bottom - 3].every(y => el.contains(document.elementFromPoint(x, y)));
    }), { message: "Keyboard focus should reveal the entire control between fixed bars" }).toBe(true);
}

async function goldBrushForDisplay(page: Page) {
    const dense = await page.evaluate(() => matchMedia("(min-resolution: 2.01dppx)").matches);
    return dense ? /\/landing\/button-gold\.webp\b/ : /\/ui\/menu-v1\/brush-gold\.webp\b/;
}

// A complete line can still sit underneath a button in a neighboring column.
async function expectMissionTextClearOfActions(cards: Locator) {
    const covered = await cards.evaluateAll(elements => elements.flatMap(card => {
        const actions = Array.from(card.querySelectorAll("button"), button => button.getBoundingClientRect());
        const labels = card.querySelectorAll(".mh-combat-rewards, .mh-fetch-rewards, .mh-fetch-progress-wrap, .mh-field-objectives");
        return Array.from(labels).filter(label => {
            const box = label.getBoundingClientRect();
            return actions.some(action => Math.min(box.right, action.right) - Math.max(box.left, action.left) > 1
                && Math.min(box.bottom, action.bottom) - Math.max(box.top, action.top) > 1);
        }).map(label => label.textContent?.trim());
    }));
    expect(covered, "Mission rewards and progress should stay clear of actions").toEqual([]);
}
