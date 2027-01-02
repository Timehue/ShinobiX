import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { visiblePageSize } from "./helpers/visible-page-size";
import { installUiAuditRuntime, uiAuditSave, type UiAuditSave } from "./helpers/ui-audit-runtime";

const QUEST_ID = "story-reckoning-mira-marker";
const START_POINT = "sv-ridge-gate";
const START_CHOICE = "sv-take-high-line";

type FieldVisit = { pointId: string; choiceId: string };
type FieldProgress = { version: 1; visits: FieldVisit[] };

function json(route: Route, body: unknown, status = 200) {
    return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

async function configureReader(page: Page) {
    await page.addInitScript(() => {
        localStorage.setItem("vnReaderMode.v1", "classic");
        localStorage.setItem("vnTextSpeed.v1", "instant");
        localStorage.setItem("vnAutoRead.v1", "0");
        if (!sessionStorage.getItem("fieldWork.whisperPrimed.v1")) {
            localStorage.removeItem("legacyRumors.seen.v1:auditninja");
            sessionStorage.setItem("fieldWork.whisperPrimed.v1", "1");
        }
    });
}

async function expectMobileWhisperAboveNavigation(page: Page) {
    const navigation = page.locator(".mobile-bottom-nav");
    const viewport = await visiblePageSize(page);
    expect(viewport).not.toBeNull();
    const compactLandscape = viewport!.width > viewport!.height && viewport!.height <= 480;
    const compact = viewport!.height <= 800;
    const whisper = compact ? page.getByRole("button", { name: /Read road message, A whisper on the road/i })
        : page.getByRole("status").filter({ hasText: /whisper on the road/i });
    await expect(whisper).toBeVisible();
    await expect(whisper).toHaveCSS("opacity", "1");
    if (compactLandscape) await expect(navigation).toBeHidden();
    else await expect(navigation).toBeVisible();
    const [whisperBox, navigationBox] = await Promise.all([
        whisper.boundingBox(),
        navigation.boundingBox(),
    ]);
    expect(whisperBox).not.toBeNull();
    if (!compactLandscape) expect(navigationBox).not.toBeNull();
    expect(whisperBox!.y + whisperBox!.height).toBeLessThanOrEqual(navigationBox?.y ?? viewport!.height);
    expect(whisperBox!.x).toBeGreaterThanOrEqual(0);
    expect(whisperBox!.x + whisperBox!.width).toBeLessThanOrEqual(viewport!.width);
    if (compact) await whisper.tap({ trial: true });
    else expect(whisperBox!.width).toBeGreaterThanOrEqual(Math.min(440, viewport!.width - 30));
    const tip = page.locator('.screen-hint-battle-trigger');
    await expect(tip).toBeVisible();
    const tipBox = await tip.boundingBox();
    expect(tipBox).not.toBeNull();
    const overlapArea = (box: NonNullable<typeof whisperBox>) => {
        const width = Math.max(0, Math.min(whisperBox!.x + whisperBox!.width, box.x + box.width) - Math.max(whisperBox!.x, box.x));
        const height = Math.max(0, Math.min(whisperBox!.y + whisperBox!.height, box.y + box.height) - Math.max(whisperBox!.y, box.y));
        return width * height;
    };
    expect(overlapArea(tipBox!), "The whisper must leave the contextual tip unobstructed").toBe(0);
    const regions = page.locator(".wm-village-chip");
    await expect(regions).toHaveCount(6);
    for (const region of await regions.all()) {
        const regionBox = await region.boundingBox();
        expect(regionBox).not.toBeNull();
        expect(overlapArea(regionBox!), "The whisper must leave all six region buttons unobstructed").toBe(0);
    }
}

async function openCurrentSectorForMobileFieldWork(page: Page) {
    if ((page.viewportSize()?.width ?? 1000) >= 980) return;
    // The compact atlas contains the map and its region controls. Personal
    // field work remains in the current sector, reached through its real Back
    // action; returning there must not submit another travel request.
    const atlas = page.locator(".world-atlas-card");
    const returnToSector = atlas.getByRole("button", { name: /Return to Sector 1$/ });
    const journal = page.getByRole("complementary", { name: "Personal quest" });
    const retry = page.getByRole("button", { name: "Retry journey load", exact: true });
    await expect.poll(async () => await returnToSector.isVisible()
        || await journal.isVisible() || await retry.isVisible()).toBe(true);
    if (await returnToSector.isVisible()) {
        await returnToSector.click();
        await expect(atlas).toHaveCount(0);
    }
}

async function advanceUntil(novel: Locator, target: Locator) {
    for (let step = 0; step < 12 && !(await target.isVisible()); step += 1) {
        await novel.getByRole("button", { name: "Next", exact: true }).click();
    }
    await expect(target).toBeVisible();
}

async function expectHeadingInView(page: Page, heading: Locator) {
    await expect(heading).toBeVisible();
    const [box, viewport, visibleInsets] = await Promise.all([
        heading.boundingBox(),
        visiblePageSize(page),
        page.evaluate(() => {
            const hud = document.querySelector<HTMLElement>('.mobile-top-hud');
            const content = document.querySelector<HTMLElement>('main.center-game');
            return {
                contentTop: content?.getBoundingClientRect().top ?? 0,
                hudBottom: hud && getComputedStyle(hud).display !== 'none' ? hud.getBoundingClientRect().bottom : 0,
            };
        }),
    ]);
    expect(box).not.toBeNull();
    expect(viewport).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(Math.max(0, visibleInsets.contentTop, visibleInsets.hudBottom));
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height);
}

