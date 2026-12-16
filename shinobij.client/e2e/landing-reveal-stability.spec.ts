import { expect, test } from '@playwright/test';

test.use({ contextOptions: { reducedMotion: 'no-preference' } });

test('landing sections begin their reveal before entering the viewport', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('shinobix:storage-notice-ack', '1'));
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#landing-home')).toBeVisible();
    const sections = page.locator('#landing-home [data-landing-reveal]');
    const index = await sections.evaluateAll(elements => elements.findIndex(element =>
        element.getBoundingClientRect().top > window.innerHeight + 180));
    expect(index).toBeGreaterThanOrEqual(0);
    const section = sections.nth(index);

    // Approach an unseen section while it is still below the fold. Starting
    // its entrance only after it becomes visible produces the reported flash.
    await section.evaluate(element => window.scrollTo({
        top: window.scrollY + element.getBoundingClientRect().top - window.innerHeight - 60,
        behavior: 'instant',
    }));
    await expect(section).toHaveClass(/is-revealed/);
    expect(await section.evaluate(element => element.getBoundingClientRect().top >= window.innerHeight)).toBe(true);
});

test('distant landing artwork loads when the reader reaches its section', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('shinobix:storage-notice-ack', '1'));
    await page.goto('/');
    const story = page.locator('.landing-clan-media img');
    await expect(story).toBeAttached();
    expect(await story.getAttribute('src')).toBeNull();
    // The art drifts continuously inside its stationary frame.
    await page.locator('.landing-clan-media').scrollIntoViewIfNeeded();
    await expect.poll(() => story.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
});

test('the landing painting fills the viewport and its mist respects reduced motion', async ({ page }, info) => {
    const wide = !info.project.use.isMobile;
    if (wide) await page.setViewportSize({ width: 2542, height: 965 });
    // CI phones can auto-select lite effects, which hold the mist still. Pin full
    // effects so runner hardware cannot change what this test certifies.
    await page.addInitScript(() => localStorage.setItem('liteFx.v1', '0'));
    await page.addInitScript(() => localStorage.setItem('shinobix:storage-notice-ack', '1'));
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const hero = page.locator('.landing-hero');
    const mist = hero.locator('.landing-hero-fx');
    await expect(hero).toBeVisible();
    await expect(mist).toBeVisible();
    const composition = await hero.evaluate(el => {
        const art = getComputedStyle(el);
        const layer = el.querySelector('.landing-hero-fx')!;
        const frame = el.getBoundingClientRect();
        const banks = Array.from(layer.querySelectorAll('span')).map(part => getComputedStyle(part));
        return {
            picture: art.backgroundImage, sizing: art.backgroundSize,
            preload: Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel=preload][as=image]')).map(link => link.href),
            width: frame.width, viewport: document.documentElement.clientWidth,
            mistWidth: layer.getBoundingClientRect().width,
            clips: getComputedStyle(layer).overflow,
            layers: banks.map(bank => bank.backgroundRepeat),
            density: banks.map(bank => Number(bank.opacity)),
            moving: banks.every(bank => bank.animationName !== 'none'),
        };
    });
    if (wide) {
        expect(composition.picture).toContain('/landing/hero-panorama-v1.webp');
        expect(composition.sizing).toContain('cover');
        expect(composition.preload.some(url => url.includes('/landing/hero-panorama-v1.webp'))).toBe(true);
    }
    expect(Math.abs(composition.width - composition.viewport)).toBeLessThanOrEqual(1);
    expect(Math.abs(composition.width - composition.mistWidth)).toBeLessThanOrEqual(1);
    expect(composition.clips).toBe('hidden');
    expect(composition.layers).toEqual(['no-repeat', 'no-repeat']);
    expect(Math.min(...composition.density)).toBeGreaterThanOrEqual(0.2);
    expect(composition.moving).toBe(true);
    const air = mist.locator('canvas');
    const readFrame = () => air.evaluate((canvas: HTMLCanvasElement) => {
        const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
        let signature = 0;
        for (let i = 3; i < data.length; i += 68) signature = (Math.imul(signature, 31) + data[i]) | 0;
        return signature;
    });
    await expect.poll(readFrame).not.toBe(0);
    const firstFrame = await readFrame();
    await expect.poll(readFrame).not.toBe(firstFrame);
    await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(Array.from(document.querySelectorAll<HTMLImageElement>('.landing-hero img')).map(img => img.decode()));
        await Promise.all(document.querySelector('.landing-hero')!.getAnimations({ subtree: true })
            .filter(a => a.effect?.getTiming().iterations === 1 && a.playState === 'running').map(a => a.finished.catch(() => {})));
    });
    await hero.screenshot({ path: info.outputPath('mist.png') });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(mist).toBeVisible();
    await expect.poll(() => mist.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
    await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    const stillFrame = await readFrame();
    expect(stillFrame).not.toBe(0);
    await page.evaluate(() => new Promise<void>(done => setTimeout(done, 180)));
    expect(await readFrame()).toBe(stillFrame);
});

test('Moonshadow mist follows the open village and the selected character preview', async ({ page }, testInfo) => {
    // Desktop Safari stops drawing frames under the Moonshadow canvas, so the game leaves it out there.
    const misted = testInfo.project.name !== 'webkit-desktop';
    await page.route('**/api/**', route => route.fulfill({ json: {} }));
    await page.addInitScript(() => localStorage.setItem('shinobix:storage-notice-ack', '1'));
    await page.goto('/');
    await page.getByTestId('start-create').click();
    await page.getByRole('button', { name: 'Choose village', exact: true }).click();
    const mist = page.locator('.cc-flow .flowing-mist');
    const moon = page.locator('.cc-village-card').filter({ hasText: 'Moonshadow' });
    await moon.click();
    if (misted) await expect(moon.locator('.flowing-mist')).toBeVisible();
    else await expect(moon.locator('.flowing-mist')).toHaveCount(0);
    await expect(moon.locator('.cc-panel-weather')).toHaveCount(0);
    await page.locator('.cc-village-card').filter({ hasText: 'Stormveil' }).click();
    await expect(mist).toHaveCount(0);
    await moon.click();
    await page.getByRole('button', { name: 'Choose bloodline', exact: true }).click();
    await expect(mist).toHaveCount(0);
    await page.locator('.cc-bloodline-card').filter({ hasText: 'Shadow Lotus' }).click();
    await page.getByRole('button', { name: 'Choose avatar', exact: true }).click();
    await page.locator('.cc-avatar-card').first().click();
    await page.getByRole('button', { name: 'Preview shinobi', exact: true }).click();
    const review = page.locator('.cc-scene.is-shadow');
    if (misted) await expect(review.locator('.flowing-mist')).toBeVisible();
    else await expect(review.locator('.flowing-mist')).toHaveCount(0);
    await expect(review.locator('.cc-scene-haze, .cc-panel-weather')).toHaveCount(0);
    await expect(review.locator('.cc-scene-element')).toBeVisible();
    await expect(review.locator('.cc-scene-figure')).toBeVisible();
    if (misted) await expect(mist).toHaveCSS('pointer-events', 'none');
    if ((page.viewportSize()?.width ?? 0) <= 720) {
        await expect(page.getByRole('button', { name: 'Back', exact: true })).toHaveCount(1);
        for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
            await page.setViewportSize(viewport);
            await expect.poll(() => review.evaluate(el => {
                const controls = document.querySelector('.cc-actions')!.getBoundingClientRect();
                const painting = el.getBoundingClientRect();
                return painting.top >= 0 && painting.bottom <= controls.top + 1;
            })).toBe(true);
        }
    }
});
