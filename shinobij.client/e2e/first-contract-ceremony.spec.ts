import { expect, test } from '@playwright/test';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test('illustrated first-contract cards remain usable in the Academy return ceremony', async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const save = uiAuditSave();
    await installUiAuditRuntime(page, {
        ...save,
        currentSector: 0,
        character: {
            ...save.character,
            level: 10,
            rankTitle: 'Academy Student',
            onboardingStep: 'sectorReturn',
            academyTrialClaimed: true,
            academyChecklistClaimed: false,
            academyVow: 'unbound',
            academySectorVisited: true,
            academyFieldSeal: true,
            element: '',
            elements: [],
        },
    });
    // The village polls while the ceremony is open. Check the dialog and
    // decoded route art directly so those polls cannot hold up the assertions.
    await page.goto('/#/village', { waitUntil: 'domcontentloaded' });
    await page.bringToFront();
    const ceremony = page.getByRole('dialog', { name: 'Your next step is yours.' });
    await expect(ceremony).toBeVisible();
    await expect(ceremony.getByText('Your first element is free. Visit the Awakening Stone now, or start with Combat and come back later.')).toBeVisible();
    await expect(ceremony.getByRole('button', { name: 'Visit the Awakening Stone' })).toBeEnabled();
    await expect(ceremony.locator('.fc-route-art')).toHaveCount(3);
    await expect(ceremony.getByRole('button', { name: /Combat Prove your technique/ })).toBeEnabled();
    await expect(ceremony.getByRole('button', { name: /Discovery Beyond the village gate/ })).toBeDisabled();
    await expect(ceremony.getByRole('button', { name: /A moment for your companion/ })).toBeDisabled();
    await expect.poll(() => ceremony.locator('.fc-route-art').evaluateAll((images) =>
        images.every((image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0))).toBe(true);
    const panel = ceremony.locator('.asm-ceremony');
    expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await panel.evaluate((el) => { el.scrollTop = 0; });
    await expect(ceremony.getByRole('heading', { name: 'Your next step is yours.' })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath('first-contract-ceremony.png') });
    const stay = ceremony.getByRole('button', { name: 'Stay in the village for now' });
    await stay.scrollIntoViewIfNeeded();
    await expect(stay).toBeInViewport({ ratio: 1 });
});