test("a road-story content outage keeps choices closed until an explicit retry succeeds", async ({ page }, testInfo) => {
    test.skip(!["chromium-desktop", "chromium-mobile"].includes(testInfo.project.name), "desktop and phone certify story content recovery");
    await configureReader(page);
    const runtime = await installFieldRuntime(page);
    let unavailable = true;
    let attempts = 0;
    await page.route("**/assets/road-events-*.json*", async (route) => {
        attempts += 1;
        if (unavailable) await route.fulfill({ status: 503, body: "Temporary content outage" });
        else await route.continue();
    });
    await page.goto("/#/worldMap", { waitUntil: "domcontentloaded" });
    await openCurrentSectorForMobileFieldWork(page);
    const retry = page.getByRole("button", { name: "Retry journey load", exact: true });
    await expect(retry).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("complementary", { name: "Personal quest" })).toHaveCount(0);
    expect(attempts).toBe(3);
    expect(runtime.fieldAttempts()).toBe(0);
    unavailable = false;
    await retry.click();
    await expect(retry).toHaveCount(0);
    await openCurrentSectorForMobileFieldWork(page);
    await expect(page.getByRole("complementary", { name: "Personal quest" })).toContainText("Kesa's Marker");
    expect(attempts).toBe(4);
    expect(runtime.fieldAttempts()).toBe(0);
});

// Mirrored from shared/wanderer-roster.ts rather than imported (see the same
// note in adaptive-shell.spec.ts: that module reaches sideways to
// `./sector-geo.js`, which the Playwright runner's TypeScript resolution
// refuses). shared/wanderer-roster.test.ts pins both values on the source side.
const WANDERER_BUCKET_MS = 6 * 60 * 60 * 1000;
const WANDERER_MAX_INDEX = 1;
// The after-dark night ninja slot. Seeded too, so a run that lands on in-world
// night still finds a quiet road.
const WANDERER_NIGHT_INDEX = WANDERER_MAX_INDEX + 1;
// The angler/miner and rift-creature slots sit above it (shared/wanderer-extra-slots.ts).
const WANDERER_LAST_INDEX = WANDERER_NIGHT_INDEX + 2;

