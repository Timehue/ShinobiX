import { expect, test, type Page, type Route, type TestInfo } from "@playwright/test";
import { PUBLIC_CAPABILITY_IDS } from "../../shared/public-capabilities";
import { PET_CAP_BASE } from "../src/lib/entitlements";
import { craftMaterialName } from "../../shared/crafting-recipes";
import { PET_SCENIC_PORTRAITS } from "../src/lib/pet-portrait-assets.generated";
import AxeBuilder from "@axe-core/playwright";
import { gotoSettled, reloadSettled } from "./helpers/network-settle";
import { API_CONNECTION_RETRIES } from "../e2e-live/helpers/reconnecting-request";

// Full-page captures below and retained failure video preserve visual evidence.
// Packaging the redundant trace screenshot resources can exhaust tracing's
// separate 45s worker budget after every lifecycle assertion has passed.
test.use({ trace: { mode: 'retain-on-failure', screenshots: false, snapshots: true, sources: true } });

test("arena visit feed preserves recorded paid wins after navigation", async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    test.skip(!['chromium-desktop', 'chromium-mobile'].includes(testInfo.project.name), 'visit-feed scope is checked on desktop and mobile');
    const fixture = await installPetHomeApi(page);
    Object.assign(fixture.character, { dailyPetWins: 3, totalPetWins: 3, lastDailyReset: new Date().toISOString().slice(0, 10) });
    await openHome(page);
    await page.getByRole('button', { name: 'Pet Arena', exact: true }).click();
    const feed = page.getByRole('log', { name: 'Pet battle log' });
    await expect(feed).toContainText('No events this visit');
    await expect(feed).toContainText('Paid wins recorded today: 3/100');
    await expect(feed).not.toContainText('Awaiting bell');
    await expect(page.locator('.pet-arena-readiness')).toContainText(/3\s*\/\s*100/);
    await feed.screenshot({ path: testInfo.outputPath('arena-visit-feed-three-paid-wins.png') });
    await page.getByRole('button', { name: 'Pet Yard', exact: true }).click();
    await expect(page.locator('.pet-yard-screen')).toBeVisible();
    await page.getByRole('button', { name: 'Pet Arena', exact: true }).click();
    await expect(feed).toContainText('No events this visit');
    await expect(feed).toContainText('Paid wins recorded today: 3/100');
    await expect(page.locator('.pet-arena-readiness')).toContainText(/3\s*\/\s*100/);
    await feed.screenshot({ path: testInfo.outputPath('arena-visit-feed-remounted.png') });
});

type PetFixture = Record<string, unknown> & {
    id: string;
    name: string;
    element: string;
    rarity: string;
    breedingUsesMax: number;
    breedingUsesRemaining: number;
};

type SessionFixture = {
    sessionId: string;
    state: "breeding" | "egg";
    parentIds: [string, string];
    parentNames: [string, string];
    parentElement: string;
    startedAt: number;
    readyAt: number;
    eggCreatedAt?: number;
    location?: 'sanctuary';
    incubationRemainingMs?: number;
    incubationUpdatedAt?: number;
    rulesVersion: number;
};

function json(route: Route, body: unknown, status = 200) {
    return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

function pet(
    id: string,
    templateId: string,
    name: string,
    element: string,
    rarity: string,
    uses: number,
    extra: Record<string, unknown> = {},
): PetFixture {
    return {
        id,
        templateId,
        name,
        element,
        rarity,
        level: rarity === "legendary" ? 75 : rarity === "rare" ? 60 : 50,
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
        breedingUsesMax: Math.max(uses, 8),
        breedingUsesRemaining: uses,
        ...extra,
    };
}

const basePets: PetFixture[] = [
    pet("qa-fire-1", "rare-26", "Ember Ocelot", "Fire", "rare", 8, {
        image: "/pet-poses/rare-26-idle.webp",
        nickname: "Sumi",
        trait: "Swift",
        loadout: { pvp: "pvp-aegis-pendant", consumable: "consum-smoke-pellet" },
    }),
    pet("qa-fire-2", "legendary-6", "Ember Phoenix", "Fire", "legendary", 6, { image: "/pet-poses/legendary-6-idle.webp", origin: "bred", generation: 2, trait: "Battleborn" }),
    pet("qa-water-1", "rare-1", "Tideback Otter", "Water", "rare", 7, { image: "/pet-poses/rare-1-idle.webp", trait: "Guardian" }),
    pet("qa-fire-spent", "standard-26", "Ember Mole", "Fire", "standard", 0, { image: "/pet-poses/standard-26-idle.webp", paletteVariantId: "chromatic-v1", origin: "event", trait: "Lucky" }),
];

const SUPPORTER_PET_CAP = 6;
const fullRosterPets = [
    pet("qa-wind-1", "rare-16", "Gale Heron", "Wind", "rare", 5, { image: "/pet-poses/rare-16-idle.webp" }),
    pet("qa-earth-1", "rare-21", "Stoneback Tanuki", "Earth", "rare", 5, { image: "/pet-poses/rare-21-idle.webp" }),
];

function session(state: "breeding" | "egg", remainingMs = 43_200_000): SessionFixture {
    const now = Date.now();
    return {
        sessionId: `breed-${crypto.randomUUID().replaceAll('-', '')}`,
        state,
        parentIds: ["qa-fire-1", "qa-fire-2"],
        parentNames: ["Sumi", "Ember Phoenix"],
        parentElement: "Fire",
        startedAt: now - 3_600_000,
        readyAt: state === "breeding" ? now + 82_455_000 : now - 1_000,
        eggCreatedAt: state === "egg" ? now - 1_000 : undefined,
        ...(state === 'egg' ? { location: 'sanctuary' as const, incubationRemainingMs: remainingMs, incubationUpdatedAt: now } : {}),
        rulesVersion: 3,
    };
}

function baseCharacter() {
    return {
        name: "PetHomeVisualQA",
        village: "Ashen Leaf Village",
        specialty: "Ninjutsu",
        bloodline: "Inferno Cataclysm",
        level: 1,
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
        rankTitle: "Academy Student",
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
        pets: structuredClone(basePets),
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
        patreon: {
            userId: "qa-patron",
            tier: "shinobi-supporter",
            active: true,
            entitledCents: 1_500,
            updatedAt: Date.now(),
            source: "admin",
        },
        petBreeding: null as SessionFixture | null,
        petBreedingReceipts: [] as string[],
        petBreedingHatchReceipts: [] as Array<{ sessionId: string; petId: string; destination: 'sanctuary'; revealPending: boolean }>,
        activePetId: undefined as string | undefined,
        activePetId2v2: undefined as string | undefined,
    };
}

// Live-capability ADMISSIONS fail closed: an unresolved check leaves
// availability "unknown", which holds boot restore and polling shut so the shell
// never reaches Pet Home. (It no longer raises a full-screen blocker — that is
// reserved for an explicit "unavailable" — but the stalled boot is just as fatal
// here.) Grant the full public set so these tests measure the screen.
const CAPABILITIES_REPLY = {
    ok: true,
    capabilities: Object.fromEntries(PUBLIC_CAPABILITY_IDS.map((id) => [
        id,
        { state: "available", reason: "available" },
    ])),
};

// Every call this fixture does not model.
const GENERIC_REPLY = { ok: true, players: [], images: {}, categories: {}, ladder: [], leaderboard: [], announcements: [], eras: [], entries: [], wars: [] };

// `/api/images?ids=1` must be a parseable manifest (src/lib/shared-image-manifest.ts).
// The generic reply is not one, so the avatar warm-up rejected it and kept
// retrying, feeding extra requests through the interception path every test.
const EMPTY_IMAGE_MANIFEST = { version: "1", ids: [] as string[] };

// The stateless shell traffic every fresh document sends in its first second,
// measured across this whole spec on 2026-09-18. None of it depends on the
// fixture's state, so each call gets GENERIC_REPLY whether the page or the route
// answers it. Paths that read or write fixture state are deliberately absent.
const SHELL_BOOT_PATHS = [
    "/api/world-state",
    "/api/game-state",
    "/api/player/heartbeat",
    "/api/player/roster",
    "/api/pvp/session",
    "/api/battle/lock",
    "/api/village/tax",
    "/api/village/intel",
    "/api/missions/ai-fight-start",
    "/api/achievements/sync",
    // These background reads/claims have no rewards in this pet-only fixture.
    // Keep their existing generic response out of WebKit's interception gap.
    "/api/weekly-boss",
    "/api/war/claim-reward",
    "/api/messages",
    "/api/world-crisis",
    "/api/world-crisis-80",
    "/api/save/admin%201",
    "/api/save/admin%202",
];

async function installPetHomeApi(page: Page) {
    const fixtureBaseURL = test.info().project.use.baseURL;
    if (!fixtureBaseURL) throw new Error('Pet Home UI fixture requires a same-origin preview URL');
    const origin = new URL(fixtureBaseURL).origin;
    // The static preview has no realtime service. Send an Engine.IO close packet
    // so presence uses its HTTP fallback instead of parsing the SPA's HTML as a
    // handshake. A 503 would itself pollute the strict console-error checks.
    await page.route(url => url.origin === origin && url.pathname === '/socket.io/', route => route.fulfill({
        status: 200,
        contentType: 'text/plain',
        body: '1',
    }));
    const state = {
        character: baseCharacter(),
        hatchPet: null as PetFixture | null,
        hatchRequests: [] as Array<{ sessionId: string; acknowledgeReveal?: boolean }>,
        sanctuaryItems: [
            { schemaVersion: 1, pet: pet("qa-sanctuary-1", "mythic-10", "Ash Crown Phoenix", "Fire", "mythic", 7, { origin: "bred", trait: "Fateweaver", image: "/pet-portraits/breeding-mythics/mythic-10.webp" }), page: 1, storedAt: Date.now() - 86_400_000, source: "bred" },
            { schemaVersion: 1, pet: pet("qa-sanctuary-2", "rare-1", "Tideback Otter", "Water", "rare", 6, { origin: "wild", paletteVariantId: "chromatic-v1", image: "/pet-poses/rare-1-idle.webp" }), page: 1, storedAt: Date.now() - 172_800_000, source: "wild" },
        ] as Array<{ schemaVersion: 1; pet: PetFixture; page: number; storedAt: number; source: "wild" | "bred" | "roster" }>,
        saveVersion: 7,
        roleRequests: [] as Array<{ action: string; petId: string; assign?: boolean }>,
    };

    const saveSnapshot = () => ({
        character: state.character, currentBiome: 'forest', currentSector: 0,
        acceptedMissionIds: [], missionProgress: {}, triggeredEvents: [], _saveVersion: state.saveVersion,
    });
    // Capture the live mocked server state before this document starts its
    // 12s restore clock. The first save fetch stays in-page, like capabilities
    // and battle-lock below; later reads still use the stateful route.
    await page.route(url => url.origin === origin && url.pathname === '/', async route => {
        if (!route.request().isNavigationRequest()) return route.continue();
        const response = await route.fetch({ maxRetries: API_CONNECTION_RETRIES });
        const snapshot = JSON.stringify(saveSnapshot()).replaceAll('<', '\\u003c');
        return route.fulfill({ response, body: (await response.text()).replace('<head>',
            `<head><script>window.__petHomeBootSave=${snapshot};</script>`) });
    });

    await page.addInitScript((replies) => {
        // WebKit's page.route drops /api/* requests sent just after a fresh
        // document starts. They reject with "<url> due to access control
        // checks." before the route below runs, and the rejection surfaces as a
        // pageerror. CI has lost world-state, images and capabilities this way,
        // and local runs have lost game-state and heartbeat. It is a
        // Playwright/WebKit interception gap, not an app failure, so the
        // stateless shell calls are answered here, inside the page — the same
        // bypass pet-mentor-guide.spec.ts uses for its autosave. Anything not
        // listed, including every test's own page.route override, still goes to
        // the network and is answered by page.route.
        const nativeFetch = window.fetch.bind(window);
        const reply = (body: unknown) => new Response(JSON.stringify(body), {
            status: 200,
            headers: { "content-type": "application/json" },
        });
        window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = new URL(
                typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
                window.location.href,
            );
            if (url.origin === window.location.origin) {
                const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
                const path = url.pathname.toLowerCase();
                const boot = window as typeof window & { __petHomeBootSave?: unknown };
                if (method === 'GET' && path === '/api/save/pethomevisualqa' && boot.__petHomeBootSave) {
                    const snapshot = boot.__petHomeBootSave;
                    delete boot.__petHomeBootSave;
                    return reply(snapshot);
                }
                if (method === "GET" && path === "/api/player/capabilities") return reply(replies.capabilities);
                if (method === "GET" && path === "/api/images") return reply(url.searchParams.get("ids") === "1" ? replies.imageManifest : {});
                // The player card reads today's Sunscar crate count on every boot.
                // GET only: the festival test's crate pulls are POSTs to the same
                // path and must still reach its own page.route.
                if (method === "GET" && path === "/api/festival/black-market") return reply(replies.generic);
                if (replies.shellBootPaths.includes(path)) return reply(replies.generic);
            }
            return nativeFetch(input, init);
        };

        // This certification deliberately mutates its mocked server fixture
        // between hard reloads. The unload guard correctly preserves the old
        // document as a recovery draft, but that synthetic draft must not cover
        // the next fixture state or intercept Pet Home controls.
        for (let index = localStorage.length - 1; index >= 0; index -= 1) {
            const key = localStorage.key(index);
            if (key?.startsWith("ninjav-save-conflict-v1:")) localStorage.removeItem(key);
        }
        localStorage.setItem("ninjav-admin-build-v1", JSON.stringify({ currentAccountName: "PetHomeVisualQA" }));
        localStorage.setItem("shinobix:activePlayerPersist", "PetHomeVisualQA");
        localStorage.setItem("shinobix:activeTokenPersist", "qa-session-token");
        localStorage.setItem("shinobix:storage-notice-ack", "1");
        localStorage.setItem("villageView.v1", "menu");
    }, { capabilities: CAPABILITIES_REPLY, imageManifest: EMPTY_IMAGE_MANIFEST, generic: GENERIC_REPLY, shellBootPaths: SHELL_BOOT_PATHS });

    await page.route("**/api/**", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname.toLowerCase();
        if (path === "/api/perf-beacon") return route.fulfill({ status: 204 });
        if (path === "/api/player/capabilities") return json(route, CAPABILITIES_REPLY);
        if (path === "/api/images" && request.method() === "GET") {
            return json(route, url.searchParams.get("ids") === "1" ? EMPTY_IMAGE_MANIFEST : {});
        }
        if (path === "/api/save/pethomevisualqa") {
            if (request.method() === "GET") return json(route, saveSnapshot());
            state.saveVersion += 1;
            return json(route, { ok: true, _saveVersion: state.saveVersion });
        }
        if (path === "/api/pet/breeding/status") return json(route, {
            ok: true,
            session: state.character.petBreeding,
            character: state.character,
            serverTime: Date.now(),
            _saveVersion: state.saveVersion,
        });
        if (path === "/api/pet/breeding/start") {
            state.character.petBreedingReceipts.push("start:" + request.postDataJSON().requestId);
            state.character.petBreeding = session("egg");
            return json(route, { ok: true, eggProduced: true, character: state.character, session: state.character.petBreeding, serverTime: Date.now(), _saveVersion: ++state.saveVersion, replayed: false });
        }
        if (path === "/api/pet/breeding/hatch") {
            const body = request.postDataJSON() as { sessionId: string; acknowledgeReveal?: boolean };
            state.hatchRequests.push(body);
            const prior = state.character.petBreedingHatchReceipts.find(receipt => receipt.sessionId === body.sessionId);
            if (prior) {
                if (body.acknowledgeReveal) prior.revealPending = false;
                const child = state.sanctuaryItems.find(item => item.pet.id === prior.petId)!.pet;
                return json(route, { ok: true, character: state.character, pet: child, destination: 'sanctuary', _saveVersion: ++state.saveVersion, replayed: true });
            }
            const child = structuredClone(state.hatchPet ?? pet("qa-child", "rare-26", "Ashglow Kit", "Fire", "rare", 7, {
                image: "/pet-poses/rare-26-idle.webp", origin: "bred", generation: 3, parentInstanceIds: ["qa-fire-1", "qa-fire-2"], trait: "Lucky",
            }));
            const destination = 'sanctuary';
            child.breedingSessionId = body.sessionId;
            state.sanctuaryItems.unshift({ schemaVersion: 1, pet: child, page: 1, storedAt: Date.now(), source: "bred" });
            state.character = { ...state.character, petBreeding: null, petBreedingHatchReceipts: [...state.character.petBreedingHatchReceipts,
                { sessionId: body.sessionId, petId: child.id, destination, revealPending: true }] };
            return json(route, { ok: true, character: state.character, pet: child, destination, _saveVersion: ++state.saveVersion, replayed: false });
        }
        if (path === "/api/pet/sanctuary/list") return json(route, { ok: true, items: state.sanctuaryItems, total: state.sanctuaryItems.length, nextCursor: null, carriedCount: state.character.pets.length, carriedCapacity: SUPPORTER_PET_CAP });
        if (path === "/api/pet/sanctuary/transfer") {
            const body = request.postDataJSON() as { action?: string; petId?: string };
            const petId = String(body.petId ?? "");
            if (body.action === "to-sanctuary") {
                const carriedPet = state.character.pets.find((entry) => entry.id === petId);
                if (!carriedPet) return json(route, { error: "pet-not-carried" }, 404);
                state.character = { ...state.character, pets: state.character.pets.filter((entry) => entry.id !== petId) };
                state.sanctuaryItems.unshift({ schemaVersion: 1, pet: carriedPet, page: 1, storedAt: Date.now(), source: "roster" });
                return json(route, { ok: true, action: body.action, replayed: false, pet: carriedPet, character: state.character, _saveVersion: ++state.saveVersion });
            }
            if (body.action === "to-roster") {
                if (state.character.pets.length >= SUPPORTER_PET_CAP) return json(route, { error: "carried-roster-full", message: "Your carried roster is full." }, 409);
                const storedIndex = state.sanctuaryItems.findIndex((entry) => entry.pet.id === petId);
                if (storedIndex < 0) return json(route, { error: "pet-not-in-sanctuary" }, 404);
                const [storedItem] = state.sanctuaryItems.splice(storedIndex, 1);
                state.character = { ...state.character, pets: [...state.character.pets, storedItem.pet] };
                return json(route, { ok: true, action: body.action, replayed: false, pet: storedItem.pet, character: state.character, _saveVersion: ++state.saveVersion });
            }
            return json(route, { error: "invalid-action" }, 400);
        }
        if (path === "/api/pet/warfront-start") {
            const body = request.postDataJSON() as { resumeOnly?: boolean };
            if (body.resumeOnly) return route.fulfill({ status: 204 });
        }
        if (path === "/api/pet/progress") {
            // The Pet Yard's Active and 2v2 Partner buttons settle on the server,
            // so they only take effect once this reply carries the new role.
            const body = request.postDataJSON() as { action?: string; petId?: string; assign?: boolean };
            if (body.action === "set-active" || body.action === "set-partner") {
                const petId = String(body.petId ?? "");
                state.roleRequests.push({ action: body.action, petId, assign: body.assign });
                if (body.action === "set-active") state.character.activePetId = petId;
                else if (body.assign !== false) state.character.activePetId2v2 = petId;
                else if (state.character.activePetId2v2 === petId) state.character.activePetId2v2 = undefined;
                return json(route, { ok: true, action: body.action, pet: null, character: state.character, _saveVersion: ++state.saveVersion });
            }
        }
        if (path === "/api/battle-lock") return json(route, { lock: null });
        return json(route, GENERIC_REPLY);
    });
    return state;
}

