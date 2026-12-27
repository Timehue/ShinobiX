import { expect, type Page } from '@playwright/test';
import { dungeonPattern } from '../../shared/elemental-dungeon-floor';
import { test } from './helpers/reconnecting-request';
import { RELIC_KEY, apiReply, clearNotices, hostRelay, inviteExplorer, jsonOf, prepareExplorer, type Diver } from './helpers/expedition-player';

async function chooseWater(page: Page, host?: Page, withdraw = false) {
    await page.locator('.central-card').filter({ hasText: 'Relic Dungeons' }).click({ timeout: 45_000 });
    const menu = page.getByRole('dialog', { name: 'Relic Dungeons' });
    if (host) {
        await menu.locator('.trail-invite summary').click();
        await menu.getByRole('button', { name: 'Select party' }).click();
        await expect(menu.locator('.trail-invite summary')).toContainText('Water door');
        if (withdraw) {
            const cancelled = apiReply(host, '/api/dungeon/step', body => body.op === 'revoke-invite');
            await host.getByRole('button', { name: /Cancel invitation for/i }).click();
            expect((await cancelled).status()).toBe(200);
        }
    }
    const gate = menu.locator('button[data-element=water]');
    await expect(gate).toContainText('Tide Key · 1 held');
    const reply = apiReply(page, '/api/dungeon/run', body => body.action === 'start');
    await gate.click();
    return reply;
}

const resume = (page: Page) => apiReply(page, '/api/dungeon/step', body => body.action === 'resume');

async function enterWater(page: Page, player: Diver, host?: Page) {
    await page.goto('/#/centralHub', { waitUntil: 'domcontentloaded' });
    await clearNotices(page);
    if (host) {
        // Withdraw the selected invitation while the guest is still at the door.
        const rejected = await chooseWater(page, host, true);
        expect(rejected.status()).toBe(409);
        const alert = page.getByRole('alertdialog').filter({ hasText: 'No key was spent' });
        await alert.getByRole('button', { name: 'OK', exact: true }).click();
        const unpaid = await player.readCharacter();
        expect(unpaid.itemStacks).toContainEqual(expect.objectContaining({ itemId: RELIC_KEY, count: 1 }));
        expect(unpaid.activeDungeonRun?.token).toBeFalsy();
        await inviteExplorer(host, player.name);
    }
    const floor = resume(page);
    const { token } = await jsonOf<{ token: string }>(await chooseWater(page, host), 'start Water');
    const map = await jsonOf<{ position: number; pattern?: number }>(await floor, 'first Gate Hall');
    await expect(page.getByRole('button', { name: 'Inspect Water seals', exact: true })).toBeVisible();
    const paid = await player.readCharacter();
    expect(paid.itemStacks?.some(s => s.itemId === RELIC_KEY && s.count > 0) ?? false).toBe(false);
    expect(paid.activeDungeonRun).toMatchObject({ token, element: 'Water', entry: 'key', spentKeyId: RELIC_KEY, floorVersion: 2 });
    return { token, map };
}

async function expectPartnersAtGate(page: Page) {
    const room = page.locator('.dungeon-map .hg-board');
    const self = room.locator('.hg-avatar:not(.hg-party-figure)');
    const partner = room.locator('.hg-party-figure');
    await expect(partner.locator('.expedition-actor[data-ready]')).toBeVisible();
    // A direct visit from the hub must anchor both teammates to the same
    // stone even when no world or shrine styles have been loaded yet.
    await expect.poll(async () => {
        const [player, ally, tile] = await Promise.all([
            self.boundingBox(), partner.boundingBox(), room.locator('.dungeon-cell[aria-current]').boundingBox(),
        ]);
        if (!player || !ally || !tile) return null;
        const feet = player.x + player.width / 2;
        const spread = Math.abs(ally.x + ally.width / 2 - feet) / player.width;
        return {
            centered: Math.hypot(feet - tile.x - tile.width / 2, player.y + player.height - tile.y - tile.height / 2) < 2,
            beside: spread > .6 && spread < 1 && Math.abs(ally.y + ally.height - player.y - player.height) < player.height / 4,
        };
    }).toEqual({ centered: true, beside: true });
}

test('two Tide Keys admit a party to one Water hall and keep both positions on reload', async ({ page, browser, request, baseURL }, info) => {
    test.setTimeout(180_000);
    const host = await prepareExplorer(page, request, info, 'relic');
    const first = await enterWater(page, host.diver);
    const { viewport, isMobile, hasTouch } = info.project.use;
    const peer = await browser.newPage({ baseURL, viewport, isMobile, hasTouch, reducedMotion: 'reduce', serviceWorkers: 'block' });
    try {
        const guest = await prepareExplorer(peer, request, info, 'relic');
        await hostRelay(page, guest.diver.name);
        const second = await enterWater(peer, guest.diver, page);
        expect(second.token).not.toBe(first.token);
        expect(second.map.pattern).toBe(dungeonPattern(first.token));
        expect(second.map.position).toBe(first.map.position);
        const hostParty = page.getByRole('complementary', { name: 'Exploration party' });
        const guestParty = peer.getByRole('complementary', { name: 'Exploration party' });
        await expect(hostParty).toContainText(guest.diver.name);
        await expect(guestParty).toContainText(host.diver.name);
        await hostParty.getByRole('button', { name: 'Regroup' }).click();
        await expect(guestParty).toContainText('Regroup');
        await expect(peer.locator('.hg-party-figure .hg-avatar-label')).toContainText('Regroup');
        await peer.locator('.dungeon-map .hg-viewport').screenshot({ path: info.outputPath('gate-hall-party.png') });
        await expectPartnersAtGate(peer);
        await expectPartnersAtGate(page);
        for (const [actor, player, seat] of [[page, host, first], [peer, guest, second]] as const) {
            const reply = resume(actor);
            await actor.reload({ waitUntil: 'domcontentloaded' });
            const restored = await jsonOf<{ position: number }>(await reply, 'restored Water');
            expect(restored.position).toBe(seat.map.position);
            expect((await player.diver.readCharacter()).activeDungeonRun?.token).toBe(seat.token);
            await expect(actor.getByRole('button', { name: 'Inspect Water seals' })).toBeVisible();
            await expectPartnersAtGate(actor);
            expect(player.pageErrors).toEqual([]);
        }
    } finally {
        await peer.close();
    }
});
