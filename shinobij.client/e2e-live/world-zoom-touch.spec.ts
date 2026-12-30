import { expect, type Page } from '@playwright/test';
import { test } from './helpers/reconnecting-request';
import { uiAuditSave } from '../e2e/helpers/ui-audit-runtime';
import { uniquePlayerName } from './helpers/player-names';
import { quietRoadCooldowns } from './helpers/quiet-road';
import { LATEST_PATCH_NOTE } from '../src/data/patch-notes';
import { WORLD_ZOOM_IN, WORLD_ZOOM_OUT_TILES, worldTilesAcross } from '../src/lib/continuous-world-renderer';

test.use({ contextOptions: { reducedMotion: 'no-preference' } });

async function openWorld(page: Page, request: import('@playwright/test').APIRequestContext, context: import('@playwright/test').BrowserContext) {
    const name = uniquePlayerName(stamp => `zoom${stamp}`);
    const registered = await request.post('/api/player-auth', { data: { action: 'register', name, password: 'ZoomJourney!1234' } });
    expect(registered.status(), await registered.text()).toBe(200);
    const token = String((await registered.json()).token), headers = { 'x-player-name': name, 'x-player-token': token };
    const save = uiAuditSave(); save.currentSector = 9; save.currentTile = 102; save.worldGeoV = 2; save.currentBiome = 'forest';
    save.character = { ...save.character, name, village: 'Ashen Leaf Village', storyVillage: 'Ashen Leaf Village',
        equippedJutsuIds: [], jutsuMastery: [], wandererCooldowns: quietRoadCooldowns(Array.from({ length: 65 }, (_, i) => i + 1)) };
    save.triggeredEvents = (save.triggeredEvents as string[]).map(event => event.replace('stormveil-village', 'ashen-leaf-village'));
    expect((await request.post(`/api/save/${name}?signal=1`, { headers: { 'x-admin-password': 'live-express-e2e-admin' }, data: save })).status()).toBe(200);
    expect((await request.post(`/api/save/${name}?ack=1`, { headers })).status()).toBe(200);
    const canonical = await (await request.get(`/api/save/${name}`, { headers })).json();
    await context.addInitScript(({ name, token, canonical, patch }) => {
        localStorage.setItem('ninjav-admin-build-v1', JSON.stringify({ currentAccountName: name }));
        localStorage.setItem('ninjav-player-accounts-v1', JSON.stringify({ [name]: { token } }));
        localStorage.setItem('shinobix:activePlayerPersist', name); localStorage.setItem('shinobix:activeTokenPersist', token);
        localStorage.setItem(`ninjav-save-preview-v1:${name.toLowerCase()}`, JSON.stringify(canonical));
        localStorage.setItem('shinobix:storage-notice-ack', '1'); localStorage.setItem('patchNotes.lastSeenVersion.v1', patch);
        localStorage.setItem('dailyBriefing.seen.v1', new Date().toISOString().slice(0, 10));
        localStorage.setItem('legacyRumors.seen.v1:' + name, JSON.stringify([10, 20, 30, 40, 45])); localStorage.setItem('liteFx.v1', '0');
    }, { name, token, canonical, patch: LATEST_PATCH_NOTE?.version ?? '' });
    await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' });
    const shell = page.locator('.app-shell[data-screen="worldMap"]'), enter = page.getByRole('button', { name: 'Enter World Map', exact: true });
    await expect(shell.or(enter)).toBeVisible({ timeout: 60_000 }); if (await enter.isVisible()) await enter.click();
    const returnButton = page.getByRole('button', { name: /Return to Sector \d+\b/ });
    await expect.poll(async () => await returnButton.isVisible() || await page.locator('.continuous-world-map').isVisible()).toBe(true);
    if (await returnButton.isVisible()) await returnButton.click();
    await expect(page.locator('.continuous-world-map')).toHaveAttribute('aria-busy', 'false');
}