/**
 * Keep the road empty for a field-work run.
 *
 * The sector's natural cast is shared world state rolled per (sector, 6h
 * bucket), and its bandit archetype HUNTS: it paths to the player and opens a
 * blocking Fight/Flee encounter by itself (SectorWanderer -> onEngage), no click
 * needed. A run that is slow enough after the reload -- a loaded CI runner --
 * then finds that aria-modal scrim over the journal and every click on it
 * fails with "intercepts pointer events", on whichever step the bandit arrives
 * (seen on main CI 2026-09-06: "Genta Red-Sash -- encounter"). The supported
 * way to keep an NPC off the road is its own anti-farm cooldown, which the
 * sector floor honours as real character state; seeding the whole roster for
 * the neighbouring buckets too covers a run that straddles a boundary.
 */
function quietRoadCooldowns(sector: number, now = Date.now()): Record<string, number> {
    const expiry = now + 30 * 24 * 60 * 60 * 1000;
    const cooldowns: Record<string, number> = {};
    for (const offset of [-1, 0, 1]) {
        const bucket = Math.floor(now / WANDERER_BUCKET_MS) + offset;
        for (let index = 0; index <= WANDERER_LAST_INDEX; index++) {
            cooldowns[`w-${sector}-${bucket}-${index}`] = expiry;
        }
    }
    return cooldowns;
}

async function installFieldRuntime(page: Page, firstFieldResult: "temporary-error" | "stale-success" = "temporary-error") {
    const initial = uiAuditSave();
    const emptyProgress: FieldProgress = { version: 1, visits: [] };
    initial.currentSector = 1;
    initial.currentBiome = "coast";
    initial.seenHints = ["worldMap"];
    initial.triggeredEvents = [
        ...(initial.triggeredEvents as string[]),
        "story-interlude-stormveil-village-88",
        "story-interlude-stormveil-village-92",
    ];
    initial.character = {
        ...initial.character,
        activeStoryReckoning: {
            id: QUEST_ID,
            stage: "task",
            metric: "totalTilesExplored",
            baseline: 120,
            target: 12,
            dropItemId: "event-kesa-marker",
            fieldWork: emptyProgress,
        },
        storyFieldRecords: { [QUEST_ID]: emptyProgress },
        // The road NPCs are shared world state, not a per-device toggle; their
        // own cooldown is what keeps a bandit from walking up and parking a
        // modal over the journal mid-test. See quietRoadCooldowns. The run stays
        // in sector 1; sector 2 is the next objective, seeded in case a future
        // step travels there.
        wandererCooldowns: { ...quietRoadCooldowns(1), ...quietRoadCooldowns(2) },
    };

    await installUiAuditRuntime(page, initial);
    let save: UiAuditSave = structuredClone(initial);
    let saveVersion = 7;
    let fieldAttempts = 0;
    let abandonAttempts = 0;
    const fieldBodies: Record<string, unknown>[] = [];

    // These handlers are registered after the shared audit runtime, so they
    // provide the two pieces this scenario needs: durable choice authority and
    // a save GET that returns that authority again after a browser reload.
    await page.route("**/api/save/**", async (route) => {
        const request = route.request();
        if (new URL(request.url()).pathname.toLowerCase() !== "/api/save/auditninja") return route.fallback();
        if (request.method() === "GET") return json(route, { ...save, _saveVersion: saveVersion });

        const incoming = request.postDataJSON() as UiAuditSave;
        const authoritative = save.character ?? {};
        save = {
            ...incoming,
            character: {
                ...(incoming.character ?? {}),
                activeStoryReckoning: authoritative.activeStoryReckoning,
                storyFieldRecords: authoritative.storyFieldRecords,
                storyTraits: authoritative.storyTraits,
            },
        };
        delete save._baseSaveVersion;
        delete save._saveVersion;
        delete save._saveAt;
        saveVersion += 1;
        return json(route, { ok: true, _saveVersion: saveVersion });
    });

    await page.route("**/api/sector/story-reckoning", async (route) => {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        if (body.action === "abandon") {
            abandonAttempts += 1;
            const current = save.character ?? {};
            const task = current.activeStoryReckoning as { stage: string; baseline: number };
            expect(body).toMatchObject({ questId: QUEST_ID, stage: task.stage, baseline: task.baseline });
            const character = { ...current, activeStoryReckoning: null };
            save = { ...save, character };
            saveVersion += 1;
            return json(route, { ok: true, character, _saveVersion: saveVersion });
        }
        if (body.action !== "field-act") return route.fallback();
        fieldAttempts += 1;
        fieldBodies.push(body);
        const current = save.character ?? {};
        const recorded = ((current.storyFieldRecords as Record<string, FieldProgress> | undefined)?.[QUEST_ID]?.visits ?? [])
            .some((visit) => visit.pointId === START_POINT && visit.choiceId === START_CHOICE);
        if (recorded) return json(route, {
            ok: true, replayed: true, complete: false,
            activeStoryReckoning: current.activeStoryReckoning, character: current, _saveVersion: saveVersion,
        });
        if (fieldAttempts === 1 && firstFieldResult === "temporary-error") return json(route, { error: "Temporary field ledger outage" }, 503);

        const progress: FieldProgress = { version: 1, visits: [{ pointId: START_POINT, choiceId: START_CHOICE }] };
        const activeStoryReckoning = {
            ...(current.activeStoryReckoning as Record<string, unknown>),
            fieldWork: progress,
        };
        const character = {
            ...current,
            activeStoryReckoning,
            storyFieldRecords: { [QUEST_ID]: progress },
            storyTraits: (current.storyTraits as string[]).filter((trait) => !trait.startsWith("sf-")),
        };
        save = { ...save, character };
        saveVersion += 1;
        return json(route, {
            ok: true,
            complete: false,
            activeStoryReckoning,
            character,
            _saveVersion: firstFieldResult === "stale-success" && fieldAttempts === 1 ? 1 : saveVersion,
        });
    });

    return {
        fieldAttempts: () => fieldAttempts,
        fieldBodies: () => fieldBodies,
        abandonAttempts: () => abandonAttempts,
        setReturnStage: () => {
            const progress: FieldProgress = { version: 1, visits: [
                { pointId: START_POINT, choiceId: START_CHOICE },
                { pointId: "sv-broken-cable-span", choiceId: "sv-broken-cable-span-continue" },
                { pointId: "sv-signal-cairn", choiceId: "sv-signal-cairn-recover" },
            ] };
            const current = save.character ?? {};
            save = { ...save, character: {
                ...current,
                activeStoryReckoning: { id: QUEST_ID, stage: "return", metric: "totalTilesExplored", baseline: 120, target: 12, dropItemId: "event-kesa-marker", fieldWork: progress },
                storyFieldRecords: { [QUEST_ID]: progress },
            } };
            saveVersion += 1;
        },
    };
}

