import { test, expect } from '@playwright/test';
import { CHRONICLE_STARTER_GRANT_IDS, createMatch, projectMatchForViewer } from '../../shared/chronicle-duel';
import type { Tournament, TournamentResponse } from '../../shared/tournaments';
const fixture = (mode: Tournament['mode'] = 'standard'): Tournament => ({ id: 'qa-event', name: 'Autumn Arena Cup', mode, notes: 'Meet in the Arena before signup closes.',
    createdAt: Date.now(), signupEndsAt: Date.now() + 600_000, endsAt: Date.now() + 4200_000, status: 'signup',
    maxEntries: 16, readySeconds: 120, petFormat: '1v1', entries: [], matches: [], round: 0, rounds: 0, champion: null });
test('admin chooses all five modes and starts a custom signup timer', async ({ page }) => {
    let data: TournamentResponse = { event: null, serverNow: Date.now(), playerId: '' };
    let submitted: Record<string, unknown> | undefined;
    await page.route('**/api/tournaments/event', async route => {
        if (route.request().method() === 'POST') { submitted = route.request().postDataJSON(); data = { ...data, event: { ...fixture('pet'), name: String(submitted!.name) } }; }
        await route.fulfill({ json: data });
    });
    await page.goto('/tournament-qa.html?admin', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Start signup timer' })).toBeEnabled();
    for (const mode of ['pet', '2v2', 'ranked', 'standard', 'card']) await page.getByLabel('Type and rules').selectOption(mode);
    await page.getByLabel('Type and rules').selectOption('pet');
    await page.getByLabel('Signup timer (minutes)').fill('45');
    await page.getByLabel('Pet formation').selectOption('2v2');
    await page.screenshot({ path: 'test-results/tournament-admin-desktop.png', fullPage: true });
    await page.getByRole('button', { name: 'Start signup timer' }).click();
    await expect(page.getByRole('button', { name: 'Cancel tournament', exact: true })).toBeVisible();
    expect(submitted).toMatchObject({ action: 'create', mode: 'pet', signupMinutes: 45, petFormat: '2v2' });
});
test('tournament tab stays visible with Dojo Circuit off; pairs require partner acceptance', async ({ page }) => {
    const event = fixture('2v2');
    await page.route('**/api/tournaments/event', async route => {
        const body = route.request().method() === 'POST' ? route.request().postDataJSON() : null;
        if (body?.action === 'join') event.entries = [{ id: 'pair', members: [{ id: 'akira', name: 'Akira', accepted: true }, { id: 'ren', name: body.partner, accepted: false }] }];
        await route.fulfill({ json: { event, serverNow: Date.now(), playerId: 'akira' } });
    });
    await page.goto('/tournament-qa.html');
    await expect(page.getByRole('button', { name: 'Tournaments', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Dojo Circuit', exact: true })).toHaveCount(0);
    const partner = page.getByLabel('Partner’s player name');
    await partner.fill('  AKIRA  ');
    await expect(page.getByRole('button', { name: 'Sign up and invite partner' })).toBeDisabled();
    await expect(page.getByText('Choose another player who is not already entered or invited.')).toBeVisible();
    await partner.fill('Ren');
    await page.getByRole('button', { name: 'Sign up and invite partner' }).click();
    await expect(page.getByText('Ren (invited)', { exact: false })).toBeVisible();
    await expect(page.getByText('0 confirmed pairs', { exact: false })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'test-results/tournament-signup-mobile.png', fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
});
test('live bracket readies a player and renders desktop and mobile without page overflow', async ({ page }) => {
    const event = fixture(); event.status = 'live'; event.signupEndsAt = Date.now() - 1000; event.endsAt = event.signupEndsAt + 3600_000; event.round = 1; event.rounds = 2;
    event.entries = ['akira', 'ren', 'sora'].map(id => ({ id, members: [{ id, name: id, accepted: true }] }));
    event.matches = [{ id: 'm1', round: 1, a: 'akira', b: 'ren', ready: [], readyEndsAt: Date.now() + 120_000, endsAt: Date.now() + 1200_000, battleId: 'qa', status: 'waiting', winner: null },
        { id: 'm2', round: 1, a: 'sora', b: null, ready: [], readyEndsAt: Date.now(), endsAt: Date.now() + 1200_000, battleId: 'qa2', status: 'done', winner: 'sora', reason: 'Bye' }];
    await page.route('**/api/tournaments/event', async route => {
        if (route.request().method() === 'POST') event.matches[0].ready = ['akira'];
        await route.fulfill({ json: { event, serverNow: Date.now(), playerId: 'akira' } });
    });
    await page.goto('/tournament-qa.html');
    await page.getByRole('button', { name: 'Ready for this round' }).click();
    await expect(page.getByRole('button', { name: 'Ready, waiting for opponents' })).toBeDisabled();
    await page.screenshot({ path: 'test-results/tournament-bracket-desktop.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'test-results/tournament-bracket-mobile.png', fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
});

test('closing the round releases an active card table back to the tournament without a forfeit', async ({ page }) => {
    const event = fixture('card');
    event.status = 'live'; event.round = 1; event.rounds = 1;
    event.entries = ['akira', 'ren'].map(id => ({ id, members: [{ id, name: id, accepted: true }] }));
    const round = { id: 'final', round: 1, a: 'akira', b: 'ren', ready: ['akira', 'ren'], readyEndsAt: Date.now(),
        endsAt: Date.now() + 60_000, battleId: 'bracket', status: 'active' as const, winner: null, cardMatchId: 'card-final' };
    event.matches = [round];
    await page.route('**/api/tournaments/event', route => route.fulfill({ json: { event, serverNow: Date.now(), playerId: 'akira' } }));
    const actions: string[] = [];
    const deck = CHRONICLE_STARTER_GRANT_IDS.slice(0, 40);
    const game = createMatch('akira', deck, 'ren', deck, () => 0.5, Date.now());
    const session = projectMatchForViewer(game, 'p1');
    let closed = false;
    await page.route('**/api/card-clash/match', async route => {
        const { action } = route.request().postDataJSON();
        actions.push(action);
        if (!closed) return route.fulfill({ json: { session } });
        event.status = 'complete'; event.champion = 'akira';
        event.matches = [{ ...round, status: 'done', winner: 'akira' }];
        await route.fulfill({ status: 409, json: { error: 'This tournament round is closed.',
            session: { status: 'done', terminalReason: 'round-closed' } } });
    });
    await page.goto('/tournament-qa.html');
    await page.getByRole('button', { name: 'Open the tile-card duel' }).click();
    await expect(page.locator('.chronicle-table')).toBeVisible();
    closed = true;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.getByRole('heading', { name: 'Round closed' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry joining battle' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Back to tournament' }).click();
    await expect(page.getByText('Champion · akira', { exact: true })).toBeVisible();
    expect(actions).toContain('join');
    expect(actions).toContain('state');
    expect(actions).not.toContain('forfeit');
});

test('a damaged ready reply leaves the last bracket visible and refresh recovers the server choice', async ({ page }) => {
    const event = fixture('standard');
    Object.assign(event, { status: 'live', round: 1, rounds: 1 });
    event.entries = ['akira', 'ren'].map(id => ({ id, members: [{ id, name: id, accepted: true }] }));
    event.matches = [{ id: 'final', round: 1, a: 'akira', b: 'ren', ready: [], readyEndsAt: Date.now() + 120_000,
        endsAt: event.endsAt, battleId: 'combat', status: 'waiting', winner: null }];
    let interrupted = false, commands = 0;
    await page.route('**/api/tournaments/event', async route => {
        if (route.request().method() === 'POST') {
            commands++;
            event.matches[0].ready = ['akira'];
            interrupted = true;
        }
        return route.fulfill({ json: {
            event: interrupted ? { ...event, entries: null } : event, serverNow: Date.now(), playerId: 'akira',
        } });
    });
    await page.goto('/tournament-qa.html');
    await page.getByRole('button', { name: 'Ready for this round' }).click();
    await expect(page.getByRole('alert')).toContainText('Could not confirm this tournament board');
    await expect(page.getByText('Your round 1: akira vs ren')).toBeVisible();
    await expect(page.getByText(/0\/2 players ready/)).toBeVisible();
    interrupted = false;
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Ready, waiting for opponents' })).toBeDisabled();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(commands).toBe(1);
});
