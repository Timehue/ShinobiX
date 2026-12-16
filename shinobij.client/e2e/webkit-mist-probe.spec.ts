import { test, type Page } from '@playwright/test';

// TEMPORARY probe for the desktop WebKit stall behind the Moonshadow mist check.
// Each case opens the Moonshadow panel with one layer changed and records whether
// the page still produces frames. It never fails; remove it once the cause is known.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

const cases: Record<string, string> = {
    baseline: '',
    noMask: '.flowing-mist { mask-image: none !important; -webkit-mask-image: none !important; }',
    noArtMotion: '.cc-panel-art { transition: none !important; transform: none !important; filter: none !important; }',
    noPanelMotion: '.cc-panels > .cc-panel.cc-panel { transition: none !important; }',
    noContainer: '.cc-panel-art.has-layers { container-type: normal !important; }',
    hiddenMist: '.cc-panel-art .flowing-mist { display: none !important; }',
};

async function frames(page: Page) {
    const probe = page.evaluate(() => new Promise<string>(done => {
        let count = 0;
        const start = performance.now();
        const tick = () => { count++; if (performance.now() - start < 1000) requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
        setTimeout(() => done(`frames=${count} timerLag=${Math.round(performance.now() - start - 1500)}`), 1500);
    }));
    const blocked = new Promise<string>(done => setTimeout(() => done('blocked'), 6000));
    return Promise.race([probe, blocked]);
}

for (const [name, css] of Object.entries(cases)) {
    test(`webkit mist probe: ${name}`, async ({ page }, info) => {
        test.skip(info.project.name !== 'webkit-desktop', 'desktop WebKit only');
        test.setTimeout(60_000);
        await page.route('**/api/**', route => route.fulfill({ json: {} }));
        await page.addInitScript(() => {
            localStorage.setItem('shinobix:storage-notice-ack', '1');
            const calls = { raf: 0 };
            (window as unknown as { probe: typeof calls }).probe = calls;
            const original = window.requestAnimationFrame.bind(window);
            window.requestAnimationFrame = callback => { calls.raf++; return original(callback); };
        });
        await page.goto('/');
        await page.getByTestId('start-create').click();
        await page.getByRole('button', { name: 'Choose village', exact: true }).click();
        if (css) await page.addStyleTag({ content: css });
        const before = await frames(page);
        await page.locator('.cc-village-card').filter({ hasText: 'Moonshadow' }).click();
        await page.waitForTimeout(1500);
        const after = await frames(page);
        const later = await frames(page);
        const detail = await Promise.race([
            page.evaluate(() => ({
                raf: (window as unknown as { probe: { raf: number } }).probe.raf,
                cores: navigator.hardwareConcurrency,
                canvas: [...document.querySelectorAll<HTMLCanvasElement>('canvas.flowing-mist')].map(c => `${c.width}x${c.height}@${c.clientWidth}x${c.clientHeight}`),
            })).then(value => JSON.stringify(value)),
            new Promise<string>(done => setTimeout(() => done('blocked'), 6000)),
        ]);
        const click = await page.locator('.cc-village-card').filter({ hasText: 'Stormveil' })
            .click({ timeout: 8000 }).then(() => 'clicked', error => `stalled: ${String(error).split('\n')[0].slice(0, 120)}`);
        console.log(`MIST-PROBE ${name}: before[${before}] after[${after}] later[${later}] ${detail} stormveil[${click}]`);
        info.annotations.push({ type: 'mist-probe', description: `${name}: ${before} | ${after} | ${later} | ${detail} | ${click}` });
    });
}
