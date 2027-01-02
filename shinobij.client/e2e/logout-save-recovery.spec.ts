import { expect, test, type Page } from '@playwright/test';
import { openLandingLogin } from './helpers/landing-navigation';
import AxeBuilder from '@axe-core/playwright';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

function completedContractSave() {
    const save = uiAuditSave();
    return {
        ...save,
        currentSector: 0,
        character: {
            ...save.character, level: 2, rankTitle: 'Academy Student',
            firstContract: {
                version: 1, source: 'skip', offeredAt: Date.now(), selectedAt: Date.now(),
                route: 'discovery', completedAt: Date.now(), evidence: { kind: 'field-explore', sector: 4 },
            },
        },
    };
}

// The viewport decides which Logout a player can reach: adaptive-shell.css shows
// the right rail from 980px and the phone bottom nav up to 979px. Both are lazy
// chunks that can mount after boot resolves, so a one-shot isVisible() could
// run before the rail existed and send a desktop run down the phone path.
// click() waits for the control this width shows.
async function logout(page: Page) {
    if ((page.viewportSize()?.width ?? 0) >= 980) await page.locator('.right-menu-logout').click();
    else {
        await page.locator('.mobile-bottom-nav').getByRole('button', { name: 'Menu', exact: true }).click();
        await page.getByRole('dialog', { name: 'Shinobi menu' }).getByRole('button', { name: 'Logout', exact: true }).click();
    }
}

for (const retryAfterMs of [2501, undefined]) {
    test(`a throttled logout preserves the contract and session until retry is acknowledged (hint ${retryAfterMs ?? 'missing'})`, async ({ page }, testInfo) => {
        test.setTimeout(90_000);
        const save = completedContractSave();
        const runtime = await installUiAuditRuntime(page, save);
        await expectUiAuditBoot(page, runtime, 'village');
        const savedVersion = runtime.currentVersion();
        const token = await page.evaluate(() => localStorage.getItem('shinobix:activeTokenPersist'));
        let reject = true;
        let interceptedRetry!: () => void;
        const retryStarted = new Promise<void>((resolve) => { interceptedRetry = resolve; });
        let releaseRetry!: () => void;
        const retryGate = new Promise<void>((resolve) => { releaseRetry = resolve; });
        await page.route('**/api/save/auditninja', async (route) => {
            if (route.request().method() !== 'POST') return route.fallback();
            if (reject) return route.fulfill({ status: 429, json: { error: 'Rate limit exceeded.', retryAfterMs } });
            interceptedRetry();
            await retryGate;
            await route.fallback();
        });

        await logout(page);
        const dialog = page.getByRole('alertdialog', { name: 'Save temporarily paused' });
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText(retryAfterMs === undefined ? 'wait a little' : 'wait about 3 seconds');
        await expect(dialog).toContainText('use Logout to retry');
        await expect(dialog).toContainText('Previously saved progress is unchanged');
        await expect(dialog).not.toContainText('lose everything');
        const stay = dialog.getByRole('button', { name: 'Stay in game' });
        const leave = dialog.getByRole('button', { name: 'Log out anyway' });
        // The painted primary brush fills the entire button. A red background
        // alone cannot distinguish this choice if that brush still covers it.
        await expect(leave).toHaveCSS('border-image-source', 'none');
        await expect(stay).not.toHaveCSS('border-image-source', 'none');
        for (const action of [stay, leave]) {
            await expect(action).toBeInViewport({ ratio: 1 });
            await expect.poll(() => action.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(48);
        }
        await expect(stay).toBeFocused();
        await expect(dialog).toHaveAccessibleDescription(/Previously saved progress is unchanged/);
        await page.keyboard.press('Shift+Tab');
        await expect(leave).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(stay).toBeFocused();
        if (retryAfterMs !== undefined) {
            const audit = await new AxeBuilder({ page }).include('.game-alert-card').analyze();
            expect(audit.violations).toEqual([]);
        }
        expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        await page.screenshot({ path: testInfo.outputPath('logout-save-paused.png') });
        await page.keyboard.press('Enter'); // the default action must keep the session
        await expect(dialog).toHaveCount(0);
        await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'village');
        expect(await page.evaluate(() => localStorage.getItem('shinobix:activeTokenPersist'))).toBe(token);
        expect(runtime.currentVersion()).toBe(savedVersion);
        await expect(page.locator('.fc-ribbon').getByRole('button', { name: 'Read your entry' })).toBeVisible();

        // Release the fixture's rate limit, then hold the real save promise to
        // prove logout still requires an acknowledgement before session teardown.
        reject = false;
        try {
            await logout(page);
            await retryStarted;
            await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'village');
            expect(await page.evaluate(() => localStorage.getItem('shinobix:activeTokenPersist'))).toBe(token);
        } finally { releaseRetry(); }
        await expect(page.getByTestId('start-create')).toBeVisible();
        expect(runtime.acknowledgedVersion()).toBeGreaterThan(savedVersion);
        expect(JSON.parse(runtime.lastCommit()!.postedState).character.firstContract).toEqual(save.character.firstContract);
        expect(await page.evaluate(() => localStorage.getItem('shinobix:activeTokenPersist'))).toBeNull();

        // Re-enter through the login UI and load the fixture's persisted save.
        await openLandingLogin(page);
        await page.getByRole('button', { name: 'Use a name and password' }).click();
        await page.getByLabel('Name').fill('AuditNinja');
        await page.getByPlaceholder('Enter your password').fill('fixture-password');
        await page.getByRole('button', { name: 'Enter village' }).click();
        await page.locator('.fc-ribbon').getByRole('button', { name: 'Read your entry' }).click();
        await expect(page.getByRole('dialog', { name: 'First Contract field journal' })).toContainText('Field record: Sector 4.');
    });
}

