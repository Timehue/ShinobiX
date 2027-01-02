import { expect, test, type Page } from '@playwright/test';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';
import { sectorExits, SECTOR_POINTS } from '../../shared/sector-links';
import { sectorName } from '../../shared/sector-geo';
import { worldPositionModel } from '../../shared/continuous-world-layout';
import { nearestWalkableTile } from '../../shared/sector-walk-mask';
import { quietRoadCooldowns } from '../e2e-live/helpers/quiet-road';

// The accepted board-pan suite is archived in output/continuous-world-20261007.
// These are responsive/input checks; the live suite checks real server admission,
// and shared navigation tests exercise all 186 directed roads.
async function boot(page: Page, sector: number, tile: number, village = 'Stormveil Village', routes?: () => Promise<void>) {
    const save = uiAuditSave(); save.currentSector = sector; save.currentTile = tile; save.worldGeoV = 2;
    save.character = { ...save.character, village, storyVillage: village, wandererCooldowns: quietRoadCooldowns(Array.from({ length: 65 }, (_, i) => i + 1)) };
    save.triggeredEvents = (save.triggeredEvents as string[]).map(event => event.replace('stormveil-village', village.toLowerCase().replace(/\s+/g, '-')));
    await installUiAuditRuntime(page, save);
    // Registered after the runtime so they win over its catch-all.
    await routes?.();
    await page.addInitScript(() => localStorage.setItem('legacyRumors.seen.v1:auditninja', JSON.stringify([10, 20, 30, 40, 45])));
    await page.goto('/#/worldMap');
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'worldMap');
    // The shell route commits before the lazy personal-journey payload is ready.
    await expect(page.locator('.loading-screen')).toBeHidden({ timeout: 30_000 });
    const here = sector === 99 ? page.getByRole('button', { name: `You are here, ${sectorName(sector)}`, exact: true })
        : page.getByRole('button', { name: new RegExp('Return to Sector ' + sector) });
    await expect.poll(async () => await here.isVisible() || await page.locator('.sector-image-map').isVisible(), { timeout: 15_000 }).toBe(true);
    if (await here.isVisible()) await here.click();
    await expect(page.locator('.pixel-map[data-ground-floor="true"]').first()).toBeVisible();
    if (sector !== 99) await expect(page.locator('.continuous-world-map')).toHaveAttribute('aria-busy', 'false');
}

for (const direction of ['north', 'east', 'south', 'west'] as const) test(`the camera follows the ${direction} road into the next sector`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const exit = [...sectorExits(31), ...SECTOR_POINTS.flatMap(p => sectorExits(p.id))].find(e => e.direction === direction)!;
    await boot(page, exit.sector, nearestWalkableTile(exit.sector, 78));
    const canvas = page.locator('.continuous-world-map > canvas[data-world-sector]');
    await expect(canvas).toHaveAttribute('data-world-sector', String(exit.sector));
    const road = page.getByRole('button', { name: `Cross to ${sectorName(exit.destinationSector)}`, exact: true });
    await road.focus(); await road.press('Enter');
    await expect(canvas).toHaveAttribute('data-world-sector', String(exit.destinationSector), { timeout: 90_000 });
    await expect(page.locator('[data-world-self]')).toHaveCount(1);
    await expect(page.locator('.sector-floor-outgoing,.sector-gate-svg')).toHaveCount(0);
    expect(Number(await canvas.getAttribute('data-decoded-maps'))).toBeLessThanOrEqual(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`continuous-${direction}.png`), fullPage: true });
});