async function openHome(page: Page) {
    await gotoSettled(page, "/#/home");
    // The SPA intentionally applies bookmarked hashes during boot rather than
    // reacting to hash-only changes after mount, so force the normal restore path.
    await reloadSettled(page);
    await expect(page.getByRole("heading", { name: "Your Companions", exact: true })).toBeVisible();
    await expect(page.locator(".session-restore-overlay")).toHaveCount(0);
}

async function reloadHome(page: Page) {
    await reloadSettled(page);
    await expect(page.getByRole("heading", { name: "Your Companions", exact: true })).toBeVisible();
}

async function welcomeHatch(page: Page, state: Awaited<ReturnType<typeof installPetHomeApi>>, sessionId: string) {
    // Finish this session's durable ACK before a hard reload swaps the server fixture.
    const [response] = await Promise.all([
        page.waitForResponse(response => {
            const request = response.request();
            if (new URL(request.url()).pathname !== '/api/pet/breeding/hatch' || request.method() !== 'POST') return false;
            const body = request.postDataJSON() as { sessionId?: string; acknowledgeReveal?: boolean };
            return body.sessionId === sessionId && body.acknowledgeReveal === true;
        }, { timeout: 10_000 }),
        page.getByRole('button', { name: 'Welcome home', exact: true }).click(),
    ]);
    expect(response.ok()).toBe(true);
    await expect.poll(() => state.character.petBreedingHatchReceipts.find(receipt => receipt.sessionId === sessionId)?.revealPending).toBe(false);
    await expect(page.locator('[data-pet-hatch-reveal]')).toHaveCount(0);
}

async function shot(page: Page, testInfo: TestInfo, name: string) {
    await expect.poll(async () => page.locator("img").evaluateAll((images) => (images as HTMLImageElement[])
        .filter((image) => !image.complete || image.naturalWidth === 0)
        .map((image) => image.getAttribute("src"))), { message: `all artwork must decode before ${name}` }).toEqual([]);
    await page.locator("img").evaluateAll((images) => Promise.all((images as HTMLImageElement[]).map((image) => image.decode())));
    await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true, animations: "disabled" });
}

// A fetch aborted by navigation rejects with a bare "Failed to fetch", which
// this spec already tolerates for pageErrors (see the comment at its first use).
// The SAME abort also reaches the console, because src/lib/pet-glb-atlas.ts
// console.errors a rejected atlas load — so a spec that filters one and not the
// other fails ~1-in-3 on its own navigation. Scoped to the transport artifact
// only: a genuinely broken atlas throws "Pet atlas HTTP <status>" or "Missing
// embedded pet atlas", neither of which this hides.
function withoutAbortedFetches(messages: string[]): string[] {
    return messages.filter((message) => !message.endsWith("Failed to fetch"));
}

async function expectCompanionAvatars(page: Page, selector: string, expected: number) {
    const frames = page.locator(`${selector} .companion-identity-art`);
    await expect(frames).toHaveCount(expected);
    for (let index = 0; index < expected; index += 1) {
        const frame = frames.nth(index);
        await frame.scrollIntoViewIfNeeded();
        // Read the same image and geometry requirements together. Individual
        // browser round trips for every CSS property exhaust slow WebKit runs
        // before this multi-screen workflow reaches Sanctuary and the Hatchery.
        await expect.poll(() => frame.evaluate(element => {
            const images = element.querySelectorAll<HTMLImageElement>("img");
            const image = images[0];
            if (!image) return { imageCount: images.length };
            const style = getComputedStyle(image);
            const bounds = element.getBoundingClientRect();
            const art = image.parentElement!.getBoundingClientRect();
            const avatar = image.getBoundingClientRect();
            return {
                imageCount: images.length,
                loaded: image.complete && image.naturalWidth > 0,
                art: image.getAttribute("data-pet-art"),
                objectFit: style.objectFit,
                objectPosition: style.objectPosition,
                padding: style.padding,
                square: bounds.width > 0 && Math.abs(bounds.width - bounds.height) < 1.5,
                contained: avatar.left >= art.left - 1 && avatar.top >= art.top - 1
                    && avatar.right <= art.right + 1 && avatar.bottom <= art.bottom + 1,
            };
        })).toEqual({
            imageCount: 1, loaded: true, art: "scenic", objectFit: "contain",
            objectPosition: "50% 50%", padding: "0px", square: true, contained: true,
        });
    }
}

async function installPortraitHomeApi(page: Page) {
    const state = await installPetHomeApi(page);
    // A stale saved image must not hide the reviewed portrait for its template.
    state.character.pets[0].image = "/pet-portraits/missing-sumi.webp";
    // Exercise the latest remakes through opaque owned IDs and stale saved art.
    state.character.pets[2] = pet("qa-water-1", "rare-3", "Sky Falcon", "Wind", "rare", 7,
        { image: "/pet-poses/rare-3-idle.webp" });
    state.character.pets[3] = pet("qa-fire-spent", "rare-40", "Volt Polecat", "Lightning", "rare", 0,
        { image: "/pet-poses/rare-40-run-a.webp" });
    return state;
}

async function openPortraitHome(page: Page) {
    await installPortraitHomeApi(page);
    await openHome(page);
}

// Each surface keeps the standard test deadline and its own clean fixture.
// The former six-surface flow could exhaust that deadline before later cards
// were exercised, obscuring which surface actually failed.
test("pet avatars load and fit in the Companion Home collection", async ({ page }, testInfo) => {
    await openPortraitHome(page);
    await expectCompanionAvatars(page, ".pet-collection-card", 4);
    await expect(page.locator('.pet-collection-card:has-text("Sumi") .companion-identity-art img')).toHaveAttribute("src", PET_SCENIC_PORTRAITS['rare-26']);
    for (const [name, id] of [['Sky Falcon', 'rare-3'], ['Volt Polecat', 'rare-40']]) {
        await expect(page.locator(`.pet-collection-card:has-text("${name}") .companion-identity-art img`)).toHaveAttribute("src", PET_SCENIC_PORTRAITS[id]);
    }
    await shot(page, testInfo, "portrait-collection");
});

