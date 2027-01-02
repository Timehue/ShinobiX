import { expect, type Page } from '@playwright/test';
import { test } from './helpers/reconnecting-request';
import { openWorld, seedWorldActor } from './helpers/world-actor';
import { sectorPositionModel } from '../../api/_coast-walk-space';
import { coastLayout } from '../../shared/coast-world';
import type { CoastExpeditionState } from '../src/lib/coast-expedition-api';

test.use({ contextOptions: { reducedMotion: 'no-preference' }, video: 'off' });
const regionTwo = { v: 1, active: {}, done: {
    'shuttered-boat': { at: 1, marks: 1, opensRegion: 1, unlocks: ['boat'] },
    'crossing-war-1': { at: 3, marks: 2, opensRegion: 2, unlocks: ['contest-land'] },
} };

test('walk in from the Coast, scout, set out, return to the same run and confirm a real fight', async ({ page, request, context }) => {
    const model = sectorPositionModel(101);
    const site = coastLayout(113)!.sites['brackwater-gate-113']!;
    const position = model.fallback(113, site.approach)!;
    const member = await seedWorldActor(request, context, position, model.location(position), {
        questLines: regionTwo, character: { level: 80, starterWorldModel: 'starter-two' },
    });
    const read = async (): Promise<CoastExpeditionState> => {
        const reply = await request.post('/api/coast/expedition', { headers: member.headers,
            data: { playerName: member.name, action: 'state' } });
        expect(reply.status()).toBe(200);
        return reply.json();
    };
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await openWorld(page);
    await page.getByRole('button', { name: site.verb + ': ' + site.name, exact: true }).press('Enter');
    const sheet = page.locator('.coast-site-sheet');
    const button = (name: string) => sheet.getByRole('button', { name, exact: true });
    await button('Enter ' + site.name).click();
    const field = sheet.locator('.cr-field');
    await expect(sheet.locator('.cr-layout[data-scout]')).toBeVisible();
    await expect(field.locator('.cr-ground')).toHaveAttribute('data-paint', 'ready');
    const traveler = field.locator('.stronghold-player');
    await expect(traveler.locator('.pose-ready')).toHaveCount(1);
    await expect(traveler.locator('.actor-stride[data-walk]')).toHaveAttribute('src', '/underground/actors/starter-two-walk-v1.webp');
    await sheet.locator('.cr-waypoints button').first().click();
    await expect(field.locator('.cr-hint')).toContainText('satchel');
    const free = await read();
    expect(free.run).toBeNull();
    expect(free.runsLeft).toBe(1);
    expect(free.expeditions).toHaveLength(9);
    await button('Set out on an expedition').click();
    await expect(sheet.locator('.cr-itinerary li')).toHaveCount(3);
    await expect(sheet.locator('.cr-banner')).toBeInViewport();
    await sheet.getByRole('checkbox', { name: /Reinforcements/ }).check();
    await expect(sheet.locator('.cr-odds')).toContainText('125%');
    await button('Set out alone').click();
    await expect(field).toHaveAttribute('data-expedition', 'relay-ford');
    await expect(traveler.locator('.pose-ready')).toHaveCount(1);
    await field.locator('.cr-next').click();
    const route = button('Take this way · Intercept the courier');
    await expect(route).toBeEnabled();
    await route.click();
    await expect(field.locator('.cr-encounter .pose-ready')).toHaveCount(2);
    const fight = button('Fight Relay Courier');
    await expect(fight).toBeEnabled();
    const first = await read();
    expect(first.run?.stage).toBe('act1');
    expect(first.run?.fightId).toBeNull();
    expect(first.run?.nextFight?.extra).toBe(1);
    expect(first.runsLeft).toBe(0);
    await button('Return to gate').click();
    await button('Set out on an expedition').click();
    await expect(field).toHaveAttribute('data-expedition', 'relay-ford');
    await field.locator('.cr-next').click();
    await expect(fight).toBeEnabled();
    expect((await read()).run?.id).toBe(first.run?.id);
    await fight.click();
    // Combat mounts beside the gate. A battle present under the scrim
    // appears blank to players, so check the actual hit surface too.
    const arena = page.locator('body > .combat-instance.screen-battleTowerFight');
    await expect(arena).toBeVisible();
    await expect(sheet).toBeHidden();
    expect(await arena.evaluate(node => node.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2)))).toBe(true);
    const active = await read();
    expect(active.run?.id).toBe(first.run?.id);
    expect(active.run?.fightId).toBeTruthy();
    expect(active.runsLeft).toBe(0);
    await arena.getByRole('button', { name: 'Leave view' }).click();
    await page.locator('.game-alert-card').getByRole('button', { name: 'Confirm' }).click();
    await expect(arena).toHaveCount(0);
    await expect(field).toBeVisible();
    await button('Back to the fight').click();
    await expect(arena).toBeVisible();
    await expect(sheet).toBeHidden();
    expect((await read()).run?.fightId).toBe(active.run?.fightId);
    expect(errors).toEqual([]);
});

