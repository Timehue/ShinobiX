import { expect, test } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test('clan missions show fresh progress and finish an interrupted award for the displayed week', async ({ page }) => {
    const save = uiAuditSave();
    if (!save.character) throw new Error('Missing Clan Hall test character');
    const name = save.character.name;
    const village = save.character.village;
    const clan = 'Lantern Hall';
    const month = new Date().toISOString().slice(0, 7);
    const weekKey = '2026-W39';
    Object.assign(save.character, {
        clan, clanFounder: true, clanBattleContrib: 27, clanMissionContrib: 50, clanEventContrib: 0, clanContribMonth: month,
    });
    const runtime = await installUiAuditRuntime(page, save);
    const treasury = { ryo: 3500, fateShards: 0, boneCharms: 0, auraStones: 0, mythicSeals: 0, warSupply: 0, items: [] };
    await page.route('**/api/save/clan-lanternhall*', route => route.fulfill({ json: route.request().method() === 'GET' ? {
        name: clan, village, founderName: name, createdAt: 1, level: 8, xp: 300, treasury,
        members: [{ name, village, level: 85, specialty: 'Ninjutsu', battleContrib: 27, eventContrib: 0,
            missionContrib: 50, isFounder: true, month }],
        notices: [], warHistory: [], joinRequests: [],
    } : { ok: true } }));
    const attempts: unknown[] = [];
    await page.route('**/api/clan/mission/claim*', async route => {
        if (route.request().method() === 'GET') {
            return route.fulfill({ json: {
                ok: true, weekKey, claimed: attempts.length ? ['battle', 'mission'] : ['battle'],
                paidThisWeek: attempts.length ? ['mission'] : [], pending: attempts.length ? [] : ['mission'],
                progressSinceClaim: { battle: 7 },
            } });
        }
        attempts.push(route.request().postDataJSON());
        const character = { ...runtime.serverSave().character, clanPoints: 65 };
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(character, version);
        await route.fulfill({ json: {
            ok: true, weekKey, missionKey: 'mission', claimed: ['battle', 'mission'], paidThisWeek: ['mission'],
            treasury, xp: 300, level: 8, character, _saveVersion: version,
        } });
    });
    await page.addInitScript(() => sessionStorage.setItem('clan.initialView', 'missions'));
    await expectUiAuditBoot(page, runtime, 'clan');
    const tabs = page.locator('.clan-tabs');
    const goals = tabs.getByRole('button', { name: 'Missions', exact: true });
    await expect(goals).toHaveClass(/active/);
    await expect(page.locator('.clan-mission-grid')).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem('clan.initialView'))).toBeNull();
    const overview = tabs.getByRole('button', { name: 'Overview', exact: true });
    await overview.click();
    await expect(overview).toHaveClass(/active/);
    await expect(page.locator('.clan-mission-grid')).toHaveCount(0);
    await goals.click();
    const battles = page.locator('.clan-mission-card').filter({ hasText: 'Win 20 Battles' });
    const missions = page.locator('.clan-mission-card').filter({ hasText: 'Complete 50 Missions' });
    await expect(battles).toContainText('7 / 20');
    await expect(battles).not.toContainText('Reward claimed');
    await expect(battles.getByRole('button')).toHaveCount(0);
    await missions.getByRole('button', { name: 'Finish claim', exact: true }).click();
    await expect(missions).toContainText('Reward claimed');
    expect(attempts).toEqual([{ playerName: name, clan, missionKey: 'mission', weekKey }]);
    await expect(battles).toContainText('7 / 20');
    await expect(battles).not.toContainText('Reward claimed');
    await expect(page.getByRole('complementary', { name: 'Device and server saves diverged' })).toHaveCount(0);
});