test("pet avatars load and fit in the Companion Home yard", async ({ page }, testInfo) => {
    await openPortraitHome(page);
    await page.getByRole("button", { name: "Pet Yard" }).click();
    await expectCompanionAvatars(page, ".pet-slot-card.companion-card", 4);
    await page.locator('.pet-slot-card:has-text("Ember Phoenix")').click();
    await expect(page.locator(".pet-detail-avatar img")).toHaveAttribute("src", PET_SCENIC_PORTRAITS['legendary-6']);
    await page.locator('.pet-slot-card:has-text("Sumi")').click();
    await expect(page.locator(".pet-detail-avatar img")).toHaveAttribute("src", PET_SCENIC_PORTRAITS['rare-26']);
    await expect(page.locator(".pet-detail-avatar img")).toHaveCSS("border-radius", "6px");
    const detailBounds = await page.locator(".pet-detail-avatar").boundingBox();
    expect(Math.abs(detailBounds!.width - detailBounds!.height)).toBeLessThan(1.5);
    await shot(page, testInfo, "portrait-yard");
    for (const [name, id] of [['Sky Falcon', 'rare-3'], ['Volt Polecat', 'rare-40']]) {
        await page.locator(`.pet-slot-card:has-text("${name}")`).click();
        await expect(page.locator(".pet-detail-avatar img")).toHaveAttribute("src", PET_SCENIC_PORTRAITS[id]);
        await shot(page, testInfo, `portrait-yard-${id}`);
    }
});

test("pet avatars load and fit in the Companion Home arena", async ({ page }, testInfo) => {
    await openPortraitHome(page);
    await page.getByRole("button", { name: "Pet Arena" }).click();
    await expectCompanionAvatars(page, '.pet-arena-selector[data-side="player"] .pet-pick.companion-card', 4);
    await page.locator('.pet-arena-selector[data-side="player"] .pet-pick:has-text("Ember Phoenix")').click();
    await expect(page.locator('.pet-arena-selector[data-side="player"] .pet-arena-avatar img')).toHaveAttribute("src", PET_SCENIC_PORTRAITS['legendary-6']);
    await page.locator('.pet-arena-selector[data-side="player"] .pet-pick:has-text("Sumi")').click();
    await expect(page.locator('.pet-arena-selector[data-side="player"] .pet-arena-avatar img')).toHaveAttribute("src", PET_SCENIC_PORTRAITS['rare-26']);
    await shot(page, testInfo, "portrait-arena");
    for (const [name, id] of [['Sky Falcon', 'rare-3'], ['Volt Polecat', 'rare-40']]) {
        await page.locator(`.pet-arena-selector[data-side="player"] .pet-pick:has-text("${name}")`).click();
        await expect(page.locator('.pet-arena-selector[data-side="player"] .pet-arena-avatar img')).toHaveAttribute("src", PET_SCENIC_PORTRAITS[id]);
    }
});

test("pet avatars load and fit in the Companion Home sanctuary", async ({ page }, testInfo) => {
    await openPortraitHome(page);
    await page.getByRole("button", { name: "Sanctuary", exact: true }).click();
    await expectCompanionAvatars(page, ".pet-sanctuary-card", 2);
    await shot(page, testInfo, "portrait-sanctuary");
});

test("pet avatars load and fit in the Companion Home hatchery", async ({ page }, testInfo) => {
    await openPortraitHome(page);
    await page.getByRole("button", { name: "Shinobi Hatchery" }).click();
    await page.getByLabel("First parent").selectOption("qa-fire-1");
    await page.getByLabel("Second parent").selectOption("qa-fire-2");
    await expectCompanionAvatars(page, ".breeding-parent-preview", 2);
    await shot(page, testInfo, "portrait-hatchery");
});

test("pet avatars load and fit in the Companion Home exchange", async ({ page }, testInfo) => {
    const state = await installPortraitHomeApi(page);
    // Exchange snapshots must retain form identity even with an opaque owned id.
    const asset = { id: 'opaque-owned-companion', templateId: 'starter-earth', evolutionStage: 1,
        kind: 'pet', category: 'pets', rarity: 'rare', name: 'Granite Tortoise', level: 60,
        image: '/pet-evos/starter-earth-r.webp', description: 'A trusted companion.', stats: [] };
    const listing = { id: 'portrait-listing', asset, quantity: 1, price: 100, fee: 5, proceeds: 95,
        seller: 'portrait-seller', sellerName: 'Portrait Seller', state: 'active', createdAt: Date.now() };
    await page.route('**/api/festival/exchange', route => {
        if (route.request().postDataJSON().action === 'readiness') return json(route, { ok: true,
            readiness: { listingId: listing.id, observedAt: Date.now(), status: 'ready', listing } });
        return json(route, { ok: true, character: state.character,
            _saveVersion: state.saveVersion, listings: [listing], inventory: [], activity: [], creatorItems: [], recoveryErrors: [] });
    });
    await gotoSettled(page, '/#/sunscarFestival');
    await reloadSettled(page);
    await page.getByRole('button', { name: 'Enter the Exchange' }).click();
    await expect(page.locator('.sx-listing img')).toHaveAttribute('src', PET_SCENIC_PORTRAITS['starter-earth-r']);
    await page.locator('.sx-listing').click();
    await expect(page.getByRole('dialog').locator('.sx-asset-art img')).toHaveAttribute('src', PET_SCENIC_PORTRAITS['starter-earth-r']);
    await shot(page, testInfo, 'portrait-exchange');
});

test("ready Sanctuary hatch can be welcomed once without reopening", async ({ page }) => {
    test.setTimeout(60_000);
    const state = await installPetHomeApi(page);
    state.character.petBreeding = session('egg', 0);
    await gotoSettled(page, '/#/home');
    await expect(page.getByRole('dialog', { name: 'Ashglow Kit' })).toBeVisible();
    await page.getByRole('button', { name: 'Welcome home', exact: true }).click();
    await expect.poll(() => state.hatchRequests.some(request => request.acknowledgeReveal)).toBe(true);
    await expect(page.locator('[data-pet-hatch-reveal]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Sanctuary', exact: true }).click();
    await expect(page.locator('.pet-sanctuary-card', { hasText: 'Ashglow Kit' })).toBeVisible();
    expect(state.character.petBreedingHatchReceipts.at(-1)?.revealPending).toBe(false);
});

