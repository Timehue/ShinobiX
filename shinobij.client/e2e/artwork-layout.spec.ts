import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

// Exercise the moving scenic fallbacks as well as the static portrait override.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

test('Central destination cards display their assigned artwork across the full frame', async ({ page }) => {
    await expectUiAuditBoot(page, await installUiAuditRuntime(page), 'centralHub');
    const response = await page.request.get('/.vite/manifest.json');
    expect(response.ok()).toBe(true);
    const manifest = await response.json() as Record<string, { file: string }>;
    const destinations = {
        'Arena District': 'arena-district',
        'Shinobi Council Hall': 'council-hall',
        'Grand Marketplace': 'grand-marketplace',
        'Shinobi Outpost': 'shinobi-outpost',
        'Hall of Legends': 'hall-of-legends',
        'Ancient Archives': 'ancient-archives',
        'Awakening Stone': 'awakening-stone',
        'Crafter': 'crafter',
        'Pet Colosseum': 'pet-colosseum',
        'Relic Dungeons': 'relic-dungeons',
        'World Bosses': 'world-boss-clearing',
        'Celestial Tower': 'celestial-tower',
    };
    const cards = page.locator('.central-card');
    await expect(cards).toHaveCount(Object.keys(destinations).length);
    for (const [name, asset] of Object.entries(destinations)) {
        const card = cards.filter({ has: page.getByText(name, { exact: true }) });
        const image = card.locator('.central-card-art img');
        await card.evaluate(node => node.scrollIntoView({ behavior: 'instant', block: 'center' }));
        const expectedPath = '/' + manifest[`src/assets/central/destinations/${asset}.webp`].file;
        await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth), { message: name }).toBeGreaterThan(0);
        const rendered = await image.evaluate((img: HTMLImageElement) => {
            const frame = img.parentElement!;
            return {
                source: new URL(img.currentSrc).pathname,
                background: getComputedStyle(frame).backgroundImage,
                fits: img.clientWidth > 0 && img.clientHeight > 0
                    && Math.abs(img.clientWidth - frame.clientWidth) <= 1
                    && Math.abs(img.clientHeight - frame.clientHeight) <= 1,
            };
        });
        expect(rendered.fits, name).toBe(true);
        if (name === 'World Bosses') {
            expect(rendered.background).toContain(expectedPath);
            await page.evaluate(async (src) => {
                const backdrop = new Image();
                backdrop.src = src;
                await backdrop.decode();
            }, expectedPath);
        } else {
            expect(rendered.source, name).toBe(expectedPath);
        }
    }
});

test('World Bosses restores a bundled portrait when custom artwork fails to load', async ({ page }) => {
    const save = uiAuditSave();
    const bossId = 'central-art-test-boss';
    const portrait = '/test-missing-boss.webp';
    save.creatorAis = [{ id: bossId, name: 'Test Guardian', image: portrait }];
    const runtime = await installUiAuditRuntime(page, save);
    await page.route('**/api/weekly-boss', route => route.fulfill({
        json: { boss: { weekKey: '2026-W52', aiId: bossId, startedAt: Date.now() - 1000, damageByPlayer: {} } },
    }));
    await page.route('**/api/game-state*', route => route.fulfill({
        json: { villageStates: {}, arenaActiveFights: [], weeklyBossAiId: bossId },
    }));
    await page.route('**/test-missing-boss.webp*', route => route.fulfill({ status: 404, body: '' }));
    const missing = page.waitForResponse(r => new URL(r.url()).pathname === portrait && r.status() === 404);
    await expectUiAuditBoot(page, runtime, 'centralHub');
    const frame = page.locator('.central-card-art--boss');
    await frame.evaluate(node => node.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await missing;
    const image = frame.locator('img');
    await expect(image).toHaveAttribute('src', /\/assets\/[^/]+\.webp$/);
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    await expect(image).toBeVisible();
});

test('field artwork requests only the responsive images needed by its layout', async ({ page }, info) => {
    const mapRequests: string[] = [];
    page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (path.startsWith('/sector-map/')) mapRequests.push(path);
    });
    await expectUiAuditBoot(page, await installUiAuditRuntime(page), 'missions');
    await page.getByRole('tab', { name: 'Field', exact: true }).click();
    // The explore-and-raid missions are folded away, and their lazy pictures
    // only load once the player opens the section.
    await page.locator('.mh-field-quick > summary').click();
    const images = page.locator('.mh-field-art img');
    await expect(images).toHaveCount(5);
    await expect.poll(() => images.evaluateAll(nodes => nodes.every(node => {
        const image = node as HTMLImageElement;
        return image.complete && image.naturalWidth > 0;
    }))).toBe(true);
    const mobile = await page.evaluate(() => matchMedia('(max-width: 700px)').matches);
    const artwork = await images.evaluateAll(nodes => nodes.map(node => {
        const image = node as HTMLImageElement;
        return {
            full: new URL(image.src).pathname,
            selected: new URL(image.currentSrc).pathname,
            backdrop: getComputedStyle(image.parentElement!, '::before').backgroundImage,
        };
    }));
    for (const image of artwork) {
        if (image.full.startsWith('/sector-map/previews/')) {
            expect(image.full).toMatch(/^\/sector-map\/previews\/p\d+\.webp$/);
            expect(image.selected).toBe(image.full);
        } else if (mobile) {
            expect(image.selected).toMatch(/^\/sector-map\/thumbs\/s\d+-[a-f0-9]+\.webp$/);
        }
        if (mobile) expect(image.backdrop).toBe('none');
        else expect(image.backdrop).toContain(image.full);
    }
    await page.screenshot({ path: info.outputPath('field-artwork.png'), animations: 'disabled' });
    // CSS downloads count too: img.currentSrc alone missed the full-size
    // backgrounds Chromium fetched despite mobile ::before having content:none.
    expect([...new Set(mapRequests)].sort()).toEqual([...new Set(artwork.map(image => image.selected))].sort());
});

