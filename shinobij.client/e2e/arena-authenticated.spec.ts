import { expect, test, type Page, type Route } from "@playwright/test";
import { installBattleModel } from "./helpers/battle-model";
import { isModelWeapon, MODEL_WEAPONS } from "../../shared/model-medallions";
import { PUBLIC_CAPABILITY_IDS } from "../../shared/public-capabilities";
import { RANKED_MIN_LEVEL } from "../../shared/ranked-eligibility";
import { LATEST_PATCH_NOTE } from "../src/data/patch-notes";
import type { SoloPveActionInput, SoloPveSession } from "../src/lib/solo-pve-api";

type SavePayload = {
    character?: Record<string, unknown>;
    creatorEvents?: unknown[];
    [key: string]: unknown;
};

type PracticeStartPayload = {
    playerName?: string;
    opponentId?: string;
    opponentLevel?: number;
    battleKind?: string;
    resumeWorldFight?: boolean;
    resumeAiFight?: boolean;
};

type SoloActionPayload = SoloPveActionInput & {
    sessionId: string;
    playerName: string;
    expectedVersion: number;
    moveToken: string;
};

const PLAYER_NAME = "ArenaAudit";
const PLAYER_SLUG = "arenaaudit";
const SESSION_ID = "e2e-practice-session";
const PRACTICE_TOKEN = "e2e-practice-token";

function json(route: Route, body: unknown, status = 200) {
    return route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
    });
}

function practiceSession(version = 1, spellRange = 3): SoloPveSession {
    const now = Date.now();
    return {
        runtime: "solo-pve",
        schemaVersion: 1,
        sessionId: SESSION_ID,
        ownerSlug: PLAYER_SLUG,
        encounter: {
            kind: "practice",
            id: "builtin-ai-mist-sentinel",
            level: 8,
        },
        player: {
            name: PLAYER_NAME,
            hp: 200,
            maxHp: 200,
            chakra: 100,
            maxChakra: 100,
            stamina: 100,
            maxStamina: 100,
            shield: 0,
            statuses: [],
            pos: 54,
            character: {
                level: 1,
                village: "Stormveil Village",
                visual: "",
                equipment: {},
                pvpItems: [],
                jutsu: [{
                    id: "e2e-water-needle",
                    name: "Water Needle",
                    type: "Ninjutsu",
                    element: "Water",
                    target: "SINGLE_ENEMY",
                    method: "DAMAGE",
                    ap: 35,
                    range: spellRange,
                    effectPower: 25,
                    cooldown: 0,
                    chakraCost: 5,
                    staminaCost: 0,
                    tags: [],
                }],
            },
        },
        enemy: {
            name: "Mist Sentinel",
            hp: 120,
            maxHp: 120,
            chakra: 80,
            maxChakra: 80,
            stamina: 80,
            maxStamina: 80,
            shield: 0,
            statuses: [],
            pos: 55,
            character: {
                level: 8,
                village: "Mist",
                visual: "builtin-ai-mist-sentinel",
                jutsu: [],
            },
        },
        round: 1,
        activeSide: "player",
        ap: { player: 100, enemy: 100 },
        actionsThisTurn: 0,
        cooldowns: { player: {}, enemy: {} },
        groundEffects: [],
        itemCharges: {},
        itemsUsed: {},
        environment: {
            biome: "central",
            weatherPositiveElement: "Water",
            weatherNegativeElement: "Fire",
            blockedTiles: [],
        },
        status: "active",
        winner: null,
        outcome: null,
        settlementState: "pending",
        log: ["--- Round 1 ---", `${PLAYER_NAME} faces Mist Sentinel.`],
        events: [],
        eventSeq: 0,
        version,
        createdAt: now,
        lastActionAt: now,
        expiresAt: now + 30 * 60_000,
        recentMoveTokens: [],
    };
}

function applyAuthoritativeAction(session: SoloPveSession, payload: SoloActionPayload): SoloPveSession {
    const actionLabel = payload.type === "basicAttack" ? "attacks" : payload.type;
    const enemy = payload.type === "basicAttack"
        ? { ...session.enemy, hp: Math.max(1, session.enemy.hp - 25) }
        : session.enemy;
    const seal = payload.type === "summon" ? session.pendingCompanion : undefined;
    return {
        ...session,
        ...(seal && { pendingCompanion: undefined, companion: {
            ...session.player, name: seal.name, pos: 53, petId: seal.petId, hp: seal.hp, maxHp: seal.hp,
            character: { companion: true, visual: seal.petId, companionSpecies: 'starter-fire-r' },
            baseDamage: seal.damage, happiness: seal.happiness, loyal: seal.loyal, moves: seal.moves,
            cooldowns: {}, roundsLeft: 4, pveGearId: seal.pveGearId,
        } }),
        enemy,
        round: session.round + 1,
        actionsThisTurn: 0,
        activeSide: "player",
        ap: { player: 100, enemy: 100 },
        log: [...session.log, `${PLAYER_NAME} ${actionLabel}; the sealed server advances the round.`],
        version: session.version + 1,
        eventSeq: session.eventSeq + 1,
        lastActionAt: Date.now(),
        recentMoveTokens: [...session.recentMoveTokens, payload.moveToken],
    };
}

