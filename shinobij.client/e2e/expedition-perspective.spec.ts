import { test, expect, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import { questRift, riftFoe } from '../../shared/rift-guardians';
import { hollowRifts } from '../src/data/hollow-rifts';
import { siegeHash } from '../../shared/stronghold-siege';
import { strongholdIndex, STRONGHOLD_SPAWN, STRONGHOLD_VAULT } from '../../shared/sector-stronghold';

async function visit(page: Page, query: string, theme: string) {
    await page.goto('/e2e/fixtures/expedition.html?' + query);
    const viewport = page.locator('[data-scene="' + theme + '"]');
    const surface = viewport.locator('canvas.scene-surface');
    // The first isolated route also starts Vite's on-demand client compilation.
    await expect(surface).toHaveAttribute('data-material', 'slate', { timeout: 45_000 });
    // The Drowned Prison paints from its own water and stone, without the
    // ornament sheet that furnishes the other underground environments.
    if (theme === 'prison') await expect(surface).toHaveClass(/prison-terrain/);
    else await expect(surface).toHaveAttribute('data-fittings', 'ready');
    await viewport.scrollIntoViewIfNeeded();
    await expect(surface).toHaveCSS('pointer-events', 'none');
    expect(await surface.evaluate((el: HTMLCanvasElement) => el.width * el.height)).toBeLessThan(3_210_000);
    return viewport;
}

async function feet(actor: Locator, tile: Locator) {
    await expect.poll(async () => {
        const [a, b] = await Promise.all([actor.boundingBox(), tile.boundingBox()]);
        return !a || !b ? Infinity : Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height - b.y - b.height / 2);
    }).toBeLessThan(2);
}

// Sample actual screen coordinates. A normal locator.click() can otherwise
// hide the problem by searching for an uncovered corner of a covered tile.
async function floorHits(viewport: Locator, selector: string) {
    await expect.poll(() => viewport.evaluate((view, cells) => {
        const r = view.getBoundingClientRect();
        let checked = 0;
        const missed: string[] = [];
        for (const cell of view.querySelectorAll(cells)) {
            const rect = cell.getBoundingClientRect();
            const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
            if (x < Math.max(0, r.left) + 2 || x > Math.min(innerWidth, r.right) - 2 ||
                y < Math.max(0, r.top) + 2 || y > Math.min(innerHeight, r.bottom) - 2) continue;
            const target = document.elementFromPoint(x, y);
            if (!cell.contains(target)) missed.push(cell.getAttribute('aria-label') ?? cell.tagName);
            checked++;
        }
        return checked < 5 ? ['too few visible targets'] : missed;
    }, selector)).toEqual([]);
}

