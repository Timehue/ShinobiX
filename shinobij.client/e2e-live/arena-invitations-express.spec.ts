import { expect, type Page } from '@playwright/test';
import { test } from './helpers/reconnecting-request';
import { seedWorldActor } from './helpers/world-actor';
import { sectorPositionModel } from '../../api/_coast-walk-space';
import { createOwnedPet } from '../../api/pet/_owned-pet';

test('a Warfront host invites a player, replaces a declined invite, and both lock in their pets', async ({ page, browser, request, baseURL }, info) => {
    test.setTimeout(180_000);
    const peerContext = await browser.newContext({
        baseURL, viewport: info.project.use.viewport, isMobile: info.project.use.isMobile,
        hasTouch: info.project.use.hasTouch, reducedMotion: 'reduce', serviceWorkers: 'block',
    });
    const peer = await peerContext.newPage();
    const model = sectorPositionModel(40);
    const position = model.fallback(40, 65)!;
    async function enter(client: Page, side: string) {
        const pets = ['rare-24', 'rare-10', 'rare-33', 'rare-35'].map((templateId, i) =>
            createOwnedPet(templateId, { origin: 'wild', instanceId: `coop-${side}-pet-${i}` }));
        const account = await seedWorldActor(request, client.context(), position, model.location(position),
            { character: { pets, level: 60, activePetId: pets[0].id } });
        await openArena(client);
        return account.name.toLowerCase();
    }
    async function openArena(client: Page) {
        await client.goto('/#/home', { waitUntil: 'domcontentloaded' });
        const arena = client.getByRole('button', { name: 'Pet Arena', exact: true });
        await expect(arena).toBeVisible({ timeout: 40_000 });
        await arena.click({ timeout: 15_000 });
        const warfront = client.getByRole('button', { name: /Beastbound Warfront/ });
        await expect(warfront).toBeEnabled({ timeout: 40_000 });
        const hint = client.locator('.screen-hint-dismiss');
        if (await hint.isVisible()) await hint.click();
        await warfront.click({ timeout: 15_000 });
        await client.getByRole('button', { name: 'Open co-op lobby' }).click({ timeout: 15_000 });
        await expect(client.getByText('Co-op Arena', { exact: true })).toBeVisible();
        await expect(client.getByRole('textbox', { name: /code/i })).toHaveCount(0);
    }
    try {
        const host = await enter(page, 'host');
        const guest = await enter(peer, 'guest');
        await page.getByRole('button', { name: 'Create a lobby' }).click();
        const send = async () => {
            await page.getByLabel('Invite a player').fill(guest);
            await page.getByRole('button', { name: 'Send invite' }).click();
            await expect(peer.locator('.player-invitations-row')).toContainText(host);
        };
        await send();
        await peer.getByRole('button', { name: 'Decline', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Cancel invitation for ' + guest })).toHaveCount(0);
        await send();
        await peer.getByRole('button', { name: 'Accept', exact: true }).click();
        await expect(page.getByText(guest, { exact: true })).toBeVisible();
        await expect(peer.getByText(host, { exact: true })).toBeVisible();
        await expect(peer.getByLabel('Invite a player')).toHaveCount(0);
        const start = page.getByRole('button', { name: /Start match/ });
        await expect(start).toBeDisabled();
        for (const client of [page, peer]) {
            const picker = client.getByRole('group', { name: 'Choose two pets' });
            const pick = picker.getByRole('button');
            await pick.nth(0).click();
            await pick.nth(1).click();
            await expect(picker.getByRole('button', { pressed: true })).toHaveCount(2);
            await client.getByRole('button', { name: 'Lock in 2 pets' }).click();
            await expect(client.getByText(/Your pets .*locked in/)).toBeVisible();
            if (client === page) await expect(start).toBeDisabled();
        }
        await expect(start).toBeEnabled();
        const firstPick = page.getByRole('group', { name: 'Choose two pets' }).getByRole('button').first();
        await firstPick.click();
        await expect(start).toBeDisabled();
        await expect(page.getByText(/last pair stays locked/)).toBeVisible();
        await firstPick.click();
        await expect(page.getByRole('button', { name: 'Change picks' })).toBeEnabled();
        await page.getByRole('button', { name: 'Change picks' }).click();
        await expect(start).toBeEnabled();
        await peer.reload({ waitUntil: 'domcontentloaded' });
        await openArena(peer);
        await expect(peer.getByText(host, { exact: true })).toBeVisible();
        await expect(peer.getByText(/Your pets .*locked in/)).toBeVisible();
        await expect(peer.getByRole('group', { name: 'Choose two pets' }).getByRole('button', { pressed: true })).toHaveCount(2);
        await expect(peer.getByLabel('Invite a player')).toHaveCount(0);
        await page.screenshot({ path: info.outputPath('arena-coop-party.png') });
        await page.getByRole('button', { name: 'Leave lobby', exact: true }).click();
        await expect(peer.getByRole('button', { name: 'Create a lobby' })).toBeVisible();
    } finally {
        await peerContext.close();
    }
});