async function installArenaApi(page: Page, options: {
    fitted?: Awaited<ReturnType<typeof installBattleModel>>;
    holdAndFailFirstPracticeStart?: boolean;
    certifyRankedQueueLifecycle?: boolean;
    finishPracticeOutcome?: 'win' | 'loss';
    summonPricing?: { cost: number; ap: number };
    practiceSnapshot?: SoloPveSession;
    practiceReply?: (previous: SoloPveSession, next: SoloPveSession) => SoloPveSession;
} = {}) {
    await page.addInitScript(() => localStorage.setItem("villageView.v1", "menu"));
    let save: SavePayload | null = null;
    let saveVersion = 0;
    let activeSession: SoloPveSession | null = null;
    let practiceStartCount = 0;
    let genericResumeSuccessCount = 0;
    let allowPracticeSettle = false;
    const practiceStartPayloads: PracticeStartPayload[] = [];
    const actionPayloads: SoloActionPayload[] = [];
    const rankedQueueActions: string[] = [];
    const rankedWeaponChoices: string[] = [];
    let rankedQueueJoined = false;
    let releaseFirstPracticeStart: (() => void) | null = null;
    let releaseRankedJoin: (() => void) | null = null;
    let releaseRankedPoll: (() => void) | null = null;
    const firstPracticeStartGate = new Promise<void>((resolve) => {
        releaseFirstPracticeStart = resolve;
    });
    const rankedJoinGate = new Promise<void>((resolve) => {
        releaseRankedJoin = resolve;
    });
    const rankedPollGate = new Promise<void>((resolve) => {
        releaseRankedPoll = resolve;
    });

    await page.route("**/api/**", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname;

        if (path === "/api/perf-beacon") return route.fulfill({ status: 204 });
        if (path === "/api/world/sector-layout" && options.fitted) {
            return json(route, { obstaclesEnabled: false, playerGaitsEnabled: true, modelArtBase: options.fitted.base });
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
        if (path === "/api/player-auth") return json(route, { ok: true, token: "e2e-arena-session-token" });

        if (path.toLowerCase() === "/api/save/arenaaudit") {
            if (url.searchParams.get("ack") === "1") return json(route, { ok: true });
            if (request.method() === "GET") {
                return save ? json(route, { ...save, _saveVersion: saveVersion }) : json(route, { error: "Not found" }, 404);
            }
            if (request.method() === "POST") {
                const incoming = request.postDataJSON() as SavePayload;
                saveVersion += 1;
                save = {
                    ...incoming,
                    currentSector: 0,
                    creatorEvents: [],
                    triggeredEvents: [],
                    character: {
                        ...(incoming.character ?? {}),
                        ...(options.fitted ? { playerModel: options.fitted.model, playerModelSlots: [options.fitted.model, null] } : {}),
                        onboardingStep: "done",
                        level: options.certifyRankedQueueLifecycle ? RANKED_MIN_LEVEL : 1,
                        ryo: 1_000_000,
                    },
                };
                return json(route, { ok: true, _saveVersion: saveVersion });
            }
        }

        if (path === "/api/missions/ai-fight-start" && request.method() === "POST") {
            const payload = request.postDataJSON() as PracticeStartPayload;
            if (payload.resumeWorldFight) return json(route, { error: "No active World encounter" }, 404);
            if (payload.resumeAiFight) {
                if (!activeSession) return json(route, { error: "No active AI encounter" }, 404);
                genericResumeSuccessCount += 1;
                return json(route, {
                    token: PRACTICE_TOKEN,
                    sessionId: SESSION_ID,
                    session: activeSession,
                    resumed: true,
                    opponentId: "builtin-ai-mist-sentinel",
                    opponentName: "Mist Sentinel",
                    battleKind: "practice",
                });
            }
            if (payload.battleKind === "practice") {
                practiceStartCount += 1;
                practiceStartPayloads.push(payload);
                if (options.holdAndFailFirstPracticeStart && practiceStartCount === 1) {
                    await firstPracticeStartGate;
                    return json(route, { error: "Practice authority temporarily unavailable." }, 503);
                }
                activeSession = options.practiceSnapshot ?? practiceSession();
                if (options.summonPricing) {
                    activeSession.ap.player = options.summonPricing.ap;
                    activeSession.pendingCompanion = { petId: 'priced-pet', name: 'Price Check Pet', hp: 200, damage: 40,
                        happiness: 100, loyal: false, moves: [], pveGearId: '', summonApCost: options.summonPricing.cost };
                }
                return json(route, {
                    token: PRACTICE_TOKEN,
                    sessionId: SESSION_ID,
                    session: activeSession,
                    opponentId: "builtin-ai-mist-sentinel",
                    opponentName: "Mist Sentinel",
                    battleKind: "practice",
                });
            }
        }

        if (path === "/api/solo-pve/state" && request.method() === "GET") {
            return activeSession
                ? json(route, { ok: true, session: activeSession })
                : json(route, { error: "Session not found" }, 404);
        }
        if (path === "/api/solo-pve/action" && request.method() === "POST") {
            const payload = request.postDataJSON() as SoloActionPayload;
            actionPayloads.push(payload);
            if (!activeSession || payload.sessionId !== SESSION_ID || payload.playerName !== PLAYER_NAME) {
                return json(route, { error: "Session identity mismatch" }, 404);
            }
            if (payload.expectedVersion !== activeSession.version) {
                return json(route, { applied: false, reason: "stale-version", session: activeSession }, 409);
            }
            const next = applyAuthoritativeAction(activeSession, payload);
            activeSession = options.practiceReply?.(activeSession, next) ?? next;
            if (options.finishPracticeOutcome) activeSession = { ...activeSession, status: 'done',
                winner: options.finishPracticeOutcome === 'win' ? 'player' : 'enemy', outcome: options.finishPracticeOutcome,
                enemy: options.finishPracticeOutcome === 'win' ? { ...activeSession.enemy, hp: 0 } : activeSession.enemy,
                player: options.finishPracticeOutcome === 'loss' ? { ...activeSession.player, hp: 0 } : activeSession.player };
            return json(route, { applied: true, session: activeSession });
        }

        if (path === '/api/missions/report-ai-fight' && options.finishPracticeOutcome) {
            if (!allowPracticeSettle) return json(route, { error: 'Temporary practice result outage.' }, 503);
            activeSession = null;
            return json(route, { ok: true, outcome: options.finishPracticeOutcome, xp: 0, ryo: 0, statPoints: 0,
                character: save?.character, _saveVersion: saveVersion });
        }

        if (path === "/api/pvp/bounty") return json(route, { ok: true, bounties: [] });
        if (path === "/api/pvp/ranked-format-weapon" && request.method() === "POST") {
            const payload = request.postDataJSON() as { weaponId?: string };
            const weaponId = String(payload.weaponId ?? "");
            rankedWeaponChoices.push(weaponId);
            saveVersion += 1;
            const character = { ...(save?.character ?? {}), rankedFormatWeaponId: weaponId };
            save = { ...(save ?? {}), character };
            return json(route, { ok: true, weaponId, character, _saveVersion: saveVersion });
        }
        if (path === "/api/pvp/ranked-queue") {
            if (!options.certifyRankedQueueLifecycle) {
                return json(route, { enabled: false, inQueue: false, queueSize: 0 });
            }
            if (request.method() === "GET") {
                return json(route, { enabled: true, inQueue: rankedQueueJoined, queueSize: rankedQueueJoined ? 1 : 0 });
            }

            const payload = request.postDataJSON() as { action?: string };
            const action = String(payload.action ?? "");
            rankedQueueActions.push(action);
            if (action === "join") {
                await rankedJoinGate;
                rankedQueueJoined = true;
                return json(route, { enabled: true, inQueue: true, queueSize: 1, match: null });
            }
            if (action === "poll") {
                await rankedPollGate;
                return json(route, { enabled: true, inQueue: rankedQueueJoined, queueSize: rankedQueueJoined ? 1 : 0, match: null });
            }
            if (action === "leave") {
                rankedQueueJoined = false;
                return json(route, { enabled: true, inQueue: false, queueSize: 0, match: null });
            }
            return json(route, { error: "Unexpected ranked queue action" }, 400);
        }
        if (path === "/api/battle-lock") return json(route, { ok: true, lock: null });
        if (path === "/api/world-state") return json(route, { territories: [], wars: [], standings: [] });
        if (path === "/api/clan/war/list") return json(route, { wars: [] });
        if (path === "/api/game-state") return json(route, { villageStates: {}, arenaActiveFights: [] });
        if (path === "/api/weekly-boss") return json(route, { boss: null, fightEnabled: true });
        if (path === "/api/ranked-season") return json(route, { current: null, lastSeason: null });
        if (path === "/api/legacy/status") return json(route, { enabled: false });
        if (path === "/api/towers/floors") return json(route, { floors: [] });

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
        });
    });

    return {
        hasSave: () => save !== null,
        practiceStartCount: () => practiceStartCount,
        practiceStartPayloads: () => practiceStartPayloads,
        actionPayloads: () => actionPayloads,
        genericResumeSuccessCount: () => genericResumeSuccessCount,
        releaseFirstPracticeStart: () => releaseFirstPracticeStart?.(),
        rankedQueueActions: () => [...rankedQueueActions],
        rankedWeaponChoices: () => [...rankedWeaponChoices],
        releaseRankedJoin: () => releaseRankedJoin?.(),
        releaseRankedPoll: () => releaseRankedPoll?.(),
        allowPracticeSettle: () => { allowPracticeSettle = true; },
        character: () => save?.character,
    };
}

