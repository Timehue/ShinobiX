import { expect, test } from '@playwright/test';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test('the last guest selected owns the session when the first reply arrives late', async ({ page }) => {
    test.setTimeout(120_000);
    const save = uiAuditSave();
    const selected = String(save.character?.name).toLowerCase();
    await installUiAuditRuntime(page, save, false, selected, { rain: 'first', [selected]: 'second' });
    const dialogs: string[] = [];
    page.on('dialog', async dialog => { dialogs.push(dialog.message()); await dialog.accept(); });
    const saves: string[] = [];
    page.on('request', request => {
        const name = new URL(request.url()).pathname.match(/^\/api\/save\/(\w+)$/)?.[1];
        if (request.method() === 'GET' && (name === 'rain' || name === selected)) saves.push(name);
    });

    let releaseFirst!: () => void;
    const firstWait = new Promise<void>(resolve => { releaseFirst = resolve; });
    let releaseSave!: () => void;
    const saveWait = new Promise<void>(resolve => { releaseSave = resolve; });
    const attempts: string[] = [];
    await page.route('**/api/player-auth', async route => {
        const { action, name } = route.request().postDataJSON();
        if (action !== 'guest-resume') return route.fallback();
        attempts.push(name);
        if (name === 'rain') await firstWait;
        return route.fulfill({ json: { ok: true, name, token: 'session-' + name } });
    });
    await page.route('**/api/save/' + selected, async route => {
        await saveWait;
        return route.fallback();
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Log in', exact: true }).first().click();
    try {
        await page.getByRole('button', { name: /^Continue as rain /i }).click();
        await expect.poll(() => attempts).toEqual(['rain']);
        await page.getByRole('button', { name: new RegExp('^Continue as ' + selected + ' ', 'i') }).click();
        await expect.poll(() => saves).toEqual([selected]);
        const late = page.waitForResponse(response => new URL(response.url()).pathname === '/api/player-auth'
            && response.request().postDataJSON()?.name === 'rain');
        releaseFirst();
        await (await late).finished();
        releaseSave();
        await expect(page.locator('.app-shell[data-screen]:not([data-screen="start"])')).toBeVisible();
        await expect(page.locator('.lazy-screen-fallback')).toHaveCount(0);
        expect(await page.evaluate(() => localStorage.getItem('shinobix:activePlayerPersist')?.toLowerCase())).toBe(selected);
        expect(attempts).toEqual(['rain', selected]);
        expect(saves).toEqual([selected]);
        expect(dialogs).toEqual([]);
    } finally {
        releaseFirst();
        releaseSave();
    }
});

test('a single-use account return opens the confirmed character exactly once', async ({ page }) => {
    test.setTimeout(120_000);
    const save = uiAuditSave();
    const selected = String(save.character?.name).toLowerCase();
    await installUiAuditRuntime(page, save, false, selected, {});
    await page.addInitScript(() => sessionStorage.setItem('shinobix:googleNonce', 'same-tab'));
    const claims: unknown[] = [];
    await page.route('**/api/auth/google/claim', async route => {
        claims.push(route.request().postDataJSON());
        if (claims.length !== 1) return route.fulfill({ status: 410, json: { ok: false, error: 'Already claimed.' } });
        return route.fulfill({ json: { ok: true, name: selected, token: 'confirmed-session' } });
    });
    await page.goto('/?gauth=ok&gticket=local-return', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.app-shell[data-screen]:not([data-screen="start"])')).toBeVisible();
    expect(claims).toEqual([{ ticket: 'local-return', nonce: 'same-tab' }]);
    expect(page.url()).not.toContain('gticket');
    expect(await page.evaluate(() => sessionStorage.getItem('shinobix:googleNonce'))).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('shinobix:activePlayerPersist')?.toLowerCase())).toBe(selected);
});