test('an older clan list cannot replace a newly founded clan or sync a former roster', async ({ page }) => {
    const save = uiAuditSave();
    if (!save.character) throw new Error('Missing Clan Hall test character');
    const { name, village } = save.character;
    Object.assign(save.character, { clan: '', clanFounder: false });
    const runtime = await installUiAuditRuntime(page, save);
    let release!: () => void;
    let requested = false;
    const delayed = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/clans/list*', async route => {
        requested = true;
        await delayed;
        return route.fulfill({ json: [{
            name: 'Former Hall', village, founderName: 'River Guard', level: 1, xp: 0, createdAt: 1,
            members: [{ name, village, level: 72 }], notices: [], warHistory: [], joinRequests: [],
        }] });
    });
    let founded: Record<string, unknown> | null = null;
    let staleReads = 0;
    let lookupAvailable = false;
    let creates = 0;
    await page.route('**/api/save/clan-formerhall*', route => {
        staleReads++;
        return route.fulfill({ status: 404, json: {} });
    });
    await page.route('**/api/save/clan-reedwatch*', route => {
        if (route.request().method() === 'GET') {
            if (!lookupAvailable) return route.fulfill({ status: 503, json: {} });
            return route.fulfill({ status: founded ? 200 : 404, json: founded ?? {} });
        }
        if (!founded) creates++;
        founded = { ...founded, ...route.request().postDataJSON() };
        return route.fulfill({ json: { ok: true } });
    });
    try {
        await expectUiAuditBoot(page, runtime, 'clan');
        await expect.poll(() => requested).toBe(true);
        await page.locator('.clan-join-grid input:not([type="file"])').first().fill('Reed Watch');
        const create = page.getByRole('button', { name: 'Create clan', exact: true });
        await create.click();
        const notice = page.getByRole('alertdialog', { name: 'Notice' });
        await expect(notice).toContainText('Could not verify the clan name. Try again.');
        await notice.getByRole('button', { name: 'OK', exact: true }).click();
        await expect(notice).toBeHidden();
        await expect(create).toBeEnabled();
        expect(creates).toBe(0);
        lookupAvailable = true;
        await create.click();
        const title = page.locator('.clan-title-block h2');
        await expect(title).toHaveText('Reed Watch');
        const answered = page.waitForResponse(response => new URL(response.url()).pathname === '/api/clans/list');
        release();
        await (await answered).finished();
        await page.locator('.clan-tabs').getByRole('button', { name: 'Roster', exact: true }).click();
        await expect(page.locator('.clan-tabs button.active')).toHaveText('Roster');
        await expect(title).toHaveText('Reed Watch');
        expect(creates).toBe(1);
        expect(staleReads).toBe(0);
    } finally {
        release();
    }
});

test('acceptance during a name check cancels the obsolete founding request', async ({ page }) => {
    const save = uiAuditSave();
    if (!save.character) throw new Error('Missing Clan Hall test character');
    const { name, village } = save.character;
    Object.assign(save.character, { clan: '', clanFounder: false });
    const runtime = await installUiAuditRuntime(page, save);
    const accepted = {
        name: 'Rain Watch', village, founderName: 'Willow', level: 2, xp: 0, createdAt: 1,
        members: [{ name, village, level: 72 }], notices: [], warHistory: [], joinRequests: [],
    };
    let accept!: () => void;
    let finishLookup!: () => void;
    const waiting = new Promise<void>(resolve => { accept = resolve; });
    const lookup = new Promise<void>(resolve => { finishLookup = resolve; });
    let attempts = 0;
    let manualRefresh = false;
    await page.route('**/api/clans/list*', async route => {
        if (!manualRefresh) return route.fulfill({ json: [{ ...accepted, members: [] }] });
        await waiting;
        return route.fulfill({ json: [accepted] });
    });
    await page.route('**/api/save/clan-rainwatch*', route =>
        route.fulfill({ json: route.request().method() === 'GET' ? accepted : { ok: true } }));
    await page.route('**/api/save/clan-cedarpath*', async route => {
        if (route.request().method() !== 'GET') {
            attempts++;
            return route.fulfill({ json: { ok: true } });
        }
        accept();
        await lookup;
        return route.fulfill({ status: 404, json: {} });
    });
    try {
        await expectUiAuditBoot(page, runtime, 'clan');
        const panel = page.locator('.clan-browse-panel');
        // Refresh starts enabled before the initial effect runs. Wait until its list
        // is on screen so the held response belongs to the manual request.
        await expect(panel.locator('.clan-request-card strong')).toHaveText(accepted.name);
        const refresh = panel.getByRole('button', { name: 'Refresh', exact: true });
        await expect(refresh).toBeEnabled();
        manualRefresh = true;
        const pending = page.waitForRequest('**/api/clans/list*');
        await refresh.click();
        await pending;
        await page.locator('.clan-join-grid input:not([type="file"])').first().fill('Cedar Path');
        await page.getByRole('button', { name: 'Create clan', exact: true }).click();
        const title = page.locator('.clan-title-block h2');
        await expect(title).toHaveText('Rain Watch');
        await page.locator('.clan-tabs').getByRole('button', { name: 'Roster', exact: true }).click();
        const leave = page.locator('.clan-membership-actions').getByRole('button', { name: 'Leave clan' });
        await expect(leave).toBeDisabled();
        finishLookup();
        await expect(leave).toBeEnabled();
        await expect(title).toHaveText('Rain Watch');
        expect(attempts).toBe(0);
    } finally {
        accept();
        finishLookup();
    }
});