test('Three-quarter tour restores a listed room and ignores unknown choices', async ({ page }) => {
    const fixture = '/e2e/fixtures/expedition.html';
    await page.goto(fixture + '#seat=earth&secret');
    const menu = page.getByRole('combobox', { name: 'Visit an area' });
    const frame = page.locator('iframe[title="Underground walk-through"]');
    await expect(menu).toHaveValue('seat=earth&secret');
    await expect(frame).toHaveAttribute('src', './expedition.html?seat=earth&secret');

    await menu.selectOption({ label: 'The Drowned Prison' });
    await expect(page).toHaveURL(/#intake&route$/);
    await expect(frame).toHaveAttribute('src', './expedition.html?intake&route');
    await expect(frame.contentFrame().locator('[data-scene="prison"]')).toBeVisible({ timeout: 45_000 });
    await menu.evaluate((select: HTMLSelectElement) => {
        select.add(new Option('Unlisted room', 'seat=unlisted'));
        select.value = 'seat=unlisted';
        select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(frame).toHaveAttribute('src', './expedition.html?intake&route');
    await expect(page).toHaveURL(/#intake&route$/);
    await page.getByRole('button', { name: 'Restart', exact: true }).click();
    await expect(frame).toHaveAttribute('src', './expedition.html?intake&route');

    await page.goto(fixture + '?tour#unlisted');
    await expect(menu).toHaveValue('fort&starter=one&siege&vault&open');
    await expect(frame).toHaveAttribute('src', './expedition.html?fort&starter=one&siege&vault&open');
});

test('Three-quarter movement arrows match their steps and stay distinct from forfeit', async ({ page }, info) => {
    test.setTimeout(120_000);
    await page.goto('/e2e/fixtures/hollow-gate-consumable.html?modelNpc=bandit&prison=1');
    const pad = page.getByRole('group', { name: 'Movement controls', exact: true });
    const exit = page.getByRole('button', { name: 'Emergency forfeit', exact: true });
    await expect(pad).toBeVisible({ timeout: 45_000 });
    const checkPad = async () => {
        await expect(pad.getByRole('button')).toHaveCount(4);
        const arrows = await pad.getByRole('button').evaluateAll(buttons => buttons.map(button => {
            const box = button.getBoundingClientRect();
            const matrix = button.querySelector('path')!.getCTM()!;
            return [button.getAttribute('aria-label'), Math.sign(matrix.a), Math.sign(matrix.b),
                box.width >= 44 && box.height >= 44 && box.left >= 0 && box.right <= innerWidth + 1];
        }));
        expect(arrows).toEqual([
            ['Move left', -1, -1, true], ['Move up', 1, -1, true],
            ['Move down', -1, 1, true], ['Move right', 1, 1, true],
        ]);
    };
    await checkPad();
    await expect(exit).toBeEnabled();
    await expect(exit).toHaveCSS('border-image-source', 'none');
    for (const [direction, x, y] of [['left', 2, 4], ['up', 2, 3], ['down', 2, 4], ['right', 3, 4]] as const) {
        const button = pad.getByRole('button', { name: 'Move ' + direction });
        if (info.project.use.hasTouch) await button.tap();
        else await button.click();
        const current = page.locator('.hg-cell[aria-current=location]');
        await expect(current).toHaveAttribute('aria-colindex', String(x));
        await expect(current).toHaveAttribute('aria-rowindex', String(y));
    }
    const controls = page.locator('.hg-controls');
    await controls.screenshot({ path: info.outputPath('movement.png') });
    await page.setViewportSize({ width: 320, height: 568 });
    await checkPad();
    const box = await exit.boundingBox();
    const steps = await pad.boundingBox();
    expect(box && steps && box.width >= 44 && box.height >= 44 && box.x + box.width <= 321 &&
        (box.x >= steps.x + steps.width + 4 || box.y >= steps.y + steps.height + 4)).toBeTruthy();
    await controls.screenshot({ path: info.outputPath('movement-small.png') });
    await visit(page, 'fort&starter=two', 'fortress');
    await checkPad();
});

test('Three-quarter bridges keep both feet on the approach when returning through a north or west door', async ({ page }, info) => {
    test.setTimeout(90_000);
    for (const west of [false, true]) {
        const view = await visit(page, 'intake&focus=passage' + (west ? '&west' : ''), 'prison');
        const player = view.locator('.hg-avatar[data-runner]');
        const here = view.locator('.hg-cell[aria-current="location"]');
        const axis = west ? 'aria-colindex' : 'aria-rowindex';
        const start = Number(await here.getAttribute(axis));
        expect(start).toBeGreaterThan(0);
        await expect(player.locator('.expedition-actor')).toHaveAttribute('data-ready', 'true');
        await feet(player, here);
        await view.screenshot({ path: info.outputPath(west ? 'west-bridge.png' : 'north-bridge.png') });
        await page.getByRole('button', { name: west ? 'Move right' : 'Move down', exact: true }).click();
        await expect(here).toHaveAttribute(axis, String(start + 1));
        await feet(player, here);
        await page.getByRole('button', { name: west ? 'Move left' : 'Move up', exact: true }).click();
        await expect(here).toHaveAttribute(axis, String(start));
        await feet(player, here);
        await expect(player).toBeInViewport({ ratio: .95 });
    }
});

for (const [query, scene] of [['intake', 'prison'], ['depth=6', 'reliquary'], ['depth=11', 'ossuary'],
    ['depth=16', 'abyss'], ['rift=gate-heir&depth=3', 'rift']] as const) {
    test('Three-quarter short phones keep patrol timing, at-risk loot and all five controls in reach after rotation · ' + scene, async ({ page }, info) => {
        test.setTimeout(120_000);
        await page.setViewportSize({ width: 390, height: 844 });
        const room = await visit(page, query + '&risk', scene);
        const watch = page.locator('.hg-watch details');
        await expect(watch.locator('span')).toBeVisible();
        for (const [width, height] of [[568, 320], [320, 568]] as const) {
            await page.setViewportSize({ width, height });
            await expect(watch.locator('span')).toBeHidden();
            await page.evaluate(async () => { await document.fonts.ready; window.scrollTo(0, 0); });
            const actions = page.locator('.hg-controls button');
            await expect(actions).toHaveCount(5);
            await expect.poll(() => actions.evaluateAll(buttons => buttons.flatMap(button => {
                const b = button.getBoundingClientRect();
                const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
                return b.left >= 0 && b.right <= innerWidth + 1 && b.top >= 0 && b.bottom <= innerHeight + 1 &&
                    b.width >= 44 && b.height >= 44 && button.contains(hit) ? [] : [button.outerHTML.slice(0, 60)];
            })), { message: scene + ' controls at ' + width }).toEqual([]);
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
            expect(Math.round((await room.boundingBox())!.height)).toBeGreaterThanOrEqual(width === 320 ? 250 : 210);
            for (const count of await page.locator('.hg-resource b').all()) {
                await expect(count).toBeInViewport({ ratio: 0.99 });
                expect(await count.evaluate(el => {
                    const b = el.getBoundingClientRect();
                    const map = document.querySelector('.hg-viewport')!.getBoundingClientRect();
                    return b.right <= map.left || b.bottom <= map.top;
                })).toBeTruthy();
            }
            await expect(page.locator('.hg-resource-risk')).toBeInViewport({ ratio: 0.99 });
            await expect(page.getByText(/AMBUSH IMMINENT/)).toBeInViewport({ ratio: 0.99 });
            await expect(watch.locator('summary')).toBeInViewport({ ratio: 0.99 });
            await expect(room.locator('.hg-avatar[data-runner]')).toBeInViewport({ ratio: 0.95 });
            if (scene === 'prison') await page.screenshot({ path: info.outputPath('prison-risk-' + width + '.png') });
        }
        await watch.locator('summary').click();
        await expect(watch.locator('span')).toBeVisible();
        await watch.locator('summary').click();
        await page.locator('.hg-sidepanel > summary').click();
        await expect(page.locator('.hg-expedition-journal')).toBeVisible();
    });
}

test('Three-quarter stronghold follows a step, preserves fog on overview and respects the Anbu window', async ({ page }, info) => {
    test.setTimeout(150_000);
    const room = await visit(page, 'fort&starter=one', 'fortress');
    const self = room.locator('.stronghold-player .stronghold-avatar');
    await feet(self, room.locator('.stronghold-tile[data-tile="' + STRONGHOLD_SPAWN + '"]'));
    await expect(room.locator('.stronghold-hush')).toHaveCount(0);
    await floorHits(room, '.stronghold-tile[role=button]');
    const step = room.locator('[data-tile="' + (STRONGHOLD_SPAWN + 1) + '"].stronghold-tile');
    if (info.project.use.hasTouch) await step.tap();
    else await step.click();
    await feet(self, step);
    const zoom = room.locator('.stronghold-zoom');
    await zoom.click();
    await expect(zoom).toHaveAttribute('aria-pressed', 'true');
    await expect(room.locator('.scene-surface')).toHaveAttribute('data-rooms', '1');
    await expect(room.locator('.stronghold-hush')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Move down' })).toBeDisabled();
    if (info.project.use.hasTouch) {
        await expect(room.locator('[data-landmark=entry]')).toBeInViewport();
        await expect(room.locator('[data-landmark=vault]')).toHaveCount(0);
    }
    const single = Number(await room.locator('.stronghold-map').getAttribute('data-tile-size'));
    expect(single).toBeGreaterThan(28);
    await zoom.click();
    await expect(zoom).toHaveAttribute('aria-pressed', 'false');
    await visit(page, 'fort&starter=one&chart', 'fortress');
    await zoom.click();
    await expect(room.locator('.scene-surface')).toHaveAttribute('data-rooms', '12');
    await expect(room.locator('.stronghold-player')).toBeInViewport();
    expect(Number(await room.locator('.stronghold-map').getAttribute('data-tile-size'))).toBeLessThan(single);
    if (info.project.use.hasTouch) {
        await expect(room.locator('[data-landmark=vault]')).toBeInViewport({ ratio: .99 });
        await expect(room.locator('[data-landmark=entry]')).toBeInViewport({ ratio: .99 });
    }
    await room.screenshot({ path: info.outputPath('fortress-map.png') });
    await visit(page, 'fort&starter=one&sector=99', 'obsidian');
    await expect(page.locator('.stronghold-hush')).toHaveCount(0);
    const obsidian = await visit(page, 'fort&starter=one&sector=99&vault', 'obsidian');
    const altar = obsidian.getByRole('button', { name: /^Blood Altar,/ });
    await expect(altar.locator('.stronghold-altar')).toBeInViewport({ ratio: .96 });
    await expect(altar.locator('[data-actor=blood-altar][data-ready]')).toBeInViewport({ ratio: .96 });
    await expect(obsidian.locator('.stronghold-seal, .stronghold-hush')).toHaveCount(0);
    const siege = await visit(page, 'fort&starter=one&siege&vault', 'siege');
    const vault = siege.locator('.stronghold-tile[data-tile="' + STRONGHOLD_VAULT + '"]');
    await expect(vault).toHaveClass(/is-wall/);
    await expect(vault).toHaveRole('img');
    await expect(vault).toHaveAccessibleName('Sealed · 0/3 infiltrations');
    await expect(vault.locator('[data-actor=vault-seal][data-ready]')).toBeInViewport({ ratio: .96 });
    await expect(siege.locator('[data-actor$="-defender"]')).toHaveCount(0);
    await expect(siege.locator('.stronghold-hush')).toHaveCount(0);
    await visit(page, 'fort&starter=one&siege&vault&open', 'siege');
    await expect(vault.locator('.stronghold-seal')).toHaveCount(0);
    const defender = vault.locator('img.stronghold-hush');
    await expect(defender).toBeVisible();
    await feet(defender, vault);
    await feet(vault.locator('[data-actor=moonshadow-defender][data-ready]'), vault);
    await floorHits(siege, '.stronghold-tile[role=button]');
    await siege.screenshot({ path: info.outputPath('garrison.png') });
    await vault.click();
    await expect(page.locator('body')).toHaveAttribute('data-challenge', 'true');
});

test('Three-quarter stronghold conceals the Anbu at twelve hours even if presence polls stall', async ({ page }) => {
    await page.clock.install();
    const room = await visit(page, 'fort&starter=one&siege&vault&open&offline', 'siege');
    const guard = room.locator('.stronghold-hush');
    await expect(guard).toBeVisible();
    await page.clock.fastForward('11:59:00');
    await expect(guard).toBeVisible();
    await page.clock.fastForward(61_000);
    await expect(guard).toHaveCount(0);
    await expect(room.locator('.stronghold-seal')).toBeVisible();
    await expect(page.locator('.siege-banner')).toContainText('Waiting for new orders');
    await expect(page.getByRole('button', { name: 'Orders', exact: true })).toHaveCount(0);
});

test('Three-quarter courier rescue opens on the cell and follows accepted steps, including around a bend', async ({ page }, info) => {
    const scene = await visit(page, 'fort&starter=one&siege&mission=4&stage=1', 'siege');
    const cell = scene.getByRole('button', { name: /Inspect Courier/ });
    await expect(cell).toBeInViewport();
    await expect(cell.locator('img')).toHaveAttribute('src', '/underground/war-cell-v1.webp');
    await floorHits(scene, '.stronghold-tile[role=button]');
    const courier = scene.getByRole('img', { name: 'Rescued courier' });
    await expect(courier).toHaveCount(0);
    await cell.click();
    const orders = page.locator('.siege-orders');
    await expect(orders).toContainText('Release the courier');
    await orders.locator('.siege-marks button').nth(siegeHash('preview-order') % 4).click();
    await expect(orders).toContainText('without entering the Armory');
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await expect(page.getByText('Courier in tow · Avoid the Armory')).toBeVisible();
    await expect(courier.locator('[data-actor=war-courier] .actor-stride[data-ready]')).toHaveCount(1);
    await expect(courier.locator('[data-actor=war-courier][data-ready]')).toBeInViewport();
    const at = (tile: number) => scene.locator('.stronghold-tile[data-tile="' + tile + '"]');
    const start = strongholdIndex(5, 18);
    const player = scene.locator('.stronghold-player .stronghold-avatar');
    await feet(player, at(start));
    await feet(courier.locator('.stronghold-avatar'), at(start - 1));
    await at(start + 2).click();
    await feet(player, at(start + 2));
    await feet(courier.locator('.stronghold-avatar'), at(start + 1));
    await page.keyboard.press('ArrowUp');
    await feet(player, at(start + 2 - 37));
    await feet(courier.locator('.stronghold-avatar'), at(start + 2));
    await scene.screenshot({ path: info.outputPath('escort.png') });
    await scene.locator('.stronghold-zoom').click();
    await expect(courier).toHaveCount(0);
    await scene.locator('.stronghold-zoom').click();
    await feet(courier.locator('.stronghold-avatar'), at(start + 2));
    await page.getByRole('button', { name: 'Orders', exact: true }).click();
    await orders.getByRole('button', { name: 'Abandon order' }).click();
    await orders.getByRole('button', { name: 'Keep order' }).click();
    await expect(courier).toHaveCount(1);
    await orders.getByRole('button', { name: 'Abandon order' }).click();
    await orders.getByRole('button', { name: 'Give up order' }).click();
    await expect(courier).toHaveCount(0);
    await expect(orders).toHaveCount(0);
});

test('Three-quarter courier holds position after a refusal and disappears after a confirmed alarm', async ({ page }) => {
    const start = strongholdIndex(5, 18);
    const query = 'fort&starter=two&siege&mission=4&stage=2&at=' + start;
    const scene = await visit(page, query + '&denyStep', 'siege');
    const courier = scene.locator('.stronghold-courier');
    await expect(courier).toHaveAttribute('data-tile', String(start - 1));
    const next = scene.locator('.stronghold-tile[data-tile="' + (start + 1) + '"]');
    await next.click();
    await expect(scene.locator('.stronghold-tile[data-tile="' + start + '"]')).not.toHaveAttribute('role', 'button');
    await expect(courier).toHaveAttribute('data-tile', String(start - 1));
    await visit(page, query + '&alerted', 'siege');
    await expect(courier).toHaveCount(0);
    await expect(page.getByText('Alarm raised · Regroup in Orders')).toBeVisible();
    await expect(scene.locator('.stronghold-order-site')).toHaveCount(0);
});

test('Three-quarter alarm timing warns before a doomed run, even on a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const query = 'fort&starter=one&siege&mission=5&stage=1';
    const scene = await visit(page, query + '&threat=80', 'siege');
    const bell = scene.getByRole('button', { name: /Inspect Alarm bell/ });
    const orders = page.locator('.siege-orders');
    await expect(page.locator('.siege-banner small')).toBeVisible();
    await bell.click();
    await expect(orders).toContainText('4 quiet steps left');
    await expect(orders).toContainText('Defeat the next patrol before silencing');
    await expect(orders.locator('.siege-marks button:disabled')).toHaveCount(4);
    await expect(orders.getByRole('button', { name: 'Abandon order' })).toBeInViewport();
    await visit(page, query, 'siege');
    await bell.click();
    await orders.locator('.siege-marks button').nth(siegeHash('preview-order') % 4).click();
    await expect(orders).toContainText('24 quiet steps left');
    await page.getByRole('button', { name: 'Close dialog' }).click();
    const counter = page.locator('.siege-banner .siege-clock');
    await expect(counter).toBeInViewport();
    await expect(counter).toContainText('24 quiet steps left');
    await page.keyboard.press('ArrowLeft');
    await expect(counter).toContainText('23 quiet steps left');
    await expect(page.locator('.siege-banner')).toContainText('War Archives');
    await expect(scene.locator('.stronghold-order-site')).toHaveCount(0);
});

test('Three-quarter Catacombs keeps party feet, boss and travel targets on their tiles', async ({ page }, info) => {
    test.setTimeout(120_000);
    for (const [query, palette] of [['1', 'gallery'], ['3', 'charnel'], ['5&boss', 'deep']]) {
        const room = await visit(page, 'catacombs=' + query, palette);
        const player = room.locator('.hg-avatar:not(.hg-wanderer)').last();
        const mate = room.locator('.hg-avatar').filter({ hasText: 'Yuri' });
        const here = room.locator('[aria-current=location]');
        await feet(player, here);
        await expect(mate).toBeInViewport();
        if (palette === 'gallery') {
            // All three enter on the same tile. The centre is still the
            // player's origin, and each name and figure remains distinct.
            const allies = room.locator('.hg-avatar[data-flank]');
            await expect(allies).toHaveCount(2);
            const [left, right] = await allies.evaluateAll(nodes => nodes.map(n => {
                const box = n.getBoundingClientRect();
                const label = n.querySelector('.hg-avatar-label')!.getBoundingClientRect();
                return { x: box.x + box.width / 2, nameLeft: label.left, nameRight: label.right };
            }));
            const hero = await player.boundingBox();
            expect(left!.x).toBeLessThan(hero!.x + hero!.width / 4);
            expect(right!.x).toBeGreaterThan(hero!.x + hero!.width * .75);
            expect(left!.nameRight).toBeLessThan(right!.nameLeft);
        }
        await floorHits(room, '.hg-clickable');
        if (palette === 'deep') {
            const boss = room.locator('.hg-cell:has(.catacombs-boss)');
            await expect(boss).toHaveAccessibleName(/Doorless King/);
            await expect(boss.locator('[data-actor=catacombs-doorless-king][data-ready]')).toBeInViewport({ ratio: .98 });
            const name = await boss.locator('.hg-cave-waypoint').boundingBox();
            const figure = await boss.locator('.expedition-actor[data-ready]').boundingBox();
            const target = await boss.boundingBox();
            expect(name!.y + name!.height).toBeLessThan(figure!.y + 4);
            expect(Math.abs(figure!.x + figure!.width / 2 - target!.x - target!.width / 2)).toBeLessThan(2);
            await room.screenshot({ path: info.outputPath('king.png') });
            if (info.project.use.hasTouch) await boss.tap();
            else await boss.click();
            await expect(boss).toHaveAttribute('aria-current', 'location');
            await expect(page.getByTestId('catacombs-boss-call')).toBeVisible();
            await feet(player, boss);
        } else {
            const x = Number(await here.getAttribute('aria-colindex'));
            const y = Number(await here.getAttribute('aria-rowindex'));
            const next = room.locator(`.hg-cell[aria-rowindex="${y}"][aria-colindex="${x + 1}"]`);
            await next.click();
            await expect(next).toHaveAttribute('aria-current', 'location');
            await feet(player, next);
            await room.locator('.scene-zoom').click();
            await expect(room.locator('.scene-zoom')).toHaveAccessibleName('Zoom in on chamber');
            await feet(player, next);
        }
    }
});

test('Three-quarter Catacombs inscriptions require both confirmed stairs and guide a party through visible ground', async ({ page }, info) => {
    test.setTimeout(140_000);
    for (const [floor, theme] of [[1, 'gallery'], [3, 'charnel'], [5, 'deep']] as const) {
        const view = await visit(page, 'catacombs=' + floor + '&readings=1', theme);
        const book = page.locator('.catacombs-inscriptions');
        const heading = book.locator('summary');
        const plate = view.locator('[data-reading=marked]').first();
        await expect(heading).toContainText('1/2');
        await expect(plate).toBeInViewport({ ratio: .95 });
        await expect(view.locator('.catacombs-trace')).toHaveCount(0);
        await view.locator('.hg-cell:has([data-reading=marked])').first().click();
        await expect(heading).toContainText('2/2');
        await expect(view.locator('[aria-current] [data-reading=read]')).toBeVisible();
        await heading.click();
        const tablets = book.locator('.catacombs-tablets');
        await expect(tablets.getByRole('button')).toHaveCount(4);
        await expect(tablets.locator('[data-sign=Heron]')).toHaveCSS('background-image', /trials\/tablets-v1\.webp/);
        const positions = await tablets.locator('[data-sign]').evaluateAll(icons => icons.map(icon => getComputedStyle(icon).backgroundPosition));
        expect(new Set(positions).size).toBe(4);
        // Solve entirely from the two clues shown to the player.
        const text = await book.innerText();
        const rules = Array.from(text.matchAll(/(\w+) follows (\w+) immediately|(\w+) comes before (\w+)|One tablet sits between (\w+) and (\w+)/g));
        const orders = (names: string[]): string[][] => names.length
            ? names.flatMap(s => orders(names.filter(n => n !== s)).map(rest => [s, ...rest])) : [[]];
        const answers = orders(await tablets.getByRole('button').allInnerTexts()).filter(row => rules.every(m =>
            m[1] ? row.indexOf(m[1]) === row.indexOf(m[2]!) + 1 : m[3] ? row.indexOf(m[3]) < row.indexOf(m[4]!)
                : Math.abs(row.indexOf(m[5]!) - row.indexOf(m[6]!)) === 2));
        expect(answers).toHaveLength(1);
        const signs = answers[0]!;
        const select = (name: string) => tablets.getByRole('button', { name, exact: true }).click();
        if (floor === 3) {
            for (const sign of signs.slice().reverse()) await select(sign);
            await expect(book.getByRole('status')).toContainText('Out of order');
            await expect(view.locator('.catacombs-trace')).toHaveCount(0);
            const placed = book.getByRole('group', { name: 'Tablet order' }).getByRole('button');
            await placed.first().click();
            await placed.last().click();
            await expect(placed.first()).toContainText(signs[0]!);
            await expect(placed.first().locator('i')).toHaveAttribute('data-sign', signs[0]!);
            await expect(tablets.locator('[data-sign=Heron]')).toHaveCSS('background-image', /catacombs-tablets-v1\.webp/);
            await book.getByRole('button', { name: 'Undo' }).click();
            await expect(placed.first()).toContainText(signs[3]!);
            await expect(placed.last()).toContainText(signs[0]!);
            await book.getByRole('button', { name: 'Undo' }).click();
            await expect(tablets.locator('button:disabled')).toHaveCount(3);
            await book.getByRole('button', { name: 'Reset' }).click();
        }
        if (floor === 5) {
            for (const index of [1, 0, 2, 3]) await select(signs[index]!);
            await expect(book.locator('[data-fits=false]').first()).toBeVisible();
            const slots = book.getByRole('group', { name: 'Tablet order' }).getByRole('button');
            await slots.nth(1).click();
            await expect(book.getByRole('status')).toContainText('Swap');
            await slots.first().click();
        } else for (const sign of signs) await select(sign);
        await expect(heading).toContainText('steps away');
        await expect(book).not.toHaveAttribute('open', '');
        const arrow = view.locator('.catacombs-trace').first();
        await expect(arrow).toBeInViewport();
        await expect(arrow).toHaveCSS('pointer-events', 'none');
        await expect(view.locator('.hg-dim .catacombs-trace')).toHaveCount(0);
        await view.scrollIntoViewIfNeeded();
        await floorHits(view, '.hg-cell.hg-clickable');
        await view.screenshot({ path: info.outputPath('bearing-' + theme + '.png') });
        await heading.click();
        const other = book.locator('button[aria-pressed=false]');
        const name = await other.innerText();
        await other.click();
        await expect(heading).toContainText(name);
        await heading.click();
        await book.getByRole('button', { name: 'Hide trail' }).click();
        await expect(view.locator('.catacombs-trace')).toHaveCount(0);
        await expect(heading).toContainText('Boss bearings');
    }
});

test('Three-quarter Catacombs markers survive a refused step without giving the clue away', async ({ page }) => {
    const view = await visit(page, 'catacombs=3&readings=1&denyStep', 'charnel');
    const book = page.locator('.catacombs-inscriptions');
    const origin = await view.locator('[aria-current]').getAttribute('aria-label');
    await view.locator('.hg-cell:has([data-reading=marked])').first().click();
    await book.locator('summary').click();
    await expect(book).toContainText('1/2');
    await expect(book).toContainText('Unseen');
    await expect(view.locator('[aria-current]')).toHaveAttribute('aria-label', origin!);
    await expect(book.locator('[data-sign]')).toHaveCount(0);
});

test('Three-quarter deeper Hollow Gate and Rift floors keep separate landmarks, fog and movement', async ({ page }, info) => {
    test.setTimeout(150_000);
    for (const [query, palette] of [['depth=6', 'reliquary'], ['depth=11', 'ossuary'], ['depth=16', 'abyss'], ['rift', 'rift']]) {
        const room = await visit(page, query, palette);
        await expect(room.locator('.scene-surface')).toHaveAttribute('data-rooms', '1');
        await expect(room.locator('.hg-flood-wheel:not([data-device]), .hg-spirit:not([data-rank])')).toHaveCount(0);
        if (palette === 'rift') await expect(room.locator('.hg-flood-wheel, .hg-spirit')).toHaveCount(0);
        await expect(room.locator('.rift-breach')).toHaveCount(palette === 'rift' ? 1 : 0);
        if (palette === 'rift') {
            const energy = room.locator('.rift-energy-overlay');
            await expect(energy).toHaveCSS('pointer-events', 'none');
            await expect.poll(() => energy.locator('.rift-energy-ribbon img').evaluateAll(images =>
                images.filter(img => (img as HTMLImageElement).naturalWidth > 0).length)).toBe(3);
            // The wisps can change the centre of the image. The four corners
            // must still show the exact same masonry and sky behind them.
            const sample = async (style?: string) => sharp(await energy.screenshot({ scale: 'css', style }))
                .resize(24, 20, { fit: 'fill' }).removeAlpha().raw().toBuffer();
            const lit = await sample();
            const base = await sample('.rift-energy-overlay { opacity: 0 !important; }');
            const delta = Array.from(lit, (value, i) => Math.abs(value - base[i]!));
            const corners = delta.filter((_, i) => {
                const x = Math.floor(i / 3) % 24, y = Math.floor(i / 72);
                return (x < 3 || x >= 21) && (y < 3 || y >= 17);
            });
            expect(Math.max(...delta), 'the energy is visible').toBeGreaterThan(4);
            expect(corners.reduce((sum, n) => sum + n, 0) / corners.length, 'transparent edges').toBeLessThan(2);
            await room.screenshot({ path: info.outputPath('breach.png') });
        }
        const here = room.locator('[aria-current=location]');
        const player = room.locator('.hg-avatar:not(.hg-wanderer)').last();
        await feet(player, here);
        const x = Number(await here.getAttribute('aria-colindex'));
        const y = Number(await here.getAttribute('aria-rowindex'));
        const next = room.locator(`.hg-cell[aria-rowindex="${y}"][aria-colindex="${x + 1}"]`);
        await next.click();
        await expect(next).toHaveAttribute('aria-current', 'location');
        await feet(player, next);
    }
    const chart = await visit(page, 'rift&depth=2&chart', 'rift');
    await chart.locator('.scene-zoom').click();
    await expect.poll(async () => Number(await chart.locator('.scene-surface').getAttribute('data-rooms'))).toBeGreaterThan(1);
    await expect(chart.locator('.hg-avatar:not(.hg-wanderer)').last()).toBeInViewport();
    const keeper = chart.locator('.hg-avatar-label').filter({ hasText: 'Shrine Keeper' }).first();
    const medic = chart.locator('.hg-avatar-label').filter({ hasText: 'Wandering Medic' }).first();
    await expect.poll(async () => {
        const [a, b] = await Promise.all([keeper.boundingBox(), medic.boundingBox()]);
        return a && b && (a.y + a.height <= b.y || b.y + b.height <= a.y ||
            a.x + a.width <= b.x || b.x + b.width <= a.x);
    }).toBe(true);
});

const courts = [
    [6, 'reliquary', 'vault', 'Scales', 'coffer-guard', 'jade-lion', 'last-appraiser', 'The Last Appraiser'],
    [11, 'ossuary', 'sound', 'Chimes', 'chime-bearer', 'bell-moth', 'hushed-conductor', 'The Hushed Conductor'],
    [16, 'abyss', 'abyss', 'Tide stone', 'ink-drifter', 'tide-oracle', 'starless-abbot', 'The Starless Abbot'],
] as const;

test('Three-quarter sentries in torchlight show the correct actors, boss and ledger even before contact', async ({ page }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const [floor, theme, , , sentry, elite, boss, name] of courts) {
        for (const [focus, id] of [['battle', sentry], ['elite', elite], ['boss', boss]] as const) {
            const view = await visit(page, 'depth=' + (focus === 'boss' ? floor + 4 : floor) + '&focus=' + focus, theme);
            if (focus === 'boss') {
                const dialog = page.getByRole('dialog', { name });
                await expect(dialog.locator('.hg-boss-cinematic__art')).toHaveAttribute('src', '/underground/' + id + '-v1.webp');
                await dialog.getByRole('button', { name: 'Face the guardian' }).click();
                await view.scrollIntoViewIfNeeded();
                await expect(view.getByText(name, { exact: true })).toBeInViewport();
            }
            const actors = view.locator('[data-ready][data-actor="' + id + '"]');
            await expect(actors.first()).toBeAttached();
            await expect.poll(() => actors.evaluateAll(els => els.some(el => {
                const b = el.getBoundingClientRect();
                const scene = el.closest('[data-scene]')!.getBoundingClientRect();
                return b.top >= scene.top && b.left >= scene.left && b.right <= scene.right && b.bottom <= scene.bottom;
            }))).toBe(true);
            await expect(actors.first().locator('.actor-rest')).toHaveCSS('animation-name', /expedition-(watch|drift)/);
            await expect(view.locator('.hg-dark .hg-spirit, .hg-dim .hg-spirit, [data-actor=hollow-hound]')).toHaveCount(0);
        }
    }
});

test('Three-quarter deep devices keep labels clear and report only accepted charges including ebb timing', async ({ page }, info) => {
    test.setTimeout(160_000);
    for (const [floor, theme, region, name] of courts) {
        const view = await visit(page, 'depth=' + floor + '&focus=device', theme);
        const here = view.locator('[aria-current=location]');
        const start = view.locator('.hg-cell[aria-rowindex="' + await here.getAttribute('aria-rowindex') + '"][aria-colindex="' + await here.getAttribute('aria-colindex') + '"]');
        const site = view.locator('.hg-cell:has(.hg-flood-wheel[data-device=' + region + '])').first();
        await expect(site).toHaveAccessibleName(new RegExp(name));
        await expect(site.locator('small')).toBeInViewport();
        const label = await site.locator('small').boundingBox();
        const runner = await view.locator('.hg-avatar[data-runner] .expedition-actor').boundingBox();
        expect(label && runner && (label.y + label.height <= runner.y || runner.y + runner.height <= label.y ||
            label.x + label.width <= runner.x || runner.x + runner.width <= label.x)).toBe(true);
        const step = async (target: Locator) => {
            if (info.project.use.hasTouch) await target.tap();
            else await target.click();
            await expect(target).toHaveAttribute('aria-current', 'location');
        };
        const status = view.locator('.hg-cave-location [role=status]');
        await step(site);
        if (region === 'abyss') {
            await expect(status).toContainText('Revisit on Ebb');
            await expect(site.locator('[data-device]')).toHaveAttribute('data-spent', 'false');
            await step(start); await step(site); await step(start);
            await expect(status).toHaveText('Ebb next');
            await step(site);
        }
        await expect(site.locator('[data-device]')).toHaveAttribute('data-spent', 'true');
        await expect(status).toContainText(region === 'sound' ? 'Quiet turns · 3' : region === 'vault' ? 'Lure · 5' : 'Surge shield · 3');
        if (region === 'abyss') await expect(page.locator('.hg-forecast [data-beat=Shield]')).toHaveCount(3);
        await step(start);
        await expect(status).toContainText(region === 'sound' ? 'Quiet turns · 2' : region === 'vault' ? 'Lure · 4' : 'Surge shield · 3');
    }
    const heir = await visit(page, 'rift=gate-heir&guardian', 'rift');
    await expect(heir.locator('[data-device], .hg-spirit')).toHaveCount(0);
    await expect(heir.locator('[data-actor=rift-gate-heir]')).toHaveCount(1);
});

test('Three-quarter solo Rift sentries appear in torchlight with the quest artwork and a neutral outline', async ({ page }) => {
    test.setTimeout(210_000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const gallery = new Set<string>();
    for (const quest of hollowRifts) {
        const foe = riftFoe(questRift(quest.id)!, 'elite');
        const room = await visit(page, 'rift=' + quest.slug + '&focus=elite&starter=two', 'rift');
        const target = room.getByRole('gridcell', { name: new RegExp('^' + foe.name + ',') }).first();
        const figure = target.locator('.expedition-actor[data-ready]');
        await expect(figure).toHaveAttribute('data-actor', foe.visual);
        await expect(figure).toBeInViewport({ ratio: .95 });
        await expect(figure.locator('.actor-rest')).toHaveCSS('filter', 'none');
        await expect(figure.locator('.actor-rest')).toHaveCSS('animation-name', /expedition-(watch|drift)/);
        await expect(target.locator('[data-site]')).toHaveAttribute('src', foe.avatarImage);
        await expect(room.locator('[data-actor=hollow-hound],.hg-flood-wheel,.hg-mm-device')).toHaveCount(0);
        await expect(page.locator('.hg-watch')).toBeVisible();
        await expect(page.getByText('Rift lore & guardian intel', { exact: false }).first()).toBeVisible();
        gallery.add(foe.visual);
    }
    expect(gallery.size).toBe(7);
});

test('Three-quarter solo Rift hunters signal a confirmed step without revealing a distant chase', async ({ page }, info) => {
    test.setTimeout(180_000);
    for (const [id, before, after, role] of [
        ['legacy-echo', 'They follow footsteps', 'Turn to lose the trail', 'Tracking your steps'],
        ['hollow-stalker', 'Use corners for cover', 'Break their sightline', 'Spotted you'],
        ['beast-warren', 'Nest reach · 4 tiles', 'Nest reach · 4 tiles', 'Nest disturbed'],
        ['hollow-name', 'Watch who follows', 'Decoys can still fight', 'Sworn hunter'],
        ['mirror-shard', 'Patrols hold next', 'Patrols mirror you next', 'Mirrors your step'],
        ['engine-echo', 'Patrols advance next', 'Patrols advance next', 'Hunting you'],
        ['gate-heir&depth=3', 'Surge next', 'Surge next', 'Hunting you'],
    ] as const) {
        const room = await visit(page, 'rift=' + id + '&focus=bandit&patrol', 'rift');
        const cue = room.locator('.hg-cave-location [role=status]');
        const forecast = page.locator('.hg-forecast li');
        if (id === 'mirror-shard') await expect(forecast).toHaveText(['Still', 'Reflect', 'Still', 'Reflect']);
        if (id === 'engine-echo') await expect(forecast).toHaveText(['Advance', 'Advance', 'Locked', 'Locked']);
        await expect(cue).toHaveText(before);
        await expect(cue).toBeInViewport();
        const here = room.locator('[aria-current=location]');
        const row = await here.getAttribute('aria-rowindex');
        const column = Number(await here.getAttribute('aria-colindex'));
        const old = room.locator('.hg-cell[aria-rowindex="' + row + '"][aria-colindex="' + column + '"]');
        const next = room.locator('.hg-cell[aria-rowindex="' + row + '"][aria-colindex="' + (column + (id === 'hollow-stalker' ? -1 : 1)) + '"]');
        if (info.project.use.hasTouch) await next.tap();
        else await next.click();
        await expect(next).toHaveAttribute('aria-current', 'location');
        await expect(cue).toHaveText(after);
        if (id === 'mirror-shard') await expect(forecast).toHaveText(['Reflect', 'Still', 'Reflect', 'Still']);
        if (id === 'engine-echo') await expect(forecast).toHaveText(['Advance', 'Locked', 'Locked', 'Advance']);
        await expect(room.locator('.hg-wanderer').filter({ hasText: role }).first()).toBeInViewport();
        if (id === 'legacy-echo') {
            const print = room.locator('.rift-track');
            await expect(print).toBeInViewport();
            await expect(print).toHaveCSS('pointer-events', 'none');
            const a = (await old.boundingBox())!, b = (await print.boundingBox())!;
            expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(2);
        } else await expect(room.locator('.rift-track')).toHaveCount(0);
        if (id === 'engine-echo') {
            await old.click();
            await expect(cue).toHaveText('Patrols hold next');
            await expect(room.getByText('Holding position').first()).toBeInViewport();
        }
    }
    // The Eye exposes encounters on the chart, including distant traps.
    // It cannot make an unseen patrol identify a decoy in the current room.
    const fog = await visit(page, 'rift=legacy-echo', 'rift');
    await expect(fog.locator('[data-site=live-trap], [data-rank=elite]')).toHaveCount(0);
    const chart = await visit(page, 'rift=legacy-echo&chart', 'rift');
    await expect(chart.locator('[data-site=live-trap]').first()).toBeAttached();
    await expect(chart.locator('[data-rank=elite]').first()).toBeAttached();
    await expect(chart.locator('.hg-cave-location [role=status]')).toBeEmpty();
});

test('Three-quarter solo Rift reports keep each guardian above the story and the run summary accessible', async ({ page }) => {
    test.setTimeout(210_000);
    const stories = new Set<string>();
    for (const quest of hollowRifts) {
        await visit(page, 'rift=' + quest.slug + '&guardian&clear', 'rift');
        await page.getByRole('button', { name: 'Resolve guardian victory' }).click();
        const report = page.getByRole('dialog', { name: quest.bossName + ' defeated' });
        const art = report.locator('.hg-boss-cinematic__art');
        await expect(art).toHaveAttribute('src', riftFoe(questRift(quest.id)!, 'boss').avatarImage);
        await expect.poll(() => art.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
        await expect(report).not.toContainText(/Hollow Hound|Alpha Seal|stair opens|Go deeper/i);
        const story = report.locator('#hg-boss-victory-body');
        const text = await story.innerText();
        stories.add(text.split('\n')[0]!);
        await expect(story).toContainText('one Veil of the Hollow');
        const button = report.getByRole('button', { name: 'Leave the Rift' });
        await expect(button).toBeInViewport();
        const portrait = await art.boundingBox();
        const title = await report.getByRole('heading').boundingBox();
        expect(portrait!.y + portrait!.height <= title!.y + 1 || portrait!.x >= title!.x + title!.width - 1).toBeTruthy();
        const summary = report.locator('.hg-run-summary summary');
        await expect(summary).toBeVisible();
        await expect(report.getByText('Rift sentries defeated', { exact: true })).toBeHidden();
        await summary.press('Enter');
        await expect(report.getByText('Rift sentries defeated', { exact: true })).toBeVisible();
        await summary.press('Enter');
        await button.focus();
        await button.press('Shift+Tab');
        await expect(summary).toBeFocused();
    }
    expect(stories.size).toBe(7);
});

test('Three-quarter Rift reports open at the heading with accessible exits on short phones', async ({ page }) => {
    for (const [width, height] of [[320,568], [640,360]] as const) {
        await page.setViewportSize({ width, height });
        await visit(page, 'rift=gate-heir&guardian&clear', 'rift');
        await page.getByRole('button', { name: 'Resolve guardian victory' }).click();
        const report = page.getByRole('dialog', { name: 'Hollow Gate Heir defeated' });
        await expect(report.getByRole('heading')).toBeInViewport({ ratio: .99 });
        await expect(report.getByRole('button', { name: 'Leave the Rift' })).toBeInViewport({ ratio: .99 });
        await expect(report.locator('.hg-boss-cinematic__art')).toBeInViewport({ ratio: .99 });
        expect(await report.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
        await report.locator('summary').click();
        await report.getByRole('button', { name: 'Leave the Rift' }).focus();
        await expect(report.getByRole('button', { name: 'Leave the Rift' })).toBeInViewport({ ratio: .99 });
    }
});

test('Three-quarter Rift guardians stand above the fissure warning and use their own artwork', async ({ page }) => {
    test.setTimeout(180_000);
    const artwork = new Set<string>();
    const courts = new Set<string>();
    for (const quest of hollowRifts) {
        const room = await visit(page, 'rift=' + quest.id.slice('rift-'.length) + '&guardian', 'rift');
        const motif = await room.locator('.scene-surface').getAttribute('data-court');
        expect(motif, quest.id).toBeTruthy();
        courts.add(motif!);
        const tile = room.locator('.hg-cell:has(.rift-guardian)');
        const sprite = tile.locator('.rift-guardian');
        await expect(tile.locator('.hg-cave-waypoint')).toHaveText(quest.bossName);
        await expect(sprite).toBeInViewport({ ratio: .96 });
        const actor = tile.locator('.expedition-actor[data-ready]');
        await expect(actor).toBeInViewport({ ratio: .96 });
        artwork.add(await actor.locator('.actor-rest').evaluate(async (img: HTMLImageElement) => {
            await img.decode();
            return img.currentSrc;
        }));
        const warning = room.locator('.hg-arena-note');
        const note = await warning.isVisible() ? await warning.boundingBox() : null;
        const figure = await actor.boundingBox();
        if (note) expect(figure!.y + figure!.height).toBeLessThan(note.y);
        await expect(room.locator('.hg-avatar:not(.hg-wanderer)').last()).toBeInViewport();
    }
    expect(artwork.size).toBe(hollowRifts.length);
    expect(courts.size).toBe(hollowRifts.length);
});

test('Three-quarter dungeon controls leave walkable centres free in the hall and all five sanctuaries', async ({ page }) => {
    test.setTimeout(180_000);
    for (const [seat, theme] of [['trail', 'Fire'], ['water', 'Water'], ['wind', 'Wind'], ['earth', 'Earth'], ['lightning', 'Lightning']]) {
        if (seat === 'earth' || seat === 'lightning') {
            const hall = await visit(page, 'seat=' + seat, theme);
            await expect(hall.locator('.mason-grooves,.temple-drums')).toBeInViewport({ ratio: .99 });
            await floorHits(hall, '.dungeon-cell');
        }
        const side = await visit(page, 'seat=' + seat + '&secret', theme);
        const marker = side.locator('.kiln-marker');
        await expect(marker).toBeInViewport({ ratio: .98 });
        await expect(marker.locator('.expedition-actor[data-ready]')).toBeInViewport({ ratio: .96 });
        await floorHits(side, '.dungeon-cell');
        await marker.click();
        await expect(side).toBeHidden();
    }
});

test('Three-quarter elemental Wardens greet either approach and leave the invitation to the player', async ({ page }) => {
    test.setTimeout(180_000);
    for (const [seat, theme, name, weakness, approach] of [
        ['trail', 'Fire', 'Cinder Warden', 'Water', 'rear'],
        ['water', 'Water', 'Drowned Warden', 'Earth', 'far'],
        ['wind', 'Wind', 'Howling Warden', 'Fire', 'rear'],
        ['earth', 'Earth', 'Bedrock Warden', 'Lightning', 'far'],
        ['lightning', 'Lightning', 'Thunder Warden', 'Wind', 'far'],
    ] as const) {
        const room = await visit(page, 'seat=' + seat + '&starter=one&site=sanctum&' + approach, theme);
        const cell = room.getByRole('gridcell', { name: 'Approach ' + name });
        const actor = cell.locator('.expedition-actor[data-ready]');
        await expect(actor).toHaveAttribute('data-actor', 'relic-' + theme.toLowerCase() + '-warden');
        await expect(actor).toBeInViewport({ ratio: .96 });
        await expect(room.locator('.hg-avatar[data-runner]')).toBeInViewport({ ratio: .95 });
        const caption = cell.getByText(name, { exact: true });
        await expect(caption).toBeInViewport();
        const pose = await actor.boundingBox(), plate = await caption.boundingBox();
        const player = room.locator('.hg-avatar[data-runner]');
        if (approach === 'rear') await expect(player).toHaveAttribute('data-flank', 'right');
        else await expect(player).not.toHaveAttribute('data-flank');
        const gap = approach === 'rear' ? plate!.y - pose!.y - pose!.height : pose!.y - plate!.y - plate!.height;
        expect(gap).toBeGreaterThan(2);
        await expect(page.getByText('Weak to ' + weakness + '.')).toBeVisible();
        await expect(page.locator('body')).not.toHaveAttribute('data-arrived');
        await floorHits(room, '.dungeon-cell');
        await cell.click();
        await expect(page.locator('body')).toHaveAttribute('data-arrived', 'sanctum');
        await expect(room.locator('.dungeon-cell[aria-current]')).toHaveAccessibleName(approach === 'rear' ? 'Walk to 15, 2' : 'Walk to 14, 3');
    }
});

test('Three-quarter elemental Wardens hold the seal as the player runs past or stops short', async ({ page }) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const room = await visit(page, 'seat=water&starter=two&site=sanctum', 'Water');
    const occupant = room.getByRole('gridcell', { name: 'Approach Drowned Warden' });
    const actor = occupant.locator('.expedition-actor[data-ready]');
    const arrival = page.locator('body');
    const current = room.locator('.dungeon-cell[aria-current]');
    await expect(actor).toHaveAttribute('data-look', 'left');
    await room.getByRole('grid').press('ArrowRight');
    await expect(current).toHaveAccessibleName('Walk to 14, 3');
    await expect(arrival).not.toHaveAttribute('data-arrived');
    await room.getByRole('gridcell', { name: 'Walk to 16, 3' }).click();
    await expect(current).toHaveAccessibleName('Walk to 16, 3');
    await expect(actor).toHaveAttribute('data-look', 'right');
    const button = page.getByRole('button', { name: 'Enter the Sanctum' });
    await expect(button).toBeVisible();
    await expect(arrival).not.toHaveAttribute('data-arrived');
    await button.click();
    await expect(arrival).toHaveAttribute('data-arrived', 'sanctum');
});

test('Three-quarter elemental Wardens remain playable when a sheet fails or an approach is refused', async ({ page }) => {
    test.setTimeout(90_000);
    await page.route('**/underground/actors/relic-*-warden-idle-v1.webp', route => route.abort());
    const room = await visit(page, 'seat=earth&starter=one&site=sanctum&far', 'Earth');
    const guardian = room.getByRole('gridcell', { name: 'Approach Bedrock Warden' });
    const art = guardian.locator('.relic-guard');
    await expect(art).toBeInViewport();
    await expect.poll(() => art.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await page.evaluate(() => {
        const local = window.fetch;
        window.fetch = async (input, init) => {
            if (String(input).endsWith('/api/dungeon/step') && typeof init?.body === 'string' && JSON.parse(init.body).to != null) {
                window.fetch = local;
                return Response.json({ error: 'The stone shifted.' }, { status: 409 });
            }
            return local(input, init);
        };
    });
    await guardian.click();
    await expect(page.getByText('The stone shifted.', { exact: true })).toBeVisible();
    await expect(room.locator('.dungeon-cell[aria-current]')).toHaveAccessibleName('Walk to 11, 3');
    await expect(page.locator('body')).not.toHaveAttribute('data-arrived');
    await guardian.click();
    await expect(page.locator('body')).toHaveAttribute('data-arrived', 'sanctum');
});

test('Three-quarter actor edges stay neutral while gold details remain visible', async ({ page }) => {
    test.setTimeout(120_000);
    for (const [query, theme, resident] of [
        ['fort&starter=one&siege&vault&open', 'siege', '[data-actor=moonshadow-defender]'],
        ['seat=wind&secret&starter=two', 'Wind', '.kiln-marker .expedition-actor'],
        ['seat=water&site=sanctum&starter=one', 'Water', '.dungeon-mark[data-warden] .expedition-actor'],
    ]) {
        const room = await visit(page, query, theme);
        // Run a gold swatch through the live pose compositor. Measure the
        // edge, interior and neighboring floor independently of painted trim.
        await page.addStyleTag({ content: `
            .expedition-actor[data-ready] { background: #18222c; }
            .expedition-actor[data-ready] .actor-poses {
                background: linear-gradient(to right, transparent 20%, #ffcf32 20% 80%, transparent 80%);
            }
            .expedition-actor .actor-poses img { opacity: 0; }
        ` });
        if (theme === 'Wind') {
            await room.locator('.kiln-marker').focus();
            await room.locator('.kiln-marker').hover();
        }
        for (const selector of [resident, '[data-actor^=starter]']) {
            const pose = room.locator(selector + '[data-ready] .actor-poses').first();
            const { data, info } = await sharp(await pose.screenshot({ scale: 'css' })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
            const y = Math.floor(info.height / 2);
            const warmth = (x: number) => {
                const i = (y * info.width + x) * 3;
                return data[i]! - data[i + 2]!;
            };
            const edge = Math.round(info.width * .2);
            expect(warmth(edge - 2), selector + ' outside').toBeLessThan(10);
            expect(warmth(edge), selector + ' edge').toBeLessThan(114);
            expect(warmth(Math.floor(info.width / 2)), selector + ' interior').toBeGreaterThan(160);
        }
    }
});

test('Three-quarter Anbu track the approach while labels stay clear of the player', async ({ page }) => {
    test.setTimeout(150_000);
    for (const [suffix, village, theme] of [
        ['&siege&rear', 'moonshadow', 'siege'],
        ['&siege&defender=Stormveil+Village', 'stormveil', 'siege'],
        ['&siege&defender=Ashen+Leaf+Village', 'ashenleaf', 'siege'],
        ['&defender=Frostfang+Village', 'frostfang', 'fortress'],
    ]) {
        const view = await visit(page, 'fort&starter=two&vault&open' + suffix, theme);
        const actor = view.locator('.stronghold-hush-station .expedition-actor[data-ready]');
        await expect(actor).toHaveAttribute('data-actor', village + '-defender');
        await expect(actor).toBeInViewport({ ratio: .97 });
        await expect(actor.locator('.actor-rest')).toHaveCSS('animation-name', 'none');
        const rear = suffix!.includes('rear');
        expect(await actor.evaluate(el => el.hasAttribute('data-away'))).toBe(rear);
        const crop = await actor.evaluate(el => {
            const viewport = el.getBoundingClientRect();
            const strip = el.querySelector('.actor-rest')!.getBoundingClientRect();
            return Math.round((viewport.top - strip.top) / viewport.height);
        });
        expect(crop).toBe(rear ? 1 : 0);
        const player = await view.locator('.stronghold-player .expedition-actor[data-ready]').boundingBox();
        const plate = await view.locator('.stronghold-hush-station > b').boundingBox();
        expect(plate!.y + plate!.height <= player!.y || plate!.y >= player!.y + player!.height
            || plate!.x + plate!.width <= player!.x || plate!.x >= player!.x + player!.width).toBe(true);
    }
});

async function watchStride(runner: Locator) {
    await expect(runner.locator('.actor-stride[data-run][data-ready]')).toBeAttached();
    await runner.evaluate(root => {
        const strip = root.querySelector('.actor-stride')!;
        const stance = root.querySelector('.actor-rest')!;
        const footprints = root.closest('[data-angled]')!.querySelector('.run-track')!;
        const poses = new Set<string>(), views = new Set<string>();
        const observer = new MutationObserver(() => {
            if (!root.isConnected) return observer.disconnect();
            if (!root.classList.contains('is-walking') || !root.hasAttribute('data-step')) return;
            const style = getComputedStyle(strip);
            const cell = strip.parentElement!.getBoundingClientRect().width;
            const frame = Number(root.getAttribute('data-step'));
            const row = Number(root.hasAttribute('data-ascending'));
            if (style.display !== 'block' || getComputedStyle(stance).display !== 'none'
                || !getComputedStyle(strip.parentElement!).filter.includes('url(')
                || Math.round(parseFloat(style.width) / cell) !== 8
                || Math.round(-parseFloat(style.left) / cell) !== frame
                || Math.round(-parseFloat(style.top) / cell) !== row) root.setAttribute('data-bad-frame', '1');
            poses.add(String(frame));
            views.add(`${root.getAttribute('data-heading')}${row}`);
            root.setAttribute('data-seen-poses', [...poses].join(''));
            root.setAttribute('data-seen-views', [...views].join(','));
            if (footprints.getAnimations({ subtree: true }).length) root.setAttribute('data-landed', '1');
        });
        observer.observe(root, { attributes: true, attributeFilter: ['data-step', 'class', 'data-heading', 'data-ascending'] });
    });
}

test('Three-quarter players run through corners in both outfits and stop on the actual destination', async ({ page }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const [seat, theme, suit] of [['earth', 'Earth', 'one'], ['water', 'Water', 'two']]) {
        const room = await visit(page, 'seat=' + seat + '&secret&starter=' + suit, theme);
        const runner = room.locator('.hg-avatar[data-runner]');
        await watchStride(runner);
        await expect(runner.locator('.expedition-actor')).toHaveAttribute('data-actor', 'starter-' + suit);
        await page.getByRole('button', { name: 'Walk to Gate Hall' }).click();
        await room.scrollIntoViewIfNeeded();
        // Assertions span the whole run, including at least one full contact
        // on either leg. A busy browser may skip individual display frames.
        await expect(runner).toHaveAttribute('data-seen-views', /left0/);
        await expect(runner).toHaveAttribute('data-seen-views', /left1/, { timeout: 30_000 });
        await expect(page.locator('.dungeon-map .expedition-kicker')).toContainText(theme + ' Relic Dungeon');
        await expect(page.getByRole('heading', { name: 'Gate Hall', exact: true })).toBeVisible({ timeout: 30_000 });
        await expect(room.locator('.dungeon-cell[aria-current]')).toHaveAccessibleName('Walk to 15, 17', { timeout: 30_000 });
        await expect(runner).not.toHaveClass(/is-walking/);
        await expect(runner).toHaveAttribute('data-seen-poses', /[0-3]/);
        await expect(runner).toHaveAttribute('data-seen-poses', /[4-7]/);
        await expect(runner).toHaveAttribute('data-landed', '1');
        await expect(runner).not.toHaveAttribute('data-bad-frame', '1');
        await expect(runner.locator('.actor-stride')).toBeHidden();
        await expect(runner.locator('.actor-rest')).toBeVisible();
        await feet(runner, room.locator('.dungeon-cell[aria-current]'));
    }
});

test('Three-quarter a floor tap past the Anbu runs around the post without a challenge', async ({ page }) => {
    test.setTimeout(100_000);
    // Keep the northern crossing between eruptions. Movement uses the normal
    // animation clock and every visited tile still goes through the step API.
    await page.clock.setFixedTime(new Date('2026-12-14T00:00:00.000Z'));
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const suffix of ['', '&open']) {
        const room = await visit(page, 'fort&starter=two&siege&vault' + suffix, 'siege');
        const runner = room.locator('.stronghold-player');
        const end = room.locator('.stronghold-tile[data-tile="' + (STRONGHOLD_VAULT + 1) + '"]');
        await watchStride(runner);
        await end.press('Enter');
        await feet(runner.locator('.stronghold-avatar'), end);
        await expect(runner).not.toHaveClass(/is-walking/);
        await expect(runner).toHaveAttribute('data-seen-views', /right/);
        await expect(runner).toHaveAttribute('data-seen-views', /left/);
        await expect(runner).not.toHaveAttribute('data-bad-frame', '1');
        await expect(page.locator('body')).not.toHaveAttribute('data-challenge', 'true');
        await expect(room.locator('[data-actor$="-defender"]')).toHaveCount(suffix ? 1 : 0);
    }
});

test('Three-quarter a running player reaches taps in Hollow Gate, a solo Rift and the Catacombs', async ({ page }) => {
    test.setTimeout(150_000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const [query, theme, spot] of [
        ['intake', 'prison', /floor, row 18, column 17,/],
        ['rift=hollow-stalker&guardian&starter=two', 'rift', /floor, row 16, column 17,/],
        ['catacombs=3', 'charnel', /Floor, row 9, column 30$/],
    ] as const) {
        const room = await visit(page, query, theme);
        const runner = room.locator('.hg-avatar[data-runner]').last();
        await watchStride(runner);
        const cell = room.getByRole('gridcell', { name: spot });
        const row = await cell.getAttribute('aria-rowindex');
        const col = await cell.getAttribute('aria-colindex');
        const end = room.locator(`[aria-rowindex="${row}"][aria-colindex="${col}"]`);
        await cell.press('Enter');
        await expect(runner).toHaveAttribute('data-landed', '1');
        await expect(end).toHaveAttribute('aria-current', 'location');
        await expect(runner).not.toHaveClass(/is-walking/);
        await expect(runner).not.toHaveAttribute('data-bad-frame', '1');
        await feet(runner, end);
        await expect(runner.locator('.actor-rest')).toBeVisible();
    }
});

test('Three-quarter the dungeon runner stops on release and changing motion preferences clears the stride', async ({ page }) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const room = await visit(page, 'seat=trail&secret', 'Fire');
    const runner = room.locator('.hg-avatar[data-runner]');
    await watchStride(runner);
    const grid = room.getByRole('grid');
    await grid.focus();
    await page.keyboard.down('a');
    await expect(runner).toHaveAttribute('data-landed', '1');
    await page.keyboard.up('a');
    await expect(page.getByRole('button', { name: 'Stop walking' })).toHaveCount(0);
    const destination = room.locator('[aria-current=location]');
    await expect(runner).not.toHaveClass(/is-walking/);
    await feet(runner, destination);
    await expect(destination).not.toHaveAccessibleName('Walk to 27, 17');
    await room.getByRole('gridcell', { name: 'Walk to 28, 17' }).click();
    await expect(runner).toHaveClass(/is-walking/);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(runner).not.toHaveClass(/is-walking/);
    await expect(runner.locator('.actor-stride')).toBeHidden();
    await expect(room.locator('.run-track')).toBeHidden();
    await expect(destination).toHaveAccessibleName('Walk to 28, 17');
    await feet(runner, destination);
});

test('Three-quarter idle frames, patrol strides and reduced motion use the same ground position', async ({ page }) => {
    test.setTimeout(150_000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const view = await visit(page, 'fort&starter=one&siege&vault&open', 'siege');
    const defender = view.locator('.stronghold-hush-station .expedition-actor[data-ready]');
    const rest = defender.locator('.actor-rest');
    await expect(rest).toHaveCSS('animation-name', 'expedition-watch');
    const positions = await rest.evaluate(img => {
        const animation = img.getAnimations()[0]!;
        const size = img.parentElement!.getBoundingClientRect().width;
        animation.pause();
        const timing = animation.effect!.getTiming();
        return [.1, .4, .53, .65].map(phase => {
            animation.currentTime = Number(timing.duration) * (1 + phase) + timing.delay!;
            return Math.round(-parseFloat(getComputedStyle(img).left) / size) || 0;
        });
    });
    expect(positions).toEqual([0, 1, 2, 3]);
    const origin = await defender.boundingBox();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(rest).toHaveCSS('animation-name', 'none');
    expect(await defender.boundingBox()).toEqual(origin);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const gallery = await visit(page, 'catacombs=3&patrol=stalker', 'charnel');
    const patrol = gallery.locator('.hg-wanderer:has([data-actor=underground-night-ninja])');
    await expect(patrol.locator('.actor-stride[data-ready]')).toBeAttached();
    // Observe a real patrol step. A single assertion between animation frames
    // could miss a short stride on a busy phone.
    const step = await patrol.evaluate(figure => new Promise<boolean>(resolve => {
        const observer = new MutationObserver(() => {
            if (!figure.classList.contains('is-walking') || !figure.hasAttribute('data-step')) return;
            observer.disconnect();
            clearTimeout(timer);
            resolve(getComputedStyle(figure.querySelector('.actor-stride')!).display === 'block'
                && getComputedStyle(figure.querySelector('.actor-rest')!).display === 'none');
        });
        const timer = window.setTimeout(() => { observer.disconnect(); resolve(false); }, 15000);
        observer.observe(figure, { attributes: true, attributeFilter: ['class', 'data-step'] });
    }));
    expect(step).toBe(true);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(patrol.locator('.actor-rest')).toBeVisible();
    await expect(patrol.locator('.actor-stride')).toBeHidden();
    await expect(gallery.locator('.hg-avatar:not(.hg-wanderer)').last().locator('.expedition-actor')).toHaveAttribute('data-away', 'true');
});

test('Three-quarter live residents keep their own poses and remain in the camera', async ({ page }) => {
    test.setTimeout(210_000);
    const cases = [
        ['intake&focus=elite', 'prison', 'escaped-spirit'],
        ['depth=6&focus=medic', 'reliquary', 'underground-medic'],
        ['depth=6&focus=wayfarer', 'reliquary', 'underground-wayfarer'],
        ['depth=10&focus=boss&legacy', 'reliquary', 'hollow-hound'],
        ['depth=11&focus=patrol', 'ossuary', 'underground-patrol'],
        ['depth=16&focus=npc', 'abyss', 'catacombs-keeper'],
        ['rift&focus=elite', 'rift', 'rift-sentry'],
        ['catacombs=3&keeper', 'charnel', 'catacombs-keeper'],
    ] as const;
    for (const [query, scene, kind] of cases) {
        await page.goto('/e2e/fixtures/expedition.html?' + query);
        const view = page.locator('[data-scene="' + scene + '"]');
        const resident = view.locator('.expedition-actor[data-ready][data-actor="' + kind + '"]').first();
        await expect(view.locator('canvas.scene-surface')).toHaveAttribute('data-material', 'slate', { timeout: 45_000 });
        await view.scrollIntoViewIfNeeded();
        await expect(resident).toBeInViewport({ ratio: .96 });
        await expect(resident).toHaveCSS('pointer-events', 'none');
        if (scene === 'prison') await expect(view.locator('[data-actor=hollow-hound]')).toHaveCount(0);
        if (kind === 'hollow-hound') await expect(view.getByText('Hollow Hound Alpha', { exact: true })).toBeInViewport();
        if (scene === 'abyss') await expect(view.getByText('Shrine Keeper', { exact: true })).toBeInViewport();
    }
});

test('Three-quarter a delayed refusal stops the route and a missing run sheet keeps the player on screen', async ({ page }) => {
    test.setTimeout(100_000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.route(url => /^\/underground\/actors\/starter-(one|two)-step-v1\.webp$/.test(url.pathname), route => route.abort());
    const view = await visit(page, 'seat=trail&secret&starter=one', 'Fire');
    const runner = view.locator('.hg-avatar[data-runner]');
    const current = view.locator('.dungeon-cell[aria-current]');
    await expect(runner.locator('.expedition-actor[data-ready]')).toBeVisible();
    await expect(current).toHaveAccessibleName('Walk to 27, 17');
    await runner.evaluate(figure => {
        const rest = figure.querySelector('.actor-rest')!;
        const stride = figure.querySelector('.actor-stride')!;
        const observer = new MutationObserver(() => {
            if (!figure.classList.contains('is-walking')) return;
            figure.setAttribute('data-crossed', 'yes');
            if (getComputedStyle(rest).display === 'none' || getComputedStyle(stride).display !== 'none') {
                figure.setAttribute('data-lost-body', 'yes');
            }
        });
        observer.observe(figure, { attributes: true, attributeFilter: ['class', 'data-step'] });

        // Hold the first movement response, leaving the local floor's actual
        // position unchanged. The following step uses the normal fixture.
        const local = window.fetch;
        window.fetch = async (input, init) => {
            if (String(input).endsWith('/api/dungeon/step') && typeof init?.body === 'string' && JSON.parse(init.body).from != null) {
                window.fetch = local;
                await new Promise<Event>(resolve => window.addEventListener('reject-move', resolve, { once: true }));
                return Response.json({ error: 'Step refused.' }, { status: 409 });
            }
            return local(input, init);
        };
    });
    await page.getByRole('button', { name: 'Walk to Gate Hall' }).click();
    await view.scrollIntoViewIfNeeded();
    await expect(runner).toHaveAttribute('data-crossed', 'yes');
    await expect(current).toHaveAccessibleName('Walk to 26, 17');
    await expect(runner).not.toHaveClass(/is-walking/);
    await feet(runner, current);
    await expect(page.getByRole('button', { name: 'Stop walking' })).toBeVisible();

    await page.evaluate(() => window.dispatchEvent(new Event('reject-move')));
    await expect(page.getByText('Step refused.', { exact: true })).toBeVisible();
    await expect(current).toHaveAccessibleName('Walk to 27, 17');
    await feet(runner, current);
    await expect(page.getByRole('button', { name: 'Stop walking' })).toHaveCount(0);
    await view.getByRole('gridcell', { name: 'Walk to 28, 17' }).click();
    await expect(current).toHaveAccessibleName('Walk to 28, 17');
    await feet(runner, current);
    await expect(runner).not.toHaveAttribute('data-lost-body', 'yes');
    await expect(runner.locator('.actor-rest')).toBeVisible();
});

test('Three-quarter missing animation sheets leave familiar artwork and live controls', async ({ page }) => {
    test.setTimeout(120_000);
    await page.route('**/underground/actors/**', route => route.abort());
    const view = await visit(page, 'fort&starter=one&siege&vault&open', 'siege');
    const vault = view.getByRole('button', { name: /^Anbu vault/ });
    await expect(view.locator('.expedition-actor[data-ready]')).toHaveCount(0);
    for (const figure of [vault.locator('.stronghold-hush'), view.locator('.stronghold-player .world-standing-figure')]) {
        await figure.evaluate(async node => (node as HTMLImageElement).decode());
        await expect(figure).toHaveCSS('opacity', '1');
        await expect(figure).toBeInViewport();
    }
    await vault.click();
    await expect(page.locator('body')).toHaveAttribute('data-challenge', 'true');
});

test('Three-quarter a rejected step stops the route and a second tap can walk normally', async ({ page }) => {
    const room = await visit(page, 'intake&denyStep', 'prison');
    const here = room.locator('.hg-cell[aria-current="location"]');
    const start = await here.getAttribute('aria-colindex');
    expect(start).not.toBeNull();
    const end = room.getByRole('gridcell', { name: /floor, row 18, column 17,/ });
    await end.press('Enter');
    await expect(page.locator('body')).toHaveAttribute('data-denied-step', 'true');
    await expect(room.locator('.hg-dest')).toHaveCount(0);
    await expect(here).toHaveAttribute('aria-colindex', start!);
    await end.press('Enter');
    await expect(here).toHaveAttribute('aria-rowindex', '18');
    await expect(here).toHaveAttribute('aria-colindex', '17');
    await expect(room.locator('.hg-dest')).toHaveCount(0);
});
