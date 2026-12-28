import { worldStandingFigureUrl } from '../../shared/world-standing-figure';
import { test, expect, type Page } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { expectPaintedNpc } from './helpers/painted-npc';

async function prepare(page: Page, portrait: string, reduced = false) {
    const requests = new Set<string>();
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
        const { pathname, search } = new URL(response.url());
        if (response.ok()) requests.add(pathname + search);
    });
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await page.route('**/fixture-art/**', route => route.abort());
    await page.route('**/api/world/sector-layout', route => route.fulfill({ json: {
        obstaclesEnabled: false, playerGaitsEnabled: true, modelArtBase: '/fixture-art',
    } }));
    await page.goto('/e2e/fixtures/weekly-model.html?portrait=' + portrait);
    const actor = page.locator('.sector-wanderer-figure');
    await expect(actor).toBeVisible();
    return { actor, requests, errors };
}

for (const portrait of ['canonical', 'public', 'fallback']) test(`${portrait} weekly portrait uses its own fitted package and still engages`, async ({ page }, info) => {
    const { actor, requests, errors } = await prepare(page, portrait);
    await expect(actor).toHaveClass(/has-sector-model/);
    const sprite = actor.locator('.sector-model-figure');
    await expectPaintedNpc(sprite, 'hollow-warden', requests);
    await sprite.evaluate(element => {
        const observations: Array<{ gait?: string; frame?: string; facing?: string }> = [];
        new MutationObserver(() => {
            const data = (element as HTMLElement).dataset;
            if (element.parentElement?.classList.contains('has-sector-model'))
                observations.push({ gait: data.gait, frame: data.frame, facing: data.facing });
            element.setAttribute('data-observed', JSON.stringify(observations));
        }).observe(element, { attributeFilter: ['data-frame', 'data-gait', 'data-facing'] });
    });
    const before = await actor.getAttribute('style');
    await page.getByRole('button', { name: 'Move northwest', exact: true }).click();
    await expect.poll(() => actor.getAttribute('style')).not.toBe(before);
    await expect.poll(async () => {
        const samples = JSON.parse(await sprite.getAttribute('data-observed') || '[]');
        return new Set(samples.filter((s: { gait: string }) => s.gait === 'run' || s.gait === 'walk')
            .map((s: { frame: string }) => s.frame)).size;
    }).toBeGreaterThanOrEqual(3);
    const count = Number(await page.getByTestId('engagements').textContent());
    await page.getByRole('button', { name: 'Move southeast', exact: true }).click();
    await expect.poll(async () => Number(await page.getByTestId('engagements').textContent())).toBeGreaterThan(count);
    await expect(sprite).toHaveAttribute('data-clip', 'idle');
    const samples = JSON.parse(await sprite.getAttribute('data-observed') || '[]');
    await writeFile(info.outputPath('weekly-poses.json'), JSON.stringify({ portrait, samples }));
    await page.screenshot({ path: info.outputPath('weekly-fitted.png') });
    expect(errors).toEqual([]);
});

test('a custom weekly portrait without a fitted model uses a standing figure', async ({ page }) => {
    const { actor, requests, errors } = await prepare(page, 'custom');
    await expect(actor.locator('.sector-avatar-body img')).toHaveAttribute('src', worldStandingFigureUrl('patrol'));
    await expect(actor.locator('.sector-model-figure')).toHaveCount(0);
    await expect.poll(async () => Number(await page.getByTestId('engagements').textContent())).toBeGreaterThan(0);
    expect([...requests].filter(path => path.startsWith('/fixture-art/') || path.startsWith('/world-figures/painted/'))).toEqual([]);
    expect(errors).toEqual([]);
});

test('reduced motion still closes the weekly encounter with planted poses', async ({ page }) => {
    const { actor, errors } = await prepare(page, 'fallback', true);
    await expect(actor).toHaveClass(/has-sector-model/);
    const sprite = actor.locator('.sector-model-figure');
    const before = await actor.getAttribute('style');
    await page.getByRole('button', { name: 'Move southeast', exact: true }).click();
    await expect.poll(() => actor.getAttribute('style')).not.toBe(before);
    await expect.poll(async () => Number(await page.getByTestId('engagements').textContent())).toBeGreaterThan(0);
    await expect(sprite).toHaveAttribute('data-clip', 'idle');
    expect(errors).toEqual([]);
});

for (const id of ['ashen-dragon', 'moonshadow-oni', 'frostfang-warlord', 'stormveil-beast', 'deathsgate-revenant']) {
    test(`${id} takes real strides and plants its feet at the encounter`, async ({ page }, info) => {
        const { actor, errors } = await prepare(page, id);
        const canvas = actor.locator('.weekly-boss-stride');
        await expect(canvas).toBeVisible();
        await expect(actor.locator('.weekly-boss-figure')).toBeHidden();
        await canvas.evaluate(el => {
            const frames = new Set<string>();
            new MutationObserver(() => {
                const cell = el.getAttribute('data-cell');
                if (cell && Number(cell) >= 8) frames.add(cell);
                el.setAttribute('data-strides', String(frames.size));
            }).observe(el, { attributeFilter: ['data-cell'] });
        });
        await page.getByRole('button', { name: 'Move northwest' }).click();
        await expect(canvas).toHaveAttribute('data-strides', '4');
        await expect(actor.locator('.sector-avatar-sprite')).toHaveCSS('transform', 'matrix(-1, 0, 0, 1, 0, 0)');
        await expect(page.getByTestId('engagements')).toHaveText('1');
        await expect(canvas).toHaveAttribute('data-cell', '0');
        await page.screenshot({ path: info.outputPath(id + '.png') });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await expect(canvas).toBeHidden();
        await expect(actor.locator('.weekly-boss-figure')).toBeVisible();
        await page.getByRole('button', { name: 'Move southeast' }).click();
        await expect(page.getByTestId('engagements')).toHaveText('2');
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await expect(canvas).toBeVisible();
        await expect(canvas).toHaveAttribute('data-cell', '0');
        await expect(actor.locator('.weekly-boss-figure')).toBeHidden();
        await expect(page.getByTestId('engagements')).toHaveText('2');
        expect(errors).toEqual([]);
    });
}

for (const reduced of [true, false]) test(`weekly painting stays visible with ${reduced ? 'reduced motion' : 'missing strides'}`, async ({ page }) => {
    let attempted = false;
    await page.route('**/combat-motion/**', route => { attempted = true; return route.abort(); });
    const { actor, errors } = await prepare(page, 'moonshadow-oni', reduced);
    await expect(page.getByTestId('engagements')).toHaveText('1');
    await expect(actor.locator('.weekly-boss-figure')).toBeVisible();
    await expect(actor.locator('.weekly-boss-stride')).toBeHidden();
    expect(attempted).toBe(!reduced);
    expect(errors).toEqual([]);
});