test('the Shrinefall cliff stops northward movement and the road still leads to Far Glacier Shelf', async ({ page }, info) => {
    test.setTimeout(120_000);
    // Tile 54 stands right under the cliff's tree line (tile 42 above it blocks).
    await boot(page, 31, 54, 'Frostfang Village');
    const canvas = page.locator('.continuous-world-map > canvas[data-world-sector]');
    await expect(canvas).toHaveAttribute('data-world-sector', '31');
    await expect.poll(async () => Number(await canvas.getAttribute('data-decoded-maps'))).toBeGreaterThan(0);
    await canvas.focus();
    const before = await canvas.getAttribute('data-world-y');
    await page.keyboard.down('ArrowUp');
    const positions = await canvas.evaluate(async node => {
        const sampled: (string | null)[] = [];
        for (let i = 0; i < 12; i++) {
            await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
            sampled.push(node.getAttribute('data-world-y'));
        }
        return sampled;
    });
    await page.keyboard.up('ArrowUp');
    expect(positions).toEqual(Array(12).fill(before));
    await page.locator('.continuous-world-map').screenshot({ path: info.outputPath('shrinefall-cliff.png') });

    const road = page.getByRole('button', { name: 'Cross to Far Glacier Shelf', exact: true });
    await road.focus(); await road.press('Enter');
    await expect(canvas).toHaveAttribute('data-world-sector', '27', { timeout: 90_000 });
    await page.locator('.continuous-world-map').screenshot({ path: info.outputPath('glacier-road.png') });
});

