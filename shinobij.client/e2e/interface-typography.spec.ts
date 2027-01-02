import { expect, test } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test('menu labels render a heavier stroke than body copy', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    await expectUiAuditBoot(page, runtime, 'inventory');

    // Some renderers change advances but draw the same thin outline at
    // every requested weight. Text width by itself misses that regression.
    const samples = await page.evaluate(async () => {
        const family = getComputedStyle(document.documentElement).getPropertyValue('--font-body').trim();
        const words = 'Explore   Sector info   A whisper on the road';
        const canvas = document.createElement('canvas');
        canvas.width = 1024;
        canvas.height = 64;
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        const ink: number[] = [];
        for (const weight of [400, 700]) {
            const style = `${weight} 36px ${family}`;
            const faces = await document.fonts.load(style, words);
            if (!faces.some(face => face.status === 'loaded')) throw new Error(`Missing interface font at ${weight}`);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.font = style;
            ctx.fillText(words, 8, 45);
            const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            let total = 0;
            for (let i = 3; i < pixels.length; i += 4) total += pixels[i];
            ink.push(total);
        }
        return ink;
    });

    expect(samples[0]).toBeGreaterThan(0);
    expect(samples[1]).toBeGreaterThan(samples[0] * 1.2);
});

test('an inactive hospital button keeps the reason legible at full health', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    await expectUiAuditBoot(page, runtime, 'hospital');

    const treatment = page.getByRole('button', { name: 'No wounds to treat' });
    await expect(treatment).toBeVisible();
    await expect(treatment).toBeDisabled();
    await expect(treatment).toHaveCSS('opacity', '1');
    await expect(treatment).toHaveCSS('border-image-source', /ink.*\.webp/);
});

test('an inactive Warfront tab still explains the party requirement', async ({ page }) => {
    // The arena resumes a saved screen from local storage.
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1', 'petArena'));
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    await expectUiAuditBoot(page, runtime, 'petArena');

    const activities = page.getByRole('navigation', { name: 'Pet Arena activities' });
    const warfront = activities.getByRole('button', { name: /Beastbound Warfront/ });
    await expect(warfront).toBeDisabled();
    await expect(warfront.getByText('Locked · 0/4 pets')).toBeVisible();
    await expect(warfront).toHaveCSS('opacity', '1');
    await expect(activities.getByRole('button', { name: /Pet Colosseum/ })).toBeEnabled();
});

test('Hall of Legends shows the standings and badges at full menu size', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.addInitScript(() => localStorage.setItem('menuSize.v1', 'full'));
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    await expectUiAuditBoot(page, runtime, 'hallOfLegends');

    const rows = page.locator('.hol-row');
    await expect(rows.nth(1)).toBeVisible();
    const clipped = await rows.locator('.hol-name, .hol-village, .hol-value').evaluateAll(elements =>
        elements.filter(el => el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0)
            .map(el => el.textContent),
    );
    expect(clipped).toEqual([]);
    await expect(rows.first().locator('.hol-rank-num')).toHaveText('#1');
    await expect(rows.nth(1).locator('.hol-rank-num')).toHaveText('#2');

    const boards = page.getByRole('group', { name: 'Hall of Legends boards' });
    await expect(boards.getByRole('button', { name: 'Ranked' })).toHaveAttribute('aria-pressed', 'true');
    const clans = boards.getByRole('button', { name: 'Top clans' });
    await clans.click();
    await expect(clans).toHaveAttribute('aria-pressed', 'true');
    await expect(boards.getByRole('button', { pressed: true })).toHaveCount(1);
});
