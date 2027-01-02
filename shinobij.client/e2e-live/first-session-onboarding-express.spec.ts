import { expect, test, type Page } from '@playwright/test';
import { openLandingLogin } from '../e2e/helpers/landing-navigation';
import { uniquePlayerName } from './helpers/player-names';

type Session = {
    sessionId: string;
    ownerSlug: string;
    version: number;
    status: 'active' | 'done';
    winner: 'player' | 'enemy' | 'draw' | null;
    activeSide: 'player' | 'enemy';
    player: { pos: number; hp: number };
    enemy: { pos: number; hp: number };
    environment: { blockedTiles: number[] };
};

type SaveRecord = {
    _saveVersion?: number;
    currentSector?: number;
    activeTraining?: { token?: string; endsAt?: number } | null;
    character?: {
        name?: string;
        level?: number;
        unspentStats?: number;
        elements?: string[];
        claimedAwakenings?: string[];
        stats?: Record<string, number>;
        onboardingStep?: string;
        activePetId?: string;
        pets?: Array<{ id?: string }>;
        jutsuMastery?: Array<{ jutsuId?: string; level?: number }>;
        equippedJutsuIds?: string[];
        inventory?: string[];
        equipment?: Record<string, string | undefined>;
        academySparClaimed?: boolean;
        academyTrialClaimed?: boolean;
        academyIncidentSeen?: boolean;
        academySectorVisited?: boolean;
        academyTraceSector?: number;
        academyFieldSeal?: boolean;
        academyAmbushCleared?: boolean;
        firstContract?: { source?: string; route?: string; completedAt?: number; acknowledgedAt?: number };
    };
};

type JsonResponse = { status: number; body: Record<string, unknown> };

const GRID_W = 12;
const GRID_H = 10;
const FLICKER_ID = 'starter-universal-flicker';
const stopAfterAwakening = process.env.JOURNEY_STOP_AFTER_AWAKENING === '1';