test("Pet Home visual lifecycle certification", async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    test.skip(testInfo.project.name !== "chromium-desktop", "one deterministic Chromium visual certification is sufficient");
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const state = await installPetHomeApi(page);

    await gotoSettled(page, "/#/village");
    const homeFacility = page.getByRole("button", { name: "Enter Pet Home" });
    await expect(homeFacility).toBeVisible();
    await shot(page, testInfo, "01-village-home-facility");
    await homeFacility.click();
    await expect(page.getByRole("heading", { name: "Your Companions", exact: true })).toBeVisible();
    await expect(page.locator(".pet-collection-card")).toHaveCount(4);
    await shot(page, testInfo, "02-desktop-home-collection");

    await page.getByRole("button", { name: "Sanctuary", exact: true }).click();
    await expect(page.getByRole("heading", { name: "A Place to Rest", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Companion Sanctuary" })).toBeVisible();
    await expect(page.locator(".pet-sanctuary-card")).toHaveCount(2);
    await expect(page.locator(".pet-sanctuary-card .companion-identity-art img")).toHaveCount(2);
    await expect(page.getByText("No ownership cap")).toBeVisible();
    await shot(page, testInfo, "02b-desktop-companion-sanctuary");
    await page.locator(".pet-sanctuary-card").first().scrollIntoViewIfNeeded();
    await shot(page, testInfo, "02c-desktop-sanctuary-habitats");

    await expect(page.locator(".pet-sanctuary-ledger")).toContainText(`4/${SUPPORTER_PET_CAP}`);
    await page.getByRole("button", { name: "Move to Sanctuary" }).click();
    await expect(page.locator(".pet-sanctuary-message")).toContainText("Sumi is resting safely");
    await expect(page.locator(".pet-sanctuary-card")).toHaveCount(3);
    await expect(page.locator(".pet-sanctuary-ledger")).toContainText(`3/${SUPPORTER_PET_CAP}`);
    const depositedPet = page.locator(".pet-sanctuary-card", { hasText: "Sumi" });
    await expect(depositedPet).toHaveCount(1);
    await depositedPet.getByRole("button", { name: "Add to carried" }).click();
    await expect(page.locator(".pet-sanctuary-message")).toContainText("Sumi joined your carried roster");
    await expect(page.locator(".pet-sanctuary-card")).toHaveCount(2);
    await expect(page.locator(".pet-sanctuary-ledger")).toContainText(`4/${SUPPORTER_PET_CAP}`);
    await shot(page, testInfo, "02d-sanctuary-roster-round-trip");

    await page.getByRole("button", { name: "Shinobi Hatchery" }).click();
    await expect(page.getByRole("heading", { name: "Shinobi Hatchery" })).toBeVisible();
    const parent1 = page.getByLabel("First parent");
    const parent2 = page.getByLabel("Second parent");
    await expect(parent1.locator("option", { hasText: "Ember Mole" })).toHaveAttribute("disabled", "");
    await parent1.evaluate((select: HTMLSelectElement) => { select.size = 6; select.style.height = "148px"; });
    await shot(page, testInfo, "03-exhausted-counter-disabled-reason");
    await parent1.evaluate((select: HTMLSelectElement) => { select.removeAttribute("size"); select.style.removeProperty("height"); });

    await parent1.selectOption("qa-fire-1");
    await expect(parent2.locator("option", { hasText: "Tideback Otter" })).toHaveAttribute("disabled", "");
    await expect(parent2.locator("option", { hasText: "Needs Fire" })).toHaveCount(1);
    await parent2.evaluate((select: HTMLSelectElement) => { select.size = 6; select.style.height = "148px"; });
    await shot(page, testInfo, "04-parent-selection-element-mismatch");
    await parent2.evaluate((select: HTMLSelectElement) => { select.removeAttribute("size"); select.style.removeProperty("height"); });

    await parent2.selectOption("qa-fire-2");
    await expect(page.getByText("45%", { exact: true }).first()).toBeVisible();
    await shot(page, testInfo, "05-valid-parent-selection");
    await page.getByRole("button", { name: "Pair companions" }).click();
    const confirmation = page.getByRole("dialog", { name: /Commit Sumi and Ember Phoenix/ });
    await expect(confirmation).toBeVisible();
    await expect(confirmation).toContainText("Each parent spends one breeding use, including on a failed attempt.");
    await expect(confirmation).toContainText("Successful eggs go to Sanctuary and hatch after 12 hours of gameplay");
    const cancelConfirmation = confirmation.getByRole("button", { name: "Cancel" });
    const commitConfirmation = confirmation.getByRole("button", { name: "Commit parents" });
    await expect(cancelConfirmation).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(commitConfirmation).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(cancelConfirmation).toBeFocused();
    await shot(page, testInfo, "06-breeding-confirmation");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();

    state.character.petBreeding = session("breeding");
    await reloadHome(page);
    await page.getByRole("button", { name: "Shinobi Hatchery" }).click();
    await expect(page.locator(".breeding-countdown")).toContainText(/\d{2}:\d{2}:\d{2}/);
    await shot(page, testInfo, "07-in-progress-timer");

    state.character.petBreeding = session("egg");
    await reloadHome(page);
    await page.getByRole("button", { name: "Sanctuary", exact: true }).click();
    await expect(page.getByText("Fire egg", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Gameplay time remaining")).toContainText(/\d{2}:\d{2}:\d{2}/);
    await shot(page, testInfo, "08-sanctuary-egg");

    state.character.petBreeding = session("egg", 21_600_000);
    await reloadHome(page);
    await page.getByRole("button", { name: "Sanctuary", exact: true }).click();
    await expect(page.getByLabel("Gameplay time remaining")).toContainText(/0[56]:/);
    await shot(page, testInfo, "09-incubation-progress");

    state.character.petBreeding = session("egg", 60_000);
    await reloadHome(page);
    await page.getByRole("button", { name: "Sanctuary", exact: true }).click();
    await expect(page.getByText(/The hatch reveal begins automatically/)).toBeVisible();
    await shot(page, testInfo, "10-incubation-nearly-complete");

    state.character.pets = [...structuredClone(basePets), ...structuredClone(fullRosterPets)];
    state.character.petBreeding = session("egg", 0);
    await reloadHome(page);
    await expect(page.getByRole("dialog", { name: "Ashglow Kit" })).toBeVisible();
    await expect(page.getByText(/resting safely in Sanctuary/)).toBeVisible();
    await shot(page, testInfo, "11-full-roster-hatch-to-sanctuary");
    await page.getByRole("button", { name: "Welcome home" }).click();
    await expect.poll(() => state.hatchRequests.some(request => request.acknowledgeReveal)).toBe(true);
    expect(pageErrors).toEqual([]);
    await expect(page.locator('[data-pet-hatch-reveal]')).toHaveCount(0);
    await page.getByRole("button", { name: "Sanctuary", exact: true }).click();
    await expect(page.locator(".pet-sanctuary-card", { hasText: "Ashglow Kit" })).toBeVisible();

    state.character.pets = structuredClone(basePets);
    const normalSession = session("egg", 0);
    state.character.petBreeding = normalSession;
    state.hatchPet = pet("rare-26:550e8400-e29b-41d4-a716-446655440000", "rare-26", "Ashglow Kit", "Fire", "rare", 7, {
        origin: "bred", generation: 3, parentInstanceIds: ["qa-fire-1", "qa-fire-2"], trait: "Lucky",
    });
    await reloadHome(page);
    await expect(page.getByRole("dialog", { name: "Ashglow Kit" })).toBeVisible();
    await expect(page.locator(".hatch-pet")).toBeVisible();
    await expect.poll(() => page.locator(".hatch-pet").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    await shot(page, testInfo, "12-normal-hatch-reveal");
    await welcomeHatch(page, state, normalSession.sessionId);

    state.character.pets = structuredClone(basePets);
    const chromaticSession = session("egg", 0);
    state.character.petBreeding = chromaticSession;
    state.hatchPet = pet("legendary-6:550e8400-e29b-41d4-a716-446655440001", "legendary-6", "Aurora Phoenix", "Fire", "legendary", 9, {
        origin: "bred", generation: 3, parentInstanceIds: ["qa-fire-1", "qa-fire-2"], paletteVariantId: "chromatic-v1", trait: "Battleborn",
    });
    await reloadHome(page);
    await expect(page.getByRole('dialog', { name: 'Aurora Phoenix' })).toBeVisible();
    await expect(page.getByText("Chromatic miracle")).toBeVisible();
    await expect(page.locator(".hatch-pet")).toBeVisible();
    await shot(page, testInfo, "13-chromatic-hatch-reveal");
    await welcomeHatch(page, state, chromaticSession.sessionId);

    state.character.pets = structuredClone(basePets);
    state.character.petBreeding = null;
    await reloadHome(page);
    await page.getByRole("button", { name: "Pet Yard" }).click();
    await expect(page.getByRole("heading", { name: /Pet Yard/ }).first()).toBeVisible();
    const yardHint = page.getByRole("button", { name: /got it/i });
    if (await yardHint.isVisible().catch(() => false)) await yardHint.click();
    await page.getByRole("navigation", { name: "Pet Yard activities" }).getByRole("button", { name: "Battle & techniques" }).click();
    const readiness = page.locator(".pet-battle-readiness");
    await expect(readiness.getByRole("heading", { name: "Battle Deployment" })).toBeVisible();
    await expect(readiness).toContainText("Pet Colosseum");
    await expect(readiness).toContainText("Beastbound Warfront");
    await expect(readiness).toContainText("Aegis Pendant");
    await expect(readiness).toContainText("27 victories");
    await expect(readiness.getByRole("button", { name: /Deploy Sumi/ })).toBeEnabled();
    await expect(readiness.getByRole("button", { name: /Add Sumi to squad/ })).toBeEnabled();
    await shot(page, testInfo, "14-existing-pet-yard-tab");
    await readiness.screenshot({ path: testInfo.outputPath("14a-battle-deployment-console.png"), animations: "disabled" });

    await readiness.getByRole("button", { name: /Add Sumi to squad/ }).click();
    await expect(page.getByRole("heading", { name: "Beastbound Warfront", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Beastbound Warfront/ })).toHaveAttribute("aria-current", "page");
    const deployedWarfrontPet = page.locator(".pet-pick", { hasText: "Sumi" });
    await expect(deployedWarfrontPet).toHaveClass(/selected/);
    await expect(deployedWarfrontPet.locator(".pet-pick-order")).toHaveText("1");
    await page.getByRole("button", { name: "Pet Yard" }).click();
    await expect(page.getByRole("heading", { name: /Pet Yard/ }).first()).toBeVisible();

    await page.getByRole("navigation", { name: "Pet Yard activities" }).getByRole("button", { name: "Battle & techniques" }).click();
    await page.locator(".pet-battle-readiness").getByRole("button", { name: /Deploy Sumi/ }).click();
    await expect(page.getByRole("heading", { name: "The Colosseum", exact: true })).toBeVisible();
    await expect(page.locator(".showdown-roster-card", { hasText: "Sumi" })).toHaveClass(/picked/);
    await page.getByRole("button", { name: /Pet Arena/ }).click();
    await page.getByRole("button", { name: "Pet Yard" }).click();
    await expect(page.getByRole("heading", { name: /Pet Yard/ }).first()).toBeVisible();

    await page.getByRole("button", { name: "Pet Arena" }).click();
    await expect(page.getByRole("heading", { name: "Pet Colosseum", exact: true })).toBeVisible();
    await expect(page.locator(".pet-arena-selector")).toHaveCount(2);
    await expect(page.getByRole("button", { name: /Beastbound Warfront/ })).toBeEnabled();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), {
        message: "the redesigned Pet Arena must not create desktop horizontal overflow",
    }).toBe(true);
    await shot(page, testInfo, "14b-desktop-pet-arena-command-deck");

    // Each tab owns its own content: nothing from the Colosseum leaks across.
    await expect(page.locator(".pet-arena-destination.is-live")).toBeVisible();
    await page.locator(".pet-arena-destinations").screenshot({ path: testInfo.outputPath("14b1-desktop-pet-arena-contracts.png"), animations: "disabled" });
    await expect(page.locator(".pet-arena-readiness")).toContainText("Paid wins today");
    await page.getByRole("button", { name: /Beastbound Warfront/ }).click();
    await expect(page.locator(".pet-warfront-lobby")).toBeVisible();
    await expect(page.locator(".pet-arena-destinations")).toHaveCount(0);
    await expect(page.locator(".pet-arena-readiness")).not.toContainText("Paid wins today");
    await expect(page.locator(".pet-arena-readiness")).toContainText("Warfront band");
    await shot(page, testInfo, "14b2-desktop-pet-arena-warfront-tab");
    await page.getByRole("button", { name: /Pet Gauntlet/ }).click();
    await expect(page.locator(".pet-arena-destinations")).toHaveCount(0);
    await expect(page.locator(".pet-arena-readiness")).not.toContainText("Contender");
    await shot(page, testInfo, "14b3-desktop-pet-arena-gauntlet-tab");
    await page.getByRole("button", { name: /Pet Colosseum/ }).click();
    await page.locator(".pet-arena-destination.is-live").click();
    await expect(page.getByRole("heading", { name: "Pet Arena", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Back to Pet Arena" }).click();
    await expect(page.locator(".pet-arena-destination.is-live")).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), {
        message: "the redesigned Pet Arena must not create mobile horizontal overflow",
    }).toBe(true);
    await expect(page.locator(".pet-home-tabs button")).toHaveCount(5);
    await expect(page.getByRole("button", { name: "Shinobi Hatchery" })).toBeVisible();
    await expect.poll(() => page.locator(".pet-home-tabs").evaluate((tabs) => tabs.scrollWidth <= tabs.clientWidth + 1), {
        message: "all five Pet Home destinations should fit without a clipped mobile tab rail",
    }).toBe(true);
    const activityRows = await page.locator(".pet-arena-activity-nav button").evaluateAll((buttons) => buttons.map((button) => Math.round(button.getBoundingClientRect().top)));
    expect(new Set(activityRows).size).toBe(1);
    await expect.poll(() => page.locator('.pet-arena-selector[data-side="player"] .pet-pick-strip').evaluate((strip) => strip.scrollWidth > strip.clientWidth), {
        message: "mobile pet selection should use a compact horizontal touch carousel",
    }).toBe(true);
    await shot(page, testInfo, "14c-mobile-pet-arena-command-deck");
    await page.setViewportSize({ width: 1366, height: 768 });

    const arenaReturn = page.locator(".pet-arena-return");
    await expect(arenaReturn).toContainText("Village");
    await arenaReturn.click();
    await expect(page.locator(".stormveil-village-screen")).toBeVisible();

    await gotoSettled(page, "/#/centralHub");
    await reloadSettled(page);
    await expect(page.locator(".central-hub")).toBeVisible();
    await page.locator(".central-card", { hasText: "Pet Colosseum" }).click();
    await expect(page.getByRole("heading", { name: "Pet Colosseum", exact: true })).toBeVisible();
    await expect(page.locator(".pet-arena-return")).toContainText("Central");
    await page.locator(".pet-arena-return").click();
    await expect(page.locator(".central-hub")).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await openHome(page);
    await expect(page.locator(".pet-collection-card")).toHaveCount(4);
    await shot(page, testInfo, "15-mobile-home-collection");
    await page.getByRole("button", { name: "Shinobi Hatchery" }).click();
    await expect(page.getByRole("heading", { name: "Shinobi Hatchery" })).toBeVisible();
    await page.getByRole("button", { name: "Pair companions" }).scrollIntoViewIfNeeded();
    await shot(page, testInfo, "16-mobile-breeding-barn");

    expect((await page.locator("img").evaluateAll((images) => (images as HTMLImageElement[]).filter((image) => !image.complete || image.naturalWidth === 0).map((image) => image.getAttribute("src"))))).toEqual([]);
    expect(withoutAbortedFetches(consoleErrors)).toEqual([]);
    expect(withoutAbortedFetches(pageErrors)).toEqual([]);
});

test("Pet battle readiness mirrors server admission and lineage rules", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    test.skip(!["chromium-desktop", "desktop"].includes(testInfo.project.name), "the Warfront admission contract is certified once in desktop Chromium");
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const state = await installPetHomeApi(page);
    state.character.pets = [...structuredClone(basePets), ...structuredClone(fullRosterPets)];
    const selectedPet = state.character.pets[0];
    const past = Date.now() - 60_000;
    selectedPet.training = { type: "strength", endsAt: past };

    await openHome(page);
    await page.getByRole("button", { name: "Pet Yard" }).click();
    const yardHint = page.getByRole("button", { name: /got it/i });
    if (await yardHint.isVisible().catch(() => false)) await yardHint.click();
    await page.getByRole("navigation", { name: "Pet Yard activities" }).getByRole("button", { name: "Battle & techniques" }).click();
    let readiness = page.locator(".pet-battle-readiness");
    let warfront = readiness.locator('[data-circuit="warfront"]');
    let colosseum = readiness.locator('[data-circuit="colosseum"]');
    await expect(warfront).not.toContainText("Training results unclaimed");
    await expect(warfront.getByRole("button", { name: /Add Sumi to squad/ })).toBeEnabled();
    await expect(colosseum.getByRole("button", { name: /Deploy Sumi/ })).toBeEnabled();

    delete selectedPet.training;
    selectedPet.expedition = { type: "scout", startedAt: past - 60_000, endsAt: past, durationMs: 60_000 };
    await reloadSettled(page);
    await expect(page.getByRole("heading", { name: /Pet Yard/ }).first()).toBeVisible();
    await page.getByRole("navigation", { name: "Pet Yard activities" }).getByRole("button", { name: "Battle & techniques" }).click();
    readiness = page.locator(".pet-battle-readiness");
    warfront = readiness.locator('[data-circuit="warfront"]');
    colosseum = readiness.locator('[data-circuit="colosseum"]');
    await expect(warfront).toContainText("Expedition results unclaimed");
    await expect(warfront.getByRole("button", { name: /Collect expedition results/ })).toBeDisabled();
    // The Colosseum follows the same server rule (api/pet/_showdown-readiness.ts):
    // an expedition keeps the companion busy until its result is collected.
    await expect(colosseum).toContainText("Expedition results unclaimed");
    await expect(colosseum.getByRole("button", { name: /Expedition results unclaimed/ })).toBeDisabled();

    delete selectedPet.expedition;
    state.character.petBreeding = session("breeding");
    await reloadSettled(page);
    await expect(page.getByRole("heading", { name: /Pet Yard/ }).first()).toBeVisible();
    await page.getByRole("navigation", { name: "Pet Yard activities" }).getByRole("button", { name: "Battle & techniques" }).click();
    readiness = page.locator(".pet-battle-readiness");
    warfront = readiness.locator('[data-circuit="warfront"]');
    colosseum = readiness.locator('[data-circuit="colosseum"]');
    await expect(warfront).toContainText("Committed to the Shinobi Hatchery");
    await expect(warfront.getByRole("button", { name: /Breeding in progress/ })).toBeDisabled();
    await expect(colosseum.getByRole("button", { name: /Committed to the Shinobi Hatchery/ })).toBeDisabled();

    await gotoSettled(page, "/#/centralHub");
    await reloadSettled(page);
    await expect(page.locator(".central-hub")).toBeVisible();
    await page.locator(".central-card", { hasText: "Pet Colosseum" }).click();
    await expect(page.getByRole("heading", { name: "Pet Colosseum", exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Enter the Colosseum/ }).click();
    await expect(page.getByRole("heading", { name: "The Colosseum", exact: true })).toBeVisible();
    const breedingColosseumPet = page.locator(".showdown-roster-card", { hasText: "Sumi" });
    await expect(breedingColosseumPet).toBeDisabled();
    await expect(breedingColosseumPet).toContainText("Shinobi Hatchery");

    state.character.petBreeding = null;
    selectedPet.breedingSessionId = "completed-breeding-session";
    await openHome(page);
    await page.getByRole("button", { name: "Pet Yard" }).click();
    await page.getByRole("navigation", { name: "Pet Yard activities" }).getByRole("button", { name: "Battle & techniques" }).click();
    readiness = page.locator(".pet-battle-readiness");
    await expect(readiness.getByRole("button", { name: /Deploy Sumi/ })).toBeEnabled();
    await expect(readiness.getByRole("button", { name: /Add Sumi to squad/ })).toBeEnabled();
    await readiness.getByRole("button", { name: /Deploy Sumi/ }).click();
    await expect(page.getByRole("heading", { name: "The Colosseum", exact: true })).toBeVisible();
    const bredColosseumPet = page.locator(".showdown-roster-card", { hasText: "Sumi" });
    await expect(bredColosseumPet).toBeEnabled();
    await expect(bredColosseumPet).toHaveClass(/picked/);

    delete selectedPet.breedingSessionId;
    selectedPet.training = { type: "strength", endsAt: past };
    await openHome(page);
    await page.getByRole("button", { name: "Pet Arena" }).click();
    const warfrontTab = page.getByRole("button", { name: /Beastbound Warfront/ });
    await expect(warfrontTab).toBeEnabled();
    await expect(page.locator(".pet-arena-readiness")).toContainText("6 companions");
    await warfrontTab.click();
    await expect(page.getByRole("heading", { name: "Beastbound Warfront", exact: true })).toBeVisible();
    await expect(page.locator(".pet-pick", { hasText: "Sumi" })).toBeVisible();
    await expect(page.locator(".pet-pick")).toHaveCount(6);
    await expect(page.getByText("Your team (4/4)")).toBeVisible();

    expect(withoutAbortedFetches(consoleErrors)).toEqual([]);
    expect(withoutAbortedFetches(pageErrors)).toEqual([]);
});

test("a base roster unlocks Tactical while lapsed Supporter overflow stays preserved", async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    test.skip(!["chromium-desktop", "desktop"].includes(testInfo.project.name), "the entitlement transition is certified once in desktop Chromium");
    const state = await installPetHomeApi(page);
    state.character.patreon = { ...state.character.patreon, active: false };
    state.character.pets = structuredClone(basePets);

    // Sized off PET_CAP_BASE rather than literals. This spec was written when the
    // base cap was 4; when the cap became 5 the hardcoded "4/4" stopped matching
    // anything, and WHICH pet falls into overflow moved as well -- so read that
    // off the same ordering the entitlement uses (array order, no active ids set).
    const fullRoster = [...basePets, ...fullRosterPets];
    const overflowPets = fullRoster.slice(PET_CAP_BASE) as (PetFixture & { nickname?: string })[];
    expect(overflowPets.length).toBeGreaterThan(0);
    const overflowPetName = overflowPets[0].nickname ?? overflowPets[0].name;
    const carried = (owned: number) => Math.min(owned, PET_CAP_BASE);

    await openHome(page);
    await page.getByRole("button", { name: "Pet Yard" }).click();
    await expect(page.locator(".pet-yard-roster-count").filter({ hasText: `${carried(basePets.length)} / ${PET_CAP_BASE}` })).toBeVisible();
    await page.getByRole("button", { name: "Pet Arena" }).click();
    await expect(page.getByRole("button", { name: /Beastbound Warfront/ })).toBeEnabled();
    // The rendered locked copy is "Locked · N/M pets" (middle dot, from the
    // <small> in PetArena.tsx); the separate "Locked: N/M available pets" string
    // is a title ATTRIBUTE that getByText cannot see at all. This assertion was
    // written with the colon form, so it matched nothing and passed no matter
    // what the UI did. Widened to any locked count so it fails if Tactical is
    // ever locked here.
    await expect(page.getByText(/Locked . \d+\/\d+ pets/)).toHaveCount(0);

    state.character.pets = [...structuredClone(basePets), ...structuredClone(fullRosterPets)];
    await openHome(page);
    await page.getByRole("button", { name: "Pet Yard" }).click();
    await expect(page.locator(".pet-yard-roster-count").filter({ hasText: `${carried(fullRoster.length)} / ${PET_CAP_BASE}` })).toBeVisible();
    await expect(page.getByText(new RegExp(`${overflowPets.length} preserved overflow`))).toBeVisible();
    await page.getByRole("button", { name: `Select ${overflowPetName}` }).click();
    await page.getByRole("navigation", { name: "Pet Yard activities" }).getByRole("button", { name: "Battle & techniques" }).click();
    const overflowReadiness = page.locator(".pet-battle-readiness");
    await expect(overflowReadiness.locator('[data-circuit="colosseum"]')).toContainText("Resting in Sanctuary");
    await expect(overflowReadiness.locator('[data-circuit="warfront"]')).toContainText("Resting in Sanctuary");

    await page.getByRole("button", { name: "Pet Arena" }).click();
    await page.getByRole("button", { name: /Enter the Colosseum/ }).click();
    const overflowColosseumPet = page.locator(".showdown-roster-card", { hasText: overflowPetName });
    await expect(overflowColosseumPet).toBeDisabled();
    await expect(overflowColosseumPet).toContainText("Resting in Sanctuary");
});

test("the training gate tells overflow and a Supporter's sixth carried pet apart", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    test.skip(!["chromium-desktop", "chromium-mobile", "desktop", "phone"].includes(testInfo.project.name), "the training-gate copy is certified on desktop and touch");
    const state = await installPetHomeApi(page);
    // Six pets in array order with no active ids set: a Supporter carries all six
    // but only the first five can train; after a lapse the sixth is overflow.
    state.character.pets = [...structuredClone(basePets), ...structuredClone(fullRosterPets)];
    const sixthPetName = fullRosterPets[fullRosterPets.length - 1].name;
    const sixthPetCard = page.locator(".pet-slot-card", { hasText: sixthPetName });
    const trainingHint = page.locator(".pet-yard-workbench p.hint[role='status']", { hasText: "start training" });
    const openTraining = async () => {
        await openHome(page);
        await page.getByRole("button", { name: "Pet Yard" }).click();
        await page.getByRole("button", { name: `Select ${sixthPetName}` }).click();
        await page.getByRole("navigation", { name: "Pet Yard activities" }).getByRole("button", { name: "Growth & training" }).click();
    };
    const noHorizontalScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

    state.character.patreon = { ...state.character.patreon, active: false };
    await openTraining();
    await expect(sixthPetCard).toContainText("Preserved overflow");
    await expect(page.getByRole("button", { name: "Move into carried roster", exact: true })).toBeDisabled();
    await expect(trainingHint).toHaveText("This companion is preserved overflow. Move it into your carried roster through the Sanctuary to start training.");
    await expect.poll(noHorizontalScroll).toBe(true);

    state.character.patreon = { ...state.character.patreon, active: true };
    await openTraining();
    // Text, not visibility: the phone layout hides the roster count.
    await expect(page.locator(".pet-yard-roster-count")).toContainText(`${SUPPORTER_PET_CAP} / ${SUPPORTER_PET_CAP}`);
    await expect(sixthPetCard).not.toContainText("Preserved overflow");
    await expect(page.getByRole("button", { name: "Move into active five", exact: true })).toBeDisabled();
    await expect(trainingHint).toHaveText("This companion is carried but outside your active five. Set it as Active or as your 2v2 Partner, or rest another companion in the Sanctuary, to start training.");
    await expect.poll(noHorizontalScroll).toBe(true);

    // The advice is true: Set as Active pulls the sixth pet into the training five.
    // The role is recorded by the server first, so a Start Training pressed
    // straight after cannot reach a server that still has the old order.
    await page.getByRole("button", { name: "Set as active", exact: true }).click();
    await expect(trainingHint).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Start training", exact: true })).toBeEnabled();
    expect(state.roleRequests).toEqual([{ action: "set-active", petId: fullRosterPets[fullRosterPets.length - 1].id, assign: true }]);
});

test("Pet Sanctuary mobile deposit and withdrawal certification", async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    test.skip(testInfo.project.name !== "chromium-mobile", "the mobile Sanctuary contract uses the touch-sized Chromium project");
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await installPetHomeApi(page);

    await openHome(page);
    await page.getByRole("button", { name: "Sanctuary", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Companion Sanctuary" })).toBeVisible();
    await expect(page.locator(".pet-sanctuary-ledger")).toContainText(`4/${SUPPORTER_PET_CAP}`);
    await expect(page.locator(".pet-sanctuary-card")).toHaveCount(2);
    await expect(page.getByText("No ownership cap")).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), {
        message: "the Sanctuary must not create horizontal overflow at 390px",
    }).toBe(true);

    await page.getByRole("button", { name: "Move to Sanctuary" }).click();
    await expect(page.locator(".pet-sanctuary-message")).toContainText("Sumi is resting safely");
    await expect(page.locator(".pet-sanctuary-ledger")).toContainText(`3/${SUPPORTER_PET_CAP}`);
    const depositedPet = page.locator(".pet-sanctuary-card", { hasText: "Sumi" });
    await depositedPet.getByRole("button", { name: "Add to carried" }).click();
    await expect(page.locator(".pet-sanctuary-message")).toContainText("Sumi joined your carried roster");
    await expect(page.locator(".pet-sanctuary-ledger")).toContainText(`4/${SUPPORTER_PET_CAP}`);
    await expect(page.locator(".pet-sanctuary-card")).toHaveCount(2);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), {
        message: "the round trip must preserve the mobile viewport",
    }).toBe(true);
    await shot(page, testInfo, "mobile-sanctuary-round-trip");

    expect(withoutAbortedFetches(consoleErrors)).toEqual([]);
    expect(withoutAbortedFetches(pageErrors)).toEqual([]);
});

