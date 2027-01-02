import { expect, test } from '@playwright/test';
import { installDateOnlyClock, setDateOnlyClock } from './helpers/date-only-clock';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test('the profile distinguishes an unavailable board, an active bounty and its expiry', async ({ page }) => {
    const save = uiAuditSave();
    const now = Date.now();
    const expiresAt = now + 360_000;
    await installDateOnlyClock(page, now);
    const runtime = await installUiAuditRuntime(page, save);
    const bounty = { target: String(save.character.name).toLowerCase(), amount: 7_500, updatedAt: now, backerCount: 2, expiresAt };
    let offline = true;
    await page.route('**/api/pvp/bounty', route => offline
        ? route.fulfill({ status: 503, json: { error: 'Board unavailable' } })
        : route.fulfill({ json: { bounties: [{ ...bounty, target: 'Other Shinobi', amount: 9_000 }, bounty] } }));
    await expectUiAuditBoot(page, runtime, 'profile');
    const stat = page.locator('.sic-stat').filter({ has: page.getByText('Bounty', { exact: true }) });
    await expect(stat).toContainText('Unavailable');
    offline = false;
    await stat.getByRole('button', { name: 'Retry' }).click();
    await expect(stat).toContainText('7,500 ryo');
    await expect(stat).toContainText('2 backers');
    await setDateOnlyClock(page, expiresAt);
    await expect(stat).toContainText('No active public bounty');
});

test('the open arena board removes expired contracts and keeps older listings without a deadline', async ({ page }) => {
    const now = Date.now();
    const expiresAt = now + 360_000;
    await installDateOnlyClock(page, now);
    const runtime = await installUiAuditRuntime(page);
    await page.route('**/api/pvp/bounty', route => route.fulfill({ json: { bounties: [
        { target: 'Aster Rain', amount: 7_500, updatedAt: now, expiresAt },
        { target: 'Cloud Finch', amount: 2_500, updatedAt: now },
        { target: 'Birch Brook', amount: 8_000, updatedAt: now - 50_000, expiresAt: now - 1 },
    ] } }));
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1', 'battleArena'));
    await expectUiAuditBoot(page, runtime, 'battleArena');
    await page.getByRole('button', { name: 'Bounty Board', exact: true }).click();
    await expect(page.getByText('#1 Aster Rain', { exact: true })).toBeVisible();
    await expect(page.getByText(/#\d+ Birch Brook/)).toHaveCount(0);
    await setDateOnlyClock(page, expiresAt);
    await expect(page.getByText(/#\d+ Aster Rain/)).toHaveCount(0);
    await expect(page.getByText('#1 Cloud Finch', { exact: true })).toBeVisible();
});
