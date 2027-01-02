import { expect, test } from '@playwright/test';
import { openContentEditor, pixel } from './helpers/admin-editor';

for (const role of ['full', 'content'] as const) {
    test(`the ${role} admin can replace profession art through the shared publisher`, async ({ page }, testInfo) => {
        test.skip(!['chromium-desktop', 'chromium-mobile'].includes(testInfo.project.name), 'desktop and mobile cover this browser file-upload workflow');
        const { uploads, errors } = await openContentEditor(page, role);
        await page.locator('.admin-panel-switcher').getByRole('button', { name: /Professions/ }).click();
        const panel = page.locator('.admin-subpanel').filter({ has: page.getByRole('heading', { name: /Profession Picker/ }) });
        await expect(panel.locator('input[type=file]')).toHaveCount(5);
        await expect(panel.getByRole('img', { name: 'Village backdrop (intro + choose pages)' })).toBeVisible();
        await expect(page.locator('.admin-panel-switcher').getByRole('button', { name: /Players/ })).toHaveCount(role === 'full' ? 1 : 0);
        await page.screenshot({ path: testInfo.outputPath(`profession-editor-${role}-${testInfo.project.name}.png`), fullPage: true });

        const input = panel.locator('input[type=file]').first();
        for (let attempt = 1; attempt <= 2; attempt += 1) {
            await page.evaluate(() => sessionStorage.setItem('imgcat:misc', 'stale-preview'));
            await input.setInputFiles({ name: `profession-${attempt}.png`, mimeType: 'image/png', buffer: pixel });
            await expect.poll(() => uploads.length).toBe(attempt);
            expect(uploads[attempt - 1].id).toBe('profession:backdrop');
            expect(uploads[attempt - 1].image).toMatch(/^data:image\/(?:webp|jpeg);base64,/);
            expect(uploads[attempt - 1].credential).toBe('qa-profession-password');
            await expect.poll(() => page.evaluate(() => sessionStorage.getItem('imgcat:misc'))).toBeNull();
        }
        expect(errors).toEqual([]);
    });
}

test('the three image tools toggle by keyboard without starting a generation or upload', async ({ page }, testInfo) => {
    test.skip(!['chromium-desktop', 'chromium-mobile'].includes(testInfo.project.name), 'Use the same sizes as the editor.');
    const { uploads, errors } = await openContentEditor(page, 'full');
    let generations = 0;
    await page.route('**/api/generate-image*', route => {
        generations++;
        return route.fulfill({ status: 503 });
    });
    for (const [section, title] of [
        ['AI Creator', 'Bulk AI Image Generator'],
        ['Jutsus + Bloodlines', 'Bulk Image Generator — Items / Armor / Weapons'],
        ['Card Editor', 'Bulk Image Generator'],
    ] as const) {
        await page.locator('.admin-panel-switcher').getByRole('button', { name: section, exact: true }).click();
        const button = page.getByRole('button', { name: title, exact: true });
        const options = page.locator('.bulk-image-body');
        await expect(button).toHaveAttribute('type', 'button');
        await expect(button).toHaveAttribute('aria-expanded', 'false');
        await button.press('Enter');
        await expect(button).toHaveAttribute('aria-expanded', 'true');
        await expect(options).toBeVisible();
        await button.press('Space');
        await expect(button).toHaveAttribute('aria-expanded', 'false');
        await expect(options).toHaveCount(0);
    }
    expect(generations).toBe(0);
    expect(uploads).toHaveLength(0);
    expect(errors).toEqual([]);
});
