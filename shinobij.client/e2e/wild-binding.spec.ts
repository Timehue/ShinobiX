import { expect, test, type Page, type Response, type TestInfo } from '@playwright/test';
import type { Pet } from '../src/types/pet';
import { PET_PAINT_REVISION } from '../src/generated/pet-travel';

// This spec inspects the seal animation itself, so keep its full motion timing.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

const petView = (id: string, name: string, templateId: string) => ({
    id, name, templateId, element: 'Fire', role: 'tracker', rarity: 'standard',
    level: 1, hp: 365, maxHp: 365, stamina: 80, maxStamina: 80,
    meter: 0, ko: false, guarding: false, benched: false, speed: 30,
    skipsNextAction: false, canSwitchOut: true, statuses: [], readiness: 0,
    moves: [
        { name: 'Swift Strike', power: 45, kind: 'damage', cost: 12, signature: false,
            effect: 'A swift basic strike', priority: 1, hold: 0, element: 'None', cls: 'physical' },
        { name: 'Flame Claw', power: 75, kind: 'damage', cost: 24, signature: false,
            effect: 'A heated claw strike', priority: 1, hold: 0, element: 'Fire', cls: 'physical' },
        { name: 'Foxfire', power: 110, kind: 'damage', cost: 0, signature: true,
            effect: 'Full meter signature', priority: 1, hold: 0, element: 'Fire', cls: 'special' },
    ],
});

const state = {
    sessionId: 'wildbindingqatoken001', format: '1v1', tier: 'scrapper', round: 0,
    attritionAt: 12, turnCap: 20, finished: false, outcome: null,
    player: [petView('owned-fox-001', 'Guild Fox', 'standard-0')],
    enemy: [petView('standard-1-17500000', 'Moonfang', 'standard-1')],
    enemyTeamName: 'Moonfang',
};

const seals = [
    ['beast-seal-worn', 'Worn Beast Seal', 1, 0, false],
    ['beast-seal-reinforced', 'Reinforced Beast Seal', 1.3, 1, true],
    ['beast-seal-tempered', 'Tempered Beast Seal', 1.6, 0, false],
    ['beast-seal-master', 'Master Beast Seal', 2, 0, false],
    ['beast-seal-ancient', 'Ancient Beast Seal', 2.5, 0, false],
].map(([id, name, power, count, available]) =>
    // The tutorial bind is certain, so the server prices every seal at 100%.
    ({ id, name, power, chance: 100, count, available, opportunity: 'Excellent opportunity' }));
const wild = {
    name: 'Moonfang', rarity: 'standard', hpPercent: 100, resolvePercent: 35,
    trait: 'Loyal', traitHint: 'Calms quickly when you Rest; Guard also earns its trust.',
    tutorial: true, seals,
};

type CaptureReward = { destination: 'roster' | 'sanctuary'; pet: Partial<Pet> & Pick<Pet, 'id' | 'name'> };

async function boot(page: Page, succeeds = true, reward: CaptureReward = {
    destination: 'roster',
    pet: { id: 'standard-1-17500000', name: 'Moonfang', trait: 'Loyal' },
}) {
    await page.route('**/api/pet/wild-binding', async (route) => {
        const body = route.request().postDataJSON() as { action: string };
        const captured = body.action === 'capture';
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
            ok: true, state, wild: captured ? {
                ...wild, tutorial: succeeds, seals: seals.map((seal) => seal.id === 'beast-seal-reinforced'
                    ? { ...seal, count: 0, available: false } : seal),
            } : { ...wild, tutorial: succeeds },
            ...(captured ? {
                capture: { success: succeeds, chance: succeeds ? 100 : 38, sealId: 'beast-seal-reinforced',
                    replayed: false, destination: succeeds ? reward.destination : null,
                    pet: succeeds ? reward.pet : null },
                character: { name: 'BindingQA', pets: [], itemStacks: [] }, _saveVersion: 2,
            } : {}),
        }) });
    });
    await page.goto('/e2e/fixtures/wild-binding.html');
    await expect(page.getByRole('heading', { name: 'Moonfang' })).toBeVisible();
}