async function abandonFromJournal(page: Page) {
    const journal = page.getByRole("complementary", { name: "Personal quest" });
    await openJournal(journal);
    await journal.getByRole("button", { name: "Abandon reckoning" }).click();
    const confirmation = page.getByRole("alertdialog", { name: "Confirm" });
    await expect(confirmation).toContainText("progress and recovered keepsake will remain");
    await confirmation.getByRole("button", { name: "Abandon", exact: true }).click();
    await expect(journal.getByRole("button", { name: "Abandon reckoning" })).toHaveCount(0);
}

async function openJournal(journal: Locator) {
    if (await journal.locator('.story-field-journal-disclosure').getAttribute('open') === null) {
        await journal.locator('.story-field-journal-toggle').click();
    }
}

test("the personal quest opens over the map without moving or resizing it", async ({ page }, testInfo) => {
    test.skip(!["chromium-desktop", "chromium-mobile"].includes(testInfo.project.name), "desktop and phone certify the map overlay");
    await configureReader(page);
    await installFieldRuntime(page);
    await page.goto("/#/worldMap", { waitUntil: "networkidle" });
    await openCurrentSectorForMobileFieldWork(page);

    const journal = page.getByRole("complementary", { name: "Personal quest" });
    await expect(journal).toBeVisible();
    const map = page.locator('.sector-image-map, .world-atlas-frame').filter({ has: journal });
    await expect(map).toHaveCount(1);
    const closedMap = await map.boundingBox();
    const closedJournal = await journal.boundingBox();
    expect(closedMap).not.toBeNull();
    expect(closedJournal!.height).toBeLessThanOrEqual(72);
    await page.screenshot({ path: testInfo.outputPath('quest-collapsed.png') });

    await journal.locator('.story-field-journal-toggle').focus();
    await page.keyboard.press('Enter');
    await expect(journal.getByRole('button', { name: 'Show destination' })).toBeVisible();
    const openMap = await map.boundingBox();
    expect(openMap).toEqual(closedMap);
    const journalBounds = await journal.boundingBox();
    expect(journalBounds!.width).toBeLessThanOrEqual(320);
    expect(journalBounds!.x).toBeGreaterThanOrEqual(openMap!.x);
    expect(journalBounds!.y).toBeGreaterThanOrEqual(openMap!.y);
    expect(journalBounds!.x + journalBounds!.width).toBeLessThanOrEqual(openMap!.x + openMap!.width);
    expect(journalBounds!.y + journalBounds!.height).toBeLessThanOrEqual(openMap!.y + openMap!.height);
    await page.screenshot({ path: testInfo.outputPath('quest-expanded.png') });

    await journal.locator('.story-field-journal-toggle').click();
    await expect(journal.getByRole('button', { name: 'Show destination' })).toBeHidden();
    expect(await map.boundingBox()).toEqual(closedMap);
    await openJournal(journal);
    await journal.getByRole('button', { name: 'Show destination' }).click();
    const sectorMap = page.locator('.sector-image-map');
    await expect(sectorMap).toBeVisible();
    const sectorJournal = sectorMap.getByRole('complementary', { name: 'Personal quest' });
    await expect(sectorJournal).toBeVisible();
    const sectorBounds = await sectorMap.boundingBox();
    await openJournal(sectorJournal);
    expect(await sectorMap.boundingBox()).toEqual(sectorBounds);
    const roadBook=page.locator('.sector-building-work-chip');
    await expect(roadBook).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('sector-quest-expanded.png') });
    await sectorJournal.locator('.story-field-journal-toggle').click();
    expect(await sectorMap.boundingBox()).toEqual(sectorBounds);
    await expect(roadBook).toBeVisible();
    const journalRect=await sectorJournal.boundingBox(),bookRect=await roadBook.boundingBox();
    expect(journalRect&&bookRect&&journalRect.x<bookRect.x+bookRect.width&&journalRect.x+journalRect.width>bookRect.x&&journalRect.y<bookRect.y+bookRect.height&&journalRect.y+journalRect.height>bookRect.y).toBe(false);
    await page.screenshot({ path: testInfo.outputPath('sector-quest-collapsed.png') });
});