test('the 2D/3D avatar setting swaps the live world model for the standing figure and back', async ({ page }, info) => {
    test.setTimeout(120_000);
    // A stand-in art host: the model element mounts whether or not its pages load.
    await boot(page, 31, nearestWalkableTile(31, 78), undefined, async () => {
        await page.route('**/api/world/sector-layout', route => route.fulfill({ json: {
            obstaclesEnabled: true, playerGaitsEnabled: true, modelArtBase: '/sector-models-e2e',
        } }));
        await page.route('**/sector-models-e2e/**', route => route.fulfill({ status: 404, body: '' }));
    });
    const self = page.locator('[data-world-self]');
    const model = self.locator('.sector-model-figure'), standing = self.locator('.world-standing-figure');
    await expect(model).toHaveCount(1);
    await expect(self.locator('.sector-self-label')).toHaveCount(1);
    // Chosen in another tab: the open world follows without a reload.
    const choose = (value: string | null) => page.evaluate(next => {
        const key = 'worldAvatarMode.v1';
        if (next === null) localStorage.removeItem(key); else localStorage.setItem(key, next);
        window.dispatchEvent(new StorageEvent('storage', { key, newValue: next, storageArea: localStorage }));
    }, value);
    await choose('2d');
    await expect(standing).toHaveAttribute('src', /^\/world-figures\/v1\/starter-(one|two)\.webp\?v=[a-f0-9]{16}$/);
    await expect.poll(() => standing.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(standing).toHaveCSS('border-radius', '0px');
    await expect(model).toHaveCount(0);
    await expect(self).not.toHaveClass(/has-sector-model/);
    await expect(self.locator('.sector-self-label')).toHaveCount(0);
    await expect(standing).toBeVisible();
    await page.locator('.continuous-world-map').screenshot({ path: info.outputPath('standing-figure.png') });
    await page.reload();
    await expect(page.locator('.loading-screen')).toBeHidden({ timeout: 30_000 });
    const here = page.getByRole('button', { name: /Return to Sector 31/ });
    await expect.poll(async () => await here.isVisible() || await page.locator('.sector-image-map').isVisible()).toBe(true);
    // The login restore can enter the sector itself while the button is still settling.
    if (await here.isVisible()) await here.click({ timeout: 10_000 }).catch(() => {});
    await expect(page.locator('.continuous-world-map')).toHaveAttribute('aria-busy', 'false');
    await expect(standing).toBeVisible();
    await expect(model).toHaveCount(0);
    await choose(null);
    await expect(model).toHaveCount(1);
});

test('holding a key moves continuously and Escape cancels a route', async ({ page }) => {
    await boot(page, 9, 102, 'Ashen Leaf Village');
    const canvas = page.locator('.continuous-world-map > canvas[data-world-sector]'); await canvas.focus();
    const x = Number(await canvas.getAttribute('data-world-x'));
    await page.keyboard.down('d');
    await expect.poll(async () => Number(await canvas.getAttribute('data-world-x'))).toBeGreaterThan(x + .4);
    await page.keyboard.up('d'); await page.keyboard.press('Escape');
    let previous = '';
    await expect.poll(async () => { const next = `${await canvas.getAttribute('data-world-x')}:${await canvas.getAttribute('data-world-y')}`;
        const stopped = next === previous; previous = next; return stopped; }, { intervals: [300] }).toBe(true);
    await expect(page.locator('[data-world-self].is-walking')).toHaveCount(0);
});

test('semantic tile reveal and focus cannot scroll the camera viewport on either axis', async ({ page }, info) => {
    await boot(page, 1, nearestWalkableTile(1, 13));
    const viewport = page.locator('.continuous-world-map');
    const canvas = viewport.locator(':scope > canvas[data-world-sector]');
    for (const size of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1366, height: 768 }]) {
        await page.setViewportSize(size);
        expect(await viewport.evaluate(element => {
            const style = getComputedStyle(element);
            return [style.overflowX, style.overflowY];
        })).toEqual(['clip', 'clip']);
        // A chunk extending right and below the viewport reproduces the native-scroll bug.
        const chunk = page.locator('.continuous-world-chunk').first();
        const viewportBounds = await viewport.boundingBox(), chunkBounds = await chunk.boundingBox();
        expect(chunkBounds!.x + chunkBounds!.width).toBeGreaterThan(viewportBounds!.x + viewportBounds!.width + 20);
        expect(chunkBounds!.y + chunkBounds!.height).toBeGreaterThan(viewportBounds!.y + viewportBounds!.height + 20);
        for (const tile of [0, 143, 12, 131]) {
            const target = page.locator('.continuous-world-tile').nth(tile);
            await target.focus();
            await target.evaluate(element => element.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
            await viewport.evaluate(element => { element.scrollLeft = 38; element.scrollTop = 38; });
            expect(await viewport.evaluate(element => [element.scrollLeft, element.scrollTop])).toEqual([0, 0]);
            // ResizeObserver-driven HUD layout can change the viewport height
            // between separate Playwright round trips. Read all three boxes in
            // one layout so a correctly centered marker cannot be compared with
            // the viewport's previous size (a 118px resize looked 59px off).
            const { bounds, floor, avatar } = await viewport.evaluate(element => ({
                bounds: element.getBoundingClientRect().toJSON(),
                floor: element.querySelector(':scope > canvas[data-world-sector]')!.getBoundingClientRect().toJSON(),
                avatar: element.querySelector('[data-world-self]')!.getBoundingClientRect().toJSON(),
            }));
            expect(floor.x).toBeCloseTo(bounds.x, 0);
            expect(floor.y).toBeCloseTo(bounds.y, 0);
            if (bounds.width >= 528) {
                expect(avatar.x + avatar.width / 2).toBeCloseTo(bounds.x + bounds.width / 2, 0);
                expect(avatar.y + avatar.height).toBeCloseTo(bounds.y + bounds.height / 2, 0);
            } else {
                // A phone camera may lean toward a nearby landmark or resident, never past the player.
                expect(avatar.x).toBeGreaterThanOrEqual(bounds.x); expect(avatar.x + avatar.width).toBeLessThanOrEqual(bounds.x + bounds.width);
                expect(avatar.y).toBeGreaterThanOrEqual(bounds.y); expect(avatar.y + avatar.height).toBeLessThanOrEqual(bounds.y + bounds.height);
            }
        }
        await canvas.focus();
        await expect(canvas).toBeFocused();
        await page.screenshot({ path: info.outputPath(`camera-viewport-focus-${size.width}x${size.height}.png`), fullPage: true });
    }
});
test('an old saved position inside a building initializes on accessible ground', async ({ page }) => {
    await boot(page, 31, 86);
    // The Frostfang post occupies 86. Its nearest clear ground is 85, west of the foundation.
    await expect(page.getByRole('button', { name: 'Current tile row 8 column 2', exact: true })).toBeVisible();
});
test('members can enter the centered village', async ({ page }) => {
    await boot(page, 9, 102, 'Ashen Leaf Village');
    const entrance = page.getByRole('button', { name: 'Visit Ashen Leaf Village gate counter', exact: true });
    await expect(entrance).toBeEnabled(); await entrance.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Enter Ashen Leaf Village', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Ashen Leaf Village', exact: true })).toBeVisible();
});
test('a rival village opens explained raid options without admitting a visitor inside', async ({ page }) => {
    await boot(page, 9, 102);
    const entrance=page.getByRole('button', { name: 'View Ashen Leaf Village raid options', exact: true });
    await expect(entrance).toBeEnabled();await entrance.click();
    await expect(page.getByRole('dialog')).toContainText('Only members may pass the gate');
    const ashenAccent = await page.locator('html').evaluate(el => getComputedStyle(el).getPropertyValue('--village-ashen').trim());
    await expect(page.getByRole('dialog')).toHaveCSS('--village-accent', ashenAccent);
    await expect(page.getByRole('img', {name: 'The walled settlement of Ashen Leaf Village'})).toBeVisible();
    await expect(page.getByRole('dialog')).toContainText('AI garrison');
    await expect(page.getByRole('dialog').getByRole('button',{name:'Enter Ashen Leaf Village',exact:true})).toHaveCount(0);
});
test('Death’s Gate retains its isolated painted arena and blocked lava', async ({ page }) => {
    await boot(page, 99, 53);
    await expect(page.locator('.continuous-world-map')).toHaveCount(0);
    await expect(page.locator('.sector-ground-stronghold')).toHaveText('Obsidian Stronghold');
    await expect(page.getByRole('button', { name: 'Move near blocked tile row 9 column 1', exact: true })).toBeEnabled();
});