test('a non-throttling save failure retains the existing stay-or-leave guard', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page, completedContractSave());
    await expectUiAuditBoot(page, runtime, 'village');
    await page.route('**/api/save/auditninja', async (route) => route.request().method() === 'POST'
        ? route.fulfill({ status: 503, json: { error: 'Service unavailable' } }) : route.fallback());
    await logout(page);
    const dialog = page.getByRole('alertdialog', { name: 'Save Failed' });
    await expect(dialog).toContainText('since your last successful save');
    await expect(dialog).not.toContainText('temporarily limiting');
    await expect(dialog.getByRole('button', { name: 'Stay in game' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'village');
    const banner = page.getByRole('alert').filter({ hasText: "Couldn't save your progress" });
    await expect(banner).toBeInViewport({ ratio: 1, timeout: 35_000 }); // Two failed 15-second autosave cycles raise the banner.
    if ((page.viewportSize()?.width ?? 0) < 980) {
        const nav = page.locator('.mobile-bottom-nav');
        await nav.getByRole('button', { name: 'Menu', exact: true }).click();
        await page.getByRole('button', { name: 'Close menu', exact: true }).click();
        await nav.locator('[data-tabletop-command="items"]').click();
        await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'inventory');
        await page.locator('.mthd-back').click();
        await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'village');
    } else {
        await expect.poll(() => page.locator('.right-menu-panel').evaluate(rail => {
            const notice = document.querySelector('.save-error-banner');
            return !!notice && rail.getBoundingClientRect().top >= notice.getBoundingClientRect().bottom - 1;
        })).toBe(true);
    }
});

// A 426 means the server will never take a save from this build again, so the
// banner must stop promising automatic retries and tell the player to refresh.
test('an out-of-date client (426) switches the save banner to refresh copy', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page, completedContractSave());
    await expectUiAuditBoot(page, runtime, 'village');
    const banner = page.getByRole('alert').filter({ hasText: "Couldn't save your progress" });
    await expect(banner).toHaveCount(0);
    await page.route('**/api/save/auditninja', async (route) => route.request().method() === 'POST'
        ? route.fulfill({ status: 426, json: { error: 'Your game client is out of date. Please refresh the page to keep saving.', code: 'CLIENT_REFRESH_REQUIRED' } })
        : route.fallback());
    await logout(page);
    const dialog = page.getByRole('alertdialog', { name: 'Save Failed' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'village');
    await expect(banner).toContainText('Your game client is out of date. Please refresh the page to keep saving.');
    await expect(banner).not.toContainText('retries automatically');
    await expect(banner).toBeInViewport();
});