test("a level 45 road message clears the map controls in both phone orientations", async ({ page }, testInfo) => {
    test.skip(!["chromium-mobile", "webkit-mobile"].includes(testInfo.project.name), "mobile map controls");
    const initial = uiAuditSave();
    initial.currentSector = 1;
    initial.currentBiome = "coast";
    initial.seenHints = ["worldMap"];
    initial.character = {
        ...initial.character,
        level: 45,
        wandererCooldowns: { ...quietRoadCooldowns(1), ...quietRoadCooldowns(2) },
    };
    await configureReader(page);
    await installUiAuditRuntime(page, initial);
    await page.goto("/#/worldMap", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".world-atlas-frame")).toBeVisible({ timeout: 45_000 });
    await expectMobileWhisperAboveNavigation(page);
    await page.screenshot({ path: testInfo.outputPath('field-whisper.png') });
    const portrait = page.viewportSize()!;
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator(".world-atlas-frame")).toHaveAttribute("data-wm-layout", "wide");
    await expect(async () => expectMobileWhisperAboveNavigation(page)).toPass({ timeout: 3000 });
    await page.screenshot({ path: testInfo.outputPath('field-whisper-landscape.png') });
    await page.setViewportSize(portrait);
    await expect(page.locator(".world-atlas-frame")).toHaveAttribute("data-wm-layout", "stacked");
});

