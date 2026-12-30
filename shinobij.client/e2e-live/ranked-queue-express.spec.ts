import { expect, type APIRequestContext, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { test } from './helpers/reconnecting-request';
import { uniquePlayerName } from './helpers/player-names';
import { LATEST_PATCH_NOTE } from '../src/data/patch-notes';
import { installResumedSceneHandler } from './helpers/resumed-scenes';

const PASSWORD = 'RankedJourney!1234';
const ADMIN = 'live-express-e2e-admin';

async function seedFighter(request: APIRequestContext, info: TestInfo, side: string) {
    const name = uniquePlayerName((stamp) => `rankedjourney${side}${info.workerIndex}${stamp}`);
    const registered = await request.post('/api/player-auth', {
        data: { action: 'register', name, password: PASSWORD },
    });
    expect(registered.status(), await registered.text()).toBe(200);
    const token = String((await registered.json()).token ?? '');
    const character = {
        name, village: 'Moonshadow Village', storyVillage: 'Moonshadow Village', specialty: 'Ninjutsu', bloodline: 'None',
        level: 24, rankTitle: 'Chunin', xp: 0, unspentStats: 0, storyProgress: 99,
        onboardingStep: 'done', academyChecklistClaimed: true, starterCardsClaimed: true,
        examsPassed: ['genin', 'chunin'], profession: 'vanguard', professionRank: 1,
        professionXp: 0, professionChosenAt: 1,
        hp: 500, maxHp: 500, chakra: 500, maxChakra: 500, stamina: 500, maxStamina: 500,
        stats: Object.fromEntries(['strength', 'speed', 'intelligence', 'willpower', 'bukijutsuOffense',
            'bukijutsuDefense', 'taijutsuOffense', 'taijutsuDefense', 'genjutsuOffense',
            'genjutsuDefense', 'ninjutsuOffense', 'ninjutsuDefense'].map(key => [key, 100])),
        ryo: 1000, inventory: [], itemStacks: [], equipment: {}, pets: [], tileCards: [], jutsuMastery: [],
        equippedJutsuIds: [], pendingCombatMissionClaims: [],
    };
    const seeded = await request.post(`/api/save/${name}?signal=1`, {
        headers: { 'x-admin-password': ADMIN },
        // This scenario enters a town lobby directly; a field-sector save must
        // instead restore to the world map before any town navigation.
        data: { character, currentSector: 0, acceptedMissionIds: [], missionProgress: {}, triggeredEvents: [] },
    });
    expect(seeded.status(), await seeded.text()).toBe(200);
    const headers = { 'x-player-name': name, 'x-player-token': token };
    expect((await request.post(`/api/save/${name}?ack=1`, { headers })).status()).toBe(200);
    const canonicalResponse = await request.get(`/api/save/${name}`, { headers });
    expect(canonicalResponse.status(), await canonicalResponse.text()).toBe(200);
    return { name, token, headers, canonical: await canonicalResponse.json() };
}

async function openRanked(context: BrowserContext, account: Awaited<ReturnType<typeof seedFighter>>) {
    await context.addInitScript(({ name, token, canonical, patchVersion }) => {
        if (localStorage.getItem('ranked-journey-installed') === name) return;
        localStorage.setItem('ninjav-admin-build-v1', JSON.stringify({ currentAccountName: name }));
        localStorage.setItem('ninjav-player-accounts-v1', JSON.stringify({ [name]: { token } }));
        localStorage.setItem('shinobix:activePlayerPersist', name);
        localStorage.setItem('shinobix:activeTokenPersist', token);
        localStorage.setItem(`ninjav-save-preview-v1:${name.toLowerCase()}`, JSON.stringify(canonical));
        localStorage.setItem('shinobix:storage-notice-ack', '1');
        localStorage.setItem('villageView.v1', 'menu');
        localStorage.setItem('patchNotes.lastSeenVersion.v1', patchVersion);
        localStorage.setItem('dailyBriefing.seen.v1', new Date().toISOString().slice(0, 10));
        localStorage.setItem('ranked-journey-installed', name);
    }, { ...account, patchVersion: LATEST_PATCH_NOTE?.version ?? '' });
    const page = await context.newPage();
    await installResumedSceneHandler(page);
    await page.goto('/#/centralHub', { waitUntil: 'domcontentloaded' });
    const arenaEntry = page.getByRole('button', { name: /Arena District/ });
    await expect(arenaEntry).toBeVisible();
    await arenaEntry.click();
    await expect(page.getByRole('heading', { name: 'Arena District' })).toBeVisible();
    return page;
}

test('two ranked players enter one live PvP session and can advance its first turn', async ({ browser, context, request }, info) => {
    test.setTimeout(info.project.name === 'chromium-compact-live' ? 240_000 : 120_000);
    const started = await request.post('/api/admin/ranked-season', {
        headers: { 'x-admin-password': ADMIN }, data: { action: 'start' },
    });
    expect(started.status(), await started.text()).toBe(200);
    const alice = await seedFighter(request, info, 'alice');
    const bob = await seedFighter(request, info, 'bob');
    const bobContext = await browser.newContext({
        baseURL: String(info.project.use.baseURL),
        viewport: info.project.use.viewport,
        isMobile: info.project.use.isMobile,
        hasTouch: info.project.use.hasTouch,
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
    });
    try {
        const alicePage = await openRanked(context, alice);
        const bobPage = await openRanked(bobContext, bob);
        await alicePage.getByTestId('ranked-format-weapon-picker')
            .getByRole('button', { name: /Tempest Fang Blade/ }).click();
        await alicePage.getByRole('button', { name: 'Queue up for ranked' }).click();
        await bobPage.getByRole('button', { name: 'Queue up for ranked' }).click();
        await expect(alicePage.locator('.app-shell[data-screen="pvpBattle"]')).toBeVisible({ timeout: 30_000 });
        await expect(bobPage.locator('.app-shell[data-screen="pvpBattle"]')).toBeVisible({ timeout: 30_000 });

        const pending = await request.get(`/api/pvp/session?pending=1&playerName=${alice.name}&recoveryProbeVersion=2`, {
            headers: alice.headers,
        });
        expect(pending.status(), await pending.text()).toBe(200);
        const battleId = String((await pending.json()).battleId ?? '');
        expect(battleId).toMatch(/^pvp-/);
        const sessionResponse = await request.get(`/api/pvp/session?id=${battleId}`, { headers: alice.headers });
        expect(sessionResponse.status(), await sessionResponse.text()).toBe(200);
        const session = await sessionResponse.json() as {
            activePlayer: 'p1' | 'p2'; joined: { p1: boolean; p2: boolean }; rankedFormatVersion: number;
            p1: { character: { equipment: { hand: string }; bloodline: string }; hp: number };
            p2: { character: { equipment: { hand: string }; bloodline: string }; hp: number };
        };
        expect(session.joined).toEqual({ p1: true, p2: true });
        expect(session.rankedFormatVersion).toBe(1);
        expect(session.p1.character.equipment.hand).toBe('tempest-fang-blade');
        expect(session.p2.character.equipment.hand).toBe('black-lotus-dagger');
        expect(session.p1.character.bloodline).toBe('None');
        expect(session.p1.hp).toBe(10_000);
        expect(session.p2.hp).toBe(10_000);
        const activePage: Page = session.activePlayer === 'p1' ? alicePage : bobPage;
        await activePage.getByRole('button', { name: /WAIT End turn/i }).click();
        await expect.poll(async () => {
            const response = await request.get(`/api/pvp/session?id=${battleId}`, { headers: alice.headers });
            return (await response.json() as { activePlayer: string }).activePlayer;
        }).not.toBe(session.activePlayer);
        const nextPage = session.activePlayer === 'p1' ? bobPage : alicePage;
        const attackPill = nextPage.locator('.combat-item-button', { hasText: 'Attack Pill' });
        await expect(attackPill).toBeEnabled();
        await attackPill.click();
        await expect(attackPill).toHaveAttribute('aria-pressed', 'true');
        const nextRole = session.activePlayer === 'p1' ? 'p2' : 'p1';
        const pillUses = async () => {
            const response = await request.get(`/api/pvp/session?id=${battleId}`, { headers: alice.headers });
            const current = await response.json() as { itemsUsed?: Record<string, Record<string, number>> };
            return current.itemsUsed?.[nextRole]?.['item-attack-pill'] ?? 0;
        };
        expect(await pillUses(), 'arming must not consume the pill').toBe(0);
        await nextPage.locator('button.hex-tile.hex-player').click();
        await expect.poll(pillUses).toBe(1);
        await expect(attackPill).toHaveAttribute('aria-pressed', 'false');
        await expect(alicePage.locator('.pvp-countdown-overlay')).toHaveCount(0);
        await expect(bobPage.locator('.pvp-countdown-overlay')).toHaveCount(0);
        await alicePage.screenshot({ path: info.outputPath('ranked-initiator.png') });
        await bobPage.screenshot({ path: info.outputPath('ranked-responder.png') });
        // Both players must recover the same authoritative battle after a
        // mobile browser reload, including a brief lost connection.
        if (info.project.name === 'chromium-compact-live') {
            await bobContext.setOffline(true);
            expect(await bobPage.evaluate(() => navigator.onLine)).toBe(false);
            await expect(bobPage.locator('.pvp-reconnecting-pill')).toBeVisible({ timeout: 15_000 });
            await bobPage.screenshot({ path: info.outputPath('ranked-offline.png'), animations: 'disabled' });
            await bobContext.setOffline(false);
            await expect(bobPage.locator('.pvp-reconnecting-pill')).toHaveCount(0, { timeout: 15_000 });
            expect(await bobPage.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
            await Promise.all([alicePage.reload(), bobPage.reload()]);
            await expect(alicePage.locator('.app-shell[data-screen="pvpBattle"]')).toBeVisible({ timeout: 45_000 });
            await expect(bobPage.locator('.app-shell[data-screen="pvpBattle"]')).toBeVisible({ timeout: 45_000 });
            for (const page of [alicePage, bobPage]) {
                await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
            }
            const recovered = await request.get(`/api/pvp/session?id=${battleId}`, { headers: alice.headers });
            expect(recovered.status(), await recovered.text()).toBe(200);
            expect((await recovered.json()).rankedFormatVersion).toBe(1);
            await alicePage.screenshot({ path: info.outputPath('ranked-initiator-after-reconnect.png'), animations: 'disabled' });
            await bobPage.screenshot({ path: info.outputPath('ranked-responder-after-reconnect.png'), animations: 'disabled' });
            const currentState = async () => (await (await request.get(`/api/pvp/session?id=${battleId}`, {
                headers: alice.headers,
            })).json()) as { status: string; activePlayer: 'p1' | 'p2'; stateRevision: number };
            // Finish through real server actions and observe both clients'
            // settled view, rather than treating battle entry as a full journey.
            for (let attempt = 0; attempt < 20; attempt++) {
                const current = await currentState();
                if (current.status === 'done') break;
                const actor = current.activePlayer === 'p1' ? alicePage : bobPage;
                await actor.getByRole('button', { name: /^Flee /i }).click();
                await expect.poll(async () => (await currentState()).stateRevision).toBeGreaterThan(current.stateRevision);
                await expect.poll(async () => {
                    const next = await currentState();
                    return next.status === 'done' || next.activePlayer !== current.activePlayer;
                }).toBe(true);
            }
            await expect.poll(async () => (await currentState()).status).toBe('done');
            for (const page of [alicePage, bobPage]) {
                await expect(page.getByText('Result secured by the server.')).toBeVisible({ timeout: 45_000 });
            }
            await alicePage.screenshot({ path: info.outputPath('ranked-initiator-settled.png'), animations: 'disabled' });
            await bobPage.screenshot({ path: info.outputPath('ranked-responder-settled.png'), animations: 'disabled' });
        }
    } finally {
        await bobContext.close();
    }
});