test('two players choose a route by signal and rejoin the very same fight from their own maps', async ({ page: leader, request, browser }) => {
    const other = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 360, height: 740 },
        isMobile: true, hasTouch: true, reducedMotion: 'no-preference', serviceWorkers: 'block' });
    const guest = await other.newPage();
    const errors: string[] = [];
    for (const p of [leader, guest]) p.on('pageerror', error => errors.push(error.message));
    const model = sectorPositionModel(101);
    const site = coastLayout(113)!.sites['brackwater-gate-113']!;
    const position = model.fallback(113, site.approach)!;
    const button = (p: Page, name: string) => p.locator('.coast-site-sheet').getByRole('button', { name, exact: true });
    const enter = async (p: Page, starterWorldModel: string) => {
        const account = await seedWorldActor(request, p.context(), position, model.location(position), {
            questLines: regionTwo, character: { level: 80, starterWorldModel },
        });
        await openWorld(p);
        await p.getByRole('button', { name: site.verb + ': ' + site.name, exact: true }).press('Enter');
        await button(p, 'Set out on an expedition').click();
        await expect(button(p, 'Form a party')).toBeEnabled();
        return account;
    };
    try {
        const friends = await Promise.all([enter(leader, 'starter-one'), enter(guest, 'starter-two')]);
        await button(leader, 'Form a party').click();
        await leader.getByLabel('Invite a player').fill(friends[1]!.name);
        await button(leader, 'Invite').click();
        await expect(leader.locator('.coast-record-list li').nth(1)).toContainText(friends[1]!.name + ': invited');
        await expect(guest.locator('.coast-room-duty')).toContainText(friends[0]!.name + ' invites you');
        await button(guest, 'Join').click();
        await button(guest, 'Ready').click();
        await expect(button(guest, 'Not ready')).toBeVisible();
        await expect(leader.locator('.coast-record-list li').nth(1)).toContainText(/: ready/);
        await button(leader, 'Ready').click();
        await expect(button(guest, 'Set out with the party')).toHaveCount(0);
        await button(leader, 'Set out with the party').click();
        await expect(guest.locator('.cr-advice')).toBeVisible();
        await expect(leader.locator('.cr-field .stronghold-player .pose-ready')).toHaveAttribute('data-actor', 'starter-one');
        await expect(guest.locator('.cr-field .stronghold-player .pose-ready')).toHaveAttribute('data-actor', 'starter-two');
        await button(guest, 'Intercept the courier').click();
        await expect(leader.locator('.cr-advice [role=status]')).toContainText('Intercept the courier');
        await Promise.all([guest, leader].map(p => p.locator('.cr-next').click()));
        const opening = 'Take this way · Intercept the courier';
        await expect(button(guest, opening)).toBeDisabled();
        await button(leader, opening).click();
        await expect(button(guest, 'Fight Relay Courier')).toBeEnabled();
        await expect(guest.locator('.cr-advice')).toHaveCount(0);
        await button(leader, 'Fight Relay Courier').click();
        await button(guest, 'Back to the fight').click();
        const ids: string[] = [];
        for (const [index, p] of [leader, guest].entries()) {
            await expect(p.locator('body > .combat-instance.screen-battleTowerFight')).toBeVisible();
            await expect(p.locator('.coast-site-sheet')).toBeHidden();
            const member = friends[index]!;
            const result = await request.post('/api/coast/expedition', { headers: member.headers, data: { playerName: member.name, action: 'state' } });
            expect(result.status()).toBe(200);
            const state: CoastExpeditionState = await result.json();
            expect(state.runsLeft).toBe(0);
            expect(state.run?.fightId).toBeTruthy();
            ids.push(state.run!.fightId!);
        }
        expect(ids[1]).toBe(ids[0]);
        expect(errors).toEqual([]);
    } finally {
        await other.close();
    }
});