test('a locked walk stays idle and the next route can retry a busy step', async ({ page }) => {
    test.setTimeout(150_000);
    // This short public road keeps the focus on refusal and retry.
    const exit = sectorExits(44).find(e => e.destinationSector === 51)!;
    const tile = nearestWalkableTile(exit.sector, exit.tile);
    await boot(page, exit.sector, tile);
    const canvas = page.locator('.continuous-world-map > canvas[data-world-sector]');
    const road = page.getByRole('button', { name: `Cross to ${sectorName(exit.destinationSector)}`, exact: true });
    let attempts = 0, locked = true;
    await page.route('**/api/player/world-move', route => {
        const request = route.request();
        if (request.method() !== 'POST') return route.fallback();
        const body = request.postDataJSON();
        if (!body?.worldPosition) return route.fallback();
        attempts++;
        if (!locked && attempts > 2) return route.fallback();
        return route.fulfill({ status: 409, json: {
            ok: false, reason: locked ? 'locked' : 'busy', sequence: body.expectedSequence,
            worldPosition: worldPositionModel().fallback(exit.sector, tile), sector: exit.sector, tile,
        } });
    });
    await road.press('Enter');
    await expect(page.locator('.continuous-world-status')).toContainText('Movement paused');
    // Let several send intervals elapse, even on a slow renderer.
    await page.evaluate(() => new Promise<void>(resolve => {
        const until = performance.now() + 850;
        let frames = 0;
        function inspect(now: number) {
            if (++frames >= 5 && now >= until) resolve();
            else requestAnimationFrame(inspect);
        }
        requestAnimationFrame(inspect);
    }));
    expect(attempts).toBe(1);
    locked = false;
    await road.press('Enter');
    await expect(canvas).toHaveAttribute('data-world-sector', String(exit.destinationSector), { timeout: 90_000 });
    expect(attempts).toBeGreaterThan(2);
});

