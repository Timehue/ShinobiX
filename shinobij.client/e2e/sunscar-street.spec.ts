import { expect, test } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test('Sunscar keeps the exhibition separate from entries, trading and the festival gate', async ({ page }, info) => {
    test.skip(!['chromium-desktop', 'webkit-mobile'].includes(info.project.name), 'Desktop and touch route check');
    test.setTimeout(110_000);
    // The street view is the sixth argument: null leaves a fresh device on the walk.
    const runtime = await installUiAuditRuntime(page, uiAuditSave(), false, undefined, undefined, null);
    const writes: string[] = [], errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
        if (request.method() !== 'GET' && request.url().includes('/api/festival/')) writes.push(request.method() + ' ' + request.url());
    });
    const day = new Date().toISOString().slice(0, 10);
    await page.route('**/api/festival/rally?*', route => route.fulfill({ json: {
        ok: true, progress: { reputation: 0, best: {}, history: [] },
        daily: { day, seed: 1, tracks: ['grand-circuit'], rivals: ['rokan', 'veil', 'orin'] }, serverNow: Date.now(),
    } }));
    await page.route('**/api/festival/black-market?*', route => route.fulfill({ json: { day, dailyUsed: 0, dailyCap: 10 } }));
    await expectUiAuditBoot(page, runtime, 'sunscarFestival');
    const scene = page.locator('.village-walk-surface');
    const dest = scene.getByRole('button', { name: 'Destinations' });
    const choose = async (name: string) => {
        await dest.click();
        await scene.getByRole('dialog').getByRole('button', { name, exact: true }).click();
    };
    await expect(dest).toBeVisible({ timeout: 25_000 });
    await expect(page.getByRole('button', { name: 'Enter the Exchange' })).toBeVisible();
    await scene.getByRole('button', { name: 'Watch race' }).click();
    const race = scene.getByRole('progressbar', { name: 'Race progress' });
    await expect(race).toBeVisible();
    await expect.poll(() => race.evaluate(el => (el as HTMLProgressElement).value)).toBeGreaterThan(0);
    await expect(scene.getByRole('list', { name: 'Race order' }).getByRole('listitem')).toHaveCount(3);
    await scene.getByRole('button', { name: 'Back to street' }).click();
    await choose('The Broker');
    await expect(page.getByRole('heading', { name: 'The Black Market' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByLabel('Sealed crate payment')).toBeVisible();
    await page.locator('.sunscar-broker-visit .sunscar-back').click();
    await expect(scene.getByRole('button', { name: 'Talk to the Broker' })).toBeVisible({ timeout: 20_000 });
    await choose('Pet Rally');
    await expect(page.getByRole('heading', { name: 'Pet Rally', exact: true })).toBeVisible({ timeout: 20_000 });
    await page.locator('.sunscar-rally .sunscar-back').click();
    await expect(scene.getByRole('button', { name: 'Visit Pet Rally' })).toBeVisible({ timeout: 20_000 });
    await choose('South Gate · World Map');
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'worldMap', { timeout: 20_000 });
    expect(writes).toEqual([]);
    expect(errors).toEqual([]);
});