test("refined companion and Sunscar pages", async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    const state = await installPetHomeApi(page);
    state.character.level = 1;
    state.character.ryo = 1_250_000;
    state.character.fateShards = 350;
    state.character.pets[0].jutsus = [{ name: "Ember Fang", kind: "damage", power: 24, cooldown: 3 }];
    const marketAssets = [
        { id: "qa-blade", kind: "item", category: "weapons", rarity: "legendary", name: "Dawnreaver, the Last Ember", description: "A blade tempered in the final light of the desert.", image: "/items/shop-ashen-dragon-katana-v1.webp", level: 60, stats: [{ label: "Attack", value: "+120" }] },
        { id: "qa-pet", templateId: "rare-26", kind: "pet", category: "pets", rarity: "rare", name: "Ember Ocelot", description: "A swift companion of the southern wilds.", image: "/pet-poses/rare-26-idle.webp", level: 60, stats: [{ label: "Breeding Uses Remaining", value: "8" }] },
        { id: "qa-hide", kind: "item", category: "materials", rarity: "uncommon", name: "Torn Hide", description: "A sturdy crafting material.", image: "/items/hunt-torn-hide-v1.webp", stats: [] },
    ];
    const listings = marketAssets.map((asset, i) => ({ id: `listing-${i}`, asset, quantity: i === 2 ? 12 : 1, price: [425_000, 120_000, 41][i], currency: i === 2 ? "fateShards" : "ryo", fee: 0, proceeds: 0, seller: "miraa", sellerName: "Miraa", state: "active", createdAt: Date.now() - i * 1000 }));
    const activity: typeof listings = [];
    const inventory = [{ ...marketAssets[2], quantity: 22 }];
    await page.route("**/api/festival/exchange", async route => {
        const body = route.request().postDataJSON();
        if (body.action === "readiness") {
            const listing = listings.find(row => row.id === body.listingId)!;
            return json(route, { ok: true, readiness: {
                listingId: listing.id, observedAt: Date.now(), status: "ready", listing,
            } });
        }
        let listing: (typeof listings)[number] & { buyer?: string } | undefined;
        if (body.action === "buy") {
            listing = listings.find(row => row.id === body.listingId)!;
            expect(listing.state).toBe("active");
            expect(body).toMatchObject({ expectedPrice: listing.price, expectedCurrency: listing.currency });
            if (listing.currency === "fateShards") state.character.fateShards -= listing.price;
            else state.character.ryo -= listing.price;
            listing.state = "sold";
            listing.buyer = "pethomevisualqa";
            inventory[0].quantity += listing.quantity;
            activity.push(listing);
        }
        if (body.action === "list") {
            expect(body).toMatchObject({ assetId: inventory[0].id, kind: inventory[0].kind, price: 200 });
            expect(body.quantity).toBeGreaterThan(0);
            expect(body.quantity).toBeLessThanOrEqual(inventory[0].quantity);
            inventory[0].quantity -= body.quantity;
            listing = { ...listings[2], id: "my-listing", seller: "pethomevisualqa", sellerName: "PetHomeVisualQA",
                buyer: undefined, quantity: body.quantity, price: body.price, currency: body.currency, state: "active" };
            activity.push(listing);
        }
        if (body.action === "cancel") {
            listing = activity.find(row => row.id === body.listingId)!;
            expect(listing).toMatchObject({ seller: "pethomevisualqa", state: "active" });
            listing.state = "cancelled";
            inventory[0].quantity += listing.quantity;
        }
        return json(route, { ok: true, listing, character: state.character, _saveVersion: ++state.saveVersion,
            listings: listings.filter(row => row.state === "active"), activity, inventory, creatorItems: [], recoveryErrors: [] });
    });
    async function fit(name: string, selector: string) {
        await page.locator(selector).scrollIntoViewIfNeeded();
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        // Exercise native lazy loading before checking the entire poster wall.
        for (const poster of await page.locator(`${selector} img[loading="lazy"]:visible`).all()) {
            await poster.scrollIntoViewIfNeeded();
        }
        await page.locator(selector).scrollIntoViewIfNeeded();
        await expect.poll(() => page.locator(`${selector} img`).evaluateAll(images => (images as HTMLImageElement[]).filter(image => !image.complete || !image.naturalWidth).map(image => image.src))).toEqual([]);
        await page.locator(`${selector} img`).evaluateAll(images => Promise.all((images as HTMLImageElement[]).map(image => image.decode())));
        await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true, animations: "disabled" });
        const scan = await new AxeBuilder({ page }).include(selector).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        expect(scan.violations.map(violation => ({ id: violation.id, nodes: violation.nodes.map(node => ({ target: node.target, summary: node.failureSummary })) }))).toEqual([]);
        if (name.startsWith("yard-") && name !== "yard-expeditions") {
            await page.locator(".pet-yard-workbench").scrollIntoViewIfNeeded();
            await page.screenshot({ path: testInfo.outputPath(`${name}-controls.png`), animations: "disabled" });
        }
        if (name === "sunscar-festival") {
            await page.locator(".sunscar-market-row").scrollIntoViewIfNeeded();
            await page.screenshot({ path: testInfo.outputPath("sunscar-trading-quarter.png"), animations: "disabled" });
        }
    }
    await gotoSettled(page, "/#/pets", { timeout: 120_000 });
    await expect(page.locator(".pet-yard-refined")).toBeVisible();
    const hint = page.getByRole("button", { name: /got it/i });
    if (await hint.isVisible()) await hint.click();
    const activities = page.getByRole("navigation", { name: "Pet Yard activities" });
    await expect(page.getByRole("heading", { name: "Care & companionship" })).toBeVisible();
    await expect(page.locator(".pet-expedition-board")).toHaveCount(0);
    await expect(page.locator(".pet-loadout-panel")).toHaveCount(0);
    await fit("yard-care", ".pet-yard-refined");
    await activities.getByRole("button", { name: /Growth & training/ }).click();
    await expect(page.getByLabel("Duration", { exact: true })).toBeVisible();
    const initialGrowth = await page.getByLabel("Vitality points", { exact: true }).textContent();
    await page.getByRole("button", { name: "Add Vitality point", exact: true }).click();
    await expect(page.getByLabel("Vitality points", { exact: true })).not.toHaveText(initialGrowth!);
    await page.getByRole("button", { name: "Remove staged Vitality point", exact: true }).click();
    await expect(page.getByLabel("Vitality points", { exact: true })).toHaveText(initialGrowth!);
    await fit("yard-growth", ".pet-yard-refined");
    await activities.getByRole("button", { name: "Equipment", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Loadout", exact: true })).toBeVisible();
    await fit("yard-equipment", ".pet-yard-refined");
    await activities.getByRole("button", { name: "Battle & techniques", exact: true }).click();
    // Progression displays the earned native kit while retaining the owned fixture's stored jutsus.
    await expect(page.locator('.pet-progression-active').getByText(/^Advanced: Ember Lash/)).toBeVisible();
    await expect(page.getByText("Ember Fang", { exact: true })).toHaveCount(0);
    expect(state.character.pets[0]).toMatchObject({ id: "qa-fire-1", templateId: "rare-26", level: 60, jutsus: [{ name: "Ember Fang", kind: "damage", power: 24, cooldown: 3 }] });
    await expect(page.getByRole("button", { name: "Deploy Sumi" })).toBeEnabled();
    await fit("yard-techniques", ".pet-yard-refined");
    await activities.getByRole("button", { name: "Expeditions", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Expedition Board", exact: true })).toBeVisible();
    await expect(page.getByRole("radiogroup", { name: "Expedition route" }).getByRole("radio")).toHaveCount(3);
    await fit("yard-expeditions", ".pet-yard-refined");
    // Entry notifications must still land on the selected companion's expedition.
    await activities.getByRole("button", { name: "Care", exact: true }).click();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("shinobix:open-pet-expedition", { detail: { petId: "qa-fire-1" } })));
    await expect(page.getByRole("heading", { name: "Expedition Board", exact: true })).toBeVisible();

    await gotoSettled(page, "/#/sunscarFestival");
    await reloadSettled(page);
    await expect(page.locator(".sunscar-hub-refined")).toBeVisible();
    await fit("sunscar-festival", ".sunscar-hub-refined");
    await page.getByRole("button", { name: "Enter the Exchange" }).click();
    await expect(page.locator(".sx-listing")).toHaveCount(3);
    await fit("sunscar-market", ".sx-refined");
    await page.getByRole("button", { name: "Pets", exact: true }).click();
    await expect(page.locator(".sx-listing")).toHaveCount(1);
    await page.locator(".sx-listing").click();
    await expect(page.getByRole("dialog")).toContainText("Breeding Uses Remaining");
    await fit("market-inspection", ".sx-dialog");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "All treasures", exact: true }).click();
    await page.getByRole("searchbox", { name: "Search the Exchange" }).fill("no such treasure");
    await expect(page.getByText("No treasures match these filters")).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await page.getByRole("combobox", { name: "Listing currency", exact: true }).selectOption("fateShards");
    await expect(page.locator(".sx-listing")).toHaveCount(1);
    await page.locator(".sx-listing").click();
    await page.getByRole("button", { name: "Buy for 41 Fate Shards", exact: true }).click();
    await expect(page.locator(".sx-success")).toContainText("Purchase complete");
    await expect(page.locator(".sx-wallet")).toContainText("309 Fate Shards");
    await page.getByRole("button", { name: "Sell an asset", exact: true }).click();
    await page.getByText("Torn Hide", { exact: true }).click();
    await page.getByLabel("Total asking price", { exact: false }).fill("200");
    await page.getByRole("button", { name: /Review listing/ }).click();
    await fit("market-sale-review", ".sx-dialog");
    await page.getByRole("button", { name: "Publish listing", exact: true }).click();
    await expect(page.locator(".sx-success")).toContainText("Listing published");
    await page.getByText("Torn Hide", { exact: true }).click();
    await page.getByRole("button", { name: "Cancel listing & return goods", exact: true }).click();
    await expect(page.locator(".sx-success")).toContainText("Listing cancelled");
    expect(inventory[0].quantity).toBe(34);
    expect(activity.map(listing => listing.state)).toEqual(["sold", "cancelled"]);
    await page.getByRole("button", { name: "Sunscar Festival", exact: false }).click();
    await expect(page.locator(".sunscar-hub-refined")).toBeVisible();
    expect(withoutAbortedFetches(errors)).toEqual([]);
});

