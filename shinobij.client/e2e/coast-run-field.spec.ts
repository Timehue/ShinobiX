import { createHash } from 'node:crypto';
import revisions from '../src/data/expedition-cast.json' with { type: 'json' };
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { expect, test, type Page } from '@playwright/test';
import { COAST_EXPEDITIONS } from '../../shared/coast-expeditions';
import { COAST_WARLORD_RUNS } from '../../shared/coast-warlord-trials';
import { project } from '../src/components/underground/projection';
import { coastActor } from '../src/components/underground/coast-cast';

const url = '/e2e/fixtures/coast-run.html?';
const errors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
    const faults: string[] = [];
    page.on('pageerror', e => faults.push(e.message));
    page.on('response', res => {
        if (res.status() >= 400 && res.request().resourceType() === 'image') faults.push(res.url());
    });
    errors.set(page, faults);
});
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]));

async function load(page: Page, query: string, fallback = false) {
    await page.goto(url + query, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.cr-ground')).toHaveAttribute('data-paint', fallback ? 'fallback' : 'ready');
    await expect(page.locator('.stronghold-player .pose-ready')).toHaveCount(1);
    await expect(page.locator('.cr-next')).toBeVisible();
    if (!query.includes('legacy')) await expect(page.getByRole('button', { name: 'Run', exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
}

async function sprint(page: Page) {
    const control = page.getByRole('button', { name: 'Run', exact: true });
    await control.click();
    await expect(control).toHaveAttribute('aria-pressed', 'true');
}

async function arrive(page: Page, selector = '.cr-next') {
    await page.locator(selector).first().click();
    await expect(page.locator('.cr-next')).toHaveAccessibleName(/^View /);
    await expect(page.locator('.cr-goal')).toHaveCount(0);
    await expect(page.locator('.coast-record-part')).toBeVisible();
}

async function frame(page: Page) {
    return page.locator('.cr-layout').evaluate(layout => {
        const find = (name: string) => layout.querySelector<HTMLElement>(name)!;
        const rect = (name: string) => find(name).getBoundingClientRect();
        const view = rect('.cr-view');
        const inside = (node: DOMRect, outer: DOMRect) => node.left >= outer.left - 1 && node.top >= outer.top - 1
            && node.right <= outer.right + 1 && node.bottom <= outer.bottom + 1;
        const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        const label = rect('.cr-post-label span');
        const hero = rect('.stronghold-player .actor-poses');
        const actor = layout.querySelector('.cr-encounter .actor-poses')?.getBoundingClientRect();
        const issues: string[] = [];
        if (!inside(hero, view)) issues.push('traveler clipped');
        if (!inside(label, view)) issues.push('name clipped');
        if (overlaps(label, hero)) issues.push('name on traveler');
        if (overlaps(label, rect('.cr-zoom'))) issues.push('name on zoom');
        if (overlaps(label, rect('.cr-place'))) issues.push('name on title');
        if (actor && !layout.querySelector('[data-far]') && overlaps(label, actor)) issues.push('name on guard');
        if (layout.scrollWidth > layout.clientWidth + 1 || find('.coast-site-body').scrollWidth > find('.coast-site-body').clientWidth + 1) issues.push('overflow');
        if (find('.cr-view').scrollLeft || find('.cr-view').scrollTop) issues.push('browser panned the camera');
        if (layout.closest('.coast-site-sheet')!.getBoundingClientRect().width > window.innerWidth) issues.push('sheet too wide');
        for (const button of layout.querySelectorAll('.cr-controls button, button.cr-zoom')) {
            const box = button.getBoundingClientRect();
            if (box.height < 43 || box.width < 43) issues.push('small ' + button.className);
        }
        return issues;
    });
}

const routes = [...Object.values(COAST_EXPEDITIONS), ...Object.values(COAST_WARLORD_RUNS)];
for (const [n, route] of routes.entries()) {
    test(route.name + ' · free exploration up and back without spending a run', async ({ page }) => {
        test.setTimeout(70_000);
        await load(page, 'scout&run=' + route.id);
        const field = page.locator('.cr-field');
        const exits = page.getByRole('navigation', { name: 'Floor exits' });
        await expect(page.locator('.cr-encounter,.cr-goal')).toHaveCount(0);
        await sprint(page);
        await page.locator('.cr-waypoints button').first().click();
        await expect(page.locator('.cr-hint')).toBeVisible({ timeout: 9_000 });
        await expect(page.locator('.cr-result')).toContainText('1 /');
        for (const level of [2, 3, 2, 1]) {
            const current = Number(await field.getAttribute('data-act'));
            if (level > current) await page.locator('.cr-next').click();
            else {
                const back = field.locator('.cr-stair[data-direction="back"]');
                const label = (await back.getAttribute('aria-label'))!;
                await expect(exits.getByRole('button', { name: label, exact: true })).toBeVisible();
                if (current === 3) await back.click({ timeout: 6_000 });
                else await exits.getByRole('button', { name: label, exact: true }).click();
            }
            await expect(field).toHaveAttribute('data-act', String(level), { timeout: 12_000 });
            await expect(page.locator('.cr-ground')).toHaveAttribute('data-paint', 'ready');
            await expect(page.locator('.cr-hint')).toHaveCount(0);
            await expect(page.locator('.cr-view')).toBeFocused();
        }
        await expect(page.locator('.cr-result')).toContainText('1 /');
        await expect(page.locator('.cr-waypoints button').first()).toContainText('Seen');
        await exits.getByRole('button', { name: 'Walk outside' }).click();
        await expect(page.locator('body')).toHaveAttribute('data-left', 'true', { timeout: 10_000 });
        expect(await page.locator('body').getAttribute('data-command')).toBeNull();
    });
    for (const [floor, stage] of (['act1', 'shrine', 'champion'] as const).entries()) {
        test(route.name + ' · floor ' + (floor + 1) + ' · ' + stage, async ({ page }, info) => {
            const starter = (n + floor) % 2 ? 'two' : 'one';
            await load(page, 'run=' + route.id + '&stage=' + stage + '&starter=' + starter);
            await expect(page.locator('.cr-place')).toContainText(route.name);
            await expect(page.locator('.cr-field')).toHaveAttribute('data-act', String(floor + 1));
            await expect(page.locator('.stronghold-player .expedition-actor')).toHaveAttribute('data-actor', 'starter-' + starter);
            await expect(page.locator('.stronghold-player .actor-rest')).toHaveAttribute('src',
                '/underground/actors/starter-' + starter + '-idle-v1.webp?v=' + (starter === 'one' ? revisions['starter-one'] : revisions['starter-two']));
            await expect(page.locator('.cr-waypoints [aria-current=step]')).toHaveCount(1);
            await expect(page.locator('.cr-layout')).not.toContainText(/\bboons?\b/i);
            if (stage === 'shrine') {
                await expect(page.locator('.cr-post-label')).toHaveText('Shrine Blessing');
            } else {
                const foe = stage === 'champion' ? route.champion : route.routes.intercept.foes[0]!;
                await expect(page.locator('.cr-encounter .pose-ready').first()).toHaveAttribute('data-actor', coastActor(route.id, foe.key)!);
                await expect(page.locator('.cr-post-label')).toContainText(foe.name);
            }
            if (info.project.name === 'coast-desktop' || info.project.name === 'coast-phone') {
                await page.screenshot({ path: info.outputPath(route.id + '-' + stage + '.png') });
            }
            expect.soft(await frame(page)).toEqual([]);
            await page.locator('.cr-zoom').click();
            await expect(page.locator('[data-overview] .cr-post')).toHaveCount(await page.locator('.cr-waypoints button').count());
            await expect(page.locator('.cr-zoom')).toHaveAccessibleName('Zoom in on path');
            await page.locator('.cr-zoom').click();
            await sprint(page);
            await arrive(page);
            await expect(page.locator('body')).not.toHaveAttribute('data-command', /.+/);
            await expect(page.locator('.coast-record-part')).toBeInViewport();
            if (stage === 'shrine') {
                await page.getByRole('button', { name: 'Choose Tidewater Vigor' }).click();
                await expect(page.locator('.cr-mast')).toContainText('Act II');
                await expect(page.locator('.cr-zoom')).toBeInViewport();
                await expect(page.locator('.coast-site-body')).toContainText('Shrine Blessings');
            } else {
                await expect(page.getByRole('button', { name: /^Fight / })).toBeEnabled();
            }
        });
    }
}

test('Scouting ends at the keeper. The Infamy forecast changes before a solo start', async ({ page }) => {
    await load(page, 'scout&run=relay-ford&starter=two');
    await page.getByRole('button', { name: 'Set out on an expedition' }).click();
    await expect(page.locator('.cr-itinerary li')).toHaveCount(3);
    await expect(page.locator('.cr-banner')).toContainText('Sabaki of the Ford');
    await expect(page.locator('.cr-odds')).toContainText('45 min');
    await expect(page.locator('.cr-odds')).toContainText('100%');
    for (const option of await page.getByRole('checkbox').all()) await option.check();
    await expect(page.locator('.cr-odds')).toContainText('8 / 8');
    await expect(page.locator('.cr-odds')).toContainText('30 min');
    await expect(page.locator('.cr-odds')).toContainText('200%');
    expect(await page.locator('body').getAttribute('data-command')).toBeNull();
    await page.getByRole('button', { name: 'Set out alone' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-command', 'start');
    await expect(page.locator('.cr-view')).toBeFocused();
    await expect(page.locator('.cr-field')).toHaveAttribute('data-expedition', 'relay-ford');
    await expect(page.locator('.stronghold-player .pose-ready')).toHaveCount(1);
});

test('Trial access after a daily expedition and a small screen still show the correct price', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    for (const def of [COAST_EXPEDITIONS['horned-rim-climb']!, ...Object.values(COAST_WARLORD_RUNS)]) {
        await page.goto(url + 'stage=gate&spent&run=' + def.id, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('.cr-banner')).toContainText(def.name);
        const trial = 'title' in def;
        await expect(page.getByRole('button', { name: 'Set out alone' })).toBeEnabled({ enabled: trial });
        await expect(page.locator('.cr-sail')).toContainText(trial ? 'No daily run required' : 'No runs left today');
        await expect(page.locator('.coast-room-duty')).toContainText(trial ? 'daily run intact' : 'uses one daily run');
        if (trial) await expect(page.locator('.cr-prep')).toContainText(String(def.title));
        expect(await page.locator('.coast-site-sheet').evaluate(s => s.scrollWidth - s.clientWidth)).toBeLessThanOrEqual(1);
    }
});

test('Walk and run use the common character, keep both gaits and stop at the guard', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await load(page, 'stage=route&starter=two');
    const hero = page.locator('.stronghold-player');
    const walking = hero.locator('.actor-stride[data-walk]');
    await expect(walking).toHaveAttribute('src', '/underground/actors/starter-two-walk-v1.webp?v=' + revisions['starter-two']);
    const readyRun = hero.locator('.actor-spare[data-run][data-ready]');
    await expect(readyRun).toBeAttached();
    await expect(readyRun).toBeHidden();
    const loaded = await readyRun.elementHandle();
    await page.locator('.cr-next').click();
    await expect(walking).toBeVisible();
    await expect(hero).toHaveAttribute('data-step', /^[0-3]$/);
    await expect(page.locator('.cr-next')).toHaveAccessibleName('Stop walking');
    await page.locator('.cr-zoom').focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('.cr-view')).not.toHaveAttribute('data-panning', 'true');
    await expect(page.locator('body')).not.toHaveAttribute('data-left', 'true');
    await expect(hero).not.toHaveClass(/is-walking/);
    await sprint(page);
    await page.locator('.cr-next').click();
    await expect(hero).toHaveAttribute('data-runner', 'true');
    await expect(hero.locator('.actor-stride[data-run]')).toBeVisible();
    expect(await loaded.evaluate(image => image.isConnected && image.classList.contains('stride-ready'))).toBe(true);
    await expect(hero.locator('.actor-spare[data-walk][data-ready]')).toBeAttached();
    await expect(hero.locator('.actor-stride')).toHaveAttribute('src', '/underground/actors/starter-two-step-v1.webp?v=' + revisions['starter-two']);
    await expect(page.locator('.cr-next')).toHaveAccessibleName('View Choose a route');
    await expect(page.locator('.cr-encounter .pose-ready')).toHaveAttribute('data-actor', 'coast-hagino');
    await expect(page.locator('.coast-room-duty')).toHaveCount(3);
    await expect(page.locator('.coast-room-duty').last().locator('button')).toBeDisabled();
    await page.locator('.coast-room-duty').first().locator('button').click();
    await expect(page.locator('.cr-zoom')).toBeInViewport();
    await expect(page.locator('.cr-next')).toHaveAccessibleName('Walk to Shield stack');
    await expect(page.locator('.cr-encounter .pose-ready')).toHaveAttribute('data-actor', 'coast-breach-sentry');
    await arrive(page);
    await expect(page.locator('body')).toHaveAttribute('data-command', 'route');
});

// The account has starter one. Feed starter two through the equipped model
// loader, using real content hashes and the existing WebP pages. This tests
// selection and movement without an account portrait or an external art host.
test('The equipped player walks and runs on the Coast, and a missing outfit keeps the starter', async ({ page }) => {
    const files = new Map<string, Buffer>();
    const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
    async function clip(name: string, count: number, period: number, speed?: number) {
        const bytes = await readFile('public/underground/actors/starter-two-' + name + '-v1.webp');
        const url = hash(bytes) + '.webp';
        files.set(url, bytes);
        const { width } = await sharp(bytes).metadata();
        const cell = width / count;
        return { url, cols: count, cell: [cell, cell], period, speed,
            origins: Array.from({ length: count }, () => [-cell / 2, -cell]) };
    }
    const bank = {
        idle: await clip('idle', 4, 3),
        walk: await clip('walk', 4, .65, 186),
        run: await clip('step', 8, .4, 450),
    };
    const manifest = Buffer.from(JSON.stringify({ mapWidth: 1080, banks: Array(8).fill(bank) }));
    const version = hash(manifest);
    files.set(version + '.json', manifest);
    const requested = new Set<string>();
    await page.route('**/coast-figure-test/**', route => {
        const path = new URL(route.request().url()).pathname;
        requested.add(path);
        const body = files.get(path.split('/').pop()!);
        return body ? route.fulfill({ body, contentType: path.endsWith('.json') ? 'application/json' : 'image/webp' })
            : route.fulfill({ status: 404, body: '' });
    });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const folder = '/coast-figure-test/players/' + 'a'.repeat(32) + '/';
    const hero = page.locator('.stronghold-player');
    const starter = hero.locator('[data-actor=starter-one]');
    const equipped = hero.locator('.sector-model-figure');
    const query = 'run=throne-of-exiles&stage=act2&outfit=';
    await load(page, query + version);
    await expect(equipped).toHaveAttribute('data-sheet', folder + bank.idle.url);
    await expect(equipped.locator('canvas')).toBeInViewport();
    await expect(starter).toBeHidden();
    await page.locator('.cr-next').click();
    await expect(equipped).toHaveAttribute('data-sheet', folder + bank.walk.url);
    await sprint(page);
    await expect(equipped).toHaveAttribute('data-sheet', folder + bank.run.url);
    await expect(equipped.locator('canvas')).toBeInViewport();
    await expect(page.locator('.cr-next')).toHaveAccessibleName(/^View /);
    await expect(equipped).toHaveAttribute('data-gait', 'idle');
    await expect(starter).toBeHidden();
    const missing = '1'.repeat(64);
    await load(page, query + missing);
    await expect.poll(() => requested.has(folder + missing + '.json')).toBe(true);
    await expect(starter).toBeVisible();
    await sprint(page);
    await page.locator('.cr-next').click();
    await expect(starter.locator('.actor-stride[data-run]')).toBeVisible();
    await expect(hero).not.toHaveClass(/has-sector-model/);
    await expect(page.locator('.cr-next')).toHaveAccessibleName(/^View /);
    await expect(starter.locator('.actor-rest')).toBeVisible();
});

test('An encounter accepts a click on the actor without starting combat. The keeper distinguishes a full party', async ({ page }) => {
    await load(page, 'stage=act1');
    await sprint(page);
    await arrive(page, '.cr-encounter');
    await expect(page.locator('body')).not.toHaveAttribute('data-command', /.+/);
    await page.getByRole('button', { name: 'Fight Breach Sentry' }).click();
    await expect(page.getByText('This local route stops before combat.')).toBeVisible();
    await load(page, 'stage=check1&full&party');
    await sprint(page);
    await arrive(page);
    await expect(page.locator('.coast-record-actions button:disabled')).toHaveCount(2);
    await expect(page.locator('.coast-record-part')).toContainText('Everyone is at full health.');
    await expect(page.locator('.cr-advice')).not.toContainText('Heal first');
    await page.getByRole('button', { name: 'Go on', exact: true }).last().click();
    await expect(page.locator('.cr-field')).toHaveAttribute('data-act', '2');
    await expect(page.locator('.cr-zoom')).toBeInViewport();
});

test('Revealing the last useful blessing, banking and a trial clear use server totals', async ({ page }) => {
    await load(page, 'stage=shrine&full&page');
    await sprint(page);
    await arrive(page);
    await page.getByRole('button', { name: 'Show one more (10 Spoils)' }).click();
    await expect(page.locator('.coast-room-duty')).toHaveCount(5);
    await expect(page.locator('.cr-status')).toContainText('60');
    await load(page, 'stage=check2&run=antler-run');
    await sprint(page);
    await arrive(page);
    await page.getByRole('button', { name: 'Bank and go home' }).click();
    await expect(page.locator('.cr-home')).toContainText('Spoils banked');
    await expect(page.locator('.cr-home')).toContainText('70 Tide Coins');
    await expect(page.locator('.cr-banner')).toBeInViewport();
    await page.goto(url + 'run=black-covenant&end=banked&cleared');
    await expect(page.locator('.cr-home')).toContainText('Trial complete');
    await expect(page.locator('.cr-home')).toContainText('Oathless');
    await expect(page.locator('.cr-home')).not.toContainText('Tide Coins');
});

test('An idle solo player sees the server settle an expired run without another action', async ({ page }) => {
    await load(page, 'run=antler-run&stage=act1&ttl=4200');
    await expect(page.locator('.cr-home')).toContainText('The tide turned', { timeout: 8_000 });
    await expect(page.locator('.cr-view')).toHaveCount(0);
    expect(await page.locator('body').getAttribute('data-command')).toBeNull();
    await page.getByRole('button', { name: 'Return to gate' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-left', 'true');
});

test('A trial route can be scouted directly without committing or losing position on confirmation', async ({ page }) => {
    await load(page, 'run=shattered-standard&stage=route&pledged');
    await sprint(page);
    await page.locator('.cr-waypoints button').nth(1).click();
    await expect(page.locator('.coast-room-duty')).toHaveCount(1);
    await expect(page.locator('.coast-room-duty h4')).toHaveText('Work round by the seam');
    await expect(page.locator('body')).not.toHaveAttribute('data-command', /.+/);
    const spot = await page.locator('.cr-view').getAttribute('data-position');
    await page.locator('.coast-room-duty button').click();
    await expect(page.locator('.cr-view')).toHaveAttribute('data-position', spot!);
    await expect(page.getByRole('button', { name: 'Fight Seam Picket' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Bank and go home' })).toHaveCount(0);
});

test('Advice can change and be withdrawn. A party member cannot confirm a path', async ({ page }) => {
    await load(page, 'stage=route&guest');
    const vote = page.locator('.cr-advice button').nth(1);
    await vote.click();
    await expect(vote).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.cr-advice [role=status]')).toContainText('You · Let the signal burn');
    await vote.click();
    await expect(vote).toHaveAttribute('aria-pressed', 'false');
    await sprint(page);
    await arrive(page);
    await expect(page.locator('.coast-room-duty button:disabled')).toHaveCount(3);
    await expect(page.getByRole('button', { name: 'Abandon run' })).toHaveCount(0);
    await page.evaluate(() => { document.body.dataset.leaderMoved = 'true'; });
    await expect(page.locator('.cr-encounter .pose-ready')).toHaveAttribute('data-actor', 'coast-breach-sentry');
    await expect(page.locator('.cr-advice')).toHaveCount(0);
    await expect(page.locator('.cr-zoom')).toBeInViewport();
});

test('A resumed run uses the active gate. Reinforcements show as distinct escorts', async ({ page }) => {
    await load(page, 'run=relay-ford&gate=black-covenant&stage=champion&extra');
    await expect(page.locator('.cr-place')).toContainText('The Ford');
    await expect(page.locator('.cr-watch')).toContainText('+1 reinforcement');
    await expect(page.locator('.cr-encounter[data-boss]')).toHaveCount(1);
    await expect(page.locator('.cr-encounter:not([data-boss]) .pose-ready')).toHaveAttribute('data-actor', 'coast-ford-warden');
    await page.getByRole('button', { name: 'Return to gate' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-left', 'true');
    await expect(page.locator('body')).not.toHaveAttribute('data-command', /.+/);
});

test('Open ground accepts a projected walk after zoom. Keyboard turns and blocked taps preserve the path', async ({ page }, info) => {
    await load(page, 'stage=act1');
    const view = page.locator('.cr-view');
    await view.focus();
    await page.keyboard.press('w');
    await expect(view).toHaveAttribute('data-position', '113');
    await page.getByRole('button', { name: 'Move right' }).click();
    await expect(view).toHaveAttribute('data-position', '114');
    await expect(view).not.toHaveAttribute('data-panning', 'true');
    await page.locator('.cr-zoom').click();
    const board = await page.locator('.cr-board').boundingBox();
    const point = project(6.5, 8.5);
    const x = board!.x + point.x * board!.width / 12, y = board!.y + point.y * board!.width / 12;
    if (info.project.use.hasTouch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await expect(view).toHaveAttribute('data-position', '102');
    await expect(view).not.toHaveAttribute('data-panning', 'true');
    await page.locator('.cr-zoom').click();
    const near = await page.locator('.cr-board').boundingBox();
    const blocked = project(3.5, 4.5); // Rock immediately above the west wall.
    const bx = near!.x + blocked.x * near!.width / 12, by = near!.y + blocked.y * near!.width / 12;
    if (info.project.use.hasTouch) await page.touchscreen.tap(bx, by);
    else await page.mouse.click(bx, by);
    await expect(page.locator('.cr-hint')).toContainText('blocked');
    await expect(view).toHaveAttribute('data-position', '102');
    await view.focus();
    for (let i = 0; i < 7; i++) await page.keyboard.press('Tab');
    expect(await view.evaluate(v => [v.scrollLeft, v.scrollTop])).toEqual([0, 0]);
});

test('Small phones, landscape, reduced motion and a missing surface have an accessible fallback', async ({ page }) => {
    await page.route('**/coast/runs/ground-v1.webp', route => route.abort());
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const [width, height] of [[320, 568], [568, 320]]) {
        await page.setViewportSize({ width, height });
        await load(page, 'run=throne-of-exiles&stage=act1&route=third&legacy', true);
        expect(await frame(page)).toEqual([]);
        await expect(page.locator('.world-run-toggle')).toHaveCount(0);
        await expect(page.locator('.cr-next')).toHaveAccessibleName('Approach Roll Keeper');
        await expect(page.locator('.cr-encounter .actor-rest').first()).toHaveCSS('animation-name', 'none');
        await page.locator('.cr-next').click();
        await expect(page.locator('.stronghold-player')).not.toHaveClass(/is-walking/);
        await expect(page.locator('.cr-next')).toHaveAccessibleName('View Roll Keeper');
    }
});

test('Retrying a failed Coast gate and a different player’s party keeps the selected Infamy', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(url + 'stage=gate&wrongParty&gateUnavailable', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('status')).toContainText('The keeper is busy.');
    await page.getByRole('button', { name: 'Retry expedition', exact: true }).click();
    const room = page.locator('.coast-room-duty');
    await expect(room.getByRole('alert')).toContainText('party and invitations');
    const extra = page.getByRole('checkbox', { name: /Reinforcements/ });
    await extra.check();
    await room.getByRole('button', { name: 'Retry party check', exact: true }).click();
    await expect(room.getByRole('button', { name: 'Form a party', exact: true })).toBeEnabled();
    await expect(room).toContainText('uses one daily run');
    await expect(extra).toBeChecked();
    await expect(page.locator('.cr-sail')).toContainText('1 run left today');
    await expect(page.getByRole('button', { name: 'Set out alone', exact: true })).toBeEnabled();
    expect(await page.locator('body').getAttribute('data-command')).toBeNull();
    expect(await page.locator('.coast-site-sheet').evaluate(s => s.scrollWidth - s.clientWidth)).toBeLessThanOrEqual(1);
});

test('A failed party check cannot hide the Coast entry level or enable an early departure', async ({ page }) => {
    await page.goto(url + 'stage=gate&run=horned-rim-climb&wrongParty&underLevel', { waitUntil: 'domcontentloaded' });
    const depart = page.getByRole('button', { name: 'Set out alone', exact: true });
    const room = page.locator('.coast-room-duty');
    await expect(room.getByRole('alert')).toBeVisible();
    await expect(page.locator('.cr-sail')).toContainText('Reach level 90 to enter.');
    await expect(depart).toBeDisabled();
    await room.getByRole('button', { name: 'Retry party check' }).click();
    await expect(room.getByRole('button', { name: 'Form a party' })).toBeVisible();
    await expect(depart).toBeDisabled();
});

test('A player waiting at the gate sees a new invitation without reopening or losing Infamy', async ({ page }) => {
    await page.goto(url + 'stage=gate', { waitUntil: 'domcontentloaded' });
    const room = page.locator('.coast-room-duty');
    await expect(room).toContainText('Invitations from other players appear here');
    const extra = page.getByRole('checkbox', { name: /Reinforcements/ });
    await extra.check();
    await page.evaluate(() => { document.body.dataset.invited = 'true'; });
    await expect(room).toContainText('Tama invites you', { timeout: 15_000 });
    await expect(room.getByRole('button', { name: 'Join', exact: true })).toBeEnabled();
    await expect(extra).toBeChecked();
    await expect(page.locator('body')).toHaveAttribute('data-run-reads', '1');
});

test('A rejected ground texture leaves a walkable floor and the next floor can paint normally', async ({ page }) => {
    await page.addInitScript(() => {
        const original = CanvasRenderingContext2D.prototype.createPattern;
        CanvasRenderingContext2D.prototype.createPattern = function (image, repetition) {
            if (this.canvas instanceof HTMLCanvasElement && this.canvas.classList.contains('cr-ground')
                && !document.body.dataset.allowPatterns) {
                throw new DOMException('Surface unavailable', 'InvalidStateError');
            }
            return original.call(this, image, repetition);
        };
    });
    await load(page, 'scout&run=black-covenant', true);
    const ground = page.locator('.cr-ground');
    expect(await ground.evaluate((canvas: HTMLCanvasElement) => {
        const ctx = canvas.getContext('2d')!;
        return ctx.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[3];
    })).toBeGreaterThan(0);
    await page.evaluate(() => { document.body.dataset.allowPatterns = '1'; });
    await page.locator('.cr-next').click();
    await expect(page.locator('.cr-field')).toHaveAttribute('data-act', '2', { timeout: 12_000 });
    await expect(ground).toHaveAttribute('data-paint', 'ready');
    expect(await page.locator('body').getAttribute('data-command')).toBeNull();
});

test('A Coast victory waits for confirmation and keeps one receipt across checks and retries', async ({ page }) => {
    const { buildTowerEncounter } = await import('../../api/towers/_encounter');
    const { getFloor } = await import('../../api/towers/_floor-catalog');
    const character = { name: 'journey', level: 100, village: 'Ashen Leaf Village', specialty: 'Genjutsu',
        hp: 6_301, maxHp: 10_000, chakra: 500, maxChakra: 500, stamina: 500, maxStamina: 500,
        stats: { strength: 1000, speed: 1000, intelligence: 1000, willpower: 1000,
            taijutsuOffense: 1000, taijutsuDefense: 1000, ninjutsuOffense: 1000, ninjutsuDefense: 1000,
            genjutsuOffense: 1000, genjutsuDefense: 1000, bukijutsuOffense: 1000, bukijutsuDefense: 1000 },
        jutsu: [], jutsuMastery: [], equipment: {}, inventory: [], pets: [] };
    const session = buildTowerEncounter({ floor: getFloor(1)!, runId: 'coast-courier', seed: 7, partySize: 1, now: 1,
        squad: [{ id: 'journey', name: 'Journey', ownerSlug: 'journey', ai: false, character }] });
    session.status = 'done';
    session.winner = 'squad';
    session.objectiveState.completed = true;
    for (const actor of session.actors) if (actor.side !== 'squad') actor.hp = 0;
    await page.addInitScript(seed => { Object.assign(window, { coastBattle: seed }); }, { session, character });
    const checks: string[] = [];
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/coast/expedition', async route => {
        const body = route.request().postDataJSON();
        expect(body.action).toBe('settle');
        expect(body.fightId).toBe(session.runId);
        checks.push(body.requestId);
        if (checks.length === 1) await waiting;
        await route.fulfill({ json: { outcome: checks.length < 3 ? 'pending' : 'won' } });
    });
    await page.goto(url + 'stage=act1', { waitUntil: 'domcontentloaded' });
    const resume = page.getByRole('button', { name: 'Back to the fight', exact: true });
    await resume.click();
    const result = page.locator('.battle-ended-card');
    const back = result.getByRole('button', { name: 'Return to the expedition' });
    try {
        await expect(result).toContainText('Saving the fight result');
        await expect(result).not.toContainText('Spoils are counted');
        await expect(back).toBeDisabled();
    } finally { release(); }
    await expect(result).toContainText('unconfirmed');
    await result.getByRole('button', { name: 'Check expedition' }).click();
    await resume.click();
    await result.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect(result).toContainText('Your Spoils are counted.');
    await back.click();
    await expect(result).toHaveCount(0);
    await expect(page.locator('.cr-status')).toContainText('Spoils 85');
    expect(checks).toHaveLength(3);
    expect(checks[0]).toBeTruthy();
    expect(new Set(checks).size).toBe(1);
});
