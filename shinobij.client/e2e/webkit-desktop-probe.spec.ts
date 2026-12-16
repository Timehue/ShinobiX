import { test, type Page } from '@playwright/test';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

// TEMPORARY probe for two desktop WebKit failures on this branch. Each case logs
// measurements and never fails. Remove it once the causes are known.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

function timed<T>(work: Promise<T>, ms = 8000) {
    return Promise.race([work.then(value => JSON.stringify(value)), new Promise<string>(done => setTimeout(() => done('blocked'), ms))]);
}

/** Samples a card's box on every frame for two seconds. */
function sample(page: Page, name: string) {
    return timed(page.evaluate(card => new Promise(done => {
        const node = [...document.querySelectorAll('.cc-village-card')].find(el => el.textContent?.includes(card));
        if (!node) { done('no card'); return; }
        const seen = new Map<string, number>();
        let frames = 0;
        const start = performance.now();
        const tick = () => {
            const box = node.getBoundingClientRect();
            const key = `${box.x.toFixed(1)},${box.y.toFixed(1)},${box.width.toFixed(1)},${box.height.toFixed(1)}`;
            seen.set(key, (seen.get(key) ?? 0) + 1);
            frames++;
            if (performance.now() - start < 2000) requestAnimationFrame(tick);
            else done({ frames, boxes: seen.size, first: [...seen.keys()].slice(0, 3), scrollY: Math.round(scrollY),
                running: document.getAnimations().filter(a => a.playState === 'running').map(a => `${(a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty ?? a.constructor.name}@${((a.effect as KeyframeEffect)?.target as Element)?.className?.toString().slice(0, 40)}`).slice(0, 12) });
        };
        requestAnimationFrame(tick);
    }), name));
}

const creatorCases: Record<string, { open: string; css?: string }> = {
    moonshadow: { open: 'Moonshadow' },
    ashen: { open: 'Ashen Leaf' },
    frostfang: { open: 'Frostfang' },
    moonNoMotion: { open: 'Moonshadow', css: '.cc-panels *, .cc-panels { transition: none !important; animation: none !important; }' },
    moonNoMist: { open: 'Moonshadow', css: '.flowing-mist { display: none !important; }' },
};

for (const [name, { open, css }] of Object.entries(creatorCases)) {
    test(`webkit desktop probe: village ${name}`, async ({ page }, info) => {
        test.skip(info.project.name !== 'webkit-desktop', 'desktop WebKit only');
        test.setTimeout(80_000);
        await page.route('**/api/**', route => route.fulfill({ json: {} }));
        await page.addInitScript(() => localStorage.setItem('shinobix:storage-notice-ack', '1'));
        await page.goto('/');
        await page.getByTestId('start-create').click();
        await page.getByRole('button', { name: 'Choose village', exact: true }).click();
        if (css) await page.addStyleTag({ content: css });
        const before = await sample(page, 'Stormveil');
        await page.locator('.cc-village-card').filter({ hasText: open }).click({ timeout: 8000 }).catch(() => undefined);
        await page.waitForTimeout(1500);
        const after = await sample(page, 'Stormveil');
        const later = await sample(page, 'Stormveil');
        const click = await page.locator('.cc-village-card').filter({ hasText: 'Stormveil' }).click({ timeout: 8000 })
            .then(() => 'clicked', error => `stalled: ${String(error).split('\n')[0].slice(0, 100)}`);
        console.log(`WK-PROBE village ${name}: before=${before} after=${after} later=${later} stormveil=${click}`);
    });
}

test('webkit desktop probe: profession art under lite effects', async ({ page }, info) => {
    test.skip(info.project.name !== 'webkit-desktop', 'desktop WebKit only');
    test.setTimeout(80_000);
    await page.addInitScript(() => localStorage.setItem('liteFx.v1', '1'));
    const save = uiAuditSave();
    save.character = { ...save.character, profession: undefined };
    await installUiAuditRuntime(page, save);
    const requests: string[] = [];
    page.on('request', request => { if (request.url().includes('/api/img')) requests.push('req'); });
    page.on('requestfinished', request => { if (request.url().includes('/api/img')) requests.push('done'); });
    page.on('requestfailed', request => { if (request.url().includes('/api/img')) requests.push(`fail ${request.failure()?.errorText}`); });
    await page.route('**/api/images?*', route => route.fulfill({ json: { version: '1', ids: ['profession:elder-portrait', 'profession:portrait-petTamer', 'profession:portrait-healer', 'profession:portrait-vanguard'] } }));
    await page.route('**/api/img?*', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#203c59"/></svg>' }));
    await page.goto('/#/missions');
    const choices = page.locator('.pp-card-art > img');
    const state = () => timed(choices.evaluateAll(nodes => nodes.map(node => {
        const image = node as HTMLImageElement, style = getComputedStyle(image);
        const frame = image.parentElement!.getBoundingClientRect(), box = image.getBoundingClientRect();
        return `${image.complete ? 'c' : 'l'}${image.naturalWidth}x${image.naturalHeight} box${Math.round(box.width)}x${Math.round(box.height)} frame${Math.round(frame.width)}x${Math.round(frame.height)} ${style.objectFit} ${style.transform} ${style.animationName} src…${(image.currentSrc || image.src).slice(-24)}`;
    })));
    const log: string[] = [`lite=${await page.locator('html').getAttribute('class')}`];
    await page.getByRole('button', { name: /Continue/ }).click({ timeout: 10000 }).catch(error => log.push(`continue failed ${String(error).slice(0, 80)}`));
    await page.waitForTimeout(1500);
    log.push(`choices ${await state()}`);
    await page.getByRole('button', { name: /Walk the Healer/ }).focus().catch(() => undefined);
    await page.locator('.pp-card').first().hover().catch(() => undefined);
    await page.waitForTimeout(500);
    log.push(`hover ${await state()}`);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const wait of [200, 1000, 4000]) {
        await page.waitForTimeout(wait);
        log.push(`reduced+${wait} ${await state()}`);
    }
    console.log(`WK-PROBE profession: ${log.join(' | ')} | requests: ${requests.join(',')}`);
});
