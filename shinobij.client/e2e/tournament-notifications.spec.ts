import { expect, test } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime } from './helpers/ui-audit-runtime';

test('a tournament reminder opens the bracket from the map and from another district tab', async ({ page }) => {
    test.setTimeout(90_000);
    await installUiAuditRuntime(page);
    const signupEndsAt = Date.now() + 600_000;
    const tournamentSchedule = { status: 'signup', signupEndsAt, endsAt: signupEndsAt + 3_600_000 };
    await page.route('**/api/game-state', route => route.fulfill({ json: {
        villageStates: {}, arenaActiveFights: [], tournamentSchedule,
    } }));
    await page.route('**/api/tournaments/event', route => route.fulfill({ json: {
        playerId: 'auditninja', serverNow: Date.now(),
        event: {
            ...tournamentSchedule, id: 'autumn', name: 'Autumn Arena Cup', mode: 'standard', notes: '',
            maxEntries: 8, readySeconds: 120, petFormat: '1v1', entries: [], matches: [],
            round: 0, rounds: 0, champion: null, createdAt: Date.now(),
        },
    } }));
    await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' });
    const reminder = page.getByRole('button', { name: 'Tournament signup', exact: true });
    const title = page.getByRole('heading', { name: 'Autumn Arena Cup' });
    await reminder.click();
    await expect(title).toBeVisible();
    await page.getByRole('button', { name: 'Ranked', exact: true }).click();
    await expect(title).toHaveCount(0);
    await reminder.click();
    await expect(title).toBeVisible();
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('arenaTab.v1:auditninja:district'))).toBe('tournaments');
});

test('the public leaderboard distinguishes signup, live, complete and cancelled tournaments', async ({ page }) => {
    test.setTimeout(90_000);
    let status = 'signup';
    const signupEndsAt = Date.now() + 600_000;
    await page.addInitScript(() => localStorage.setItem('shinobix:storage-notice-ack', '1'));
    await page.route('**/api/**', route => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/api/game-state') return route.fulfill({ json: {
            tournamentSchedule: { status, signupEndsAt, endsAt: signupEndsAt + 3_600_000 },
        } });
        if (path === '/api/player/leaderboards') return route.fulfill({ json: { boards: [] } });
        return route.fulfill({ json: {} });
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    for (const [phase, title] of [
        ['signup', 'Tournament signup open'], ['live', 'Tournament live'],
        ['complete', 'Tournament complete'], ['cancelled', 'Tournament cancelled'],
    ]) {
        status = phase;
        await page.getByRole('button', { name: 'Leaderboard', exact: true }).first().click();
        await page.getByRole('button', { name: 'Tournament', exact: true }).click();
        const notice = page.locator('.start-tournament-card');
        await expect(notice.getByRole('heading', { name: title, exact: true })).toBeVisible();
        await expect(notice).not.toContainText('Ended');
        await page.locator('.start-leaderboard').getByRole('button', { name: 'Back', exact: true }).click();
    }
});

test('the Hall retries an unavailable bracket, shows both champions and links to the Arena', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page);
    let attempts = 0;
    await page.route('**/api/tournaments/event', async route => {
        if (++attempts === 1) return route.fulfill({ status: 503, json: { error: 'Bracket is refreshing.' } });
        const now = Date.now();
        const entrant = (name: string, accepted = true) => ({ id: name.toLowerCase(), name, accepted });
        return route.fulfill({ json: {
            playerId: 'auditninja', serverNow: now, event: {
                id: 'pair-cup', name: 'River Cup', mode: '2v2', status: 'complete', notes: '',
                createdAt: now - 8_000_000, signupEndsAt: now - 4_000_000, endsAt: now - 400_000,
                maxEntries: 8, readySeconds: 120, petFormat: '1v1', matches: [], round: 1, rounds: 1,
                entries: [{ id: 'current', members: [entrant('Mist'), entrant('Reed')] },
                    { id: 'rain', members: [entrant('Rill'), entrant('Vale')] },
                    { id: 'pending', members: [entrant('Gale'), entrant('Stone', false)] }],
                champion: 'current',
            },
        } });
    });
    await expectUiAuditBoot(page, runtime, 'hallOfLegends');
    await page.getByRole('button', { name: 'Tournament', exact: true }).click();
    const error = page.getByRole('alert').filter({ hasText: 'Could not load the tournament board' });
    await expect(error).toBeVisible();
    await expect(page.getByText(/No tournament is on record/)).toHaveCount(0);
    await error.getByRole('button', { name: 'Retry' }).click();
    const record = page.getByRole('region', { name: 'Tournament record' });
    await expect(record).toContainText('Champions · Mist + Reed');
    await expect(record).toContainText('Confirmed pairs (2)');
    await expect(record).not.toContainText('Stone');
    await record.getByRole('button', { name: 'View bracket' }).click();
    await expect(page.getByRole('region', { name: 'Tournaments', exact: true })
        .getByRole('heading', { name: 'River Cup' })).toBeVisible();
});