for (const outcome of ['win', 'loss'] as const) test(`practice ${outcome} waits for its result and returns to Battle Arena without hospitalization`, async ({ page }, info) => {
    test.setTimeout(120000);
    test.skip(!['chromium-desktop', 'chromium-mobile'].includes(info.project.name), 'Practice completion on desktop and phone.');
    const api = await installArenaApi(page, { finishPracticeOutcome: outcome });
    await createAccount(page);
    await expect.poll(api.hasSave).toBe(true);
    await restoreVillage(page);
    await openBattleArena(page);
    const startingHp = api.character()?.hp;
    await chooseLevelAndStart(page);
    await combatSurface(page).getByRole('button', { name: /^Attack/ }).click();
    await combatSurface(page).locator('button.hex-tile.hex-enemy.jutsu-target-tile').click();
    const result = page.getByRole('dialog', { name: outcome === 'win' ? 'Fight won' : 'Fight lost', exact: true });
    await expect(result.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
    api.allowPracticeSettle();
    await result.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect(result.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(0);
    await expect(result.getByRole('button', { name: 'Go to Hospital', exact: true })).toHaveCount(0);
    await page.screenshot({ path: info.outputPath(`practice-${outcome}-result.png`), fullPage: true });
    await result.getByRole('button', { name: outcome === 'win' ? 'Continue' : 'Return', exact: true }).click();
    await expect(combatSurface(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Battle Arena', exact: true })).toBeVisible();
    expect(api.character()?.hospitalized).not.toBe(true);
    expect(api.character()?.hp).toBe(startingHp);
});

async function createAccount(page: Page, starter: 0 | 1 = 0) {
    // Decorative asset requests can remain active after the creator is usable.
    // The controls below provide the readiness checks this journey needs.
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.getByTestId("start-create").click();
    await page.locator(".cc-village-card").first().click();
    await page.getByRole("button", { name: "Choose bloodline" }).click();
    await page.locator(".cc-bloodline-card").first().click();
    await page.getByRole("button", { name: "Choose avatar" }).click();
    await page.locator(".cc-avatar-card").nth(starter).click();
    await page.getByRole("button", { name: "Preview Shinobi" }).click();
    await page.getByRole("button", { name: "Name and password" }).click();
    await page.getByLabel("Name").fill(PLAYER_NAME);
    await page.locator("#cc-password").fill("Audit!Pass1234");
    await page.locator("#cc-confirm-password").fill("Audit!Pass1234");
    await page.locator("#cc-birth-year").selectOption("1995");
    await page.getByRole("button", { name: "Enter the World" }).click();
}

async function restoreVillage(page: Page) {
    await page.goto("/#/village");
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByRole("button", { name: "Enter Battle Arena" })).toBeVisible();
}

async function openArenaDistrict(page: Page, dismissLevelUpPrompts = false) {
    await page.goto("/#/centralHub");
    await page.reload({ waitUntil: "networkidle" });
    if (dismissLevelUpPrompts) {
        // The eligible fixture crosses several story thresholds at once; finish
        // each queued scene before entering the Arena District.
        const skipScene = page.getByRole("button", { name: "Skip", exact: true });
        await skipScene.click({ timeout: 20_000 });
        for (let scene = 1; scene < 8; scene += 1) {
            try {
                await skipScene.click({ timeout: 5_000 });
            } catch {
                break;
            }
        }
    }
    await page.getByRole("button", { name: /Arena District/ }).click();
    await expect(page.getByRole("heading", { name: "Arena District" })).toBeVisible();
}

async function openBattleArena(page: Page) {
    await page.getByRole("button", { name: "Enter Battle Arena" }).click();
    await expect(page.getByRole("heading", { name: "Battle Arena" })).toBeVisible();
}

function combatSurface(page: Page) {
    return page.locator(".mission-arena-fight");
}

for (const { cost, ap } of [{ cost: 20, ap: 19 }, { cost: 20, ap: 20 }, { cost: 0, ap: 0 }]) {
    test(`pet summon displays sealed ${cost} AP cost with ${ap} AP available`, async ({ page }, info) => {
        test.setTimeout(120_000);
        const api = await installArenaApi(page, { summonPricing: { cost, ap } });
        await createAccount(page);
        await expect.poll(api.hasSave).toBe(true);
        // Let registration finish its own navigation before entering combat.
        await expect(page.getByRole('button', { name: 'Enter Battle Arena' })).toBeVisible({ timeout: 30_000 });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await openBattleArena(page);
        await chooseLevelAndStart(page);
        const button = combatSurface(page).locator('.summon-pet-command');
        await expect(button).toContainText(`${cost} AP`);
        await expect(button.locator('small')).toHaveCSS('clip-path', 'none');
        if (ap < cost) {
            await expect(button).toBeDisabled();
        } else {
            await expect(button).toBeEnabled();
            await button.click();
            await expect(button).toHaveAttribute('aria-pressed', 'true');
            expect(api.actionPayloads().length).toBe(0, 'arming does not submit or spend AP');
            await combatSurface(page).locator('button.hex-tile.jutsu-self-target-tile').click();
            await expect.poll(() => api.actionPayloads().filter(action => action.type === 'summon').length).toBe(1);
            const pet = combatSurface(page).locator('[data-battlefield-actor-id="companion"]');
            const sprite = pet.getByAltText('Price Check Pet');
            await expect(pet).toHaveAttribute('data-battlefield-sprite-kind', 'quadruped');
            await expect(sprite).toHaveAttribute('src', /\/combat-actors\/pets\/quadruped\/starter-fire-r-guard\.webp/);
            await expect.poll(() => sprite.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
        }
        await page.screenshot({ path: info.outputPath(`summon-${cost}-ap-${ap}.png`), fullPage: true });
    });
}

async function chooseLevelAndStart(page: Page) {
    const spar = page.locator("section.summary-box").filter({
        has: page.getByRole("heading", { name: /Combat Spar — Fight AI/ }),
    });
    await spar.locator('input[type="number"]').fill("8");
    await spar.getByRole("button", { name: "Start AI battle" }).click();
}

test('a group fight restores the summoned species on the board and in inspection without the owner roster', async ({ page }) => {
    test.setTimeout(120_000);
    const { buildSoloPveAiEncounter } = await import('../../api/solo-pve/_ai-encounter');
    const { attachHuntCombat, applyHuntCombatAction } = await import('../../api/solo-pve/_hunt-combat');
    const pet = { id: 'owned-instance', templateId: 'starter-wind', evolutionStage: 1, level: 75, name: 'Storm Hawk', hp: 1800 };
    const profile = { id: 'builtin-ai-mist-sentinel', name: 'Mist Sentinel', level: 50, hp: 10000, jutsuIds: [] };
    const fight = buildSoloPveAiEncounter({ sessionId: SESSION_ID, playerName: PLAYER_NAME, now: Date.now(), admin: null, profile,
        save: { character: { ...practiceSession().player.character, name: PLAYER_NAME, level: 65, hp: 10000,
            pets: [pet], activePetId: pet.id } }, encounter: { kind: 'generic-ai', id: profile.id, sourceId: profile.id } });
    attachHuntCombat(fight, { kind: 'hunt-pack', huntRunId: 'group-summon', sourceId: 'group-summon', sector: 1,
        stage: 0, displayName: 'Hunt', huntFormation: { version: 1, kind: 'pack', count: 3 } });
    const summoned = applyHuntCombatAction(fight, { type: 'huntAction', action: { type: 'summon' } }, {});
    expect(summoned.applied).toBe(true);
    const api = await installArenaApi(page, { practiceSnapshot: JSON.parse(JSON.stringify(summoned.session)) });
    await createAccount(page);
    await expect.poll(api.hasSave).toBe(true);
    await expect(page.getByRole('button', { name: 'Enter Battle Arena' })).toBeVisible({ timeout: 30000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openBattleArena(page);
    await chooseLevelAndStart(page);

    const tile = page.locator('#tower-board-actor-companion-0');
    const sprite = tile.getByAltText(pet.name);
    const guard = /\/combat-actors\/pets\/flying\/starter-wind-r-guard\.webp/;
    await expect(sprite).toHaveAttribute('src', guard);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(sprite).toHaveAttribute('src', guard);
    await tile.click();
    const portrait = page.locator('.tower-fighter-portrait:visible').last();
    await expect(portrait).toHaveAttribute('src', guard);
    await expect.poll(() => portrait.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);

    await page.route('**/combat-actors/pets/flying/starter-wind-r-guard.webp*', route => route.fulfill({ status: 404 }));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(sprite).toHaveAttribute('src', /starter-wind-r-idle\.webp/);
    await expect.poll(() => sprite.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
});

async function assertAuthoritativeCombatSurface(page: Page, compact: boolean) {
    const combat = combatSurface(page);
    await expect(combat).toBeVisible();
    await expect(combat.locator(".hex-battlefield")).toBeVisible();
    await expect(combat.locator(".hex-tile")).toHaveCount(120);
    await expect(combat.getByRole("button", { name: /^Attack/ })).toBeEnabled();
    await expect(combat.getByRole("button", { name: /^Wait/ })).toBeEnabled();
    await expect(combat.getByRole("button", { name: /^Water Needle/ })).toBeEnabled();

    const log = combat.getByRole("log", { name: "Battle log" });
    if (compact) {
        const actionsTab = combat.getByRole("tab", { name: "Actions" });
        const battleLogTab = combat.getByRole("tab", { name: /^Battle log/ });
        await expect(actionsTab).toHaveAttribute("tabindex", "0");
        await expect(battleLogTab).toHaveAttribute("tabindex", "-1");
        await actionsTab.focus();
        await actionsTab.press("ArrowRight");
        await expect(battleLogTab).toBeFocused();
        await expect(battleLogTab).toHaveAttribute("aria-selected", "true");
        await expect(log).toContainText(`${PLAYER_NAME} faces Mist Sentinel.`);

        await battleLogTab.press("ArrowLeft");
        await expect(actionsTab).toBeFocused();
        await expect(actionsTab).toHaveAttribute("aria-selected", "true");
    } else {
        // Wide desktop keeps actions, loadout, and the widened log visible
        // together; pet summon stays in the same basic-action strip as Cleanse.
        await expect(combat.locator(".battle-tabbar")).toBeHidden();
        await expect(combat.locator(".combat-jutsu-bar")).toBeVisible();
        await expect(combat.locator(".shinobi-command-bar .summon-pet-command")).toBeVisible();
        await expect(combat.locator(".combat-layout")).toHaveClass(/combat-log-wide/);
        await expect(log).toBeVisible();
        await expect(log).toContainText(`${PLAYER_NAME} faces Mist Sentinel.`);
    }
}

test.describe('painted combat', () => {
    test.use({ contextOptions: { reducedMotion: 'no-preference' } });

    const encounters = [
        { title: 'a strike, boss reply and live motion preference keep both actors on their tiles', ranged: false, model: 'starter' },
        { title: 'a four-hex jutsu reaches the boss before its ranged reply', ranged: true, model: 'starter' },
        { title: 'an equipped model catches up to the live seal and releases at four hexes', ranged: true, model: 'equipped' },
        { title: 'a damaged guard sheet recovers to the equipped still after a verified cast', ranged: true, model: 'damaged' },
        ...MODEL_WEAPONS.map(model => ({title: `the bound ${model} hits on contact and recoils from the boss reply`,
            ranged: false, model})),
    ];
    for (const { title, ranged, model } of encounters) test(title, async ({ page }, info) => {
        test.setTimeout(120_000);
        const session = practiceSession(1, ranged ? 4 : 3);
        if (ranged) {
            session.player.pos = 52;
            session.enemy.pos = 56;
        }
        session.enemy.name = 'Oni';
        session.log = ['--- Round 1 ---', PLAYER_NAME + ' faces Oni.'];
        session.enemy.character.visual = 'clan-boss-oni';
        const corruptGuard = model === 'damaged';
        const weapon = isModelWeapon(model) ? model : undefined;
        const fitted = model === 'starter' ? undefined : await installBattleModel(page, corruptGuard, weapon);
        if (weapon) fitted!.deliver();
        const api = await installArenaApi(page, {
            fitted,
            practiceSnapshot: session,
            practiceReply: (previous, next) => {
                const { player, enemy, ap, cooldowns, groundEffects, itemCharges, itemsUsed } = previous;
                const before = { player, enemy, ap, cooldowns, groundEffects, itemCharges, itemsUsed };
                const contact = { ...before, enemy: ranged ? { ...enemy, hp: enemy.hp - 25 } : next.enemy };
                const after = { ...contact, player: { ...player, hp: player.hp - 10 } };
                const common = { kind: 'action', round: previous.round, status: 'active', winner: null, outcome: null } as const;
                return {
                    ...next, player: after.player, enemy: after.enemy, eventSeq: previous.eventSeq + 2,
                    events: [
                        { ...common, log: [], seq: previous.eventSeq + 1, actor: 'player', target: 'enemy', action: ranged ? 'jutsu' : 'basicAttack',
                            before, after: contact, vfx: [{ key: ranged ? 'water' : 'impact', target: 'enemy', anchor: 'target' }] },
                        { ...common, log: [], seq: previous.eventSeq + 2, actor: 'enemy', target: 'player', action: 'jutsu',
                            before: contact, after, vfx: [{ key: 'fire', target: 'player', anchor: 'target' }] },
                    ],
                };
            },
        });
        const mobile = !!info.project.use.isMobile;
        await page.addInitScript(lite => localStorage.setItem('liteFx.v1', lite ? '1' : '0'), mobile);
        await createAccount(page, mobile ? 1 : 0);
        await expect.poll(api.hasSave).toBe(true);
        await expect(page.getByRole('button', { name: 'Enter Battle Arena' })).toBeVisible({ timeout: 30_000 });
        await page.clock.install();
        await page.reload({ waitUntil: 'domcontentloaded' });
        await openBattleArena(page);
        await chooseLevelAndStart(page);
        const board = combatSurface(page).locator('.hex-grid-layer');
        const fighters = board.locator('[data-battlefield-actor="player"], [data-battlefield-actor="enemy"]');
        await expect(fighters).toHaveCount(2);
        await expect(board.locator('[data-battlefield-actor="enemy"]')).toHaveAttribute('data-battlefield-sheet', 'clan-boss-oni');
        await expect(board.locator('[data-battlefield-actor="enemy"]')).toHaveAttribute('data-battlefield-sprite-kind', 'boss');
        const playerAnchor = board.locator('[data-battlefield-actor="player"]');
        const equippedStill = playerAnchor.locator('.battlefield-actor-sprite');
        if (corruptGuard) {
            await expect(equippedStill).toHaveAttribute('src', /^blob:/);
            await expect(equippedStill).toHaveCSS('opacity', '1');
        } else {
            await expect(playerAnchor).toHaveAttribute('data-battlefield-sheet', fitted ? 'player-model' : mobile ? 'starter-two' : 'starter-one');
        }
        for (const side of ['player', 'enemy']) {
            const sprite = board.locator(`[data-battlefield-actor="${side}"] canvas.battlefield-motion`);
            if (corruptGuard && side === 'player') await expect(sprite).toBeHidden();
            else await expect(sprite).toBeVisible();
            await expect(sprite).toHaveCSS('pointer-events', 'none');
        }
        const tiles = () => fighters.evaluateAll(nodes => nodes.map(n => [(n as HTMLElement).style.left, (n as HTMLElement).style.top]));
        const initial = await tiles();
        const seen = await board.evaluateHandle(root => {
            const trace = new Set<string>();
            new MutationObserver(records => {
                for (const record of records) {
                    if (record.attributeName === 'data-action') {
                        const canvas = record.target as HTMLCanvasElement;
                        if (canvas.dataset.action) trace.add(canvas.closest<HTMLElement>('[data-battlefield-actor]')?.dataset.battlefieldActor + '-' + canvas.dataset.action);
                    }
                    if (record.attributeName === 'data-cast-phase') {
                        const canvas = record.target as HTMLCanvasElement;
                        if (canvas.dataset.castPhase) trace.add(canvas.closest<HTMLElement>('[data-battlefield-actor]')?.dataset.battlefieldActor + '-' + canvas.dataset.castPhase);
                    }
                    for (const child of record.addedNodes) {
                        if (child instanceof HTMLCanvasElement && child.matches('.battlefield-strokes')) trace.add('effects');
                    }
                }
            }).observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-action', 'data-cast-phase'] });
            return trace;
        });
        const attack = async () => {
            await combatSurface(page).getByRole('button', { name: ranged ? /^Water Needle/ : /^Attack/ }).click();
            await board.locator('button.hex-tile.hex-enemy.jutsu-target-tile').click();
        };
        await page.screenshot({ path: info.outputPath('painted-duel.png'), fullPage: true });
        // A busy renderer can skip a whole pose between two real frames. Step
        // the game's clock from the first gesture through both contacts.
        await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5000));
        await attack();
        const player = board.locator('[data-battlefield-actor="player"] canvas.battlefield-motion');
        if (fitted && ranged) {
            // The command response can arrive after the click, especially on
            // mobile. Start the test clock only once the cast has begun.
            await expect(board.locator('.battlefield-strokes')).toHaveCount(1);
            if (!corruptGuard) await expect(player).toHaveAttribute('data-page', 'vanguard');
            await page.clock.runFor(120);
            fitted.deliver();
            await expect(player).toHaveAttribute('data-page', 'jutsu');
            await expect(player).toHaveAttribute('data-cell', '2');
        }
        await expect(player).toHaveAttribute('data-action', ranged ? 'cast' : 'lunge');
        const hp = async (mine: number, theirs: number) => {
            await expect(board.getByText(String(mine), { exact: true })).toBeVisible();
            await expect(board.getByText(String(theirs), { exact: true })).toBeVisible();
        };
        const shot = async (caster: 'player' | 'enemy') => {
            const sprite = board.locator(`[data-battlefield-actor="${caster}"] canvas.battlefield-motion`);
            if (ranged) {
                const release = 240, impact = 464;
                const halfFlight = (impact - release) / 2;
                await page.clock.runFor(release - 1 - (fitted && caster === 'player' ? 120 : 0));
                await expect(sprite).toHaveAttribute('data-cast-phase', 'seal');
                if (fitted && caster === 'player') await expect(sprite).toHaveAttribute('data-cell', '5');
                await page.clock.runFor(1);
                await expect(sprite).toHaveAttribute('data-cast-phase', 'flight');
                if (fitted && caster === 'player') await expect(sprite).toHaveAttribute('data-cell', '7');
                await page.clock.runFor(halfFlight);
                // A flash on the destination alone cannot pass this check.
                const crossing = await board.evaluate(root => {
                    const fx = root.querySelector<HTMLCanvasElement>('.battlefield-strokes')!;
                    const rect = fx.getBoundingClientRect();
                    const actors = Array.from(root.querySelectorAll('[data-battlefield-sheet]'));
                    const middle = actors.reduce((x, actor) => {
                        const box = actor.getBoundingClientRect();
                        return x + (box.left + box.width / 2 - rect.left) / actors.length;
                    }, 0);
                    const x = Math.round(middle * fx.width / rect.width);
                    const rgba = fx.getContext('2d')!.getImageData(x - 5, 0, 10, fx.height).data;
                    return rgba.some((value, i) => i % 4 === 3 && value > 30);
                });
                expect(crossing).toBe(true);
                await page.clock.runFor(halfFlight - 1);
            } else {
                // A close strike makes contact at 110 ms.
                await page.clock.runFor(109);
            }
            // One millisecond before contact the target still has its old HP.
            await hp(200, caster === 'player' ? 120 : 95);
            await page.clock.runFor(1);
            await hp(caster === 'player' ? 200 : 190, 95);
        };
        await shot('player');
        if (!ranged) await expect(player).toHaveAttribute('data-cell', '2');
        if (weapon) {
            await expect(player).toHaveAttribute('data-page', 'vanguard');
            await board.screenshot({path:info.outputPath(weapon + '-impact.png')});
        }
        await page.clock.runFor(210); // Recovery between contact and the boss reply.
        if (corruptGuard) {
            await expect(player).toBeHidden();
            await expect(equippedStill).toHaveAttribute('src', /^blob:/);
            await expect(equippedStill).toHaveCSS('opacity', '1');
            expect(await tiles()).toEqual(initial);
            await seen.dispose();
            return;
        }
        await shot('enemy');
        await expect(player).toHaveAttribute('data-action', 'hit');
        await expect(player).toHaveAttribute('data-cell', '4');
        await page.clock.runFor(130);
        await expect(player).toHaveAttribute('data-cell', fitted ? '6' : '9');
        await page.clock.runFor(1070);
        const expected = ranged
            ? ['player-cast', 'player-seal', 'player-flight', 'enemy-heavy', 'enemy-cast', 'enemy-seal', 'enemy-flight', 'player-hit']
            : ['player-lunge', 'enemy-heavy', 'enemy-cast', 'player-hit'];
        await expect.poll(() => seen.evaluate(trace => [...trace])).toEqual(expect.arrayContaining([...expected, 'effects']));
        // Contact precedes the reply even on a Lite phone. Both casts start at the hand.
        const order = (await seen.evaluate(trace => [...trace])).filter(action => expected.includes(action));
        expect(order).toEqual(expected);
        expect(api.actionPayloads()[0]?.type).toBe(ranged ? 'jutsu' : 'basicAttack');
        await expect(board.locator('.battlefield-strokes')).toHaveCount(0);
        await expect(board.locator('.battlefield-motion[data-action="idle"]')).toHaveCount(2);
        expect(await tiles()).toEqual(initial);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        if (fitted) {
            await expect(player).toBeHidden();
            await expect(equippedStill).toHaveCSS('opacity', '1');
        }
        await seen.evaluate(trace => trace.clear());
        await attack();
        await expect.poll(() => api.actionPayloads().length).toBe(2);
        await expect(board.locator('.pvp-hit-fx').first()).toBeVisible();
        await page.clock.runFor(1200);
        await expect(board.locator('.pvp-hit-fx')).toHaveCount(0);
        expect(await seen.evaluate(trace => [...trace].filter(item => !item.endsWith('-idle')))).toEqual([]);
        expect(await tiles()).toEqual(initial);
        await seen.dispose();
    });
});

test("desktop Battle Arena seals practice combat, surfaces retry, acts, and resumes on refresh", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    test.skip(testInfo.project.name !== "chromium-desktop", "desktop Arena certification runs once");

    const api = await installArenaApi(page, { holdAndFailFirstPracticeStart: true });
    await createAccount(page);
    await expect.poll(api.hasSave).toBe(true);
    await restoreVillage(page);
    await openBattleArena(page);

    const bountyTab = page.getByRole("button", { name: "Bounty Board" });
    await bountyTab.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: /Bounty Board/ })).toBeVisible();
    await expect(page.getByText("No active bounties are posted.")).toBeVisible();
    await page.getByRole("button", { name: "Spar & challenges" }).click();
    await expect(page.getByRole("heading", { name: /Combat Spar — Fight AI/ })).toBeVisible();

    await chooseLevelAndStart(page);
    try {
        await expect.poll(api.practiceStartCount).toBe(1);
        await expect(combatSurface(page)).toHaveCount(0);
        await expect(page.getByRole("heading", { name: "Battle Arena" })).toBeVisible();
    } finally {
        api.releaseFirstPracticeStart();
    }

    const failure = page.getByRole("alert");
    await expect(failure.getByRole("heading", { name: "Fight unavailable" })).toBeVisible();
    await expect(failure).toContainText("Practice authority temporarily unavailable.");
    await failure.getByRole("button", { name: "Retry" }).click();

    await assertAuthoritativeCombatSurface(page, false);
    await expect.poll(api.practiceStartCount).toBe(2);
    for (const payload of api.practiceStartPayloads()) {
        expect(payload).toMatchObject({
            playerName: PLAYER_NAME,
            opponentId: "builtin-ai-mist-sentinel",
            opponentLevel: 8,
            battleKind: "practice",
        });
    }

    const attack = combatSurface(page).getByRole("button", { name: /^Attack/ });
    await attack.focus();
    await page.keyboard.press("Enter");
    await expect(attack).toHaveAttribute('aria-pressed', 'true');
    expect(api.actionPayloads()).toHaveLength(0);
    await combatSurface(page).locator('button.hex-tile.hex-enemy.jutsu-target-tile').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => api.actionPayloads().length).toBe(1);
    expect(api.actionPayloads()[0]).toMatchObject({
        sessionId: SESSION_ID,
        playerName: PLAYER_NAME,
        expectedVersion: 1,
        type: "basicAttack",
    });
    const postActionCombat = combatSurface(page);
    const postActionLog = postActionCombat.getByRole("log", { name: "Battle log" });
    await expect(postActionLog).toBeVisible();
    await expect(postActionLog).toContainText("the sealed server advances the round");

    const startsBeforeReload = api.practiceStartCount();
    await page.reload({ waitUntil: "networkidle" });
    await assertAuthoritativeCombatSurface(page, false);
    await expect.poll(api.genericResumeSuccessCount).toBeGreaterThanOrEqual(1);
    expect(api.practiceStartCount()).toBe(startsBeforeReload);
});