test("expedition route levels and base rewards remain clear on desktop and touch", async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    test.skip(!['chromium-desktop', 'chromium-mobile'].includes(testInfo.project.name), 'Admission controls use desktop and touch coverage.');
    const state = await installPetHomeApi(page);
    state.character.pets[0].maxLevel = 100;
    for (const level of [20, 50, 80, 100]) {
        state.character.pets[0].level = level;
        if (level === 20) await gotoSettled(page, '/#/pets');
        else await reloadSettled(page);
        await page.getByRole('navigation', { name: 'Pet Yard activities' }).getByRole('button', { name: 'Expeditions', exact: true }).click();
        const routes = page.getByRole('radiogroup', { name: 'Expedition route' });
        for (const [name, minimum] of [['Scout Routes', 20], ['Forage Wilds', 50], ['Explore Old Ruins', 80]] as const) {
            const route = routes.getByRole('radio', { name: new RegExp(name) });
            await expect(route).toContainText(`Lv. ${minimum}+`);
            if (level >= minimum) await expect(route).toBeEnabled();
            else await expect(route).toBeDisabled();
        }
        // Route ryo x EXPEDITION_RYO_SCALE 0.2 (2026-10 rebalance): Scout 180 -> 36, Ruins 2,160 -> 432.
        await expect(routes.getByRole('radio', { name: /Scout Routes/ }).locator('dl > div').filter({ hasText: 'Secure ryo' })).toHaveText(/Secure ryo\s*36$/);
        await expect(routes.getByRole('radio', { name: /Explore Old Ruins/ }).locator('dl > div').filter({ hasText: 'Secure ryo' })).toHaveText(/Secure ryo\s*432$/);
        await expect(page.getByText('All eligible pets earn ryo, materials, and pet XP.', { exact: false })).toBeVisible();
    }
});