test('a malformed save acknowledgement keeps the session until a valid retry succeeds', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page, completedContractSave());
    await expectUiAuditBoot(page, runtime, 'village');
    const token = await page.evaluate(() => localStorage.getItem('shinobix:activeTokenPersist'));
    const savedVersion = runtime.currentVersion();
    let malformed = true;
    const bases: number[] = [];
    await page.route('**/api/save/auditninja', async route => {
        if (route.request().method() !== 'POST') return route.fallback();
        bases.push(route.request().postDataJSON()._baseSaveVersion);
        return malformed ? route.fulfill({ json: { _saveVersion: 999 } }) : route.fallback();
    });
    await logout(page);
    const dialog = page.getByRole('alertdialog', { name: 'Save Failed' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Stay in game' }).click();
    expect(await page.evaluate(() => localStorage.getItem('shinobix:activeTokenPersist'))).toBe(token);
    expect(runtime.currentVersion()).toBe(savedVersion);
    malformed = false;
    await logout(page);
    await expect(page.getByTestId('start-create')).toBeVisible();
    expect(bases.at(-1)).toBe(savedVersion);
    expect(runtime.acknowledgedVersion()).toBeGreaterThan(savedVersion);
});

test('leaving after a throttled save still requires the explicit Log out anyway choice', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page, completedContractSave());
    await expectUiAuditBoot(page, runtime, 'village');
    const savedVersion = runtime.currentVersion();
    await page.route('**/api/save/auditninja', async (route) => route.request().method() === 'POST'
        ? route.fulfill({ status: 429, json: { retryAfterMs: 3000 } }) : route.fallback());
    await logout(page);
    await page.getByRole('alertdialog', { name: 'Save temporarily paused' }).getByRole('button', { name: 'Log out anyway' }).click();
    await expect(page.getByTestId('start-create')).toBeVisible();
    expect(runtime.currentVersion()).toBe(savedVersion);
});

test('repeated Logout clicks share one pending attempt and one recovery dialog', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page, completedContractSave());
    await expectUiAuditBoot(page, runtime, 'village');
    let release!: () => void, started!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const requestStarted = new Promise<void>((resolve) => { started = resolve; });
    let writes = 0;
    await page.route('**/api/save/auditninja', async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        writes += 1; started(); await gate;
        await route.fulfill({ status: 429, json: { retryAfterMs: 3000 } });
    });
    try {
        await logout(page); await requestStarted;
        await logout(page);
        expect(writes).toBe(1);
    } finally { release(); }
    const dialog = page.getByRole('alertdialog', { name: 'Save temporarily paused' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.game-alert-more')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'village');
});

test('the recovery actions remain reachable in short landscape', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 640, height: 360 });
    const runtime = await installUiAuditRuntime(page, completedContractSave());
    await expectUiAuditBoot(page, runtime, 'village');
    await page.route('**/api/save/auditninja', async (route) => route.request().method() === 'POST'
        ? route.fulfill({ status: 429, json: { retryAfterMs: 3000 } }) : route.fallback());
    await logout(page);
    const dialog = page.getByRole('alertdialog', { name: 'Save temporarily paused' });
    await expect(dialog.getByRole('button', { name: 'Stay in game' })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button', { name: 'Log out anyway' })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath('logout-save-landscape.png') });
});

