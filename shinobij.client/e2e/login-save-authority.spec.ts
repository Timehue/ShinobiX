import { expect, test, type Page } from '@playwright/test';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

async function openSavedAccount(page: Page) {
    const save = uiAuditSave();
    const name = String(save.character?.name).toLowerCase();
    await installUiAuditRuntime(page, save, false, name, {});
    await page.addInitScript(({ name, save }) => {
        localStorage.setItem('ninjav-save-preview-v1:' + name, JSON.stringify(save));
        localStorage.setItem('ninjav-player-accounts-v1', JSON.stringify({ [name]: { token: 'local-login' } }));
    }, { name, save });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let reads = 0, writes = 0;
    const path = '/api/save/' + name;
    await page.route('**' + path, async route => {
        if (route.request().method() === 'GET') {
            reads++;
            if (reads === 1) await gate;
        } else writes++;
        return route.fallback();
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const open = () => page.getByRole('button', { name: 'Log in', exact: true }).first().click();
    await open();
    return { name, release, open, reads: () => reads, writes: () => writes, path };
}

test('a saved preview cannot open gameplay during an unconfirmed login', async ({ page }) => {
    test.setTimeout(120_000);
    const account = await openSavedAccount(page);
    try {
        await page.getByRole('button', { name: 'Use a name and password' }).click();
        await page.getByLabel('Name', { exact: true }).fill(account.name);
        const input = page.getByPlaceholder('Enter your password');
        await input.fill('TestAccount1');
        await page.getByRole('button', { name: 'Enter village' }).click();
        await expect.poll(account.reads).toBe(1);
        await expect(input).toHaveJSProperty('readOnly', true);
        await input.press('Enter');
        await expect(page.getByRole('button', { name: 'Create a new shinobi' })).toBeDisabled();
        await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'start');
        expect(account.writes()).toBe(0);
    } finally { account.release(); }
    await expect(page.locator('.app-shell[data-screen]:not([data-screen="start"])')).toBeVisible();
    expect(account.reads()).toBe(1);
});

test('Back cancels a pending remembered login and a fresh selection still works', async ({ page }) => {
    test.setTimeout(120_000);
    const account = await openSavedAccount(page);
    const chip = page.getByRole('button', { name: 'Continue as ' + account.name, exact: true });
    try {
        await chip.click();
        await expect.poll(account.reads).toBe(1);
        await expect(chip).toBeDisabled();
        await page.locator('.landing-login-back').click();
        await expect(page.getByTestId('start-create')).toBeVisible();
        const delivered = page.waitForResponse(response => new URL(response.url()).pathname === account.path);
        account.release();
        await (await delivered).finished();
        await expect.poll(() => page.evaluate(() => localStorage.getItem('shinobix:activeTokenPersist'))).toBeNull();
        await account.open();
        await chip.click();
        await expect.poll(account.reads).toBe(2);
        await expect(page.locator('.app-shell[data-screen]:not([data-screen="start"])')).toBeVisible();
    } finally { account.release(); }
});