const portraitIds = ['profession:elder-portrait', 'profession:portrait-petTamer', 'profession:portrait-healer', 'profession:portrait-vanguard'];

async function expectUncropped(images: Locator) {
    await expect.poll(() => images.evaluateAll(nodes => nodes.length > 0 && nodes.every(node => {
        const image = node as HTMLImageElement;
        // An unstyled image reports the browser default, "fill".
        return image.complete && image.naturalWidth === 600 && image.clientWidth > 0 && image.clientHeight > 0
            && getComputedStyle(image).objectFit === 'contain';
    }))).toBe(true);
    const frames = await images.evaluateAll(nodes => nodes.map(node => {
        const image = node as HTMLImageElement, style = getComputedStyle(image);
        const frame = image.parentElement!.getBoundingClientRect(), box = image.getBoundingClientRect();
        const scale = Math.min(box.width / image.naturalWidth, box.height / image.naturalHeight);
        return {
            fit: style.objectFit, transform: style.transform, animation: style.animationName,
            renderedWidth: image.naturalWidth * scale, renderedHeight: image.naturalHeight * scale,
            frameWidth: frame.width, frameHeight: frame.height,
            backdrop: getComputedStyle(image.parentElement!, '::before').backgroundImage,
        };
    }));
    for (const frame of frames) {
        expect(frame.fit).toBe('contain');
        expect(frame.transform).toBe('none');
        expect(frame.animation).toBe('none');
        expect(frame.renderedWidth).toBeLessThanOrEqual(frame.frameWidth + 1);
        expect(frame.renderedHeight).toBeLessThanOrEqual(frame.frameHeight + 1);
        expect(frame.backdrop).toContain('/api/img');
    }
}

// Hydrate actual sharedImages props through the image fixture. The marker figure
// makes face cropping obvious in retained captures.
async function installCustomPortraits(page: Page, shape: '2:3' | '3:4') {
    await page.route('**/api/images?*', route => route.fulfill({ json: { version: '1', ids: portraitIds } }));
    await page.route('**/api/img?*', route => route.fulfill({ contentType: 'image/svg+xml', body:
        `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="${shape === '2:3' ? 900 : 800}"><rect width="600" height="900" fill="#203c59"/><circle cx="300" cy="145" r="90" fill="#cfa67a"/><circle cx="270" cy="140" r="8"/><circle cx="330" cy="140" r="8"/><rect x="150" y="250" width="300" height="400" rx="60" fill="#b16636"/><g fill="white" font-family="sans-serif" font-size="38" text-anchor="middle"><text x="300" y="50">TOP / HEAD</text><text x="300" y="430">TORSO</text><text x="300" y="760">LOWER BODY</text></g></svg>` }));
}