test("failed practice start returns after the close commits", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    test.skip(testInfo.project.name !== "chromium-desktop", "desktop failure-return certification runs once");
    const api = await installArenaApi(page, { holdAndFailFirstPracticeStart: true });
    await createAccount(page);
    await expect.poll(api.hasSave).toBe(true);
    await restoreVillage(page);
    await openBattleArena(page);
    await chooseLevelAndStart(page);
    try {
        await expect.poll(api.practiceStartCount).toBe(1);
        await expect(combatSurface(page)).toHaveCount(0);
    } finally {
        api.releaseFirstPracticeStart();
    }
    const failure = page.getByRole("alert");
    await expect(failure.getByRole("heading", { name: "Fight unavailable" })).toBeVisible();
    const dialog = failure.getByRole("dialog", { name: "Fight unavailable" });
    const retry = dialog.getByRole("button", { name: "Retry", exact: true });
    const leave = dialog.getByRole("button", { name: "Return", exact: true });
    await expect(dialog).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(retry).toBeFocused();
    await expect(retry).toHaveCSS("border-image-source", /brush-gold/);
    await expect(leave).toHaveCSS("border-image-source", /brush-ink/);
    await page.keyboard.press("Shift+Tab");
    await expect(leave).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(retry).toBeFocused();
    const original = page.viewportSize();
    await page.setViewportSize({ width: 568, height: 320 });
    await expect(dialog).toBeInViewport({ ratio: 1 });
    await expect(leave).toBeInViewport({ ratio: 1 });
    if (original) await page.setViewportSize(original);
    await leave.click();
    await expect(failure).toHaveCount(0);
    await expect(combatSurface(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Battle Arena" })).toBeVisible();
    expect(api.practiceStartCount()).toBe(1);
    await page.screenshot({ path: testInfo.outputPath("failed-start-return.png"), fullPage: true });
});

test("Arena District serializes ranked join, poll, and leave on desktop and mobile", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const isDesktop = testInfo.project.name === "chromium-desktop";
    const isMobile = testInfo.project.name === "chromium-mobile";
    test.skip(!isDesktop && !isMobile, "ranked lifecycle runs at the canonical desktop and mobile viewports");

    await page.addInitScript((patchVersion) => {
        localStorage.setItem("dailyBriefing.seen.v1", new Date().toISOString().slice(0, 10));
        // This test certifies ranked queue behavior; the established-player
        // patch note may otherwise open after the story scenes and block it.
        localStorage.setItem("patchNotes.lastSeenVersion.v1", patchVersion);
    }, LATEST_PATCH_NOTE?.version ?? "");
    const api = await installArenaApi(page, { certifyRankedQueueLifecycle: true });
    await createAccount(page);
    await expect.poll(api.hasSave).toBe(true);
    await openArenaDistrict(page, true);

    await expect(page.getByRole("heading", { name: "Ranked 2v2" })).toBeVisible();
    const weaponPicker = page.getByTestId("ranked-format-weapon-picker");
    await expect(weaponPicker.locator("img")).toHaveCount(4);
    for (const image of await weaponPicker.locator("img").all()) {
        await expect.poll(() => image.evaluate((node) => node.naturalWidth)).toBeGreaterThan(0);
    }
    const reflectWeapon = weaponPicker.getByRole("button", { name: /Tempest Fang Blade/ });
    await expect(reflectWeapon).toHaveAttribute("aria-pressed", "false");
    await reflectWeapon.click();
    await expect.poll(api.rankedWeaponChoices).toEqual(["tempest-fang-blade"]);
    await expect(reflectWeapon).toHaveAttribute("aria-pressed", "true");

    const queueUp = page.getByRole("button", { name: "Queue up for ranked" });
    await expect(queueUp).toBeEnabled();
    await expect(page.getByText("Players matchmaking:")).toContainText("0");
    if (isDesktop) {
        await queueUp.focus();
        await page.keyboard.press("Enter");
    } else {
        await queueUp.click();
    }

    await expect.poll(() => api.rankedQueueActions()).toEqual(["join"]);
    await expect(page.getByText("Searching for opponent...")).toBeVisible();
    const leave = page.getByRole("button", { name: "Leave queue" });
    await expect(leave).toBeEnabled();

    // Joining is optimistic in the UI, but polling must not begin until the
    // server confirms this exact owner/generation as queued.
    expect(api.rankedQueueActions()).toEqual(["join"]);
    api.releaseRankedJoin();
    await expect.poll(() => api.rankedQueueActions()).toEqual(["join", "poll"]);
    await expect(page.getByText("Players matchmaking:")).toContainText("1");

    if (isDesktop) {
        await leave.focus();
        await page.keyboard.press("Enter");
    } else {
        await leave.click();
    }
    await expect(queueUp).toBeEnabled();
    await expect(page.getByText("Searching for opponent...")).toHaveCount(0);

    // Leave retires the UI immediately, while its server cleanup remains
    // serialized behind the already-issued poll.
    await page.waitForTimeout(150);
    expect(api.rankedQueueActions()).toEqual(["join", "poll"]);
    api.releaseRankedPoll();
    await expect.poll(() => api.rankedQueueActions()).toEqual(["join", "poll", "leave"]);
});