test('first binding walkthrough is readable on desktop and mobile', async ({ page }, testInfo: TestInfo) => {
        const models: Response[] = [];
        page.on('response', reply => {
            const url = new URL(reply.url());
            if (url.pathname.endsWith('/standard-1.glb') && reply.request().method() === 'GET' && reply.ok()) {
                models.push(reply);
            }
        });
        await boot(page);
        await expect(page.getByText(/Calms quickly when you Rest/)).toBeVisible();
        await page.screenshot({ path: testInfo.outputPath('encounter-intro.png'), fullPage: true });
        await page.getByRole('button', { name: 'Face the wild pet' }).click();
        await expect(page.getByText(/Calms quickly when you Rest/)).toBeVisible();
        await expect(page.getByText('FIRST ENCOUNTER')).toBeVisible();
        await expect(page.locator('#wild-resolve-meter')).toBeVisible();
        await expect(page.getByRole('button', { name: /Reinforced/i }).first()).toBeVisible();
        await expect(page.locator('.showdown-vs-intro')).toHaveCount(0);
        await page.screenshot({ path: testInfo.outputPath('battle-tutorial.png') });
        await page.getByRole('button', { name: 'Continue' }).first().click();
        await page.getByRole('button', { name: 'Continue' }).first().click();
        const bindButton = page.getByRole('button', { name: /Bind with Reinforced Beast Seal/ });
        await expect(bindButton).toBeInViewport();
        await page.screenshot({ path: testInfo.outputPath('seal-ready.png') });
        await bindButton.click();
        await expect(page.getByTestId('pet-showdown-root')).toHaveAttribute('data-wild-binding', 'active');
        await expect(page.getByTestId('pet-showdown-root')).toHaveAttribute('inert', '');
        await expect(page.locator('.wild-binding-overlay.has-arena-cinematic')).toBeVisible();
        const captureScene = page.locator('.wild-binding-overlay.is-binding .wild-binding-capture-scene');
        await expect(captureScene.locator('.wild-binding-capture-pet img')).toBeVisible();
        await expect(captureScene.locator('.wild-binding-capture-pet img')).toHaveAttribute('src', /^\/pet-portraits\/shinobi-v1\/standard-1\.webp/);
        await expect(captureScene.locator('.wild-binding-magic-ring img')).toBeVisible();
        await page.waitForTimeout(550);
        await page.screenshot({ path: testInfo.outputPath('pet-entering-seal.png') });
        await page.waitForTimeout(1450);
        await page.screenshot({ path: testInfo.outputPath('pet-drawn-to-seal.png') });
        await page.waitForTimeout(950);
        await page.screenshot({ path: testInfo.outputPath('seal-impact.png') });
        await expect(page.getByRole('heading', { name: 'Bond formed' })).toBeVisible();
        const actor = page.locator('.wild-binding-model[data-ready="true"] canvas');
        await expect(actor).toHaveAttribute('data-preview-model', /standard-1\.glb/);
        // The same URL can also resolve to the original, unpainted rig on a
        // misconfigured preview. Check the asset the actor actually requested.
        expect(models.length).toBeGreaterThan(0);
        const model = models[0];
        expect(model.headers()['content-type']).toBe('model/gltf-binary');
        const bytes = await model.body();
        const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
        expect(gltf.extras?.companionPaint?.textureSha256).toMatch(/^[a-f0-9]{64}$/);
        expect(gltf.animations).toContainEqual(expect.objectContaining({ name: 'greeting' }));
        await expect.poll(async () => Number(await actor.getAttribute('data-preview-time'))).toBeGreaterThan(0);
        await expect(page.getByText('Cannot bind', { exact: false })).toHaveCount(0);
        await expect(page.getByTestId('pet-showdown-root')).not.toHaveAttribute('data-wild-binding', 'active');
        await expect(page.getByTestId('pet-showdown-root')).toHaveAttribute('inert', '');
        await expect(page.getByRole('button', { name: 'Continue' })).toBeFocused();
        await page.screenshot({ path: testInfo.outputPath('binding-success.png') });
        const viewportWidth = page.viewportSize()?.width ?? 0;
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        expect(overflow, `binding screen overflows ${viewportWidth}px viewport`).toBe(false);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await expect.poll(async () => {
            const before = await actor.getAttribute('data-preview-time');
            await page.waitForTimeout(200);
            return before === await actor.getAttribute('data-preview-time');
        }).toBe(true);
        await actor.evaluate((canvas: HTMLCanvasElement) => canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext());
        const fallback = page.locator('.wild-binding-actor-sheet');
        await expect(fallback).toHaveAttribute('src', `/pet-capture/standard-1.webp?v=${PET_PAINT_REVISION}`);
        await expect.poll(() => fallback.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([1024, 256]);
        await expect(fallback).toHaveCSS('animation-name', 'none');
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await expect(fallback).toHaveCSS('animation-name', 'bind-companion-idle');
        await page.getByRole('button', { name: 'Continue' }).click();
        await expect(page.locator('body')).toHaveAttribute('data-resolved', 'true');
});

test('a Sanctuary capture without WebGL shows the awarded chromatic form and follows reduced motion', async ({ page }) => {
    await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: Parameters<typeof original>) {
            if (/webgl/i.test(args[0])) return null;
            return original.apply(this, args);
        } as typeof original;
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await boot(page, true, { destination: 'sanctuary', pet: {
        id: 'mythic-0-1700000000000', templateId: 'mythic-0', name: 'Eclipse Kitsune',
        trait: 'Aggressive', rarity: 'mythic', paletteVariantId: 'chromatic',
    } });
    await page.getByRole('button', { name: 'Face the wild pet' }).click();
    for (let step = 0; step < 2; step++) await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: /Bind with Reinforced Beast Seal/ }).click();
    const result = page.getByRole('dialog', { name: 'Binding result' });
    await expect(result.getByRole('heading', { name: 'Bond formed' })).toBeVisible();
    await expect(result.getByText('Eclipse Kitsune', { exact: true })).toBeVisible();
    await expect(result.getByText('Joined your Sanctuary.')).toBeVisible();
    const sheet = result.locator('.wild-binding-actor[data-chromatic] img');
    await expect(sheet).toHaveAttribute('src', `/pet-capture/mythic-0.webp?v=${PET_PAINT_REVISION}`);
    await expect.poll(() => sheet.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([1024, 256]);
    await expect(sheet).toHaveCSS('animation-name', 'none');
    const frameRatio = await sheet.evaluate(img => img.getBoundingClientRect().width / img.parentElement!.getBoundingClientRect().width);
    expect(frameRatio).toBeCloseTo(4, 2);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(sheet).toHaveCSS('animation-name', 'bind-companion-idle');
    await expect(result.locator('.wild-binding-model')).toHaveCount(0);
    await result.getByRole('button', { name: 'Continue' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-resolved', 'true');
});

test('a failed seal releases the wild pet and returns to the arena', async ({ page }, testInfo: TestInfo) => {
    await boot(page, false);
    // Hold the battle intro until the seal panel is open, even on a busy renderer.
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
    let turnRequests = 0;
    await page.route('**/api/pet/wild-binding', async (route) => {
        if ((route.request().postDataJSON() as { action: string }).action === 'turn') turnRequests++;
        await route.fallback();
    });
    await page.getByRole('button', { name: 'Face the wild pet' }).press('Enter');
    await page.getByRole('button', { name: /Bind · best 100%/ }).press('Enter');
    const bindButton = page.getByRole('button', { name: /Bind with Reinforced Beast Seal/ });
    await expect(bindButton).toBeDisabled();
    await page.clock.resume();
    await expect(page.locator('.showdown-vs-intro')).toHaveCount(0);
    await expect(bindButton).toBeEnabled();
    await bindButton.click();
    await expect(page.getByTestId('pet-showdown-root')).toHaveAttribute('inert', '');
    await page.keyboard.press('Tab');
    await expect(page.locator('.wild-binding-result')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'The seal fractured' })).toBeVisible();
    expect(turnRequests).toBe(0);
    await expect(page.getByTestId('pet-showdown-root')).not.toHaveAttribute('data-wild-binding', 'active');
    await expect(page.getByRole('button', { name: 'Keep fighting' })).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath('binding-failed.png') });
    await page.getByRole('button', { name: 'Keep fighting' }).click();
    await expect(page.locator('.wild-binding-result')).toHaveCount(0);
    await expect(page.getByTestId('pet-showdown-root')).not.toHaveAttribute('data-wild-binding', 'active');
    await expect(page.getByTestId('pet-showdown-root')).not.toHaveAttribute('inert', '');
    await page.screenshot({ path: testInfo.outputPath('wild-pet-returned.png') });
});