test("field work saves a route choice, resumes its next objective, and replays history read-only", async ({ page }, testInfo) => {
    test.skip(!["chromium-desktop", "chromium-mobile", "webkit-mobile"].includes(testInfo.project.name), "covered in desktop/mobile Chromium and mobile Safari");
    await configureReader(page);
    const runtime = await installFieldRuntime(page);
    await page.goto("/#/worldMap", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".world-atlas-frame")).toBeVisible({ timeout: 45_000 });

    // Discovery hints retire at level 50. The quest save is already level 85.
    await expect(page.locator(".wm-road-note, .sage-whisper")).toHaveCount(0);
    await openCurrentSectorForMobileFieldWork(page);

    const journal = page.getByRole("complementary", { name: "Personal quest" });
    await expect(journal).toBeVisible();
    await expect(journal).toContainText("Kesa's Marker");
    await expect(journal).toContainText("Ridge Gate · Sector 1");
    await openJournal(journal);
    await journal.getByRole("button", { name: "Explore Ridge Gate" }).click();

    const novel = page.locator(".visual-novel.admin-vn-play");
    const openingHeading = novel.getByRole("heading", { level: 2, name: "Two Ways Up" });
    await expectHeadingInView(page, openingHeading);
    const highLine = novel.getByRole("button", { name: /Take the high line/ });
    await advanceUntil(novel, highLine);
    await expect(highLine).toBeEnabled();
    await highLine.click();

    const failure = page.locator(".story-field-status");
    await expect(failure).toContainText("Your choice could not be saved");
    await expect(novel).toBeVisible();
    expect(runtime.fieldAttempts()).toBe(1);
    await failure.getByRole("button", { name: "Retry", exact: true }).click();

    await expect(novel).toHaveCount(0);
    await expect(journal).toContainText("Rig the crossing with Mira's dry coil.");
    await expect(journal).toContainText("Broken Cable Span · Sector 2");
    await openJournal(journal);
    expect(runtime.fieldAttempts()).toBe(2);
    expect(runtime.fieldBodies()).toEqual([
        { action: "field-act", playerName: "AuditNinja", questId: QUEST_ID, pointId: START_POINT, choiceId: START_CHOICE },
        { action: "field-act", playerName: "AuditNinja", questId: QUEST_ID, pointId: START_POINT, choiceId: START_CHOICE },
    ]);
    await page.screenshot({ path: testInfo.outputPath('field-objective.png') });

    if ((page.viewportSize()?.width ?? 1000) <= 480) {
        const layout = await journal.evaluate((element) => {
            const box = element.getBoundingClientRect();
            const buttons = [...element.querySelectorAll("button")]
                .map((button) => button.getBoundingClientRect())
                .filter((button) => button.width > 0 && button.height > 0);
            return {
                left: box.left,
                right: box.right,
                viewport: window.innerWidth,
                minimumButtonHeight: Math.min(...buttons.map((button) => button.height)),
            };
        });
        expect(layout.left).toBeGreaterThanOrEqual(0);
        expect(layout.right).toBeLessThanOrEqual(layout.viewport);
        expect(layout.minimumButtonHeight).toBeGreaterThanOrEqual(44);
    }

    await page.reload({ waitUntil: "networkidle" });
    await openCurrentSectorForMobileFieldWork(page);
    const restoredJournal = page.getByRole("complementary", { name: "Personal quest" });
    await expect(restoredJournal).toContainText("Broken Cable Span · Sector 2");
    await openJournal(restoredJournal);
    await restoredJournal.getByText("Your route so far", { exact: true }).click();
    await restoredJournal.getByRole("button", { name: "Ridge Gate", exact: true }).click();

    await expectHeadingInView(page, novel.getByRole("heading", { level: 2, name: "Two Ways Up" }));
    await expect(novel.getByRole("button", { name: /Take the high line/ })).toHaveCount(0);
    await expect(novel.getByRole("button", { name: /^Battle in/ })).toHaveCount(0);
    await expect(novel.getByRole("button", { name: /Claim reward/ })).toHaveCount(0);
    if ((page.viewportSize()?.width ?? 1000) <= 480) {
        const next = novel.getByRole("button", { name: "Next", exact: true });
        const hint = page.locator(".screen-hint-battle-trigger");
        await expect(next).toBeVisible();
        if (await hint.isVisible()) {
            const nextBox = await next.boundingBox();
            const hintBox = await hint.boundingBox();
            expect(nextBox).not.toBeNull();
            expect(hintBox).not.toBeNull();
            const overlapWidth = Math.max(0, Math.min(nextBox!.x + nextBox!.width, hintBox!.x + hintBox!.width) - Math.max(nextBox!.x, hintBox!.x));
            const overlapHeight = Math.max(0, Math.min(nextBox!.y + nextBox!.height, hintBox!.y + hintBox!.height) - Math.max(nextBox!.y, hintBox!.y));
            expect(overlapWidth * overlapHeight, "The contextual tip must leave Next unobstructed").toBe(0);
        }
    }
    await advanceUntil(novel, novel.getByText(`Your choice: Take the high line. Trust the cable and reach the signal cairn before the rain.`, { exact: true }));
    await expectHeadingInView(page, novel.getByRole("heading", { level: 2, name: "Your Recorded Choice" }));
    await expect(novel.getByText("Your choice: Take the picker road. Reset the public storm rail and ask where the pieces went.", { exact: true })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('field-history.png') });
    expect(runtime.fieldAttempts()).toBe(2);
});