const tilePx = (page: Page) => page.locator('[data-world-self]').evaluate(self => parseFloat(getComputedStyle(self).getPropertyValue('--world-tile-px')));
const canvasBox = async (page: Page) => (await page.locator('.continuous-world-map > canvas').boundingBox())!;
const worldPoint = (page: Page) => page.locator('.continuous-world-map > canvas').evaluate(c => ({ x: Number((c as HTMLCanvasElement).dataset.worldX), y: Number((c as HTMLCanvasElement).dataset.worldY) }));

test('scroll and pinch zoom between a closer view and a little more than a sector; a held finger keeps walking', async ({ page, request, context }, info) => {
    test.setTimeout(180_000);
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    await openWorld(page, request, context);
    const box = await canvasBox(page), side = Math.min(box.width, box.height);
    const base = box.width / worldTilesAcross(box.width);
    await expect.poll(() => tilePx(page)).toBeCloseTo(base, 0);
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    // Zoomed out, the camera still follows the player: they stay on screen, well inside the edges.
    const playerOnScreen = async () => {
        const self = (await page.locator('[data-world-self]').boundingBox())!, view = await canvasBox(page), x = self.x + self.width / 2, y = self.y + self.height;
        const room = view.width * .2;
        return x > view.x + room && x < view.x + view.width - room && y > view.y + room && y < view.y + view.height - room;
    };

    if (!info.project.use.hasTouch) {
        await page.mouse.move(centre.x, centre.y);
        for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, 200); await page.waitForTimeout(50); }
        await expect.poll(() => tilePx(page)).toBeCloseTo(side / WORLD_ZOOM_OUT_TILES, 0);
        await expect.poll(playerOnScreen).toBe(true);
        await page.screenshot({ path: info.outputPath('zoomed-out.png') });
        // A reload opens zoomed out again.
        await expect.poll(() => page.evaluate(() => Number(localStorage.getItem('sj:world-zoom')))).toBeLessThan(1);
        await page.reload({ waitUntil: 'domcontentloaded' });
        const back = page.getByRole('button', { name: /Return to Sector \d+\b/ });
        await expect.poll(async () => await back.isVisible() || await page.locator('.continuous-world-map').isVisible(), { timeout: 60_000 }).toBe(true);
        if (await back.isVisible()) await back.click();
        await expect(page.locator('.continuous-world-map')).toHaveAttribute('aria-busy', 'false');
        await expect.poll(() => tilePx(page)).toBeCloseTo(side / WORLD_ZOOM_OUT_TILES, 0);
        await expect.poll(playerOnScreen).toBe(true);
        await page.mouse.move(centre.x, centre.y);
        for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, -200); await page.waitForTimeout(50); }
        await expect.poll(() => tilePx(page)).toBeCloseTo(base * WORLD_ZOOM_IN, 0);
        await page.screenshot({ path: info.outputPath('zoomed-in.png') });
        // The zoom is kept for the next visit.
        await expect.poll(() => page.evaluate(() => Number(localStorage.getItem('sj:world-zoom')))).toBeCloseTo(WORLD_ZOOM_IN, 2);
    } else {
        const cdp = await context.newCDPSession(page);
        const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) =>
            cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id })) });
        // Pinch the fingers together: out to the farthest zoom.
        let spread = side * .4;
        await touch('touchStart', [{ x: centre.x - spread / 2, y: centre.y }, { x: centre.x + spread / 2, y: centre.y }]);
        for (; spread > side * .08; spread *= .85) {
            await touch('touchMove', [{ x: centre.x - spread / 2, y: centre.y }, { x: centre.x + spread / 2, y: centre.y }]);
            await page.waitForTimeout(16);
        }
        await touch('touchEnd', []);
        // One of these fingers lands on the village entrance: a pinch over a landmark still zooms, and does not enter it.
        await expect(page.locator('.continuous-world-map')).toBeVisible();
        await expect.poll(() => tilePx(page)).toBeCloseTo(side / WORLD_ZOOM_OUT_TILES, 0);
        await expect.poll(playerOnScreen).toBe(true);
        await page.screenshot({ path: info.outputPath('pinched-out.png') });
        // Spread them apart: in, a little past the default.
        spread = side * .1;
        await touch('touchStart', [{ x: centre.x - spread / 2, y: centre.y }, { x: centre.x + spread / 2, y: centre.y }]);
        for (; spread < side * .8; spread *= 1.15) {
            await touch('touchMove', [{ x: centre.x - spread / 2, y: centre.y }, { x: centre.x + spread / 2, y: centre.y }]);
            await page.waitForTimeout(16);
        }
        await touch('touchEnd', []);
        await expect.poll(() => tilePx(page)).toBeCloseTo(base * WORLD_ZOOM_IN, 0);
        await page.screenshot({ path: info.outputPath('pinched-in.png') });

        // After a pinch, a plain one-finger drag on bare terrain still steers, and stops on lift.
        const size = await tilePx(page);
        const bare = await page.evaluate(() => {
            const c = document.querySelector('.continuous-world-map > canvas')!.getBoundingClientRect();
            for (let fy = .15; fy < .9; fy += .05) for (let fx = .3; fx < .9; fx += .05) {
                const x = c.left + c.width * fx, y = c.top + c.height * fy;
                if (document.elementFromPoint(x, y)?.matches('.continuous-world-map > canvas')) return { x, y };
            }
            return null;
        });
        expect(bare, 'bare terrain to drag on').not.toBeNull();
        // Whichever way is open: the painted ground decides what stands beside the player.
        let steered = false;
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, 1], [0, -1]]) {
            const before = await worldPoint(page);
            await touch('touchStart', [bare!]);
            await touch('touchMove', [{ x: bare!.x + dx * 40, y: bare!.y + dy * 40 }]);
            steered = await expect.poll(async () => { const at = await worldPoint(page); return (at.x - before.x) * dx + (at.y - before.y) * dy; }, { timeout: 4_000 })
                .toBeGreaterThan(.08).then(() => true, () => false);
            await touch('touchEnd', []);
            if (steered) break;
        }
        expect(steered, 'a drag steers the player').toBe(true);
        await page.waitForTimeout(1500);
        const dragStop = await worldPoint(page);
        await page.waitForTimeout(600);
        expect(await worldPoint(page)).toEqual(dragStop);

        // Hold a finger a few tiles off the player: they keep walking toward it until it lifts.
        let walkedTo: { x: number; y: number } | null = null;
        for (const angle of [0, 4, 2, 6, 1, 3, 5, 7].map(step => step * Math.PI / 4)) {
            const self = (await page.locator('[data-world-self]').boundingBox())!;
            const finger = { x: self.x + self.width / 2 + Math.cos(angle) * size * 2, y: self.y + self.height + Math.sin(angle) * size * 2 };
            // Only bare terrain walks: a landmark under the finger is a tap on it, and the HUD is not the map.
            if (!await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.matches('.continuous-world-map > canvas') ?? false, finger)) continue;
            const start = await worldPoint(page);
            await touch('touchStart', [finger]);
            // Still walking well after the 280 ms hold kicks in, with the finger never moved.
            await page.waitForTimeout(700);
            const early = await worldPoint(page);
            await page.waitForTimeout(500);
            const during = await worldPoint(page);
            await touch('touchEnd', []);
            const moved = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
            if (moved(early, start) > .2 && moved(during, early) > .2) { walkedTo = during; break; }
            await page.waitForTimeout(800);
        }
        expect(walkedTo, 'holding a finger kept the player walking').not.toBeNull();
        // Lifting stops them: no tap destination is chosen.
        await page.waitForTimeout(1200);
        const settled = await worldPoint(page);
        await page.waitForTimeout(800);
        expect(await worldPoint(page)).toEqual(settled);
        await page.screenshot({ path: info.outputPath('held-walk.png') });
    }
    expect(errors).toEqual([]);
});
