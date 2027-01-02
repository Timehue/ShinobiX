import { expect, test, type Locator, type Page, type Route, type TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { LATEST_PATCH_NOTE } from "../src/data/patch-notes";
import { PUBLIC_CAPABILITY_IDS } from "../../shared/public-capabilities";
import { PET_TUTORIAL_LESSON_IDS } from "../../shared/pet-tutorial";
import { worldPositionModel } from "../../shared/continuous-world-layout";
import { visibleViewport } from "./helpers/visible-viewport";
import { gotoSettled, reloadSettled } from './helpers/network-settle';

/**
 * Assert an <img> ships full-resolution art, waiting for it to actually decode.
 *
 * `toBeVisible()` only requires a non-empty layout box; it does not wait for
 * the bytes. Reading `naturalWidth` straight afterwards therefore races the
 * decode, and these three assertions failed under load with
 * "Expected: >= 1200, Received: 0" while the art was perfectly intact — a
 * 209 KB WebP that had simply not finished decoding yet. CI never saw it
 * because it runs 2 workers per shard; a full local run uses many more.
 *
 * Polling `complete` is the same wait the rest of e2e/ already uses
 * (world-crisis, pet-home-visual, item-artwork-coverage). A genuinely broken
 * image still fails: it settles `complete === true` with `naturalWidth === 0`,
 * so the poll never reaches the floor and times out on the message below.
 */
async function expectDecodedArtAtLeast(art: Locator, minimumWidth: number, label: string) {
    await expect(art).toBeVisible();
    await expect
        .poll(
            () => art.evaluate((image: HTMLImageElement) => (image.complete ? image.naturalWidth : 0)),
            { message: `${label} must decode to at least ${minimumWidth}px wide — the full art, not a thumbnail` },
        )
        .toBeGreaterThanOrEqual(minimumWidth);
}

// Mirrored from shared/wanderer-roster.ts rather than imported: that module
// reaches sideways to `./sector-geo.js`, an extension the Playwright runner's
// TypeScript resolution refuses, so importing it fails collection outright.
// shared/wanderer-roster.test.ts pins both values on the source side.
const WANDERER_BUCKET_MS = 6 * 60 * 60 * 1000;
const WANDERER_MAX_INDEX = 1;
// The after-dark night ninja slot. Seeded too, so a run that lands on in-world
// night still finds a quiet road.
const WANDERER_NIGHT_INDEX = WANDERER_MAX_INDEX + 1;
// The angler/miner and rift-creature slots sit above it (shared/wanderer-extra-slots.ts).
const WANDERER_LAST_INDEX = WANDERER_NIGHT_INDEX + 2;

/**
 * Keep the road empty for the sector this fixture drops the player into.
 *
 * The bandit archetype WALKS AT YOU and opens a blocking Fight/Flee encounter
 * whose scrim then eats every click on the sector floor -- including Tomoe's
 * road prompt, which is what this file is here to certify. The cast is
 * deterministic per (sector, 6h bucket), so this is not flake that retries
 * away: it lands on whole runs whose bucket happened to roll a bandit.
 *
 * The supported way to keep an NPC off the road is its own anti-farm cooldown,
 * which is real character state the sector floor already honours. Neighbouring
 * buckets are seeded too because the page reads the bucket off `serverNow()`,
 * not this process's clock. Mirrors the same helper in adaptive-shell.spec.ts.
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

function json(route: Route, body: unknown, status = 200) {
    return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

function pet(id: string, name: string, element: string) {
    return {
        id,
        templateId: "rare-26",
        name,
        element,
        rarity: "rare",
        level: 45,
        xp: 0,
        maxLevel: 100,
        hp: 420,
        attack: 72,
        defense: 58,
        speed: 64,
        jutsus: [],
        unlockedForPve: true,
        trait: "Loyal",
        happiness: 88,
        origin: "wild",
        generation: 0,
        breedingUsesMax: 8,
        breedingUsesRemaining: 8,
    };
}

function character(completedLessonIds: string[] = []) {
    return {
        name: "PetMentorQA",
        village: "Ashen Leaf Village",
        specialty: "Ninjutsu",
        bloodline: "Inferno Cataclysm",
        level: 40,
        xp: 0,
        ryo: 50_000,
        bankRyo: 0,
        honorSeals: 0,
        auraDust: 0,
        auraSphereLevel: 1,
        fateShards: 0,
        hp: 1_000,
        maxHp: 1_000,
        chakra: 1_000,
        maxChakra: 1_000,
        stamina: 1_000,
        maxStamina: 1_000,
        rankTitle: "Jonin",
        storyProgress: 99,
        storyVillage: "Ashen Leaf Village",
        stats: {
            strength: 60, speed: 60, intelligence: 60, willpower: 60,
            bukijutsuOffense: 60, bukijutsuDefense: 60,
            taijutsuOffense: 60, taijutsuDefense: 60,
            genjutsuOffense: 60, genjutsuDefense: 60,
            ninjutsuOffense: 60, ninjutsuDefense: 60,
        },
        unspentStats: 0,
        equippedJutsuIds: [],
        inventory: [],
        equipment: {},
        jutsuMastery: [],
        pets: [
            pet("mentor-fire", "Ember Ocelot", "Fire"),
            pet("mentor-water", "Tideback Otter", "Water"),
            pet("mentor-wind", "Gale Heron", "Wind"),
            pet("mentor-earth", "Stoneback Tanuki", "Earth"),
        ],
        activePetId: "mentor-fire",
        tileCards: [],
        boneCharms: 0,
        auraStones: 0,
        mythicSeals: 0,
        totalPetWins: 27,
        dailyPetWins: 1,
        clanBattleContrib: 0,
        clanEventContrib: 0,
        clanMissionContrib: 0,
        villageUpgrades: {},
        onboardingStep: "done",
        examsPassed: ["genin", "chunin", "jonin"],
        profession: "petTamer",
        professionRank: 5,
        professionXp: 0,
        petTutorialProgress: { version: 1, completedLessonIds, lastSeenLevel: 0 },
    };
}

async function installApi(page: Page, currentSector = 0, completedLessonIds: string[] = []) {
    let saveVersion = 1;
    const worldModel = worldPositionModel();
    let worldCursor = worldModel.fallback(currentSector, 78), worldSequence = 0;
    const savedCharacter = { ...character(completedLessonIds), wandererCooldowns: quietRoadCooldowns(currentSector) };

    await page.addInitScript((patch) => {
        // WebKit rejects this large intercepted autosave before page.route can
        // fulfill it. Keep the UI test deterministic inside the page instead.
        let mockedSaveVersion = 1;
        const nativeFetch = window.fetch.bind(window);
        window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
            const requestUrl = typeof input === "string"
                ? input
                : input instanceof URL
                    ? input.href
                    : input.url;
            const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
            if (method === "POST" && new URL(requestUrl, window.location.href).pathname.toLowerCase() === "/api/save/petmentorqa") {
                mockedSaveVersion += 1;
                return new Response(JSON.stringify({ ok: true, _saveVersion: mockedSaveVersion }), {
                    status: 200,
                    headers: { "content-type": "application/json" },
                });
            }
            return nativeFetch(input, init);
        };
        for (let index = localStorage.length - 1; index >= 0; index -= 1) {
            const key = localStorage.key(index);
            if (key?.startsWith("ninjav-save-conflict-v1:")) localStorage.removeItem(key);
        }
        localStorage.setItem("ninjav-admin-build-v1", JSON.stringify({ currentAccountName: "PetMentorQA" }));
        localStorage.setItem("shinobix:activePlayerPersist", "PetMentorQA");
        localStorage.setItem("shinobix:activeTokenPersist", "qa-session-token");
        localStorage.setItem("shinobix:storage-notice-ack", "1");
        localStorage.setItem("villageView.v1", "menu");
        localStorage.setItem("dailyBriefing.seen.v1", new Date().toISOString().slice(0, 10));
        localStorage.setItem("patchNotes.lastSeenVersion.v1", patch);
    }, LATEST_PATCH_NOTE?.version ?? "");

    await page.route("**/api/**", async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname.toLowerCase();
        if (path === "/api/perf-beacon") return route.fulfill({ status: 204 });
        if (path === "/api/player/world-move") {
            // The map's startup `adopt` read is not a move.
            if (request.method() === "POST" && request.postDataJSON()?.action !== "adopt") {
                const body = request.postDataJSON(), cursor = worldModel.read(body.worldPosition);
                if (!cursor || body.expectedSequence !== worldSequence)
                    return json(route, { ok: false, sequence: worldSequence, worldPosition: worldCursor }, 409);
                worldCursor = cursor; worldSequence++;
                currentSector = worldModel.location(cursor).sector;
            }
            const location = worldCursor ? worldModel.location(worldCursor) : { sector: currentSector, tile: 78 };
            return json(route, { ok: true, adopted: true, ...location, sequence: worldSequence, worldPosition: worldCursor, players: [] });
        }
        if (path === "/api/player/capabilities") {
            return json(route, {
                ok: true,
                capabilities: Object.fromEntries(PUBLIC_CAPABILITY_IDS.map((id) => [
                    id,
                    { state: "available", reason: "available" },
                ])),
            });
        }
        if (path === "/api/save/petmentorqa") {
            if (request.method() === "GET") {
                return json(route, {
                    character: savedCharacter,
                    currentBiome: "forest",
                    currentSector,
                    currentTile: worldCursor ? worldModel.location(worldCursor).tile : 78,
                    acceptedMissionIds: [],
                    missionProgress: {},
                    triggeredEvents: [
                        "builtin-awakening-lv2",
                        "builtin-aura-sphere-lv9",
                        "story-interlude-ashen-leaf-village-20",
                        "story-interlude-ashen-leaf-village-30",
                        "story-interlude-ashen-leaf-village-42",
                        "story-interlude-ashen-leaf-village-58",
                        "story-interlude-ashen-leaf-village-70",
                        "story-interlude-ashen-leaf-village-80",
                    ],
                    _saveVersion: saveVersion,
                });
            }
            saveVersion += 1;
            return json(route, { ok: true, _saveVersion: saveVersion });
        }
        if (path === "/api/pet/warfront-start") {
            const body = request.postDataJSON() as { resumeOnly?: boolean };
            if (body.resumeOnly) return route.fulfill({ status: 204 });
        }
        if (path === "/api/battle-lock") return json(route, { lock: null });
        return json(route, {
            ok: true,
            players: [],
            images: {},
            categories: {},
            ladder: [],
            leaderboard: [],
            announcements: [],
            eras: [],
            entries: [],
            wars: [],
        });
    });
}

async function openArena(page: Page) {
    await page.goto("/#/village", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Enter Pet Home" }).click();
    await expect(page.getByRole("heading", { name: "Your Companions", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Pet Arena" }).click();
    await expect(page.getByRole("heading", { name: "Pet Colosseum", exact: true })).toBeVisible();
    await expect(page.locator(".session-restore-overlay")).toHaveCount(0);
}

async function assertFitsViewport(page: Page) {
    const dialog = page.getByRole("dialog", { name: "Tamer Tomoe & Kuro" });
    const bounds = await dialog.boundingBox();
    const viewport = await visibleViewport(page);
    expect(bounds).not.toBeNull();
    expect(viewport).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(viewport.left);
    expect(bounds!.y).toBeGreaterThanOrEqual(viewport.top);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.left + viewport.width + 1);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.top + viewport.height + 1);
    expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(viewport.layoutWidth);
}

test("Tomoe and Kuro wait in Blossom Grove while a paced lesson is ready", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "the road behavior only needs one browser certification");
    await installApi(page, 11);
    await page.goto("/#/worldMap", { waitUntil: "networkidle" });
    await page.reload({ waitUntil: "networkidle" });

    const tomoe = page.locator('.sector-wanderer-figure[aria-label^="Tamer Tomoe"]');
    await expect(tomoe).toHaveCount(1);
    await expect(tomoe).toBeVisible();
    await expect(tomoe).toHaveAttribute("data-npc-look", "pet-mentor-tomoe");
    await expect(tomoe.locator(".tomoe-companion")).toHaveCSS("animation-name", "none");
    const roadPrompt = page.getByRole("button", { name: /Tamer Tomoe & Kuro/ });
    await expect(roadPrompt).toBeVisible();
    const roadArt = roadPrompt.locator("img");
    await expectDecodedArtAtLeast(roadArt, 700, "the road prompt portrait");
    const roadAccessibility = await new AxeBuilder({ page })
        .include(".pet-mentor-road-prompt")
        .withTags(["wcag2a", "wcag2aa", "wcag2aaa", "wcag21a", "wcag21aa"])
        .analyze();
    expect(roadAccessibility.violations).toEqual([]);
    await roadPrompt.focus();
    await expect(roadPrompt).toBeFocused();
    await page.screenshot({
        path: testInfo.outputPath("tomoe-road-encounter.png"),
        fullPage: true,
        animations: "disabled",
    });
    await roadPrompt.click();
    await expect(page.getByRole("dialog", { name: "Tamer Tomoe & Kuro" })).toBeVisible();
});

test.describe("Tomoe's training patch", () => {
    test.use({ contextOptions: { reducedMotion: 'no-preference' } });
    test("Kuro shares one local conversation with the lesson and the Colosseum quest", async ({ page }, info) => {
        test.skip(!info.project.name.startsWith("chromium-"), "desktop and touch movement checks");
        test.setTimeout(100_000);
        await installApi(page, 11);
        await page.addInitScript(() => localStorage.setItem('legacyRumors.seen.v1:petmentorqa', JSON.stringify([10, 20, 30, 40, 45])));
        await gotoSettled(page, '/#/worldMap');
        await reloadSettled(page);
        const mentor = page.locator('[data-npc-look="pet-mentor-tomoe"]');
        await expect(mentor).toHaveCount(1);
        // The front artwork loads independently of the walking views. The
        // gesture is paint only. Kuro must keep the same usable hit target.
        const gesture = mentor.locator('canvas.post-gesture');
        await expect(gesture).toHaveCSS('pointer-events', 'none');
        await expect.poll(() => gesture.evaluate(node => !!node.style.getPropertyValue('--post-height')), { timeout: 15_000 }).toBe(true);
        const kuro = mentor.locator('.tomoe-companion');
        await expect(kuro).toBeVisible();
        const label = mentor.locator('.sector-wanderer-label');
        await expect(label).toContainText("Tamer Tomoe");
        await expect(label.locator('.npc-quest-marker')).toBeVisible();
        expect(await label.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
        await expect.poll(() => kuro.evaluate(el => getComputedStyle(el).animationName)).toMatch(/^kuro-(listens|walks)$/);
        await expect.poll(() => kuro.evaluate(el => {
            const image = new Image();
            image.src = getComputedStyle(el).backgroundImage.split('"')[1];
            return image.decode().then(() => image.naturalWidth, () => 0);
        })).toBeGreaterThanOrEqual(160);
        await page.locator('.continuous-world-map').screenshot({ path: info.outputPath("tomoe-and-kuro.png") });
        // A moving world actor can be between animation frames when touched.
        const bounds = (await kuro.boundingBox())!;
        const point = [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2] as const;
        if (info.project.use.hasTouch) await page.touchscreen.tap(...point);
        else await page.mouse.click(...point);
        const conversation = page.getByRole("dialog", { name: /Tamer Tomoe.*encounter/ });
        await expect(conversation.getByRole("button", { name: "Begin epic" })).toBeVisible();
        await expect(conversation).toContainText("The Colosseum Gauntlet");
        await conversation.getByRole("button", { name: "Study with Tomoe" }).click();
        await expect(page.getByRole("dialog", { name: "Tamer Tomoe & Kuro" })).toBeVisible();
    });
});

test("an unlocked lesson stays in the grove while Ihara waits at the Record House", async ({ page }, info) => {
    test.skip(info.project.name !== "chromium-desktop", "one field visit checks both contacts");
    await installApi(page, 50);
    await page.addInitScript(() => localStorage.setItem('legacyRumors.seen.v1:petmentorqa', JSON.stringify([10, 20, 30, 40, 45])));
    await gotoSettled(page, '/#/worldMap');
    await reloadSettled(page);
    await expect(page.locator('.sector-wanderer-label').filter({ hasText: "Scribe Ihara" })).toBeVisible();
    await expect(page.locator('.sector-wanderer-label').filter({ hasText: "Tamer Tomoe" })).toHaveCount(0);
    await expect(page.locator(".pet-mentor-road-prompt")).toHaveCount(0);
    await page.getByRole('button', { name: /^Sector info/ }).click();
    await page.getByRole('button', { name: 'Find people', exact: true }).click();
    const finder = page.getByRole('dialog', { name: 'Find people' });
    const tomoe = finder.getByRole('button', { name: /Tamer Tomoe/ });
    await expect(tomoe).toHaveCount(1);
    await expect(tomoe).toContainText('(11)');
    await expect(tomoe).toContainText('Travel here');
    await expect(finder.getByRole('button', { name: /Scribe Ihara/ })).toContainText('Talk here');
});

test("the home atlas opens a local conversation without a second search", async ({ page }, info) => {
    test.skip(!info.project.name.startsWith("chromium-"), "desktop and touch atlas controls");
    await installApi(page, 11);
    await page.addInitScript(() => localStorage.setItem('legacyRumors.seen.v1:petmentorqa', JSON.stringify([10, 20, 30, 40, 45])));
    await gotoSettled(page, '/#/worldMap');
    const enter = page.getByRole('button', { name: 'Enter World Map' });
    if (await enter.isVisible()) await enter.click();
    await page.locator(".world-atlas-card").getByRole("button", { name: "Find people" }).click();
    const tomoe = page.getByRole("dialog", { name: "Find people" }).getByRole("button", { name: /Tamer Tomoe/ });
    await expect(tomoe).toContainText("Talk here");
    await tomoe.click();
    await expect(page.getByRole("dialog", { name: /Tamer Tomoe.*encounter/ }).getByRole("button", { name: "Study with Tomoe" })).toBeVisible();
});

test("Find people offers one conversation for Tomoe's local lessons and epic", async ({ page }, info) => {
    test.skip(!info.project.name.startsWith("chromium-"), "desktop and touch sector controls");
    await installApi(page, 11);
    await page.addInitScript(() => localStorage.setItem('legacyRumors.seen.v1:petmentorqa', JSON.stringify([10, 20, 30, 40, 45])));
    await gotoSettled(page, '/#/worldMap');
    await reloadSettled(page);
    await page.getByRole('button', { name: /^Sector info/ }).click();
    await page.getByRole('button', { name: 'Find people', exact: true }).click();
    const finder = page.getByRole('dialog', { name: 'Find people' });
    const tomoe = finder.getByRole('button', { name: /Tamer Tomoe/ });
    await expect(tomoe).toHaveCount(1);
    await expect(tomoe).toContainText('Talk here');
    await page.screenshot({ path: info.outputPath('find-people.png') });
    await expect.poll(() => finder.evaluate(node => node.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(finder).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Sector info/ })).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Find people', exact: true }).click();
    await tomoe.click();
    await expect(finder).toHaveCount(0);
    const conversation = page.getByRole('dialog', { name: /Tamer Tomoe.*encounter/ });
    await expect(conversation.getByRole('button', { name: 'Study with Tomoe' })).toBeVisible();
    await expect(conversation.getByRole('button', { name: 'Begin epic' })).toBeVisible();
});

test("the field lesson notice collapses without activating Study or moving the camera", async ({ page }, info) => {
    test.setTimeout(120_000);
    await installApi(page, 11);
    // This test targets Tomoe's controls; keep unrelated level-milestone whispers already heard.
    await page.addInitScript(() => localStorage.setItem('legacyRumors.seen.v1:petmentorqa', JSON.stringify([10, 20, 30, 40, 45])));
    await gotoSettled(page, '/#/worldMap');
    await reloadSettled(page);
    const action = page.getByRole('button', { name: /Tamer Tomoe & Kuro/ });
    const banner = page.locator('.pet-mentor-road-prompt');
    const canvas = page.locator('.continuous-world-map > canvas');
    await expect(action).toBeVisible();
    for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1366, 768]]) {
        await page.setViewportSize({ width, height });
        const collapse = page.getByRole('button', { name: 'Collapse field lesson notice' });
        const bounds = await collapse.boundingBox();
        expect(bounds!.width).toBeGreaterThanOrEqual(44);
        expect(bounds!.height).toBeGreaterThanOrEqual(44);
        if (width === 390 || width === 844) await page.screenshot({ path: info.outputPath(`field-notice-expanded-${width}.png`), fullPage: true });
        await collapse.click();
        const expand = page.getByRole('button', { name: 'Expand field lesson notice' });
        await expect(expand).toBeFocused();
        await expect(expand).toHaveAttribute('aria-expanded', 'false');
        await expect(action).toBeHidden();
        await expect(page.getByRole('dialog', { name: 'Tamer Tomoe & Kuro' })).toHaveCount(0);
        await expect(canvas).toHaveAttribute('data-world-x', /.+/);
        await expect(canvas).toHaveAttribute('data-world-y', /.+/);
        const cursor = await canvas.evaluate(element => [element.dataset.worldX, element.dataset.worldY]);
        await expand.press('d', { delay: 120 }); await expand.press('ArrowRight', { delay: 120 });
        expect(await canvas.evaluate(element => [element.dataset.worldX, element.dataset.worldY])).toEqual(cursor);
        const chip = await banner.boundingBox(), map = await page.locator('.continuous-world-map').boundingBox();
        expect(chip!.width).toBeLessThanOrEqual(56);
        expect(chip!.x).toBeGreaterThan(map!.x + map!.width / 2);
        expect(chip!.y + chip!.height).toBeLessThanOrEqual(map!.y + map!.height);
        await page.screenshot({ path: info.outputPath(`field-notice-collapsed-${width}.png`), fullPage: true });
        await expand.press('Enter');
        await expect(collapse).toBeFocused();
        await expect(action).toBeVisible();
    }
    await action.focus(); await action.press('Enter');
    const guide = page.getByRole('dialog', { name: 'Tamer Tomoe & Kuro' });
    await expect(guide).toBeVisible();
    while (await guide.getByRole('button', { name: /Next lesson page/ }).count()) await guide.getByRole('button', { name: /Next lesson page/ }).click();
    await guide.getByRole('button', { name: 'Complete lesson & continue' }).click();
    await guide.getByRole('button', { name: "Close Tomoe's field guide" }).click();
    await expect(action).toBeFocused();
    await expect(action).toBeVisible();
    const accessibility = await new AxeBuilder({ page }).include('.pet-mentor-road-prompt').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(accessibility.violations).toEqual([]);
});

test("Tomoe provides a complete, responsive seven-chapter pet battle course", async ({ page }, testInfo: TestInfo) => {
    // This visits lesson pages, decodes full-size art and runs axe. Keep the
    // individual assertions bounded while allowing the whole course workflow
    // to complete on WebKit alongside the full responsive suite.
    test.setTimeout(90_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await installApi(page);
    await openArena(page);
    const opener = page.getByRole("button", { name: "Open Tamer Tomoe's pet battle field guide" });
    await expect(opener).toBeVisible();
    expect(await opener.evaluate((button) => button.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    await opener.click();

    const guide = page.getByRole("dialog", { name: "Tamer Tomoe & Kuro" });
    await expect(guide).toBeVisible();
    await expect(guide.getByRole("heading", { name: "Tamer Tomoe & Kuro" })).toBeVisible();
    const prologueArt = guide.getByRole("img", { name: /Tomoe and Kuro studying a fresh trail/i });
    await expectDecodedArtAtLeast(prologueArt, 1200, "the prologue chronicle art");
    await expect(guide.getByText("A trail found at blue hour")).toBeVisible();
    const close = guide.getByRole("button", { name: "Close Tomoe's field guide" });
    await expect(close).toBeFocused();
    // The background is now outside the accessibility tree. Inspect its DOM
    // and require the ordinary role query to disappear until the guide closes.
    const backgroundOpener = page.getByRole("button", { name: "Open Tamer Tomoe's pet battle field guide", includeHidden: true });
    await expect.poll(() => backgroundOpener.evaluate(button => !!button.closest('[inert]'))).toBe(true);
    await expect(opener).toHaveCount(0);
    await page.keyboard.press('Shift+Tab');
    await expect(guide.getByRole('button', { name: /Next lesson page/ })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await expect(guide.getByRole("navigation", { name: "Pet battle lessons" }).getByRole("button")).toHaveCount(7);
    await expect(guide.getByText("0 / 7 lessons")).toBeVisible();
    await guide.getByRole("button", { name: "Page 2: Why Kuro carries two tails" }).click();
    await expect(guide.getByText(/born with one tail/i)).toBeVisible();
    await expect(guide.getByText(/no hidden stat bonus/i)).toBeVisible();
    const guideBounds = await guide.boundingBox();
    const curriculumBounds = await guide.getByRole("navigation", { name: "Pet battle lessons" }).boundingBox();
    const lessonBounds = await guide.locator(".pet-mentor-lesson").boundingBox();
    expect(guideBounds).not.toBeNull();
    expect(curriculumBounds).not.toBeNull();
    expect(lessonBounds).not.toBeNull();
    if (testInfo.project.name === "chromium-phone") {
        expect(curriculumBounds!.width).toBeGreaterThanOrEqual(guideBounds!.width - 2);
        expect(lessonBounds!.width).toBeGreaterThanOrEqual(guideBounds!.width - 2);
        expect(lessonBounds!.x).toBeLessThanOrEqual(guideBounds!.x + 1);
    }
    const guideAccessibility = await new AxeBuilder({ page })
        .include(".pet-mentor-modal")
        .withTags(["wcag2a", "wcag2aa", "wcag2aaa", "wcag21a", "wcag21aa"])
        .analyze();
    expect(guideAccessibility.violations).toEqual([]);
    await assertFitsViewport(page);

    while (await guide.getByRole("button", { name: "Next lesson page →" }).count()) {
        await guide.getByRole("button", { name: "Next lesson page →" }).click();
    }
    await guide.getByRole("button", { name: "Complete lesson & continue" }).click();
    await expect(guide.getByText("1 / 7 lessons")).toBeVisible();
    await expect(guide.getByText("The bell between lessons")).toBeVisible();

    await guide.getByRole("button", { name: /Warfront/ }).click();
    const warfrontHeading = guide.getByRole("heading", { name: "Command Beastbound Warfront" });
    await expect(warfrontHeading).toBeVisible();
    await expect(warfrontHeading).toBeInViewport();
    expect(await guide.locator(".pet-mentor-lesson").evaluate((lesson) => lesson.scrollTop)).toBeLessThanOrEqual(1);
    // Hollow Warfront is the RITE now — four a side at once, best of three
    // clashes. The lesson used to teach Ward Towers and lane redirects, which
    // are rules the mode no longer has (docs/hollow-warfront-rite.md).
    await expect(guide).toContainText(/two clashes out of three/i);
    await expect(guide).not.toContainText(/Ward Tower/i);
    await expect(guide.locator(".pet-mentor-hero")).toBeInViewport();
    const modalBody = await guide.locator(".ui-modal-body--bare").evaluate((body) => ({
        clientHeight: body.clientHeight,
        scrollHeight: body.scrollHeight,
        scrollTop: body.scrollTop,
    }));
    expect(modalBody.scrollTop).toBe(0);
    expect(modalBody.scrollHeight).toBeLessThanOrEqual(modalBody.clientHeight + 1);
    await assertFitsViewport(page);

    await page.screenshot({
        path: testInfo.outputPath(`tomoe-field-guide-${testInfo.project.name}.png`),
        fullPage: true,
        animations: "disabled",
    });

    await guide.getByRole("button", { name: "Close Tomoe's field guide" }).click();
    await expect(guide).toHaveCount(0);
    await expect.poll(() => opener.evaluate(button => !!button.closest('[inert]'))).toBe(false);
    await expect(opener).toBeFocused();
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
});

test("the completed course reveals Tomoe and Kuro's illustrated farewell", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "the epilogue asset only needs one browser certification");
    await installApi(page, 0, [...PET_TUTORIAL_LESSON_IDS]);
    await openArena(page);
    await page.getByRole("button", { name: "Open Tamer Tomoe's pet battle field guide" }).click();

    const guide = page.getByRole("dialog", { name: "Tamer Tomoe & Kuro" });
    await expect(guide.getByText("The bell at dawn")).toBeVisible();
    const finaleArt = guide.getByRole("img", { name: /Tomoe and Kuro departing at dawn/i });
    await expectDecodedArtAtLeast(finaleArt, 1200, "the finale chronicle art");
    await expect(guide.getByText(/Tomoe leaves the field journal in your keeping/i)).toBeVisible();
    await page.screenshot({
        path: testInfo.outputPath("tomoe-field-guide-epilogue.png"),
        fullPage: true,
        animations: "disabled",
    });
});
