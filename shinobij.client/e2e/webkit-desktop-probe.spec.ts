import { test, type Page } from '@playwright/test';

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

// Second round: every village panel crashed this WebKit page once it stayed open,
// and only switching off all panel motion kept it alive. Each case below removes
// one layer, then holds the Ashen Leaf panel open for four seconds.
const creatorCases: Record<string, { css?: string; lite?: boolean; images?: boolean }> = {
    full: {},
    noWeather: { css: '.cc-panel-weather, .cc-panel-leaves { display: none !important; }' },
    noSway: { css: '.cc-panel-cloth { animation: none !important; }' },
    noArtMotion: { css: '.cc-panel-art { transition: none !important; transform: none !important; filter: none !important; }' },
    noPanelTransition: { css: '.cc-panels > .cc-panel.cc-panel, .cc-panel-name, .cc-panel-body, .cc-panel-kicker { transition: none !important; }' },
    noContainer: { css: '.cc-panel-art.has-layers { container-type: normal !important; }' },
    lite: { lite: true },
    realImages: { images: true },
};

for (const [name, { css, lite, images }] of Object.entries(creatorCases)) {
    test(`webkit desktop probe: village ${name}`, async ({ page }, info) => {
        test.skip(info.project.name !== 'webkit-desktop', 'desktop WebKit only');
        test.setTimeout(60_000);
        let crashed = false;
        page.on('crash', () => { crashed = true; });
        await page.route('**/api/**', route => route.fulfill({ json: {} }));
        if (images) await page.route('**/api/img?*', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#203c59"/></svg>' }));
        await page.addInitScript(fx => {
            localStorage.setItem('shinobix:storage-notice-ack', '1');
            localStorage.setItem('liteFx.v1', fx);
        }, lite ? '1' : '0');
        const log: string[] = [];
        try {
            await page.goto('/');
            await page.getByTestId('start-create').click();
            await page.getByRole('button', { name: 'Choose village', exact: true }).click();
            if (css) await page.addStyleTag({ content: css });
            log.push(`before=${await sample(page, 'Stormveil')}`);
            await page.locator('.cc-village-card').filter({ hasText: 'Ashen Leaf' }).click({ timeout: 8000 });
            for (const wait of [500, 1500, 2000]) {
                await page.waitForTimeout(wait);
                log.push(`+${wait}=${await timed(page.evaluate(() => document.getAnimations().length), 4000)}`);
            }
            log.push(`after=${await sample(page, 'Stormveil')}`);
            log.push(`stormveil=${await page.locator('.cc-village-card').filter({ hasText: 'Stormveil' }).click({ timeout: 8000 }).then(() => 'clicked')}`);
        } catch (error) {
            log.push(`error=${String(error).split('\n')[0].slice(0, 90)}`);
        }
        console.log(`WK-PROBE2 village ${name}: crashed=${crashed} ${log.join(' ')}`);
    });
}
