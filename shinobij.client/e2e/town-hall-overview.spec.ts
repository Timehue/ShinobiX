import { expect, test } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

// One screen serves every village, so each one proves the leader row shows
// tracked values and never the invented citizen and strength totals.
const villages = ['Stormveil Village', 'Ashen Leaf Village', 'Frostfang Village', 'Moonshadow Village'];

for (const village of villages) {
    test(`${village} overview shows tracked stats only`, async ({ page }) => {
        const save = uiAuditSave();
        save.character = { ...save.character, village };
        const runtime = await installUiAuditRuntime(page, save);
        const stored = { contributionPoints: 240_130 };
        await page.route('**/api/game-state', route => {
            if (route.request().method() !== 'GET') return route.fulfill({ json: { ok: true } });
            return route.fulfill({ json: { villageStates: { [village.toLowerCase().replace(/[^a-z]/g, '')]: stored }, arenaActiveFights: [] } });
        });
        await page.route(url => url.pathname === '/api/village/state', route => route.fulfill({ json: { ok: true, village, state: stored } }));
        await page.route('**/api/village-guard/list', route => route.fulfill({ json: [{ name: 'Ren', level: 40 }, { name: 'Kai', level: 52 }] }));
        await expectUiAuditBoot(page, runtime, 'townHall');
        const leader = page.locator('.town-leader-row');
        await expect(leader).toContainText('2 guards on duty · 240,130 contribution points');
        await expect(leader).not.toContainText(/citizens|strength/i);
    });

    test(`${village} vacant seat shows the empty seat art and no invented ranking`, async ({ page }, testInfo) => {
        const save = uiAuditSave();
        save.character = { ...save.character, village };
        const runtime = await installUiAuditRuntime(page, save);
        await page.route(url => url.pathname === '/api/village/kage', route => route.fulfill({ json: { kageSystemUnlocked: true, seatedKage: null, challenge: null } }));
        await expectUiAuditBoot(page, runtime, 'townHall');
        const leader = page.locator('.town-leader-row').first();
        await expect(leader).toContainText('Unclaimed');
        await expect(leader.locator('img')).toHaveAttribute('src', '/portraits/cinematic/storywide/kage-seat-vacant-v1.webp');
        await expect.poll(() => leader.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
        await leader.screenshot({ path: testInfo.outputPath('vacant-seat.png') });
        await page.getByRole('navigation', { name: 'Town Hall sections' }).getByRole('button', { name: 'Council', exact: true }).click();
        await expect(page.getByText('Account 7+ days old')).toBeVisible();
        await expect(page.getByText(/· Candidate/)).toHaveCount(0);
        await expect(page.getByText(/^\d+ points$/)).toHaveCount(0);
    });
}

test('a late Anbu roster refresh preserves the server-confirmed vacant Kage seat', async ({ page }) => {
    const save = uiAuditSave();
    save.character = { ...save.character, village: 'Moonshadow Village' };
    const runtime = await installUiAuditRuntime(page, save);
    const roster = Promise.withResolvers<void>();
    await page.route(url => url.pathname === '/api/village/hush', async route => {
        await roster.promise;
        await route.fulfill({ json: { appointed: ['Rin'], earned: [], members: ['Rin'] } });
    });
    await page.route(url => url.pathname === '/api/village/kage', route =>
        route.fulfill({ json: { kageSystemUnlocked: true, seatedKage: null, challenge: null } }));

    try {
        await expectUiAuditBoot(page, runtime, 'townHall');
        await expect(page.locator('.town-leader-row').first()).toContainText('Unclaimed');
        await page.getByRole('navigation', { name: 'Town Hall sections' }).getByRole('button', { name: 'Council', exact: true }).click();
        roster.resolve();
        await expect(page.locator('.clan-guard-row strong').filter({ hasText: /^Rin$/ })).toBeVisible();
        const seat = page.locator('.town-kage-card');
        await expect(seat).toContainText('Unclaimed');
        await expect(seat.locator('img')).toHaveAttribute('src', '/portraits/cinematic/storywide/kage-seat-vacant-v1.webp');
    } finally {
        roster.resolve();
    }
});

test('a lost order receipt reuses its ID and confirms pin and deletion on the returned board', async ({ page }) => {
    const village = 'Stormveil Village', save = uiAuditSave();
    save.character = { ...save.character, village };
    const runtime = await installUiAuditRuntime(page, save);
    const posted: string[] = [];
    let rows: Array<{ id: string; pinned: boolean }> = [];
    await page.route(url => url.pathname === '/api/village/state', route =>
        route.fulfill({ json: { ok: true, village, state: { noticePosts: rows } } }));
    await page.route(url => url.pathname === '/api/village/kage', route =>
        route.fulfill({ json: { kageSystemUnlocked: true, seatedKage: 'AuditNinja', challenge: null } }));
    await page.route('**/api/village/orders', route => {
        const body = route.request().postDataJSON();
        if (body.action === 'post') {
            posted.push(body.id);
            if (!rows.some(row => row.id === body.id)) rows.push(body);
            if (posted.length === 1) return route.fulfill({ json: { ok: true, noticePosts: [] } });
        }
        if (body.action === 'pin') rows = rows.map(row => row.id === body.id ? { ...row, pinned: body.pinned } : row);
        if (body.action === 'delete') rows = rows.filter(row => row.id !== body.id);
        return route.fulfill({ json: { ok: true, noticePosts: rows } });
    });
    await expectUiAuditBoot(page, runtime, 'townHall');
    await page.getByRole('navigation', { name: 'Town Hall sections' }).getByRole('button', { name: 'Orders', exact: true }).click();
    const board = page.locator('.town-notice-board');
    const title = board.getByLabel('Order title');
    await title.fill('Watch rotation');
    await board.getByLabel('Order message').fill('Meet at the pass at dusk.');
    const submit = board.getByRole('button', { name: 'Post order' });
    await submit.click();
    const warning = page.getByRole('alertdialog', { name: 'Notice' });
    await expect(warning).toContainText('Could not confirm village orders');
    await warning.getByRole('button').first().click();
    await expect(title).toHaveValue('Watch rotation');
    await submit.click();
    await expect(title).toHaveValue('');
    expect(posted).toHaveLength(2);
    expect(posted[1]).toBe(posted[0]);
    await expect(board.locator('.notice-post')).toHaveCount(1);
    await board.getByRole('button', { name: 'Unpin', exact: true }).click();
    await expect(board.getByRole('button', { name: 'Pin', exact: true })).toBeVisible();
    await board.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(board.getByText('No active orders.')).toBeVisible();
    expect(rows).toHaveLength(0);
});

test('the last treasury item stays recoverable after a lost reply and a reload', async ({ page }) => {
    const village = 'Stormveil Village', save = uiAuditSave();
    const runtime = await installUiAuditRuntime(page, save);
    const itemId = 'pet-treat';
    const sent: string[] = [];
    await page.route(url => url.pathname === '/api/village/state', route => route.fulfill({
        json: { ok: true, village, state: { treasury: { ryo: 100, items: sent.length ? [] : [{ itemId, count: 1 }] } } },
    }));
    await page.route(url => url.pathname === '/api/village/kage', route => route.fulfill({
        json: { kageSystemUnlocked: true, seatedKage: 'AuditNinja', challenge: null },
    }));
    await page.route('**/api/village/treasury/transfer', async route => {
        const body = route.request().postDataJSON();
        sent.push(body.requestId);
        if (sent.length === 1) {
            save.character = { ...save.character, itemStacks: [{ itemId, count: 1 }] };
            runtime.commitServerCharacter(save.character, runtime.currentVersion() + 1);
            return route.fulfill({ json: { ok: true } });
        }
        return route.fulfill({ json: { ok: true, itemId: body.itemId, requestId: body.requestId, recipientName: 'auditninja',
            replayed: true, character: save.character, _saveVersion: runtime.currentVersion() } });
    });
    const open = () => page.getByRole('navigation', { name: 'Town Hall sections' }).getByRole('button', { name: 'Treasury', exact: true }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Confirm' });
    await expectUiAuditBoot(page, runtime, 'townHall');
    await open();
    await page.locator('#village-gift-recipient').selectOption('AuditNinja');
    await page.locator('#village-gift-item').selectOption(itemId);
    await page.getByRole('button', { name: 'Gift donated item' }).click();
    await confirm.getByRole('button', { name: 'Send', exact: true }).click();
    const notice = page.getByRole('alertdialog', { name: 'Notice' });
    await expect(notice).toContainText('Gift unconfirmed');
    await notice.getByRole('button').first().click();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await open();
    const retry = page.getByRole('button', { name: /Retry gift to auditninja/i });
    await expect(retry).toBeVisible();
    await expect(page.locator('#village-gift-item option')).toHaveCount(1);
    expect(sent).toHaveLength(1);
    await retry.click();
    await confirm.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Gift resource' })).toBeEnabled();
    await expect(retry).toHaveCount(0);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toBeTruthy();
    expect(sent[1]).toBe(sent[0]);
});


test('daily town rewards wait for a matching receipt and keep the next day open', async ({ page }) => {
    const save = uiAuditSave(), village = 'Stormveil Village';
    save.character = { ...save.character, village, profession: 'vanguard', ryo: 1000, honorSeals: 0, fateShards: 0, boneCharms: 0 };
    const runtime = await installUiAuditRuntime(page, save);
    const treasury = { ryo: 1500, honorSeals: 50, boneCharms: 2 };
    let maps = 0, agendas = 0;
    const dates: string[] = [];
    await page.route('**/api/village/war-map', route => route.fulfill({ json: { ok: true, contests: [], villages: [{
        village, sectors: [], sectorsHeld: 13, provisions: 500, materialPoints: 300, structures: {},
    }] } }));
    await page.route(url => url.pathname === '/api/village/state', route => route.fulfill({
        json: { ok: true, village, state: { contributionPoints: maps > 1 ? 28 : 0, treasury: agendas ? treasury : {} } },
    }));
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/village/claim-*', async route => {
        const body = route.request().postDataJSON();
        dates.push(body.claimDate);
        const map = route.request().url().endsWith('claim-map-control');
        const owner = { village, playerName: 'auditninja', claimDate: body.claimDate };
        const stamp = { ok: true, ...owner, alreadyClaimed: false };
        const earned = { ryo: 1300, honorSeals: 26, fateShards: 1, boneCharms: 4 };
        const balances = { ...earned, ryo: 2300 };
        if (map && ++maps === 1) {
            await pending;
            return route.fulfill({ json: { ...stamp, _saveVersion: runtime.currentVersion() + 1, villageMerit: 15,
                playerName: 'visitor', sectors: 13, granted: earned, balances } });
        }
        const version = runtime.currentVersion() + 1;
        const character = runtime.serverSave().character;
        if (map) {
            runtime.commitServerCharacter({ ...character, ...balances, villageMerit: 15, claimedMapControlDate: body.claimDate }, version);
            return route.fulfill({ json: { ...stamp, _saveVersion: version, villageMerit: 15, sectors: 13, granted: earned, balances } });
        }
        agendas++;
        const paid = { ryo: 3050, honorSeals: 34, boneCharms: 5 };
        runtime.commitServerCharacter({ ...character, ...paid, villageMerit: 35, claimedVillageAgendaDate: body.claimDate }, version);
        return route.fulfill({ json: { ...stamp, _saveVersion: version, villageMerit: 35, treasury, granted: treasury,
            personalAlreadyClaimed: false, treasuryAlreadyClaimed: false,
            personal: { granted: { ryo: 750, honorSeals: 8, boneCharms: 1 }, balances: paid, alreadyClaimed: false } } });
    });
    await expectUiAuditBoot(page, runtime, 'townHall');
    const hint = page.locator('.screen-hint-dismiss');
    if (await hint.isVisible()) await hint.click();
    const control = page.locator('.town-priority-card').filter({ hasText: 'Map Control' });
    const agenda = page.locator('.town-priority-card').filter({ hasText: 'Daily Agenda' });
    const yieldButton = control.getByRole('button', { name: 'Claim territory yield' });
    await expect(control).toContainText('26 Honor Seals · +1 Fate Shard · +4 Bone Charms');
    await expect(agenda.getByRole('button')).toBeEnabled();
    await yieldButton.click();
    try {
        await expect(control.getByRole('button')).toBeDisabled();
        await expect(agenda.getByRole('button')).toBeDisabled();
        await expect.poll(() => maps).toBe(1);
    } finally { release(); }
    const warning = page.getByRole('alertdialog', { name: 'Notice' });
    await expect(warning).toContainText('Reward unconfirmed');
    await warning.getByRole('button').first().click();
    await yieldButton.click();
    await expect(control.getByRole('button', { name: 'Claimed today' })).toBeDisabled();
    await agenda.getByRole('button', { name: 'Claim rewards' }).click();
    await expect(agenda.getByRole('button', { name: 'Claimed today' })).toBeDisabled();
    expect(dates[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(dates).toEqual([dates[0], dates[0], dates[0]]);
    expect(runtime.serverSave().character).toMatchObject({ fateShards: 1, honorSeals: 34, ryo: 3050, boneCharms: 5 });
    expect(runtime.saveConflictCount()).toBe(0);
    await page.clock.setFixedTime(new Date(Date.parse(dates[0] + 'T12:00:00Z') + 86400000));
    await expect(yieldButton).toBeEnabled();
    await expect(agenda.getByRole('button', { name: 'Claim rewards' })).toBeEnabled();
    expect(maps).toBe(2);
    expect(agendas).toBe(1);
});