test("mobile Battle Arena exposes the same sealed board, commands, and battle log", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    test.skip(testInfo.project.name !== "chromium-mobile", "one canonical mobile viewport is sufficient");

    const api = await installArenaApi(page);
    await createAccount(page);
    await expect.poll(api.hasSave).toBe(true);
    await restoreVillage(page);
    await openBattleArena(page);
    await chooseLevelAndStart(page);

    await assertAuthoritativeCombatSurface(page, true);
    await expect.poll(api.practiceStartCount).toBe(1);
    expect(api.practiceStartPayloads()[0]).toMatchObject({
        playerName: PLAYER_NAME,
        opponentId: "builtin-ai-mist-sentinel",
        opponentLevel: 8,
        battleKind: "practice",
    });

    // Google asks games to preserve active gameplay through split-window and
    // orientation changes. Resize this live, server-backed fight across its
    // mobile/desktop navigation breakpoints, then act again without restarting.
    const combat = combatSurface(page);
    const shell = page.locator(".app-shell");
    const activeRoute = await shell.getAttribute("data-screen");
    const log = combat.getByRole("log", { name: "Battle log" });
    const attack = combat.getByRole("button", { name: /^Attack/ });
    const actionsTab = combat.getByRole("tab", { name: "Actions" });
    await attack.click();
    await expect(attack).toHaveAttribute('aria-pressed', 'true');
    expect(api.actionPayloads()).toHaveLength(0);
    await combat.locator('button.hex-tile.hex-enemy.jutsu-target-tile').click();
    await expect.poll(() => api.actionPayloads().length).toBe(1);
    const battleLogTab = combat.getByRole("tab", { name: /^Battle log/ });
    await battleLogTab.click();
    await expect(log).toContainText("the sealed server advances the round");

    for (const viewport of [
        // Reproduce the compact Android freeform capture that previously let
        // the floating help chip overlap the opponent title. This size also
        // executes the title/chip geometry assertion below.
        { width: 610, height: 457 },
        { width: 640, height: 1080 },
        { width: 960, height: 1080 },
        { width: 1280, height: 1080 },
        { width: 390, height: 844 },
    ]) {
        await page.setViewportSize(viewport);
        await page.evaluate(() => new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }));
        await expect(shell).toHaveAttribute("data-screen", activeRoute ?? "");
        await expect(combat).toBeVisible();
        await expect(combat.locator(".hex-battlefield")).toBeVisible();
        await expect(combat.locator(".hex-tile")).toHaveCount(120);
        if (viewport.width <= 979) {
            await battleLogTab.click();
        }
        await expect(log).toContainText("the sealed server advances the round");
        if (viewport.width <= 979) {
            await actionsTab.click();
        }
        await expect(combat.getByRole("button", { name: /^Attack/ })).toBeEnabled();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
            `live combat overflowed at ${viewport.width}x${viewport.height}`).toBe(true);
        if (viewport.width <= 640 && viewport.height <= 500) {
            const hintClearsEnemyName = await page.evaluate(() => {
                const title = document.querySelector(".combat-layout > .combat-side-hud:last-child .combat-hud-header h3");
                const hint = document.querySelector(".screen-hint-battle-trigger");
                if (!title || !hint) return false;
                const text = document.createRange();
                text.selectNodeContents(title);
                const name = text.getBoundingClientRect();
                const tip = hint.getBoundingClientRect();
                const overlaps = name.left < tip.right && name.right > tip.left
                    && name.top < tip.bottom && name.bottom > tip.top;
                return !overlaps;
            });
            expect(hintClearsEnemyName,
                "the compact Battle Arena tip must not cover the opponent name at freeform-sized landscape bounds")
                .toBe(true);
        }
    }

    await actionsTab.click();
    await combat.getByRole("button", { name: /^Attack/ }).click();
    await combat.locator('button.hex-tile.hex-enemy.jutsu-target-tile').click();
    await expect.poll(() => api.actionPayloads().length).toBe(2);
    expect(api.actionPayloads()[1].expectedVersion).toBe(2);
    expect(api.practiceStartCount()).toBe(1);
});