// CI phones can correctly auto-select lite effects even with no reduced-motion
// preference. Select both supported modes so hardware cannot change the contract.
for (const effects of ['full', 'lite'] as const) {
    for (const shape of ['fallback', '2:3', '3:4'] as const) {
        test(`profession ${shape} art stays readable through intro, choice and confirmation (${effects} effects)`, async ({ page }, info) => {
            await page.addInitScript(mode => localStorage.setItem('liteFx.v1', mode), effects === 'lite' ? '1' : '0');
            const save = uiAuditSave();
            save.character = { ...save.character, profession: undefined };
            const runtime = await installUiAuditRuntime(page, save);
            const errors: string[] = [];
            page.on('pageerror', error => errors.push(error.message));
            if (shape !== 'fallback') {
                await installCustomPortraits(page, shape);
            }
            await expectUiAuditBoot(page, runtime, 'missions');
            if (effects === 'lite') await expect(page.locator('html')).toHaveClass(/lite-fx/);
            else await expect(page.locator('html')).not.toHaveClass(/lite-fx/);
            const expectedAnimation = effects === 'lite' ? 'none' : 'pp-kenburns';
            const elder = page.locator('.pp-elder-art img');
            await expect(elder).toBeVisible();
            if (shape === 'fallback') {
                await expect(elder).toHaveCSS('object-fit', 'cover');
                await expect(elder).toHaveCSS('animation-name', expectedAnimation);
            } else await expectUncropped(elder);
            await page.screenshot({ path: info.outputPath(`profession-${shape.replace(':', '-')}-elder.png`), animations: 'disabled' });
            await page.getByRole('button', { name: /Continue/ }).click();
            const choices = page.locator('.pp-card-art > img');
            await expect(choices).toHaveCount(3);
            await expect.poll(() => page.locator('.pp-card-art').evaluateAll(plates =>
                Math.max(...plates.map(plate => Math.abs(plate.parentElement!.clientWidth - (plate as HTMLElement).offsetWidth)))),
            { message: 'each plate spans its card' }).toBeLessThanOrEqual(1);
            if (shape === 'fallback') await expect(choices.first()).toHaveCSS('object-fit', 'cover');
            else {
                await expectUncropped(choices);
                await page.getByRole('button', { name: /Walk the Healer/ }).focus();
                await expectUncropped(choices);
                if (!info.project.use.isMobile) {
                    await page.locator('.pp-card').first().hover();
                    await expectUncropped(choices);
                }
            }
            await page.screenshot({ path: info.outputPath(`profession-${shape.replace(':', '-')}-choices.png`), animations: 'disabled' });
            await page.getByRole('button', { name: /Walk the Healer/ }).click();
            const confirmation = page.locator('.pp-confirm-art img');
            await expect(confirmation).toBeVisible();
            if (shape === 'fallback') {
                await expect(confirmation).toHaveCSS('object-fit', 'cover');
                await expect(confirmation).toHaveCSS('animation-name', expectedAnimation);
            } else await expectUncropped(confirmation);
            await expect(page.getByRole('button', { name: "Yes, I'm sure" })).toBeInViewport();
            await page.screenshot({ path: info.outputPath(`profession-${shape.replace(':', '-')}-confirm.png`), animations: 'disabled' });
            expect(errors).toEqual([]);
        });
    }
}

// Reduce Motion is on before the page loads, as it is for a player who uses it.
// Switching it mid-journey left Linux WebKit unable to answer for over 10 seconds
// while the portraits were already loaded, so CI reported missing pictures.
for (const effects of ['full', 'lite'] as const) {
    for (const shape of ['2:3', '3:4'] as const) {
        test(`profession ${shape} choices stay uncropped with Reduce Motion on (${effects} effects)`, async ({ page }) => {
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await page.addInitScript(mode => localStorage.setItem('liteFx.v1', mode), effects === 'lite' ? '1' : '0');
            const save = uiAuditSave();
            save.character = { ...save.character, profession: undefined };
            await installUiAuditRuntime(page, save);
            await installCustomPortraits(page, shape);
            await page.goto('/#/missions');
            await page.getByRole('button', { name: /Continue/ }).click();
            expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
            const choices = page.locator('.pp-card-art > img');
            await expect(choices).toHaveCount(3);
            await expectUncropped(choices);
        });
    }
}