test("refined integration companion actions and recovery", async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    test.skip(!['desktop', 'phone', 'chromium-desktop', 'chromium-mobile'].includes(testInfo.project.name), 'Interaction coverage uses desktop and touch; visual coverage runs at all four widths.');
    const state = await installPetHomeApi(page);
    state.character.fateShards = 30;
    state.character.pets[0].training = { type: 'bond', startedAt: Date.now() - 100_000, endsAt: Date.now() - 1000, durationMs: 900_000, sealedXp: 35 };
    const requests: Array<Record<string, unknown>> = [];
    let trainingAttempts = 0;
    await page.route('**/api/pet/progress', async route => {
        const body = route.request().postDataJSON();
        requests.push(body);
        const current = state.character.pets.find(p => p.id === body.petId)!;
        if (body.action === 'complete-training') {
            if (++trainingAttempts === 1) return json(route, { error: 'Training desk unavailable. Please retry.' }, 503);
            delete current.training;
            current.xp = Number(current.xp) + 35;
        } else if (body.action === 'allocate-growth') current.growthAllocation = body.allocation;
        else if (body.action === 'nickname') {
            await new Promise(resolve => setTimeout(resolve, 250));
            current.nickname = body.nickname;
            state.character.fateShards -= 10;
        } else if (body.action === 'equip') current.loadout = { ...(current.loadout as object), [body.slot]: body.itemId };
        return json(route, { ok: true, action: body.action, requestId: body.requestId, replayed: false, pet: current, character: state.character, settledTraining: body.action === 'complete-training' ? 'bond' : null, _saveVersion: ++state.saveVersion });
    });
    await gotoSettled(page, '/#/pets');
    await page.getByRole('button', { name: 'Select Sumi', exact: true }).click();
    await page.getByRole('button', { name: 'Collect results', exact: true }).click();
    await expect(page.getByRole('alertdialog')).toContainText('Training desk unavailable');
    await page.locator('.game-alert-ok').click();
    await expect(page.getByRole('button', { name: 'Collect results', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Collect results', exact: true }).click();
    // A routine collection confirms with a toast, not a modal to click through.
    await expect(page.locator('.game-toast-stack')).toContainText('completed bond training');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Start training', exact: true })).toBeVisible();
    await expect(page.locator('.pet-xp-line')).toContainText('35/');
    await page.getByRole('button', { name: 'Add Vitality point', exact: true }).click();
    await page.getByRole('button', { name: 'Commit build', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Commit build', exact: true })).toBeDisabled();
    expect(state.character.pets[0].growthAllocation).toMatchObject({ vitality: 1 });
    const nav = page.getByRole('navigation', { name: 'Pet Yard activities' });
    await nav.getByRole('button', { name: 'Care', exact: true }).click();
    await page.locator('summary').filter({ hasText: 'Rename companion' }).click();
    await page.getByLabel('Nickname', { exact: true }).fill('Unsubmitted name');
    await page.getByRole('button', { name: 'Select Ember Phoenix', exact: true }).click();
    await page.locator('summary').filter({ hasText: 'Rename companion' }).click();
    await expect(page.getByLabel('Nickname', { exact: true })).toHaveValue('');
    await page.getByRole('button', { name: 'Select Sumi', exact: true }).click();
    await page.locator('summary').filter({ hasText: 'Rename companion' }).click();
    await page.getByLabel('Nickname', { exact: true }).fill('Kohaku');
    await page.getByRole('button', { name: 'Rename', exact: true }).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
    await expect(page.getByRole('button', { name: 'Select Kohaku', exact: true })).toBeVisible();
    expect(requests.filter(request => request.action === 'nickname')).toHaveLength(1);
    expect(state.character.fateShards).toBe(20);
    await nav.getByRole('button', { name: 'Equipment', exact: true }).click();
    if (testInfo.project.name === 'phone') {
        await expect(page.locator('#pet-yard-section')).toBeFocused();
        await expect.poll(() => page.locator('#pet-yard-section').evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(160);
    }
    await page.locator('#pet-pvp-gear').selectOption('');
    await expect(page.getByText('No arena gear owned. Visit the Grand Marketplace to find some.', { exact: true })).toBeVisible();
    expect(requests.at(-1)).toMatchObject({ action: 'equip', petId: 'qa-fire-1', slot: 'pvp' });
    const scan = await new AxeBuilder({ page }).include('.pet-yard-refined').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(scan.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => ({ target: n.target, summary: n.failureSummary })) }))).toEqual([]);

    // A subscription lapse must not strand rewards on a preserved sixth pet.
    state.character.patreon.active = false;
    state.character.pets.push(...structuredClone(fullRosterPets));
    const overflow = state.character.pets[5];
    overflow.expedition = { type: 'scout', startedAt: Date.now() - 100_000, endsAt: Date.now() - 1000, token: 'qa-return', risk: 'safe', provision: 'none', choiceVersion: 1, place: 'Cactus Flats' };
    let claims = 0;
    const mixedHaul = ['hunt-beast-meat', 'hunt-wolf-fang', 'hunt-legendary-material',
        'gather-river-fish', 'gather-river-fish-fine', 'gather-river-fish-superior',
        'gather-iron-sand-fine', 'gather-rime-crystal-pristine', 'gather-ember-ore',
        'gather-field-herb', 'gather-binding-fiber', 'gather-heartwood-bark'].map(itemId => ({ itemId, count: 1 }));
    await page.route('**/api/missions/report-pet-event', async route => {
        const body = route.request().postDataJSON();
        expect(body).toMatchObject({ petId: overflow.id, expeditionToken: 'qa-return', returnChoice: 'secure' });
        if (++claims === 1) return json(route, { error: 'The return desk is unavailable.' }, 503);
        delete overflow.expedition;
        overflow.xp = Number(overflow.xp) + 40;
        return json(route, { ok: true, character: state.character, _saveVersion: ++state.saveVersion, petXpEarned: 40,
            petId: overflow.id, expeditionToken: 'qa-return', returnChoice: 'secure', returnOutcome: 'secured',
            expeditionXp: 0, ryoEarned: 36, foundBone: 0, foundAura: 0, happinessCost: 0, missionsCompleted: [],
            materialRewards: mixedHaul, foundFate: 3,
            story: 'Returned safely from Cactus Flats.' });
    });
    await reloadSettled(page);
    await page.getByRole('button', { name: /Select Stoneback Tanuki/ }).click();
    await expect(page.getByRole('button', { name: 'Secure haul', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Secure haul', exact: true }).click();
    await expect(page.locator('#pet-expedition-claim-error')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Secure haul', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('Returned safely from Cactus Flats');
    for (const material of mixedHaul) {
        await expect(page.getByRole('dialog').locator('.expedition-reward-row').filter({ has: page.getByText(craftMaterialName(material.itemId), { exact: true }) })).toContainText('+1');
    }
    await expect(page.getByRole('dialog').locator('.expedition-reward-row').filter({ hasText: 'Fate Shard' })).toContainText('+3');
    await page.getByRole('dialog').getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Select Stoneback Tanuki', exact: true })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Launch expedition', exact: true })).toBeDisabled();
    state.character.pets = [];
    await reloadSettled(page);
    await expect(page.getByRole('button', { name: 'Go to World Map', exact: true })).toBeVisible();
    await expect(nav).toHaveCount(0);
});

test("refined integration festival navigation, crate, and market retry", async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    test.skip(!['desktop', 'phone', 'chromium-desktop', 'chromium-mobile'].includes(testInfo.project.name), 'Interaction coverage uses desktop and touch.');
    const state = await installPetHomeApi(page);
    state.character.ryo = 1_000_000;
    await page.route('**/api/festival/rally?*', route => {
        const serverNow = Date.now();
        return json(route, {
            ok: true, serverNow, progress: { reputation: 0, championships: 0, wins: 0, lastEntryDay: null, current: null, best: {} },
            daily: { day: new Date(serverNow).toISOString().slice(0, 10), seed: 1,
                tracks: ['grand-circuit', 'scorpions-spine', 'burning-dunes'], rivals: ['sahir', 'nima', 'rokan'] },
        });
    });
    await page.route('**/api/festival/caravan?*', route => json(route, { ok: true, progress: { reputation: 0, deliveries: 0, lastEntryDay: null, current: null, chains: {}, discoveries: [], history: [] }, daily: { seed: 1, weather: 'clear', contracts: [{ id: 'market-goods', title: 'The morning market', employer: 'Miraa', cargo: 'Market goods', description: 'Carry supplies through the dunes.', destination: 'Cactus Flats', difficulty: 1, reputationRequired: 0, payoutFactor: 1, nodes: 8, supplies: 18, objective: { kind: 'cargo', target: 70, label: 'Deliver at least 70% cargo' } }] }, serverNow: Date.now(), character: state.character, _saveVersion: ++state.saveVersion }));
    let pulls = 0;
    await page.route('**/api/festival/black-market', async route => {
        ++pulls;
        state.character.ryo -= 70_000;
        return json(route, { ok: true, reward: { tier: 'haul', label: 'A Tidy Haul', ryo: 5000, fateShards: 0, boneCharms: 0, auraStones: 0, mythicSeals: 0 }, dailyUsed: pulls, character: state.character, _saveVersion: ++state.saveVersion });
    });
    const lots = Array.from({ length: 13 }, (_, i) => ({ id: i.toString(16).padStart(32, '0'), asset: { id: `audit-item-${i}`, name: `Desert keepsake ${i + 1}`, kind: 'item', category: 'materials', rarity: 'uncommon', description: 'A keepsake from the trading quarter.', image: i === 12 ? '/qa-missing-art.webp' : '/items/hunt-torn-hide-v1.webp', stats: [] }, price: i === 0 ? 2_000_000 : 100, quantity: 1, currency: 'ryo', seller: 'miraa', sellerName: 'Miraa', state: 'active', createdAt: Date.now() - i }));
    const trades: unknown[] = [];
    const purchases: Record<string, unknown>[] = [];
    let browseAttempts = 0;
    await page.route('**/qa-missing-art.webp', route => route.fulfill({ status: 404 }));
    await page.route('**/api/festival/exchange', async route => {
        const body = route.request().postDataJSON();
        if (body.action === 'browse' && ++browseAttempts === 1) return json(route, { error: 'Trading desk temporarily unavailable.' }, 503);
        if (body.action === 'readiness') {
            const lot = lots.find(lot => lot.id === body.listingId)!;
            const blocked = lot.price > state.character.ryo;
            return json(route, { ok: true, readiness: { listingId: lot.id, observedAt: Date.now(), status: blocked ? 'blocked' : 'ready', listing: lot,
                ...(blocked ? { reasonCode: 'insufficient-funds', message: 'You need more ryo for this listing.' } : {}) } });
        }
        let listing;
        if (body.action === 'buy') {
            purchases.push(body);
            const lot = lots.find(lot => lot.id === body.listingId)!;
            if (purchases.length === 1) return json(route, { error: 'Trade confirmation interrupted.', pending: true }, 503);
            expect(lot.state).toBe('active');
            expect(body).toMatchObject({ expectedPrice: lot.price, expectedCurrency: lot.currency });
            state.character.ryo -= lot.price;
            lot.state = 'sold';
            listing = { ...lot, buyer: 'pethomevisualqa' };
            trades.push(listing);
        }
        return json(route, { ok: true, character: state.character, _saveVersion: ++state.saveVersion, listing, listings: lots.filter(lot => lot.state === 'active'), activity: trades, inventory: [], creatorItems: [], recoveryErrors: [] });
    });
    await gotoSettled(page, '/#/sunscarFestival');
    for (const [selector, title, back] of [
        ['.sunscar-attraction-rally button', 'Pet Rally', '.sunscar-rally .sunscar-back'],
        ['.sunscar-attraction-caravan button', 'Caravan Run', '.caravan-mode .sunscar-back'],
    ]) {
        await page.locator(selector).click();
        // Check focus after the real destination can be used. The initial heading
        // can briefly take focus before an invalid response opens an error.
        if (title === 'Pet Rally') {
            await expect(page.getByRole('button', { name: 'Prepare Grand Prix', exact: true })).toBeEnabled();
            await expect(page.locator('.rally-daily-courses li')).toHaveCount(3);
        } else {
            await expect(page.getByRole('button', { name: /The morning market/ })).toBeEnabled();
        }
        await expect(page.getByRole('heading', { name: title, exact: true })).toBeFocused();
        await expect.poll(() => page.getByRole('heading', { name: title, exact: true }).evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(360);
        await page.locator(back).click();
        await expect(page.locator(selector)).toBeFocused();
    }
    await page.getByRole('button', { name: 'Buy a sealed crate', exact: true }).click();
    // The Broker's crate shares the inventory cache reveal; its dialog is named after the reward tier.
    const crate = page.getByRole('dialog', { name: 'A Tidy Haul reward reveal', exact: true });
    await expect(crate).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open the crate', exact: true })).toBeFocused();
    await expect(page.locator('#root')).toHaveAttribute('inert', '');
    await page.getByRole('button', { name: 'Open the crate', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'A Tidy Haul', exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Return to the festival', exact: true })).toBeFocused();
    const scan = await new AxeBuilder({ page }).include('.cache-reveal-dialog').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(scan.violations).toEqual([]);
    await crate.locator('img').evaluateAll(images => Promise.all((images as HTMLImageElement[]).map(image => image.decode())));
    await page.screenshot({ path: testInfo.outputPath('broker-reward-viewport.png'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(crate).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Buy a sealed crate', exact: true })).toBeFocused();
    expect(pulls).toBe(1);
    await page.getByRole('button', { name: 'Enter the Exchange', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Sunscar Exchange', exact: true })).toBeFocused();
    await expect(page.getByRole('heading', { name: 'The trade ledger is unavailable' })).toBeVisible();
    await page.getByRole('button', { name: 'Reconnect', exact: true }).click();
    await expect(page.locator('.sx-listing')).toHaveCount(12);
    await page.locator('.sx-listing').first().click();
    await expect(page.getByRole('dialog')).toContainText(/You need more ryo/i);
    await expect(page.getByRole('button', { name: /^Buy for 2,000,000 ryo$/i })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.locator('.sx-listing').first()).toBeFocused();
    await page.getByRole('button', { name: 'Next →', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Browse the Exchange', exact: true })).toBeFocused();
    await expect(page.locator('.sx-listing')).toHaveCount(1);
    await expect(page.locator('.sx-asset-monogram')).toHaveText('Dk');
    await page.locator('.sx-listing').click();
    await page.getByRole('button', { name: /^Buy for 100 ryo$/i }).click();
    await expect(page.getByRole('dialog')).toContainText('Trade confirmation interrupted');
    await expect(page.getByRole('button', { name: /^Buy for 100 ryo$/i })).toBeDisabled();
    await page.getByRole('dialog').getByRole('button', { name: 'Retry saved trade', exact: true }).click();
    await expect(page.locator('.sx-success')).toBeFocused();
    expect(purchases).toHaveLength(2);
    expect(purchases[1]).toEqual(purchases[0]);
    expect(state.character.ryo).toBe(929_900);
    await expect(page.getByRole('dialog')).toHaveCount(0);
});


test("Warfront failed settlement allows Leave and recovers the exact report after navigation", async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const state = await installPetHomeApi(page);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const bodies: Record<string, unknown>[] = [];
    let recovered = false;
    await page.route("**/api/pet/warfront-start", async (route) => {
        const body = route.request().postDataJSON();
        if (body.resumeOnly) return route.fulfill({ status: 204 });
        return json(route, {
            token: "qa-warfront-exact-seal", seed: 23, reportKey: "23:tactical", theme: "central",
            stance: body.stance, doctrine: body.doctrine, buyPolicy: body.buyPolicy,
            opponentBuyPolicy: "balanced", opponentStance: "balanced", opponentDoctrine: "vanguard",
            bluePets: body.playerPetIds.map((id: string) => state.character.pets.find((p) => p.id === id)),
            redPets: state.character.pets.map((p, i) => ({ ...p, id: `rival-${i}`, hp: 1, attack: 1, defense: 1 })),
            expiresAt: Date.now() + 3_600_000, settleAfter: Date.now() - 1000,
            matchDurationMs: 120_000, safePlaybackForMs: 3_000_000,
        });
    });
    await page.route("**/api/pet/battle-result", async (route) => {
        bodies.push(route.request().postDataJSON());
        if (!recovered) return json(route, { error: "QA temporary settlement outage" }, 503);
        return json(route, { ok: true, character: state.character, _saveVersion: ++state.saveVersion });
    });
    await openHome(page);
    await page.getByRole("button", { name: "Pet Arena", exact: true }).click();
    await page.getByRole("button", { name: /Beastbound Warfront/ }).click();
    await page.getByRole("button", { name: "Start vs AI", exact: true }).click();
    await page.getByRole("button", { name: "Lock formation", exact: true }).click({ timeout: 30_000 });
    const report = page.getByRole("dialog", { name: "Tactical report and re-form" });
    for (let clash = 0; clash < 5; clash++) {
        await expect.poll(async () => await page.locator(".wfr-result").isVisible() || await report.isVisible(), { timeout: 90_000 }).toBe(true);
        if (await page.locator(".wfr-result").isVisible()) break;
        const acknowledge = page.getByRole("button", { name: "Report read, re-form band" });
        if (await acknowledge.isVisible()) await acknowledge.click();
        await report.getByRole("button", { name: "Lock & rematch" }).click();
        await expect(report).toBeHidden();
    }
    await expect(page.locator(".wfr-result")).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeVisible();
    const leave = page.getByRole("button", { name: "Leave the Warfront", exact: true });
    await expect(leave).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath("failed-report-leave-enabled.png") });
    await leave.click();
    await expect(page.locator(".wfr-result")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Pet Yard", exact: true }).click();
    recovered = true;
    await page.getByRole("button", { name: "Pet Arena", exact: true }).click();
    await expect.poll(() => bodies.length).toBe(2);
    await expect(page.getByRole("button", { name: "Try again", exact: true })).toHaveCount(0);
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[0].battleToken).toBe("qa-warfront-exact-seal");
    expect(bodies[0].warfrontPlan).toBeTruthy();
    const storage = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
    expect(storage).not.toContain("qa-warfront-exact-seal");
    expect(errors).toEqual([]);
});

test("a lost hatchery result survives reload and spends each parent use only once", async ({ page }) => {
    const state = await installPetHomeApi(page);
    const requests: Array<{ requestId: string; expectedUses: number[] }> = [];
    let releaseReplay!: () => void;
    const replay = new Promise<void>(resolve => { releaseReplay = resolve; });
    const parents = state.character.pets.filter(pet => pet.id === "qa-fire-1" || pet.id === "qa-fire-2");
    const uses = () => parents.map(pet => pet.breedingUsesRemaining);
    const before = uses();
    await page.route("**/api/pet/breeding/start", async route => {
        const request = route.request().postDataJSON();
        requests.push(request);
        if (requests.length === 1) return json(route, { ok: true });
        if (requests.length === 2) await replay;
        const replayed = request.requestId === requests[0].requestId;
        if (!replayed) {
            for (const pet of parents) pet.breedingUsesRemaining--;
            state.character.petBreedingReceipts.push("start:" + request.requestId);
            state.character.petBreeding = session("egg");
            state.saveVersion++;
        }
        return json(route, { ok: true, eggProduced: !replayed, character: state.character, session: state.character.petBreeding,
            serverTime: Date.now(), _saveVersion: state.saveVersion, replayed });
    });
    const chooseParents = async () => {
        await page.getByRole("button", { name: "Shinobi Hatchery" }).click();
        await page.getByLabel("First parent").selectOption("qa-fire-1");
        await page.getByLabel("Second parent").selectOption("qa-fire-2");
    };
    const confirm = async () => {
        await page.getByRole("button", { name: "Pair companions" }).click();
        await page.getByRole("button", { name: "Commit parents" }).click();
    };
    await openHome(page);
    await chooseParents();
    await confirm();
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText("could not be confirmed");
    expect(requests[0].expectedUses).toEqual(before);
    // On reload the save already records a failed pairing, but its reply was lost.
    for (const pet of parents) pet.breedingUsesRemaining--;
    state.character.petBreedingReceipts.push("start:" + requests[0].requestId);
    state.saveVersion++;
    await reloadHome(page);
    await chooseParents();
    try {
        await confirm();
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("button", { name: "Close", exact: true }).click({ timeout: 6_000 });
        await expect(dialog).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Pair companions" })).toBeDisabled();
    } finally {
        releaseReplay();
    }
    await expect(page.locator(".breeding-barn")).toContainText("previous pairing did not produce an egg");
    expect(requests[1].requestId).toBe(requests[0].requestId);
    expect(requests[1].expectedUses).toEqual(before.map(count => count - 1));
    expect(uses()).toEqual(before.map(count => count - 1));
    await confirm();
    await expect(page.getByRole("button", { name: "View egg in Sanctuary" })).toBeVisible();
    expect(requests).toHaveLength(3);
    expect(requests[2].requestId).not.toBe(requests[0].requestId);
    expect(uses()).toEqual(before.map(count => count - 2));
});

test("changing a parent clears the Trait Cord before a new pairing", async ({ page }) => {
    const state = await installPetHomeApi(page);
    Object.assign(state.character, { coastGoods: { "trait-cord": 1 } });
    state.character.pets.push(pet("qa-new-parent", "rare-26", "Cinder", "Fire", "rare", 5, { trait: "Lucky" }));
    let attempts = 0;
    await page.route("**/api/pet/breeding/start", route => { attempts++; return json(route, {}, 409); });
    await openHome(page);
    await page.getByRole("button", { name: "Shinobi Hatchery" }).click();
    const first = page.getByLabel("First parent");
    await first.selectOption("qa-fire-1");
    await page.getByLabel("Second parent").selectOption("qa-fire-2");
    const cord = page.getByRole("combobox", { name: /Trait Cord/ });
    await cord.selectOption("parent1");
    const review = page.getByRole("button", { name: "Pair companions" });
    const dialog = page.getByRole("dialog");
    await review.click();
    await expect(dialog).toContainText("A Trait Cord carries Swift");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await first.selectOption("qa-new-parent");
    await expect(cord).toHaveValue("");
    await review.click();
    await expect(dialog).toContainText("Cinder");
    await expect(dialog).not.toContainText("A Trait Cord carries");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await cord.selectOption("parent1");
    await review.click();
    await expect(dialog).toContainText("A Trait Cord carries Lucky");
    expect(attempts).toBe(0);
});

test("expedition launch survives reload and a recovered haul keeps its original choice", async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    test.skip(!['chromium-desktop', 'chromium-mobile', 'firefox-desktop', 'webkit-desktop'].includes(testInfo.project.name),
        'Check expedition recovery in every engine and on touch.');
    const state = await installPetHomeApi(page);
    const pet = state.character.pets[0];
    pet.level = 80;
    pet.maxLevel = 100;
    const launches: string[] = [];
    const choices: string[] = [];
    const durationMinutes = 45;
    const durationMs = durationMinutes * 60_000;
    const endsAt = Date.now() - 30_000;
    await page.route('**/api/missions/expedition-start', async route => {
        const body = route.request().postDataJSON();
        expect(body).toMatchObject({ petId: pet.id, expType: 'scout', risk: 'safe', provision: 'none' });
        launches.push(body.launchId);
        const token = body.launchId.replaceAll('-', '');
        // The first answer was cut short. The next load still has the previous save.
        if (launches.length === 1) return json(route, { ok: true, token });
        if (launches.length > 2) return json(route, { error: 'Start desk unavailable.' }, 503);
        pet.expedition = { type: 'scout', token, startedAt: endsAt - durationMs, endsAt, durationMs,
            risk: 'safe', provision: 'none', choiceVersion: 1, place: 'Cactus Flats' };
        return json(route, { ok: true, replayed: true, durationMinutes, token, endsAt,
            character: state.character, _saveVersion: ++state.saveVersion });
    });
    await page.route('**/api/missions/report-pet-event', async route => {
        const body = route.request().postDataJSON();
        choices.push(body.returnChoice);
        const expeditionToken = launches[0].replaceAll('-', '');
        expect(body).toMatchObject({ event: 'expedition', petId: pet.id, expeditionToken });
        const fields = {
            ok: true, petId: pet.id, expeditionToken, returnChoice: 'investigate', returnOutcome: 'discovery',
            expeditionXp: 0, petXpEarned: 120, ryoEarned: 36, happinessCost: 0, foundBone: 0, foundAura: 0, foundFate: 0,
            materialRewards: [{ itemId: 'hunt-wolf-fang', count: 1 }], missionsCompleted: [],
            story: 'A cache was waiting behind the old marker.', outcomeLabel: 'Final lead uncovered',
        };
        if (choices.length === 1) {
            const wrong = structuredClone(state.character);
            delete wrong.pets[0].expedition;
            return json(route, { ...fields, expeditionToken: 'other-trip', character: wrong, _saveVersion: ++state.saveVersion });
        }
        delete pet.expedition;
        pet.xp = Number(pet.xp) + 120;
        return json(route, { ...fields, replayed: true, character: state.character, _saveVersion: ++state.saveVersion });
    });
    const board = page.getByRole('navigation', { name: 'Pet Yard activities' }).getByRole('button', { name: 'Expeditions', exact: true });
    const launch = page.getByRole('button', { name: 'Launch expedition', exact: true });
    const notice = page.locator('#pet-expedition-claim-error');
    await gotoSettled(page, '/#/pets');
    await board.click();
    await launch.click();
    await expect(notice).toContainText('Departure unconfirmed');
    await expect(launch).toBeEnabled();
    expect(launches[0]).toMatch(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i);
    await reloadSettled(page);
    await board.click();
    await launch.click();
    await page.getByRole('button', { name: 'Investigate final lead', exact: true }).click();
    expect(launches).toEqual([launches[0], launches[0]]);
    await expect(notice).toContainText('did not match this journey');
    await expect(page.locator('#pet-expedition-result-story')).toHaveCount(0);
    await page.getByRole('button', { name: 'Secure haul', exact: true }).click();
    const receipt = page.getByRole('dialog');
    await expect(receipt).toContainText('Previously collected.');
    await expect(receipt).toContainText('Final lead uncovered');
    await expect(receipt).toContainText('A cache was waiting behind the old marker.');
    expect(choices).toEqual(['investigate', 'secure']);
    await receipt.getByRole('button', { name: 'Continue', exact: true }).click();
    await launch.click();
    await expect(notice).toContainText('Start desk unavailable.');
    expect(launches).toHaveLength(3);
    expect(launches[2]).not.toBe(launches[0]);
});

test('the yard confirms the worn piece before replacing summon gear or releasing a companion', async ({ page }) => {
    test.setTimeout(120_000);
    const state = await installPetHomeApi(page);
    const pet = state.character.pets[0];
    const pve = 'pve-hunters-bond-harness', next = 'pve-frenzy-claw';
    pet.loadout = { pve, pveDurability: 3, consumable: 'consum-phantom-charm' };
    Object.assign(state.character, { inventory: [next] });
    const orders: Array<Record<string, unknown>> = [];
    await page.route('**/api/pet/progress', async route => {
        const body = route.request().postDataJSON();
        orders.push(body);
        if (orders.length === 1) return json(route, { error: 'Equipment changed. Check this companion.' }, 409);
        pet.loadout = { pve: next, pveDurability: 20, consumable: 'consum-phantom-charm' };
        state.character.inventory = [];
        return json(route, { ok: true, action: 'equip', character: state.character, pet, _saveVersion: ++state.saveVersion });
    });
    await gotoSettled(page, '/#/pets');
    await page.getByRole('button', { name: 'Select Sumi', exact: true }).click();
    await page.getByRole('navigation', { name: 'Pet Yard activities' }).getByRole('button', { name: 'Equipment', exact: true }).click();
    const slot = page.locator('#pet-pve-gear');
    const dialog = page.getByRole('alertdialog');
    await slot.selectOption(next);
    await expect(dialog).toContainText('3 remaining summons');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(orders).toHaveLength(0);
    await expect(slot).toHaveValue(pve);
    await slot.selectOption(next);
    await dialog.getByRole('button', { name: 'Replace' }).click();
    await expect(dialog).toContainText('Equipment changed');
    await page.locator('.game-alert-ok').click();
    await expect(slot).toHaveValue(pve);
    await slot.selectOption(next);
    await dialog.getByRole('button', { name: 'Replace' }).click();
    await expect(slot.locator('option:checked')).toContainText('20/20');
    expect(orders).toHaveLength(2);
    for (const order of orders) expect(order).toMatchObject({ action: 'equip', slot: 'pve', petId: pet.id, previous: pve, remaining: 3, itemId: next });
    await page.locator('.pet-yard-manage summary').click();
    await page.getByRole('button', { name: 'Release companion' }).click();
    await expect(dialog).toContainText('20 summons left');
    await expect(dialog).toContainText('Phantom Charm will return to your bag');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(orders).toHaveLength(2);
});

test('Sanctuary recovers its list and confirms only the selected arrival', async ({ page }) => {
    test.setTimeout(120_000);
    const state = await installPetHomeApi(page);
    const resident = state.sanctuaryItems[0];
    resident.pet.loadout = { pve: 'pve-frenzy-claw', pveDurability: 1, consumable: 'consum-phantom-charm' };
    await openHome(page);
    let failRead = true;
    await page.route('**/api/pet/sanctuary/list?*', async route => {
        if (!failRead) return route.fallback();
        failRead = false;
        return json(route, { ok: true, total: 2, items: [resident, resident] });
    });
    const orders: Array<Record<string, unknown>> = [];
    await page.route('**/api/pet/sanctuary/transfer', async route => {
        orders.push(route.request().postDataJSON());
        if (orders.length === 1) return json(route, {
            ok: true, action: 'release', replayed: false, pet: state.sanctuaryItems[1].pet,
            character: state.character, _saveVersion: state.saveVersion + 1,
        });
        state.sanctuaryItems.shift();
        Object.assign(state.character, { inventory: ['consum-phantom-charm'] });
        return json(route, { ok: true, action: 'release', replayed: false, pet: resident.pet,
            character: state.character, _saveVersion: ++state.saveVersion });
    });
    await page.getByRole('button', { name: 'Sanctuary', exact: true }).click();
    const refresh = page.getByRole('button', { name: 'Refresh Sanctuary' });
    await expect(refresh).toBeVisible();
    await expect(page.getByText('Every habitat is ready')).toHaveCount(0);
    await refresh.click();
    const cards = page.locator('.pet-sanctuary-card');
    await expect(cards).toHaveCount(2);
    const release = cards.first().getByRole('button', { name: 'Release' });
    const dialog = page.getByRole('alertdialog');
    await release.click();
    await expect(dialog).toContainText('1 summon left');
    await expect(dialog).toContainText('Phantom Charm');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(orders).toHaveLength(0);
    await release.click();
    await dialog.getByRole('button', { name: 'Release', exact: true }).click();
    await expect(refresh).toBeVisible();
    await expect(cards).toHaveCount(2);
    await expect(release).toBeDisabled();
    await refresh.click();
    await expect(release).toBeEnabled();
    await release.click();
    await dialog.getByRole('button', { name: 'Release', exact: true }).click();
    await expect(page.locator('.pet-sanctuary-message')).toContainText('released');
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('Tideback Otter');
    expect(orders).toHaveLength(2);
    for (const order of orders) expect(order).toMatchObject({ action: 'release', petId: resident.pet.id, storedAt: resident.storedAt });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
