import { expect, test } from '@playwright/test';
import { openContentEditor } from './helpers/admin-editor';

test('moderation keeps the selected player, cancels destructive actions and distinguishes an unavailable queue', async ({ page }) => {
    const { errors } = await openContentEditor(page, 'full');
    const writes: string[] = [];
    let start!: () => void;
    let finish!: () => void;
    const first = new Promise<void>(resolve => { start = resolve; });
    const pending = new Promise<void>(resolve => { finish = resolve; });
    await page.route('**/api/admin/moderation', async route => {
        if (route.request().method() === 'GET') return route.fulfill({ json: {
            audit: [], silences: [], bans: [], paymentReversals: [], paymentReversalsUnavailable: true,
        } });
        const { kind, target } = route.request().postDataJSON();
        if (kind === 'snapshot') {
            if (target === 'Heron') { start(); await pending; }
            return route.fulfill({ json: { target: target.toLowerCase(), exists: false } });
        }
        if (kind === 'lookup') return route.fulfill({ json: {
            target: target.toLowerCase(), ipRecord: null, fpRecord: null, linkedByIp: [], linkedByFp: [],
            linkedByBoth: [], perIp: [], perFp: [],
        } });
        writes.push(kind);
        return route.fulfill({ status: 503, json: { error: 'Unavailable' } });
    });
    let offline = true;
    await page.route('**/api/report', route => {
        if (route.request().method() === 'DELETE') {
            writes.push(route.request().postDataJSON().id);
            return route.fulfill({ json: { ok: false, error: 'Report queue busy' } });
        }
        return offline
            ? route.fulfill({ status: 503, json: {} })
            : route.fulfill({ json: { reports: [{ id: 'row-1', createdAt: 2, reporter: 'Dove', category: 'other', targetType: 'player', targetName: 'Wren' }] } });
    });
    await page.locator('.admin-panel-switcher').getByRole('button', { name: /Moderation/ }).click();
    await expect(page.getByText(/Payment reversals unavailable/)).toBeVisible();
    await expect(page.getByText(/Reports unavailable/)).toBeVisible();
    await expect(page.getByText('No open reports.')).toHaveCount(0);
    offline = false;
    await page.getByRole('button', { name: 'Refresh reports' }).click();
    const input = page.getByRole('textbox', { name: 'Player name', exact: true });
    await input.fill('Heron');
    await input.press('Enter');
    await first;
    await page.getByRole('button', { name: 'Wren', exact: true }).click();
    const selected = page.getByRole('heading', { name: 'Actions on wren' });
    await expect(selected).toBeVisible();
    const settled = page.waitForResponse(response =>
        response.url().endsWith('/api/admin/moderation') && response.request().postDataJSON()?.target === 'Heron');
    finish();
    await settled;
    await page.getByRole('button', { name: /Ban Forever/ }).click();
    const confirmation = page.getByRole('alertdialog');
    await expect(confirmation).toContainText('Ban wren permanently');
    const cancel = confirmation.getByRole('button', { name: 'Cancel' });
    await expect(cancel).toBeFocused();
    await cancel.press('Enter');
    await expect(confirmation).toHaveCount(0);
    await expect(selected).toBeVisible();
    expect(writes).toEqual([]);

    const resolve = page.getByRole('button', { name: 'Resolve', exact: true });
    await resolve.click();
    await confirmation.getByRole('button', { name: 'Resolve report' }).click();
    await expect(page.getByText(/Report queue busy/)).toBeVisible();
    await expect(resolve).toBeEnabled();
    expect(writes).toEqual(['row-1']);
    expect(errors).toEqual([]);
});
