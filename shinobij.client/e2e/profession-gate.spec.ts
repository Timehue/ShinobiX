import { expect, test } from '@playwright/test';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test('the required profession choice keeps focus, art and Cancel while Missions is still loading', async ({ page }) => {
    const player = uiAuditSave();
    player.character = { ...player.character, profession: undefined };
    await installUiAuditRuntime(page, player);
    const manifest = await (await page.request.get('/.vite/manifest.json')).json();
    const file = manifest['src/screens/Missions.tsx'].file as string;
    expect(file).toMatch(/\.js$/);

    let resume!: () => void;
    const hold = new Promise<void>(resolve => { resume = resolve; });
    let waiting = false;
    await page.route('**/' + file, async route => {
        waiting = true;
        await hold;
        await route.continue();
    });
    const failed = new Set<string>();
    const ids = ['profession:elder-portrait', 'profession:portrait-healer'];
    await page.route('**/api/images?*', route => route.fulfill({ json: { version: '1', ids } }));
    await page.route('**/api/img?*', route => {
        const id = new URL(route.request().url()).searchParams.get('id') ?? '';
        if (!ids.includes(id)) return route.fallback();
        failed.add(id);
        return route.fulfill({ contentType: 'image/webp', body: 'broken fixture' });
    });
    const modal = page.getByRole('dialog', { name: 'Choose a profession' });
    try {
        await page.goto('/#/missions', { waitUntil: 'domcontentloaded' });
        await expect.poll(() => waiting).toBe(true);
        await expect(modal.getByRole('heading', { name: 'The Elder Summons You' })).toBeVisible();
        await expect.poll(() => failed.has(ids[0])).toBe(true);
        await expect.poll(() => modal.locator('.pp-elder-art img').evaluate((img: HTMLImageElement) =>
            img.naturalWidth > 0 && !img.src.includes('/api/img'))).toBe(true);
        await page.keyboard.press('Escape');
        await expect(modal).toBeVisible();
        await modal.getByRole('button', { name: 'Continue' }).press('Enter');
        const healer = modal.getByRole('button', { name: /Walk the Healer/ });
        await expect(healer).toBeVisible();
        await expect.poll(() => failed.has(ids[1])).toBe(true);
        await expect.poll(() => modal.locator('.pp-card-art img').evaluateAll(images =>
            images.every(img => img instanceof HTMLImageElement && img.naturalWidth > 0 && !img.src.includes('/api/img')))).toBe(true);
        await healer.press('Enter');
        await expect(modal.getByRole('heading', { name: 'Become a Healer?' })).toBeFocused();
        await modal.getByRole('button', { name: 'Cancel' }).press('Enter');
        await expect(healer).toBeFocused();
        await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'missions');
    } finally {
        resume();
    }
    await expect(page.locator('.center-game > .lazy-screen-fallback')).toHaveCount(0);
    await expect(modal).toBeVisible();
});
