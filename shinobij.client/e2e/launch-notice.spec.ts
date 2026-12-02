import { expect, test } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';
import { expectVisibleTouchTarget } from './helpers/visible-target';
import { DISCORD_INVITE_URL } from '../src/constants/game';

// The pre-launch reset notice sits above Hide Menu on the desktop rail and at
// the top of the phone menu sheet, with a working Discord link in both.
test('the reset notice and its Discord link show in the game menu', async ({ page }, testInfo) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    await expectUiAuditBoot(page, runtime, 'village');
    const menuTrigger = page.getByRole('button', { name: 'Menu', exact: true }).filter({ visible: true });
    const hide = page.getByRole('button', { name: 'Hide menu', exact: true }).filter({ visible: true });
    await expect(hide.or(menuTrigger).first()).toBeVisible();
    if (await hide.count() === 0) await menuTrigger.click();
    const notice = page.getByRole('complementary', { name: 'Launch notice' }).filter({ visible: true });
    await expect(notice).toHaveCount(1);
    await expect(notice.getByText('Reset coming', { exact: true })).toBeVisible();
    await expect(notice.getByText('The official launch is happening soon. Join the Discord for more information.', { exact: true })).toBeVisible();
    const link = notice.getByRole('link', { name: /Join the Discord/ });
    await expect(link).toHaveAttribute('href', DISCORD_INVITE_URL);
    await expect(link).toHaveAttribute('target', '_blank');
    await expectVisibleTouchTarget(link);
    // On the desktop rail it sits directly above Hide Menu, inside the rail.
    if (await hide.count()) {
        const [box, button] = [await notice.boundingBox(), await hide.boundingBox()];
        expect(box!.y + box!.height).toBeLessThanOrEqual(button!.y + 1);
        expect(box!.x).toBeGreaterThanOrEqual(button!.x - 1);
        expect(box!.x + box!.width).toBeLessThanOrEqual(button!.x + button!.width + 1);
    }
    await notice.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('launch-notice.png') });
});
