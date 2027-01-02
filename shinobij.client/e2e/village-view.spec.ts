import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test('Village view persists across the village and Central and uses the real menus', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium-desktop', 'Single navigation check at desktop and phone sizes');
    test.setTimeout(120_000);
    const save = uiAuditSave();
    save.character!.starterWorldModel = 'starter-two';
    const runtime = await installUiAuditRuntime(page, save, false, undefined, undefined, null);
    const errors: string[] = [];
    const artwork: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
        const { pathname } = new URL(request.url());
        if (pathname.startsWith('/village-walk/') || pathname.startsWith('/sector-starters/two/')) artwork.push(pathname);
    });
    // Keep a real origin for the save fixture's storage while remounting the app.
    await page.route('**/between-visits', route => route.fulfill({ contentType: 'text/html', body: '<title>Travel</title>' }));
    const boot = async (screen: string) => {
        await page.goto('/between-visits');
        await expectUiAuditBoot(page, runtime, screen);
    };
    const option = page.getByLabel('Village view', { exact: true });
    const scene = page.locator('.village-walk-surface');
    const destinations = scene.getByRole('button', { name: 'Destinations', exact: true });
    const choose = async (name: string) => {
        await destinations.click();
        await scene.getByRole('dialog').getByRole('button', { name, exact: true }).click();
    };
    await boot('settings');
    await expect(option).toHaveValue('walk');
    await option.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('display.png') });
    await boot('village');
    await expect(destinations).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.village-destinations')).toHaveCount(0);
    expect(artwork.some(path => path.startsWith('/sector-starters/two/') && path.endsWith('.webp'))).toBe(true);
    await page.screenshot({ path: info.outputPath('village-desktop.png') });
    await choose('Town Hall');
    await expect(scene.locator('.inside:not(.loading)')).toBeVisible({ timeout: 25_000 });
    await page.screenshot({ path: info.outputPath('town-hall-inside.png') });
    await scene.getByRole('button', { name: /^Talk to/ }).click({ timeout: 25_000 });
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'townHall', { timeout: 15_000 });
    await expect(scene).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await boot('centralHub');
    await expect(destinations).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: info.outputPath('central-phone.png') });
    await choose('Ancient Archives');
    const talk = scene.getByRole('button', { name: /^Talk to/ });
    await expect(talk).toBeEnabled({ timeout: 25_000 });
    await page.screenshot({ path: info.outputPath('archives-phone.png') });
    await talk.click();
    await expect(page.locator('.central-dialog-shell').first()).toBeVisible({ timeout: 15_000 });

    await boot('settings');
    await expect(option).toHaveValue('walk');
    await option.selectOption('menu');
    artwork.length = 0;
    await boot('centralHub');
    await expect(page.locator('.central-directory')).toBeVisible();
    await expect(scene).toHaveCount(0);
    await boot('village');
    await expect(page.locator('.village-destinations')).toBeVisible();
    await expect(scene).toHaveCount(0);
    expect(artwork.filter(path => path.startsWith('/village-walk/'))).toEqual([]);
    await boot('settings');
    await expect(option).toHaveValue('menu');
    await option.selectOption('walk');
    await boot('village');
    await expect(destinations).toBeVisible({ timeout: 30_000 });
    await scene.getByRole('button', { name: 'Enter World Map', exact: true }).click();
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'worldMap', { timeout: 15_000 });
    expect(errors).toEqual([]);
});

test.describe('Street terrain on a rotating phone', () => {
    test.use({ contextOptions: { reducedMotion: 'no-preference' } });

    test('the road stays visible as the street changes resolution', async ({ page }, info) => {
        test.skip(info.project.name !== 'webkit-mobile', 'WebKit canvas compositing');
        test.setTimeout(90_000);
        const runtime = await installUiAuditRuntime(page, uiAuditSave(), false, undefined, undefined, null);
        await expectUiAuditBoot(page, runtime, 'village');
        const village = page.locator('.village-walk-surface');
        const field = village.locator('.field');
        await expect(field).toBeVisible({ timeout: 30_000 });
        await village.getByRole('button', { name: 'Destinations', exact: true }).click();
        await village.getByText('Street settings', { exact: true }).click();
        await village.getByRole('combobox', { name: 'Effects' }).selectOption('rich');
        await village.locator('dialog .close').click();
        const background = await field.evaluate(el => getComputedStyle(el).backgroundColor.match(/\d+/g)!.map(Number));
        // A detached backing surface still reports valid pixels to WebGL.
        // Check the composited street after the idle renderer has had a turn.
        for (const [width, height] of [[390, 844], [800, 412], [375, 760]]) {
            await page.setViewportSize({ width, height });
            await field.evaluate(el => new Promise<void>(resolve => {
                const start = performance.now();
                function painted(now: number) {
                    if (now - start >= 1_000 && el.clientWidth && el.clientHeight) resolve();
                    else requestAnimationFrame(painted);
                }
                requestAnimationFrame(painted);
            }));
            const image = await field.screenshot({ path: info.outputPath('road-' + width + '.png') });
            const pixels = await sharp(image).resize(120, 120, { fit: 'fill' }).removeAlpha().raw().toBuffer();
            let blank = 0;
            for (let i = 0; i < pixels.length; i += 3) {
                const delta = Math.abs(pixels[i] - background[0]) + Math.abs(pixels[i + 1] - background[1])
                    + Math.abs(pixels[i + 2] - background[2]);
                if (delta < 22) blank++;
            }
            expect(blank / (120 * 120), 'Exposed street background at ' + width).toBeLessThan(0.25);
        }
    });
});