test("the journal can abandon an opening or return-stage field reckoning", async ({ page }, testInfo) => {
    test.skip(!["chromium-desktop", "chromium-mobile"].includes(testInfo.project.name), "covered at desktop and mobile widths in Chromium");
    await configureReader(page);
    const runtime = await installFieldRuntime(page);
    await page.goto("/#/worldMap", { waitUntil: "networkidle" });
    await openCurrentSectorForMobileFieldWork(page);

    await expect(page.getByRole("complementary", { name: "Personal quest" })).toContainText("Ridge Gate · Sector 1");
    await abandonFromJournal(page);
    expect(runtime.abandonAttempts()).toBe(1);

    runtime.setReturnStage();
    await page.reload({ waitUntil: "networkidle" });
    await openCurrentSectorForMobileFieldWork(page);
    const returned = page.getByRole("complementary", { name: "Personal quest" });
    await expect(returned).toContainText("Return to Mira Volt at the village outskirts.");
    await abandonFromJournal(page);
    expect(runtime.abandonAttempts()).toBe(2);
});

test("a stale successful field response stays open until same-choice replay is adopted", async ({ page }, testInfo) => {
    test.skip(!["chromium-desktop", "chromium-mobile", "webkit-mobile"].includes(testInfo.project.name), "covered in desktop/mobile Chromium and mobile Safari");
    await configureReader(page);
    const runtime = await installFieldRuntime(page, "stale-success");
    await page.goto("/#/worldMap", { waitUntil: "networkidle" });
    await openCurrentSectorForMobileFieldWork(page);

    const journal = page.getByRole("complementary", { name: "Personal quest" });
    await openJournal(journal);
    await journal.getByRole("button", { name: "Explore Ridge Gate" }).click();
    const novel = page.locator(".visual-novel.admin-vn-play");
    const highLine = novel.getByRole("button", { name: /Take the high line/ });
    await advanceUntil(novel, highLine);
    await highLine.click();

    const recovery = page.locator(".story-field-status");
    await expect(recovery).toContainText("Your choice was saved, but this screen could not refresh");
    await expect(novel).toBeVisible();
    expect(runtime.fieldAttempts()).toBe(1);
    await recovery.getByRole("button", { name: "Retry", exact: true }).click();

    await expect(novel).toHaveCount(0);
    await expect(journal).toContainText("Broken Cable Span · Sector 2");
    expect(runtime.fieldAttempts()).toBe(2);
    expect(runtime.fieldBodies()).toEqual([
        { action: "field-act", playerName: "AuditNinja", questId: QUEST_ID, pointId: START_POINT, choiceId: START_CHOICE },
        { action: "field-act", playerName: "AuditNinja", questId: QUEST_ID, pointId: START_POINT, choiceId: START_CHOICE },
    ]);
});
