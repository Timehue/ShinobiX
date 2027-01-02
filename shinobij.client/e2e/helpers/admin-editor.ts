import { expect, type Page } from '@playwright/test';
import { openLandingLogin } from './landing-navigation';
import { installUiAuditRuntime, uiAuditSave } from './ui-audit-runtime';

export const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1cAAAAASUVORK5CYII=', 'base64');

export async function openContentEditor(page: Page, role: 'full' | 'content') {
    await installUiAuditRuntime(page);
    await page.addInitScript(() => {
        for (const key of ['ninjav-admin-build-v1', 'ninjav-player-accounts-v1', 'shinobix:activePlayerPersist', 'shinobix:activeTokenPersist']) localStorage.removeItem(key);
    });
    const account = role === 'full' ? 'Admin 1' : 'Admin 2';
    let version = 1;
    const uploads: Array<{ id: string; image: string; credential?: string }> = [];
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/admin-auth', (route) => route.fulfill({ json: { success: true, account, role, token: null } }));
    await page.route(/\/api\/save\/admin[^/]*$/i, (route) => route.fulfill({ json: route.request().method() === 'GET'
        ? { ...uiAuditSave(), character: { ...uiAuditSave().character, name: account, level: 1 }, _saveVersion: version }
        : { ok: true, _saveVersion: ++version } }));
    await page.route('**/api/images*', async (route) => {
        if (route.request().method() === 'POST') {
            uploads.push({ ...route.request().postDataJSON(), credential: route.request().headers()['x-admin-password'] });
            return route.fulfill({ json: { ok: true } });
        }
        return route.fulfill({ json: { version: '1', ids: ['profession:backdrop'] } });
    });
    await page.route('**/api/img?*', (route) => route.fulfill({ contentType: 'image/png', body: pixel }));

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await openLandingLogin(page);
    await page.getByRole('button', { name: 'Use a name and password' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Admin 2');
    await page.getByPlaceholder('Enter your password').fill('qa-profession-password');
    await page.getByRole('button', { name: /Enter village/ }).click();
    await expect(page.getByRole('heading', { name: 'Admin Login', exact: true })).toBeVisible();
    await page.getByLabel('Password', { exact: true }).fill('qa-profession-password');
    await page.getByRole('button', { name: 'Login', exact: true }).click();
    // Admin login creates its own max-level character; finish its existing
    // built-in reward scene before exercising the content editor.
    const issueSeal = page.getByRole('dialog', { name: 'A Timed Issue Seal visual novel scene', exact: true });
    await issueSeal.getByRole('button', { name: 'Skip', exact: true }).click();
    return { uploads, errors };
}