test('capture retires its effects and repeated encounters release WebGL canvases', async ({ page }, testInfo: TestInfo) => {
    test.skip(testInfo.project.name !== 'chromium-desktop');
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
        if (message.type() === 'error' && /WebGL|context|texture|memory/i.test(message.text())) errors.push(message.text());
    });
    await boot(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const heapSamples: number[] = [];
    const idleTaskSamples: number[] = [];
    const cycles = 5;
    for (let cycle = 0; cycle < cycles; cycle++) {
        await page.getByRole('button', { name: 'Face the wild pet' }).click();
        await expect(page.locator('canvas')).toHaveCount(1);
        await page.locator('canvas').evaluate((canvas) => {
            const audit = window as Window & { __wildBindingContextLosses?: number };
            canvas.addEventListener('webglcontextlost', () => { audit.__wildBindingContextLosses = (audit.__wildBindingContextLosses ?? 0) + 1; }, { once: true });
        });
        await page.getByRole('button', { name: 'Continue' }).first().click();
        await page.getByRole('button', { name: 'Continue' }).first().click();
        await page.getByRole('button', { name: /Bind with Reinforced Beast Seal/ }).click();
        await expect(page.getByRole('heading', { name: 'Bond formed' })).toBeVisible();
        await expect(page.locator('.wild-binding-model[data-ready="true"] canvas')).toBeVisible();
        await expect(page.getByText('Cannot bind', { exact: false })).toHaveCount(0);
        await expect(page.getByTestId('pet-showdown-root')).not.toHaveAttribute('data-wild-binding', 'active');
        await page.evaluate(() => (window as unknown as { __wildBindingQa: { unmount(): void } }).__wildBindingQa.unmount());
        await expect(page.locator('canvas')).toHaveCount(0);
        await page.waitForFunction((count) => (window as Window & { __wildBindingContextLosses?: number }).__wildBindingContextLosses === count, cycle + 1);
        await cdp.send('HeapProfiler.collectGarbage');
        const { metrics } = await cdp.send('Performance.getMetrics');
        heapSamples.push(metrics.find((entry) => entry.name === 'JSHeapUsedSize')?.value ?? 0);
        const taskBefore = metrics.find((entry) => entry.name === 'TaskDuration')?.value ?? 0;
        await page.waitForTimeout(500);
        const afterIdle = await cdp.send('Performance.getMetrics');
        const taskAfter = afterIdle.metrics.find((entry) => entry.name === 'TaskDuration')?.value ?? taskBefore;
        idleTaskSamples.push(Math.round((taskAfter - taskBefore) * 1000));
        if (cycle < cycles - 1) await page.evaluate(() => (window as unknown as { __wildBindingQa: { mount(): void } }).__wildBindingQa.mount());
    }
    expect(errors).toEqual([]);
    // A cache may retain decoded models, so this is diagnostic evidence rather
    // than a brittle fixed-byte threshold for the browser's heap allocator.
    console.log(`wild binding heap after GC (${cycles} cycles): ${heapSamples.map((bytes) => (bytes / 1048576).toFixed(1)).join(', ')} MiB`);
    console.log(`wild binding idle main-thread task time per 500 ms after unmount: ${idleTaskSamples.join(', ')} ms`);
});