test("a basic strike on the enemy companion spends stamina without hitting its owner", async ({ page }) => {
    test.setTimeout(120_000);
    const { applySoloPveAction } = await import("../../api/solo-pve/_engine");
    const fight = practiceSession();
    fight.player.stamina = 10;
    fight.enemyCompanion = {
        ...fight.enemy, name: "Bramble", petId: "starter-wind", pos: 53,
        character: { companion: true, companionSpecies: "starter-wind" },
        baseDamage: 20, happiness: 80, loyal: false, moves: [], cooldowns: {}, roundsLeft: 3, pveGearId: "",
    };
    const api = await installArenaApi(page, { practiceSnapshot: fight });
    await createAccount(page);
    await expect.poll(api.hasSave).toBe(true);
    await expect(page.getByRole("button", { name: "Enter Battle Arena" })).toBeVisible({ timeout: 30_000 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await openBattleArena(page);
    await chooseLevelAndStart(page);
    const surface = combatSurface(page);
    const attack = surface.locator('[data-academy-action="attack"]');
    await expect(attack).toBeEnabled();
    const actions: SoloActionPayload[] = [];
    let resolved: SoloPveSession | undefined;
    await page.route("**/api/solo-pve/action", route => {
        const command = route.request().postDataJSON() as SoloActionPayload;
        actions.push(command);
        const result = applySoloPveAction(JSON.parse(JSON.stringify(fight)), JSON.parse(JSON.stringify(command)));
        resolved = { ...JSON.parse(JSON.stringify(result.session)), version: fight.version + 1 };
        return json(route, { applied: result.applied, session: resolved });
    });
    await attack.click();
    const tile = surface.getByRole("button", { name: /Bramble, enemy companion, target/ });
    await expect(tile).toBeVisible();
    expect(actions).toHaveLength(0);
    await tile.click();
    await expect.poll(() => actions.length).toBe(1);
    expect(actions[0]).toMatchObject({ type: "basicAttack", target: "enemyCompanion" });
    expect(resolved?.player.stamina).toBe(0);
    expect(resolved?.ap.player).toBe(60);
    expect(resolved?.enemy.hp).toBe(fight.enemy.hp);
    expect(resolved!.enemyCompanion!.hp).toBeLessThan(fight.enemyCompanion.hp);
    await expect(attack).toBeDisabled();
    await expect(surface.locator('[data-academy-action="move"]')).toBeEnabled();
    expect(actions).toHaveLength(1);
});

test("live board ignores older lists, broken refreshes and a check completed after leaving", async ({ page }, info) => {
    test.skip(!["chromium-desktop", "chromium-mobile"].includes(info.project.name), "Desktop and phone admission");
    test.setTimeout(120_000);
    await page.addInitScript(version => {
        localStorage.setItem("dailyBriefing.seen.v1", new Date().toISOString().slice(0, 10));
        localStorage.setItem("patchNotes.lastSeenVersion.v1", version);
    }, LATEST_PATCH_NOTE?.version ?? "");
    const api = await installArenaApi(page, { certifyRankedQueueLifecycle: true });
    await createAccount(page);
    await expect.poll(api.hasSave).toBe(true);
    await openArenaDistrict(page, true);

    const row = { id: "tracked", battleId: "tracked", startedAt: Date.now(), mode: "Ranked", title: "Reed vs Moss", fighters: ["Reed", "Moss"] };
    let release!: () => void, complete!: () => void;
    const list = new Promise<void>(resolve => { release = resolve; });
    const check = new Promise<void>(resolve => { complete = resolve; });
    let reads = 0, checks = 0, broken = false, returned = false;
    await page.route("**/api/game-state?activeFights=1", async route => {
        if (++reads === 1) {
            await list;
            await json(route, { arenaActiveFights: [{ ...row, title: "Stale listing" }] }).catch(() => {});
            returned = true;
            return;
        }
        await json(route, broken ? { error: "Pending" } : { arenaActiveFights: [row] });
    });
    const fighter = (name: string, pos: number) => ({
        name, pos, hp: 100, maxHp: 100, chakra: 100, maxChakra: 100, stamina: 100, maxStamina: 100,
        shield: 0, statuses: [], character: { name },
    });
    let finished = false;
    await page.route("**/api/pvp/session?id=tracked", async route => {
        checks++;
        await check;
        await json(route, {
            battleId: "tracked", stateRevision: 1, status: "active", p1: fighter("Reed", 1), p2: fighter("Moss", 2),
            round: 1, activePlayer: "p1", ap: { p1: 100, p2: 100 }, actionsThisTurn: 0,
            cooldowns: { p1: {}, p2: {} }, log: [], winner: null,
        }).catch(() => {});
        finished = true;
    });
    const spectate = page.getByRole("button", { name: "Spectate", exact: true });
    const board = page.locator("section").filter({ has: page.getByRole("heading", { name: "Spectator Board" }) }).last();
    await spectate.click();
    await expect.poll(() => reads).toBeGreaterThan(0);
    const refresh = board.getByRole("button", { name: "Refresh fights" });
    await refresh.click();
    await expect(board).toContainText(row.title);
    release();
    await expect.poll(() => returned).toBe(true);
    await expect(board).not.toContainText("Stale listing");
    broken = true;
    await refresh.click();
    await expect(board).toContainText("could not refresh");
    await expect(board).toContainText(row.title);
    await board.getByRole("button", { name: "Spectate", exact: true }).click();
    await expect(board.getByRole("button", { name: "Opening…" })).toBeDisabled();
    await expect.poll(() => checks).toBe(1);
    await page.getByRole("button", { name: "Ranked", exact: true }).click();
    await expect(board).toHaveCount(0);
    complete();
    await expect.poll(() => finished).toBe(true);
    await expect(page.getByRole("heading", { name: "Ranked 2v2" })).toBeVisible();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "arenaDistrict");
    expect(checks).toBe(1);
});