test('a canceled press on the map cannot turn into a walk on release', async ({ page }) => {
    await boot(page, 9, 102, 'Ashen Leaf Village');
    const canvas = page.locator('.continuous-world-map > canvas[data-world-sector]');
    await canvas.focus();
    // The same bare piece of road must move the player on a fresh primary click.
    async function road() {
        return canvas.evaluate(floor => {
            const map = floor.closest('.continuous-world-map')!;
            const feet = map.querySelector('[data-world-self]')!.getBoundingClientRect();
            const tile = map.querySelector('.continuous-world-chunk')!.getBoundingClientRect().width / 12;
            for (const distance of [1.55, 1.25, 1.75, 2.1]) {
                const x = feet.left + feet.width / 2 + tile * distance, y = feet.bottom;
                if (document.elementFromPoint(x, y) === floor) return { x, y };
            }
            throw Error('Road east of the player is obscured');
        });
    }
    const start = await canvas.getAttribute('data-world-x');
    for (const reason of ['Escape', 'blur', 'right click'] as const) {
        const { x, y } = await road();
        await page.mouse.move(x, y);
        const button = reason === 'right click' ? 'right' : 'left';
        await page.mouse.down({ button });
        if (reason === 'Escape') await page.keyboard.press('Escape');
        if (reason === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
        await page.mouse.up({ button });
        // Keep sampling during animation, including the frame after the release.
        const positions = await canvas.evaluate(async element => {
            const xs = [];
            for (let step = 0; step < 12; step++) {
                await new Promise(requestAnimationFrame);
                xs.push(element.getAttribute('data-world-x'));
            }
            return Array.from(new Set(xs));
        });
        expect(positions, reason).toEqual([start]);
    }
    const { x, y } = await road();
    await page.mouse.click(x, y);
    await expect.poll(async () => Number(await canvas.getAttribute('data-world-x'))).toBeGreaterThan(Number(start) + .4);
});

test('pinching above the road zooms without walking and releasing a canceled hold stays still', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium-mobile', 'Uses Chromium touch input.');
    await boot(page, 9, 102, 'Ashen Leaf Village');
    const canvas = page.locator('.continuous-world-map > canvas[data-world-sector]');
    await canvas.focus();
    const position = () => canvas.getAttribute('data-world-x');
    const start = await position();
    const center = await canvas.evaluate(terrain => {
        const floor = terrain.getBoundingClientRect();
        return { x: floor.x + floor.width / 2 + 58, y: floor.y + floor.height / 2 };
    });
    const pinch = (radius: number) => [
        { ...center, y: center.y - radius, id: 1 }, { ...center, y: center.y + radius, id: 2 },
    ];
    const cdp = await page.context().newCDPSession(page);
    try {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pinch(38) });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pinch(65) });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        const zoom = () => page.evaluate(() => Number(localStorage.getItem('sj:world-zoom')));
        await expect.poll(zoom).toBeGreaterThan(1);
        expect(await position()).toBe(start);
        const before = await zoom();
        await page.mouse.move(center.x, center.y);
        await page.mouse.wheel(0, 300);
        await expect.poll(zoom).toBeLessThan(before);
        expect(await position()).toBe(start);
        const point = await canvas.evaluate(floor => {
            const feet = floor.closest('.continuous-world-map')!.querySelector('[data-world-self]')!.getBoundingClientRect();
            const x = feet.x + feet.width / 2, y = feet.bottom;
            for (const dx of [62, 68, 78, 80, 89]) {
                if (document.elementFromPoint(x + dx, y) === floor) return { x: x + dx, y, id: 7 };
            }
            throw Error('The road must be available for a held press.');
        });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
        await expect.poll(async () => Number(await position()), { intervals: [50] }).toBeGreaterThan(Number(start) + .1);
        await page.keyboard.press('Escape');
        const held = await canvas.evaluate(async element => {
            const samples: number[] = [];
            for (let i = 0; i < 28; i++) {
                await new Promise(requestAnimationFrame);
                samples.push(Number(element.getAttribute('data-world-x')));
            }
            return samples.slice(5);
        });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
        expect(new Set(held).size).toEqual(1);
        expect(Number(await position())).toBe(held[0]);
    } finally {
        await cdp.detach();
    }
});