function neighbors(pos: number): number[] {
    const x = pos % GRID_W;
    const y = Math.floor(pos / GRID_W);
    const deltas = x % 2 === 0
        ? [[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [0, 1]]
        : [[1, 1], [1, 0], [0, -1], [-1, 0], [-1, 1], [0, 1]];
    return deltas
        .map(([dx, dy]) => ({ x: x + dx, y: y + dy }))
        .filter((tile) => tile.x >= 0 && tile.x < GRID_W && tile.y >= 0 && tile.y < GRID_H)
        .map((tile) => tile.y * GRID_W + tile.x);
}

function distance(a: number, b: number): number {
    const axial = (pos: number) => {
        const x = pos % GRID_W;
        const y = Math.floor(pos / GRID_W);
        return { q: x, r: y - ((x - (x & 1)) / 2) };
    };
    const first = axial(a);
    const second = axial(b);
    return (
        Math.abs(first.q - second.q)
        + Math.abs(first.q + first.r - second.q - second.r)
        + Math.abs(first.r - second.r)
    ) / 2;
}

async function browserApi(page: Page, path: string, body: Record<string, unknown>): Promise<JsonResponse> {
    return page.evaluate(async ({ endpoint, payload }) => {
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        return { status: response.status, body: await response.json().catch(() => ({})) };
    }, { endpoint: path, payload: body });
}

async function readSave(page: Page, playerName: string): Promise<{ status: number; body: SaveRecord }> {
    // Observe persistence without advancing the player's save-version stream.
    // Owner GETs can settle elapsed state and make the app's pending retry stale.
    const response = await page.request.get(`/api/save/${encodeURIComponent(playerName.toLowerCase())}`, {
        headers: { 'x-admin-password': 'live-express-e2e-admin' },
        // A keep-alive socket may close between persistence polls. Retry only
        // that transport reset; HTTP failures and the durable predicate still fail.
        maxRetries: 2,
    });
    return { status: response.status(), body: await response.json().catch(() => ({})) as SaveRecord };
}

async function waitForPersisted(
    page: Page,
    playerName: string,
    predicate: (save: SaveRecord) => boolean,
    message: string,
): Promise<SaveRecord> {
    let latest: SaveRecord = {};
    await expect.poll(async () => {
        const response = await readSave(page, playerName);
        latest = response.body;
        return response.status === 200 && predicate(latest);
    }, { message, timeout: 25_000 }).toBe(true);
    return latest;
}

async function playToTerminal(page: Page, playerName: string, initial: Session): Promise<Session> {
    let session = initial;
    for (let turn = 0; turn < 180 && session.status !== 'done'; turn += 1) {
        const adjacent = distance(session.player.pos, session.enemy.pos) <= 1;
        const blocked = new Set(session.environment.blockedTiles ?? []);
        const nextTile = neighbors(session.player.pos)
            .filter((tile) => tile !== session.enemy.pos && !blocked.has(tile))
            .sort((a, b) => distance(a, session.enemy.pos) - distance(b, session.enemy.pos) || a - b)[0];
        const intended = adjacent ? { type: 'basicAttack' } : { type: 'move', tile: nextTile };
        let acted = await browserApi(page, '/api/solo-pve/action', {
            playerName,
            sessionId: session.sessionId,
            expectedVersion: session.version,
            moveToken: `onboarding-${turn}-${session.version}`,
            ...intended,
        });
        let next = acted.body.session as Session | undefined;
        if (acted.status !== 200 || acted.body.applied === false) {
            const current = next ?? session;
            acted = await browserApi(page, '/api/solo-pve/action', {
                playerName,
                sessionId: session.sessionId,
                expectedVersion: current.version,
                moveToken: `onboarding-wait-${turn}-${current.version}`,
                type: 'wait',
            });
            next = acted.body.session as Session | undefined;
        }
        expect(next, `onboarding spar turn ${turn} must return authoritative state`).toBeTruthy();
        session = next!;
    }
    return session;
}

async function createCharacter(page: Page, playerName: string, password: string) {
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('start-create').click();
    await page.locator('.cc-village-card').first().click();
    await page.getByRole('button', { name: 'Choose bloodline' }).click();
    const ashenEyes = page.locator('.cc-bloodline-card').filter({ hasText: 'Blood Gaze Rupture' });
    await ashenEyes.click();
    await expect(ashenEyes.locator('.cc-panel-move').filter({ hasText: 'Blood Gaze Rupture' }).locator('em')).toHaveText('Siphon 20%');
    await page.getByRole('button', { name: 'Choose avatar' }).click();
    await page.locator('.cc-avatar-card').first().click();
    await page.getByRole('button', { name: 'Preview Shinobi' }).click();
    await expect(page.getByLabel('Starter jutsu').locator('li').filter({ hasText: 'Blood Gaze Rupture' }).locator('em')).toHaveText('Siphon 20%');
    await page.getByRole('button', { name: 'Name and password' }).click();
    await page.getByLabel('Name').fill(playerName);
    await page.locator('#cc-password').fill(password);
    await page.locator('#cc-confirm-password').fill(password);
    await page.locator('#cc-birth-year').selectOption('1995');

    // Same owner-slug rule as the test body; this helper cannot see its local.
    const playerKey = playerName.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
    const firstSave = page.waitForResponse((response) => {
        const url = new URL(response.url());
        const requestedName = decodeURIComponent(url.pathname.split('/').pop() ?? '')
            .toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
        return response.request().method() === 'POST'
            && url.pathname.toLowerCase().startsWith('/api/save/')
            && requestedName === playerKey;
    });
    await page.getByRole('button', { name: 'Enter the World' }).click();
    expect((await firstSave).status()).toBe(200);
    await expect(page.locator('.icx-root')).toBeVisible();
}

// Full motion on purpose: the journey runs with every motion-gated layer
// mounted. It still asserts that no decorative WebGL backdrop
// (.sector-scene-3d, .scene-ambience-3d) binds pointer listeners. The original
// SectorScene3D / SceneAmbience3D layers were retired on 2026-10-16, so this is
// now a regression net in case a backdrop with those classes returns.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

for (const grantDelayMs of [0, 500]) {
test(`a new player completes the full persisted Academy first session against built Express (starter response delay ${grantDelayMs}ms${stopAfterAwakening ? ', stop after awakening' : ''})`, async ({ page }, testInfo) => {
    const completeRealTraining = process.env.JOURNEY_COMPLETE_REAL_TRAINING === '1';
    // Optional local certification waits for the unchanged 15-minute server timer.
    test.setTimeout(completeRealTraining ? 20 * 60_000 : 12 * 60_000);
    test.skip(testInfo.project.name !== 'chromium-desktop-live', 'one desktop run covers the full first-session authority journey');
    const journeyStartedAt = Date.now();
    if (grantDelayMs) {
        // Let achievement sync supersede an already committed starter grant.
        // Its older response must not cancel the cinematic's persistence handoff.
        await page.route('**/api/pet/choose-starter', async (route) => {
            // The same keep-alive reset guard as the persistence poll above. It is
            // inline, not the e2e-live helper: scripts/prepare-ux-journey-audit.mjs
            // runs a copy of this spec from test-results/, where that import breaks.
            const response = await route.fetch({ maxRetries: 2 });
            await new Promise((resolve) => setTimeout(resolve, grantDelayMs));
            await route.fulfill({ response });
        });
    }

    // Keep a space in this display name to exercise the client/server owner-slug boundary.
    const playerName = uniquePlayerName((stamp) => `Journey ${stamp.slice(-7)}`);
    const playerKey = playerName.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
    const password = 'Journey!Pass1234';
    const runtimeErrors: string[] = [];
    const serverFailures: string[] = [];
    const decorativeListeners: string[] = [];
    await page.exposeFunction('__reportDecorativeListener', (type: string) => decorativeListeners.push(type));
    await page.addInitScript(() => {
        const addListener = EventTarget.prototype.addEventListener;
        const pointerEvents = new Set(['click', 'contextmenu', 'dblclick', 'wheel', 'pointerdown', 'pointerup', 'pointermove', 'pointerleave', 'pointercancel', 'lostpointercapture']);
        EventTarget.prototype.addEventListener = function (type, listener, options) {
            if (pointerEvents.has(type) && this instanceof HTMLElement
                && this.closest('.sector-scene-3d, .scene-ambience-3d')) {
                void (window as unknown as { __reportDecorativeListener: (type: string) => Promise<void> })
                    .__reportDecorativeListener(type);
            }
            return addListener.call(this, type, listener, options);
        };
    });
    let navigationInProgress = false;
    page.on('pageerror', (error) => {
        if (navigationInProgress && error.message === 'Failed to fetch') return;
        runtimeErrors.push(error.message);
    });
    page.on('console', (message) => {
        if (message.type() === 'error' && !message.text().includes('Failed to load resource')) {
            runtimeErrors.push(message.text());
        }
    });
    page.on('response', (response) => {
        if (response.url().includes('/api/') && response.status() >= 500) {
            serverFailures.push(`${response.status()} ${new URL(response.url()).pathname}`);
        }
    });
    const hardReload = async () => {
        navigationInProgress = true;
        try {
            // The village polls while open. Each caller checks the restored screen
            // and its persisted milestone, even when those requests never go idle.
            await page.reload({ waitUntil: 'domcontentloaded' });
        } finally {
            navigationInProgress = false;
        }
    };
    const reachAfterStory = async (selector: string) => {
        const destination = page.locator(selector);
        const skip = page.getByRole('button', { name: /^(Skip|Skip visual novel scene)$/ });
        const closeBriefing = page.getByRole('button', { name: 'Close briefing' });
        const closePatchNotes = page.locator('.patch-notes').getByRole('button', { name: 'Got it' });
        for (let scene = 0; scene < 12; scene++) {
            await expect(closePatchNotes.or(closeBriefing).or(skip).or(destination).first()).toBeVisible();
            if (await closePatchNotes.isVisible()) {
                if (await closePatchNotes.click({ timeout: 2_000 }).then(() => true).catch(() => false)) continue;
            }
            if (await skip.isVisible()) {
                if (await skip.click({ timeout: 2_000 }).then(() => true).catch(() => false)) continue;
            }
            if (await closeBriefing.isVisible()) {
                if (await closeBriefing.click({ timeout: 2_000 }).then(() => true).catch(() => false)) continue;
            }
            // A completed scene may reveal the village for one render before
            // the next queued story chapter mounts.
            await page.waitForTimeout(800);
            if (!await skip.isVisible()) return;
        }
        await expect(destination).toBeVisible();
    };

    await createCharacter(page, playerName, password);

    // The cinematic can be fast-forwarded, but the canonical companion grant
    // remains mandatory and is committed through its dedicated server endpoint.
    // With full motion the intro opens on the starter film: the first Skip
    // ends the film, the second skips Shiranui's lines to the question.
    const vowHeading = page.getByRole('heading', { name: 'What matters most to you?' });
    // If the film could not play, one Skip is enough, so stop at the question.
    await expect(async () => {
        if (!await vowHeading.isVisible()) await page.getByRole('button', { name: /^Skip/ }).click();
        await expect(vowHeading).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await page.getByRole('button', { name: /My Dream/ }).click();
    await page.getByRole('button', { name: /^Skip/ }).click();
    await expect(page.getByRole('heading', { name: 'Choose Your Companion' })).toBeVisible();
    const firstPet = page.locator('.icx-pet-card').first();
    const petName = (await firstPet.locator('.icx-pet-name').innerText()).trim();
    await firstPet.click();
    await page.getByRole('button', { name: `Take ${petName}` }).click();
    await page.getByRole('button', { name: /^Skip/ }).click();
    await expect(page.locator('.icx-root.is-companion')).toBeVisible();
    await page.getByRole('button', { name: /^Skip/ }).click();
    // Since 2026-12 the first fight comes right after the intro: starter gear,
    // then the spar, then recovery. Training and jutsu follow the Noodle Den.
    await expect(page.getByRole('button', { name: 'Open Inventory' })).toBeVisible();
    await waitForPersisted(page, playerName, (save) => (
        save.character?.onboardingStep === 'inventory'
        && save.character?.academyVow === 'unbound'
        && save.character?.pets?.length === 1
        && Boolean(save.character.activePetId)
    ), 'the selected companion and starter-gear handoff must persist');

    // A hard reload at the first server-backed milestone proves the tutorial
    // resumes from durable state instead of a component-only sequence.
    await hardReload();
    await expect(page.getByRole('button', { name: 'Open Inventory' })).toBeVisible();
    await page.getByRole('button', { name: 'Open Inventory' }).click();
    for (const itemName of ['Rustfang Kunai', 'Shinobi Vest']) {
        await page.locator('.backpack-item').filter({ hasText: itemName }).click();
        const itemDialog = page.getByRole('dialog', { name: `${itemName} item details` });
        await expect(itemDialog).toBeVisible();
        await itemDialog.getByRole('button', { name: /^Equip to / }).click();
    }
    const beginSparButton = page.getByRole('button', { name: /Begin the Resonance Trial/ });
    await expect(beginSparButton).toBeVisible();
    // Start immediately after the UI exposes the spar. This deliberately races
    // the debounced save that records academySpar, matching a first-time player's
    // first click. App must flush the authoritative step before calling spar-start.
    const sparStart = page.waitForResponse((response) => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/story/spar-start');
    await beginSparButton.click();
    const sparStartHttp = await sparStart;
    expect(sparStartHttp.status()).toBe(200);
    const started = await sparStartHttp.json() as { runId: string; session: Session };
    expect(started.session.sessionId).toBe(started.runId);
    expect(started.session.ownerSlug).toBe(playerKey);
    await expect(page.locator('.mission-arena-fight')).toBeVisible();

    // Learn the actual command/target interaction before the persistence solver
    // finishes the match. The guide occupies the existing feedback band, so it
    // cannot cover the vitals or the action tray on a phone.
    await expect(page.locator('.academy-click-bubble')).toContainText('Move into range');
    await expect(page.locator('body > .spar-coach-banner')).toHaveCount(0);
    // A two-minute player cannot know what "Old" means: the New/Old battlefield
    // toggle waits until the Academy is finished.
    await expect(page.getByRole('group', { name: 'Battle grid appearance' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Move/ })).toBeEnabled();
    await page.getByRole('button', { name: /^Move/ }).click();
    const moveReply = page.waitForResponse(response => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/solo-pve/action');
    await page.getByRole('button', { name: /move target/ }).first().click();
    const moved = await (await moveReply).json() as { session: Session; applied: boolean };
    expect(moved.applied).toBe(true);
    expect(moved.session.player.pos).not.toBe(started.session.player.pos);
    // A fresh character fights with its bloodline kit (Flicker is learned
    // after the fight now). Arming a jutsu still opens the jutsu lesson. Cast
    // it when it offers a tile from here (the dummy, a ground blast or a jutsu
    // move); a short-range kit has none one step in, so the arming is then
    // cancelled and the fight is finished below as before.
    await page.locator('.combat-jutsu-button').first().click();
    const jutsuLesson = page.locator('#academy-jutsu-guide');
    await expect(jutsuLesson).toBeVisible();
    await jutsuLesson.getByRole('button', { name: 'Skip lessons' }).click();
    const castTile = page.getByRole('button', { name: /, (target|ground target|jutsu move destination)/ });
    let opening = moved.session;
    if (await castTile.count()) {
        const jutsuReply = page.waitForResponse(response => response.request().method() === 'POST'
            && new URL(response.url()).pathname === '/api/solo-pve/action');
        await castTile.first().click();
        const cast = await (await jutsuReply).json() as { session: Session; applied: boolean };
        expect(cast.applied).toBe(true);
        opening = cast.session;
    } else {
        await page.keyboard.press('Escape');
    }

    const terminal = await playToTerminal(page, playerName, opening);
    expect(terminal.status).toBe('done');
    expect(terminal.winner).toBe('player');

    // The browser still holds the opening frame. One ordinary UI action gets a
    // stale-version response carrying the final authoritative session, proving
    // the arena recovers rather than relying on test-only state injection.
    const settleResponse = page.waitForResponse((response) => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/story/settle');
    await page.getByRole('button', { name: /^Wait/ }).click();
    const sparResult = page.getByRole('dialog', { name: 'Sparring match won' });
    await expect(sparResult).toBeVisible();
    await expect(sparResult).not.toHaveClass(/story-fight-complete--cinematic/);
    await expect(sparResult).toHaveCSS('animation-delay', '0s');
    expect((await settleResponse).status()).toBe(200);
    await expect(sparResult).toContainText(/stat points/);
    // That late command reached a finished fight. It must not tell the winner
    // their command failed.
    await expect(page.getByText(/battlefield changed before that command landed/)).toHaveCount(0);
    await sparResult.getByRole('button', { name: 'Continue' }).click();
    const sparAftermath = page.getByRole('dialog', { name: "The dummy's seals glow after the fight." });
    await expect(sparAftermath).toBeVisible();
    await sparAftermath.getByRole('button', { name: 'Continue' }).click();
    const echoedVow = page.getByRole('dialog', { name: 'The dummy repeated your vow.' });
    await expect(echoedVow).toBeVisible();
    await echoedVow.getByRole('button', { name: 'Continue to recovery' }).click();
    await expect(page.getByRole('button', { name: 'Go to Noodle Den' })).toBeVisible();
    await waitForPersisted(page, playerName, (save) => (
        save.character?.onboardingStep === 'cafeteria'
        && save.character.academySparClaimed === true
        && save.character.academyIncidentSeen === true
    ), 'the sealed spar reward, aftermath, and recovery handoff must persist');

    await page.getByRole('button', { name: 'Go to Noodle Den' }).click();
    await expect(page.getByRole('heading', { name: 'Noodle Den' })).toBeVisible();
    const cafeteriaStorageNotice = page.getByRole('region', { name: 'Data storage notice' });
    if (await cafeteriaStorageNotice.isVisible().catch(() => false)) {
        await cafeteriaStorageNotice.getByRole('button', { name: 'Got it', exact: true }).click();
        await expect(cafeteriaStorageNotice).toHaveCount(0);
    }
    const cafeteriaResponse = page.waitForResponse((response) => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/player/cafeteria');
    await page.getByRole('button', { name: /Feast/ }).click();
    expect((await cafeteriaResponse).status()).toBe(200);
    await expect(page.locator('.game-toast-stack')).toContainText('Feast restored your resources.');
    await expect(page.getByRole('button', { name: 'Go to Training Grounds' })).toBeVisible();
    await waitForPersisted(page, playerName, (save) => save.character?.onboardingStep === 'training',
        'full recovery and the training handoff must persist');

    await page.getByRole('button', { name: 'Go to Training Grounds' }).click();
    await expect(page.getByRole('heading', { name: 'Training Grounds' })).toBeVisible();
    // The timer picker opens only after the player chooses a stat. Follow the
    // same order as the Academy coach instead of trying to start a timer from
    // the stat-selection screen.
    const statChoice = page.getByRole('button', { name: /Click to train/ }).first();
    await expect(statChoice).toBeVisible();
    await statChoice.click();
    await expect(page.getByRole('heading', { name: /^Train / })).toBeVisible();
    const trainingResponse = page.waitForResponse((response) => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/training/start');
    await page.getByRole('button', { name: /Start 15 Minutes/ }).click();
    expect((await trainingResponse).status()).toBe(200);
    await expect(page.getByRole('button', { name: 'Go to Jutsu Training' })).toBeVisible();
    await waitForPersisted(page, playerName, (save) => (
        save.character?.onboardingStep === 'jutsu'
        && Boolean(save.activeTraining?.token)
        && Number(save.character?.level) >= 2
    ), 'stat training and the jutsu handoff must persist');

    await page.getByRole('button', { name: 'Go to Jutsu Training' }).click();
    await expect(page.getByRole('heading', { name: 'Jutsu Training Hall' })).toBeVisible();
    // A list of card + "?" pairs (an option cannot hold the "?" button).
    const jutsuList = page.getByRole('list', { name: 'Jutsu library' });
    await jutsuList.getByText('Flicker', { exact: true }).click();
    const jutsuResponse = page.waitForResponse((response) => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/training/jutsu-ryo');
    await page.getByRole('button', { name: 'Unlock level 1 · free' }).click();
    expect((await jutsuResponse).status()).toBe(200);
    await expect(page.locator('.jutsu-notice')).toContainText('Flicker unlocked at level 1.');
    await expect(page.getByRole('button', { name: 'Open Profile' })).toBeVisible();
    await waitForPersisted(page, playerName, (save) => (
        save.character?.onboardingStep === 'jutsuLoadout'
        && save.character.jutsuMastery?.some((entry) => entry.jutsuId === FLICKER_ID && Number(entry.level) >= 1) === true
    ), 'the free Flicker unlock and loadout handoff must persist');

    await page.getByRole('button', { name: 'Open Profile' }).click();
    await page.locator('.profile-mobile-tabs').getByRole('button', { name: 'Jutsu' }).click();
    await page.getByRole('tab', { name: /Learned jutsu/ }).click();
    await page.getByRole('searchbox', { name: 'Search jutsu' }).fill('Flicker');
    await page.getByRole('button', { name: 'Equip Flicker' }).click();
    await expect(page.getByRole('button', { name: 'Go to Mission Hall' })).toBeVisible();
    await waitForPersisted(page, playerName, (save) => (
        save.character?.onboardingStep === 'firstMission'
        && save.character.equippedJutsuIds?.includes(FLICKER_ID) === true
    ), 'the four-jutsu loadout and Academy Trial handoff must persist');

    await page.getByRole('button', { name: 'Go to Mission Hall' }).click();
    await expect(page.getByRole('heading', { name: 'Mission Hall' })).toBeVisible();
    const missionResponse = page.waitForResponse((response) => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/missions/claim-mission');
    await page.getByRole('button', { name: 'Claim Academy Trial reward' }).click();
    expect((await missionResponse).status()).toBe(200);
    await expect(page.locator('.game-toast-stack')).toContainText('Academy Trial complete!');
    await expect(page.getByRole('alertdialog', { name: 'Notice' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open Logbook' })).toBeVisible();
    await waitForPersisted(page, playerName, (save) => (
        save.character?.onboardingStep === 'logbook'
        && save.character.academyTrialClaimed === true
    ), 'the Academy Trial reward and Logbook handoff must persist');

    await page.getByRole('button', { name: 'Open Logbook' }).click();
    await expect(page.getByRole('heading', { name: 'Logbook' })).toBeVisible();
    // During the Academy the Logbook only lists goals; the coach's button is
    // the one way forward, so nothing on the page competes with it.
    // Its accessible name carries the button's decorative glyph and the gold
    // "Next · click here" badge around the words.
    const coachWorldMap = page.locator('.coach-guide-actions').getByRole('button', { name: /Open World Map/ });
    await expect(coachWorldMap).toBeVisible();
    await expect(page.locator('.logbook-screen').getByRole('button', { name: /^(Review milestone|Continue Academy|Open World Map)$/ })).toHaveCount(0);

    // The long authority journey runs once, but its final navigation/recovery
    // seam deliberately switches to the canonical 390x844 viewport. This pairs
    // the stateful desktop coverage with the direct-travel and critical
    // mobile-control contract exercised by adaptive-shell.spec.ts.
    await page.setViewportSize({ width: 390, height: 844 });
    await coachWorldMap.click();
    await expect(page.locator('.anime-world-map')).toBeVisible();
    const storageNotice = page.getByRole('button', { name: 'Got it' });
    if (await storageNotice.isVisible().catch(() => false)) await storageNotice.click();
    let travelPosts = 0;
    page.on('request', (request) => {
        if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/player/travel') travelPosts += 1;
    });
    await page.getByRole('button', { name: 'Stormveil', exact: true }).click();
    const sectorMarker = page.getByRole('button', { name: 'Travel to Harbor Gates (Sector 1)' });
    expect(travelPosts).toBe(0);
    const travelResponse = page.waitForResponse((response) => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/player/travel');
    await sectorMarker.click();
    expect((await travelResponse).status()).toBe(200);
    expect(travelPosts).toBe(1);

    // Arrival first: a Crystal Bear charges, and the companion fights it 1v1
    // while it coaches the player. The server makes the fight unlosable and
    // latches academyAmbushCleared when it ends.
    // The bear is on the ground first and runs at the player.
    const groundBear = page.locator('.sector-wanderer-figure[aria-label="Crystal Bear"]');
    await expect(groundBear).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.coach-trail-chip')).toContainText('Something is running at us');
    const charge = page.getByRole('dialog', { name: 'A Crystal Bear charges you!' });
    await expect(charge).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.sector-hud-explore.academy-click-target')).toHaveCount(0);
    await charge.getByRole('button', { name: 'Fight it together' }).click();
    const arena = page.getByTestId('pet-showdown-root');
    await expect(arena).toBeVisible({ timeout: 45_000 });
    const coachTip = page.locator('.academy-ambush-coach');
    await expect(coachTip).toContainText('Pick one of my moves', { timeout: 30_000 });
    const bearResult = arena.locator('.showdown-result');
    for (let round = 0; round < 40 && !(await bearResult.isVisible().catch(() => false)); round += 1) {
        const move = arena.locator('.showdown-tech-grid .showdown-tech-pill:not(.is-disabled)').first();
        const rest = arena.locator('.showdown-stance-chip', { hasText: 'Rest' });
        // Orders are only clickable in the command phase; a miss just means
        // the round is still playing, so wait and look again.
        const order = await move.isVisible().catch(() => false) ? move : rest;
        await order.click({ timeout: 2_000 }).catch(() => undefined);
        await page.waitForTimeout(1_500);
    }
    await expect(bearResult).toContainText(/The bear (runs|breaks) off/, { timeout: 45_000 });
    await waitForPersisted(page, playerName, (save) => save.character?.academyAmbushCleared === true,
        'the bear fight must latch academyAmbushCleared');
    await arena.getByRole('button', { name: 'Continue' }).click();
    const aftermath = page.getByRole('dialog', { name: 'The bear runs back into the trees.' });
    await expect(aftermath).toBeVisible();
    await aftermath.getByRole('button', { name: "Let's look around" }).click();
    await expect(aftermath).toHaveCount(0);

    // Then the companion's Explore beat: the HUD's real Explore button carries the
    // Academy highlight, and only pressing it uncovers the trace. That press
    // is scripted, so it must not spend a daily explore on the server.
    const fieldTrace = page.getByRole('dialog', { name: 'The foxfire stops at an old road marker.' });
    const academyExplore = page.locator('.sector-hud-explore.academy-click-target');
    await expect(academyExplore).toBeVisible();
    await expect(fieldTrace).toHaveCount(0);
    let explorePosts = 0;
    page.on('request', (request) => {
        if (request.method() === 'POST' && /explore/i.test(new URL(request.url()).pathname)) explorePosts += 1;
    });
    await academyExplore.click();
    await expect(fieldTrace).toBeVisible();
    expect(explorePosts).toBe(0);
    await fieldTrace.getByRole('button', { name: 'Continue' }).click();
    const measuredRoad = page.getByRole('dialog', { name: 'The rings reacted to your vow.' });
    await expect(measuredRoad).toBeVisible();
    await measuredRoad.getByRole('button', { name: 'Return with the evidence' }).click();
    await waitForPersisted(page, playerName, (save) => (
        save.character?.academySectorVisited === true
        && save.character.academyTraceSector === 1
    ), 'the acknowledged field trace must persist before returning');

    await expect(page.getByRole('button', { name: 'Return to village' })).toBeVisible();
    await page.getByRole('button', { name: 'Return to village' }).click();
    const fieldSeal = page.getByRole('dialog', { name: "Shiranui's Field Seal" });
    await expect(fieldSeal).toBeVisible();
    await fieldSeal.getByRole('button', { name: 'Accept the Field Seal' }).click();
    const nextStep = page.getByRole('dialog', { name: 'Your next step is yours.' });
    await expect(nextStep).toBeVisible();
    await nextStep.getByRole('button', { name: 'Visit the Awakening Stone' }).click();

    const completed = await waitForPersisted(page, playerName, (save) => {
        const character = save.character;
        return character?.onboardingStep === 'done'
            && character.pets?.length === 1
            && Boolean(character.activePetId)
            && Boolean(save.activeTraining?.token)
            && character.jutsuMastery?.some((entry) => entry.jutsuId === FLICKER_ID && Number(entry.level) >= 1) === true
            && character.equippedJutsuIds?.includes(FLICKER_ID) === true
            && Object.values(character.equipment ?? {}).includes('rustfang-kunai')
            && Object.values(character.equipment ?? {}).includes('shinobi-vest')
            && character.academySparClaimed === true
            && character.academyTrialClaimed === true
            && character.academySectorVisited === true
            && character.academyFieldSeal === true
            && Number(character.level) >= 10;
    }, 'the complete first-session contract must persist');
    expect(Number(completed._saveVersion)).toBeGreaterThan(0);
    expect(completed.currentSector).toBe(0);
    expect(completed.character?.firstContract?.source).toBe('academy');

    // The Academy handoff routes through the awakening story and opens the
    // Level 2 free roll. Complete any queued authored scene first, then verify
    // the real server grant lands on the saved character.
    const awakeningDialog = page.getByRole('dialog', { name: 'Awakening Stone' });
    const skipScene = page.getByRole('button', { name: /^(Skip|Skip visual novel scene)$/ });
    const advanceScene = page.getByRole('button', { name: /^(Next|Continue)$/ });
    const closeBriefing = page.getByRole('button', { name: 'Close briefing' });
    const closePatchNotes = page.locator('.patch-notes').getByRole('button', { name: 'Got it' });
    const awakeningStone = page.getByRole('button', { name: /Awaken Free awakening ready Awakening Stone/ });
    for (let beat = 0; beat < 20 && !await awakeningDialog.isVisible().catch(() => false); beat++) {
        if (await closePatchNotes.isVisible().catch(() => false)) await closePatchNotes.click();
        else if (await closeBriefing.isVisible().catch(() => false)) await closeBriefing.click();
        else if (await skipScene.isVisible().catch(() => false)) await skipScene.click();
        else if (await advanceScene.isVisible().catch(() => false)) await advanceScene.click();
        else if (await awakeningStone.isVisible().catch(() => false)) await awakeningStone.click();
        else await expect(awakeningDialog.or(skipScene).or(advanceScene).first()).toBeVisible();
    }
    await expect(awakeningDialog).toBeVisible();
    await expect(awakeningDialog.getByRole('button', { name: /Awaken element/ })).toContainText('Level 2 reward');
    const awakeningResponse = page.waitForResponse((response) => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/awakening/roll');
    await awakeningDialog.getByRole('button', { name: /Awaken element/ }).click();
    expect((await awakeningResponse).status()).toBe(200);
    await waitForPersisted(page, playerName, (save) => (
        (save.character?.elements?.length ?? 0) > 0
        && save.character?.claimedAwakenings?.includes('awakening-free-lv2') === true
    ), 'the Level 2 free awakening and its one-time claim must persist');
    if (stopAfterAwakening) return;
    await awakeningDialog.getByRole('button', { name: 'Return to Central' }).click();
    if (await closeBriefing.isVisible().catch(() => false)) await closeBriefing.click();
    await page.locator('.mobile-bottom-nav').getByRole('button', { name: 'Village', exact: true }).click();
    await expect(page.locator('.stormveil-village-screen')).toBeVisible();

    await hardReload();
    await expect(page.locator('.icx-root')).toHaveCount(0);
    await expect(page.locator('.onboarding-coach-banner')).toHaveCount(0);
    // The Academy lifts the player to level 10, which qualifies the Aura
    // Sphere and the first village chapters at once. They are held until the
    // first field-journal step (or 30 minutes), so the resumed village stays
    // clear: no story scene, Briefing or patch notes over it.
    const village = page.locator('.stormveil-village-screen');
    const anyScene = page.getByRole('button', { name: /^(Skip|Skip visual novel scene)$/ });
    await expect(village).toBeVisible();
    await page.waitForTimeout(3_000);
    await expect(village).toBeVisible();
    await expect(anyScene).toHaveCount(0);
    await expect(closeBriefing).toHaveCount(0);
    await expect(closePatchNotes).toHaveCount(0);
    await expect(page.locator('.mobile-bottom-nav')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

    // A second session must recover through the real auth path, not merely from
    // React state or a warm browser refresh.
    // The final autosave and logout share the real 3-second save-burst bucket.
    // Preserve the existing Academy checkpoint before beginning another activity.
    await page.waitForTimeout(3_100);
    await reachAfterStory('.stormveil-village-screen');
    await page.locator('.mobile-bottom-nav').getByRole('button', { name: 'Menu', exact: true }).click();
    const mobileMenu = page.getByRole('dialog', { name: 'Shinobi menu' });
    await expect(mobileMenu).toBeVisible();
    const logoutSave = page.waitForResponse((response) => response.request().method() === 'POST'
        && new URL(response.url()).pathname.toLowerCase() === `/api/save/${encodeURIComponent(playerName.toLowerCase())}`);
    await mobileMenu.getByRole('button', { name: 'Logout' }).click();
    expect((await logoutSave).status()).toBe(200);
    await expect(page.getByTestId('start-create')).toBeVisible();

    await openLandingLogin(page);
    await page.getByRole('button', { name: 'Use a name and password' }).click();
    await page.getByLabel('Name').fill(playerName);
    await page.getByPlaceholder('Enter your password').fill(password);
    const loginSave = page.waitForResponse((response) => response.request().method() === 'GET'
        && new URL(response.url()).pathname.toLowerCase() === `/api/save/${encodeURIComponent(playerName.toLowerCase())}`);
    await page.getByRole('button', { name: 'Enter village' }).click();
    expect((await loginSave).status()).toBe(200);
    await reachAfterStory('.stormveil-village-screen');
    await expect(page.locator('.icx-root')).toHaveCount(0);
    await expect(page.locator('.onboarding-coach-banner')).toHaveCount(0);
    await waitForPersisted(page, playerName, (save) => (
        save.character?.onboardingStep === 'done'
        && save.character.academySparClaimed === true
        && save.character.academyTrialClaimed === true
        && Boolean(save.activeTraining?.token)
    ), 'a real logout/login must restore the completed Academy session');

    // Begin the optional assignment in the second authenticated session. The
    // guided contract now unlocks combat, discovery, and companion care in order;
    // this journey verifies the first choice persists across a real login.
    await page.locator('.fc-ribbon').getByRole('button', { name: 'View assignments', exact: true }).click();
    await page.screenshot({ path: testInfo.outputPath('first-contract-live-routes.png') });
    const contractJournal = page.getByRole('dialog', { name: 'First Contract field journal' });
    await expect(contractJournal.getByRole('button', { name: /Combat Prove your technique/ })).toBeEnabled();
    await expect(contractJournal.getByRole('button', { name: /Discovery Beyond the village gate/ })).toBeDisabled();
    await expect(contractJournal.getByRole('button', { name: /Companion A moment for your companion/ })).toBeDisabled();
    await contractJournal.getByRole('button', { name: /Combat Prove your technique/ }).click();
    await waitForPersisted(page, playerName, (save) => save.character?.firstContract?.route === 'combat', 'the first guided contract choice must persist');
    await hardReload();
    await reachAfterStory('.fc-ribbon');
    await expect(page.getByRole('status', { name: 'Player status' })).toContainText(playerName, { ignoreCase: true });
    await expect(page.locator('.fc-ribbon')).toContainText('Prove your technique');
    await page.locator('.fc-ribbon').getByRole('button', { name: 'View assignment' }).click();
    await expect(page.getByRole('dialog', { name: 'First Contract field journal' })).toContainText('E-Rank Drill');
    await expect(page.getByRole('dialog', { name: 'First Contract field journal' }).getByRole('button', { name: 'Open Mission Hall' })).toBeEnabled();
    await page.getByRole('button', { name: 'Close field journal' }).click();
    expect(decorativeListeners, 'world backdrop canvases must never bind pointer listeners, including during return-to-village teardown').toEqual([]);
    expect(runtimeErrors).toEqual([]);
    expect(serverFailures).toEqual([]);
    let finalSave = await waitForPersisted(page, playerName, (save) => (
        save.character?.onboardingStep === 'done'
        && save.character.firstContract?.route === 'combat'
    ), 'the final journey evidence must describe the authoritative save');
    let trainingEvidence: { waitingMs: number; applied: number; overflow: number; replayStatus: number } | null = null;
    if (completeRealTraining) {
        const trainingToken = finalSave.activeTraining?.token;
        expect(trainingToken).toBeTruthy();
        const waitStartedAt = Date.now();
        const remainingMs = Math.max(0, Number(finalSave.activeTraining?.endsAt) - Date.now());
        await page.locator('.mobile-bottom-nav').getByRole('button', { name: 'Menu', exact: true }).click();
        await page.getByRole('dialog', { name: 'Shinobi menu' }).getByRole('button', { name: 'Training', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Training Grounds' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Collect training', exact: true })).toBeEnabled({ timeout: remainingMs + 30_000 });
        await hardReload();
        await expect(page.getByRole('button', { name: 'Collect training', exact: true })).toBeEnabled();
        const collectionResponse = page.waitForResponse((response) => response.request().method() === 'POST'
            && new URL(response.url()).pathname === '/api/training/complete');
        await page.getByRole('button', { name: 'Collect training', exact: true }).click();
        const collection = await collectionResponse;
        expect(collection.status()).toBe(200);
        const grant = await collection.json() as { granted?: boolean; applied?: number; overflow?: number };
        expect(grant.granted).toBe(true);
        expect(Number(grant.applied ?? 0) + Number(grant.overflow ?? 0)).toBeGreaterThan(0);
        finalSave = await waitForPersisted(page, playerName, (save) => !save.activeTraining, 'the completed training lease must retire');
        const settledStats = finalSave.character?.stats;
        const replay = await browserApi(page, '/api/training/complete', { playerName, token: trainingToken });
        expect(replay.status).toBe(200);
        await hardReload();
        await expect(page.getByRole('heading', { name: 'Training Grounds' })).toBeVisible();
        finalSave = await waitForPersisted(page, playerName, (save) => !save.activeTraining, 'the training retry must not recreate a lease');
        expect(finalSave.character?.stats).toEqual(settledStats);
        trainingEvidence = { waitingMs: Date.now() - waitStartedAt, applied: Number(grant.applied ?? 0), overflow: Number(grant.overflow ?? 0), replayStatus: replay.status };
    }
    await testInfo.attach('journey-summary', {
        contentType: 'application/json',
        body: JSON.stringify({
            evidenceType: 'BROWSER JOURNEY: real Express, isolated memory KV',
            account: playerName,
            fixture: 'fresh; no progression grants; Academy completed and the first guided contract choice persisted',
            startedAt: new Date(journeyStartedAt).toISOString(),
            elapsedMs: Date.now() - journeyStartedAt,
            starterResponseDelayMs: grantDelayMs,
            level: finalSave.character?.level ?? null,
            saveVersion: finalSave._saveVersion,
            currentSector: finalSave.currentSector,
            onboardingStep: finalSave.character?.onboardingStep,
            academySparClaimed: finalSave.character?.academySparClaimed,
            academyTrialClaimed: finalSave.character?.academyTrialClaimed,
            firstContractRoute: finalSave.character?.firstContract?.route ?? null,
            trainingActive: Boolean(finalSave.activeTraining?.token),
            completedRealTraining: trainingEvidence,
            trainingRemainingMs: finalSave.activeTraining?.endsAt
                ? Math.max(0, finalSave.activeTraining.endsAt - Date.now()) : null,
            runtimeErrorCount: runtimeErrors.length,
            serverFailureCount: serverFailures.length,
        }, null, 2),
    });
});
}