test('an invitation arriving during logout stays out of the next session', async ({ page }) => {
    test.setTimeout(90_000);
    const runtime = await installUiAuditRuntime(page, completedContractSave());
    await expectUiAuditBoot(page, runtime, 'village');

    // Wait for a normal poll before signing out. Hold the final save until
    // the retiring account sees the invitation in the still-mounted shell.
    let pollReady!: () => void, sendPoll!: () => void, releaseSave!: () => void;
    const polling = new Promise<void>(resolve => { pollReady = resolve; });
    const deliver = new Promise<void>(resolve => { sendPoll = resolve; });
    const saved = new Promise<void>(resolve => { releaseSave = resolve; });
    let source = 'OldRival';
    await page.route('**/api/player/heartbeat', async route => {
        const fromName = source;
        pollReady();
        await deliver;
        await route.fulfill({ json: {
            sector: 0, tile: 78, sectorMates: [], pendingChallenges: [{
                id: 'spar-' + fromName, fromName, toName: 'AuditNinja', mode: 'standard', createdAt: Date.now(),
                challenger: { name: fromName, level: 2, village: 'Stormveil Village' },
            }],
        } });
    });
    const incoming = page.getByRole('alertdialog', { name: 'Incoming challenge' });
    try {
        await polling;
        await page.route('**/api/save/auditninja', async route => {
            if (route.request().method() === 'POST') { sendPoll(); await saved; }
            await route.fallback();
        });
        await logout(page);
        await expect(incoming).toContainText('OldRival');
    } finally {
        sendPoll();
        releaseSave();
    }
    await expect(page.getByTestId('start-create')).toBeVisible();
    source = 'NewRival';
    await openLandingLogin(page);
    await page.getByRole('button', { name: 'Use a name and password' }).click();
    await page.getByLabel('Name').fill('AuditNinja');
    await page.getByPlaceholder('Enter your password').fill('fixture-password');
    await page.getByRole('button', { name: 'Enter village' }).click();
    await expect(incoming).toContainText('NewRival');
    await expect(incoming).not.toContainText('OldRival');
});

test('Later defers an official duel and an unconfirmed spar decline can be tried again', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page, completedContractSave());
    const calls: string[] = [];
    let declines = 0;
    const challenge = (id: string, fromName: string) => ({
        id, fromName, toName: 'AuditNinja', mode: 'standard', createdAt: Date.now(),
        challenger: { name: fromName, level: 20, village: 'Stormveil Village' },
    });
    await page.route('**/api/player/heartbeat', route => route.fulfill({ json: {
        sector: 0, tile: 78, sectorMates: [], pendingChallenges: [
            { ...challenge('seat-1', 'SeatKeeper'), kageChallengeId: 'duel-1', kageVillage: 'Stormveil Village' },
            challenge('spar-2', 'Reed'),
        ],
    } }));
    await page.route('**/api/player/challenge', route => {
        const request = route.request(), body = request.postDataJSON();
        calls.push(request.method() + ' ' + (body.challengeId ?? body.challenge?.id));
        if (request.method() === 'DELETE') return route.fulfill({ json: { ok: true } });
        if (++declines === 1) return route.fulfill({ status: 503, json: { error: 'Offline' } });
        return route.fulfill({ json: { ok: true } });
    });
    await expectUiAuditBoot(page, runtime, 'village');
    const inbox = page.getByRole('alertdialog', { name: 'Incoming challenge' });
    await expect(inbox).toContainText('SeatKeeper');
    await inbox.getByRole('button', { name: 'Later' }).click();
    await expect(inbox).toContainText('Reed');
    await expect.poll(() => calls).toEqual(['DELETE seat-1']);
    const decline = inbox.getByRole('button', { name: 'Decline' });
    await decline.click();
    const paused = page.getByRole('alertdialog', { name: 'Decline unconfirmed' });
    await paused.getByRole('button', { name: 'Keep invitation' }).click();
    await expect(inbox).toContainText('Reed');
    await decline.click();
    await expect(inbox).toHaveCount(0);
    expect(calls).toEqual(['DELETE seat-1', 'POST spar-2', 'POST spar-2']);
});
