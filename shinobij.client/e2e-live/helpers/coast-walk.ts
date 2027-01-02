import { expect, type Page } from '@playwright/test';
import { coastWalkSpace } from '../../../api/_coast-walk-space';
import { coastLayout } from '../../../shared/coast-world';
import type { CoastExit } from '../../../shared/coast-world-rules';
import { pathInMask } from '../../../shared/sector-walk-mask';

async function widenMap(page: Page) {
    // Pinch out to the full sector so edge trailheads fit on a phone.
    const canvas = page.locator('.continuous-world-map > canvas[tabindex]');
    const box = (await canvas.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    try {
        for (const spread of [.4, .32, .24, .16, .08]) {
            await cdp.send('Input.dispatchTouchEvent', {
                type: spread === .4 ? 'touchStart' : 'touchMove',
                touchPoints: [-1, 1].map((sign, id) => ({
                    id, x: box.x + box.width * (.5 + sign * spread / 2), y: box.y + box.height / 2,
                })),
            });
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await expect.poll(() => page.evaluate(() => Number(localStorage.getItem('sj:world-zoom') ?? 1))).toBeLessThan(1);
    } finally { await cdp.detach(); }
}

/** Walk to the painted road end using only ground currently visible to a player. */
export async function takeCoastTrail(page: Page, fromTile: number, exit: CoastExit, touch: boolean) {
    const layout = coastLayout(exit.sector)!;
    const path = pathInMask(layout.mask, fromTile, exit.tile)!;
    const chunk = coastWalkSpace.chunks.find(entry => entry.sector === exit.sector)!;
    const board = page.locator('.continuous-world-map');
    const canvas = board.locator('> canvas[tabindex]');
    const approaches = Object.values(layout.sites).map(site => site.approach);
    const label = 'Follow the ' + exit.direction + ' trail to ' + coastLayout(exit.destinationSector)!.name;
    await canvas.scrollIntoViewIfNeeded();
    let start = 0;
    let widened = false;
    while (start < path.length) {
        // A resident can temporarily stand on the road. Pick a patch of ground
        // or a visible part of this trailhead that will actually receive the tap.
        const target = await page.waitForFunction(input => {
            const map = document.querySelector('.continuous-world-map')!;
            const exitButton = [...map.querySelectorAll<HTMLButtonElement>('.coast-trail')]
                .find(button => button.title === input.label && !button.disabled);
            if (!exitButton) return null;
            const floor = exitButton.closest('.continuous-world-chunk')!.getBoundingClientRect();
            const rect = exitButton.getBoundingClientRect();
            const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
            if (document.elementFromPoint(x, y) === exitButton) {
                const i = input.path.length - 1;
                return { x, y, i, tile: input.path[i], trail: true };
            }
            const terrain = map.querySelector('canvas[tabindex]');
            const cell = floor.width / 12;
            const patrols = [...map.querySelectorAll('.coast-patrol')].map(button => button.getBoundingClientRect());
            for (let i = input.path.length - 1; i >= input.start; i--) {
                const tile = input.path[i], trail = i === input.path.length - 1;
                if (!trail && (i === 0 || input.approaches.includes(tile))) continue;
                for (const [dx, dy] of [[.5,.5],[.28,.32],[.72,.68],[.28,.68],[.72,.32]]) {
                    const x = floor.left + (tile % 12 + dx) * cell;
                    const y = floor.top + (Math.floor(tile / 12) + dy) * cell;
                    // Leave room for a moving patrol between aiming and touching the glass.
                    // Chromium also adjusts a finger contact toward nearby controls.
                    if (!trail && patrols.some(r => Math.hypot(Math.max(r.left - x, 0, x - r.right),
                        Math.max(r.top - y, 0, y - r.bottom)) < cell * .48)) continue;
                    const hit = (px: number, py: number) => {
                        const el = document.elementFromPoint(px, py);
                        return trail ? el?.closest('button')?.title === input.label : el === terrain;
                    };
                    // Zooming out can make an entire trail button narrower than 18px.
                    const pad = input.touch ? (trail ? Math.min(9, cell * .28) : 12) : 3;
                    if ([[0,0], [-pad,0], [pad,0], [0,-pad], [0,pad], [-pad,-pad], [pad,pad], [-pad,pad], [pad,-pad]].every(([a,b]) => hit(x+a,y+b))) {
                        return { x, y, i, tile, trail };
                    }
                }
            }
            return null;
        }, { path, start, label, approaches, touch }, { timeout: 30_000 }).catch(async error => {
            if (widened || !touch || error.name !== 'TimeoutError' || page.context().browser()?.browserType().name() !== 'chromium') throw error;
            await widenMap(page);
            widened = true;
            return null;
        });
        if (!target) continue;
        const point = (await target.jsonValue())!;
        await target.dispose();
        if (touch) await page.touchscreen.tap(point.x, point.y);
        else await page.mouse.click(point.x, point.y);
        if (point.trail) return;
        const x = chunk.x + point.tile % 12 + .5, y = chunk.y + Math.floor(point.tile / 12) + .5;
        // A touch beside the trailhead can activate it directly. The caller
        // checks the destination sector and saved arrival tile after crossing.
        const destination = String(exit.destinationSector);
        await expect.poll(() => canvas.evaluate((el, dest) =>
            el.getAttribute('data-world-sector') === dest.destination || Math.hypot(
                Number(el.getAttribute('data-world-x')) - dest.x, Number(el.getAttribute('data-world-y')) - dest.y
            ) < .1, { x, y, destination }), { message: 'Walk onto tile ' + point.tile + ' or cross to ' + destination }).toBe(true);
        if (await canvas.getAttribute('data-world-sector') === destination) return;
        start = point.i + 1;
    }
}
