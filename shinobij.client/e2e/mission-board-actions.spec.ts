import { expect, test } from '@playwright/test';
import { installDateOnlyClock, setDateOnlyClock } from './helpers/date-only-clock';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test('the Guild pauses Apex contracts while a hunter decides whether to give up a trail', async ({ page }) => {
    const missionId = 'hunt-wild-boar';
    const save = uiAuditSave();
    save.character = { ...save.character, hunterRank: 5 };
    save.acceptedMissionIds = [missionId];
    save.missionProgress = { [missionId]: 1 };
    const runtime = await installUiAuditRuntime(page, save);
    const mutations: string[] = [];
    await page.route('**/api/missions/hunt-trail', route => {
        const { action } = route.request().postDataJSON();
        if (action !== 'state') mutations.push(action);
        return route.fulfill({ json: {
            ok: true, missionId, _saveVersion: runtime.currentVersion(),
            acceptedMissionIds: [missionId], missionProgress: save.missionProgress,
            state: { missionId, runId: 'marked-path', quality: 0, progress: 1, requiredTracks: 3, ready: false, sector: 19 },
        } });
    });
    await expectUiAuditBoot(page, runtime, 'hunting');
    const fight = page.locator('.apex-fight');
    await expect(fight).toBeEnabled();
    const giveUp = page.getByRole('button', { name: 'Give up', exact: true });
    await giveUp.click();
    const prompt = page.getByRole('alertdialog', { name: 'Abandon contract' });
    await expect(prompt).toBeVisible();
    await expect(fight).toBeDisabled();
    await expect(page.locator('.apex-claim')).toBeDisabled();
    await prompt.getByRole('button', { name: 'Cancel' }).click();
    await expect(giveUp).toBeEnabled();
    await expect(fight).toBeEnabled();
    expect(mutations).toEqual([]);
});

test('the Mission Hall starts one battle for a double tap and releases the board after a refusal', async ({ page }) => {
    const runtime = await installUiAuditRuntime(page, uiAuditSave());
    const attempts: string[] = [];
    let release!: () => void;
    const waitForResponse = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/missions/combat-start', async route => {
        attempts.push(route.request().postDataJSON().missionId);
        await waitForResponse;
        await route.fulfill({ status: 409, json: { error: 'This mission is on hold.' } });
    });
    await expectUiAuditBoot(page, runtime, 'missions');
    await page.locator('#mission-tab-combat').click();
    const begin = page.locator('button.mh-combat-btn').filter({ hasText: 'Begin mission' }).first();
    try {
        await expect(begin).toBeEnabled();
        await begin.evaluate(button => {
            const start = button as HTMLButtonElement;
            start.click();
            start.click();
        });
        await expect.poll(() => attempts.length).toBe(1);
        await expect(page.locator('.mh-combat-btn-label').filter({ hasText: 'Starting' })).toHaveCount(1);
        await expect(begin).toBeDisabled();
    } finally {
        release();
    }
    const notice = page.getByRole('alertdialog', { name: 'Notice' });
    await expect(notice).toContainText('This mission is on hold.');
    await notice.getByRole('button').last().click();
    await expect(notice).toHaveCount(0);
    await expect(begin).toBeEnabled();
    expect(attempts).toHaveLength(1);
});

for (const screen of ['missions', 'logbook'] as const) {
    test(`${screen} keeps a ready claim on hold only until the player cancels abandonment`, async ({ page }) => {
        const missionId = 'fetch-d-supply-trail';
        const save = uiAuditSave();
        const state = { missionId, runId: 'supply-trail', acceptedAt: Date.now() - 1_000 };
        save.character = { ...save.character, serverFieldMissionRuns: { [missionId]: state } };
        save.acceptedMissionIds = [missionId];
        save.missionProgress = { [missionId]: 3, [`${missionId}:raids`]: 1 };
        const runtime = await installUiAuditRuntime(page, save);
        const mutations: string[] = [];
        await page.route('**/api/missions/field-trail', route => {
            const { action } = route.request().postDataJSON();
            if (action !== 'state') mutations.push(action);
            return route.fulfill({ json: {
                ok: true, state, _saveVersion: runtime.currentVersion(),
                character: save.character, acceptedMissionIds: save.acceptedMissionIds, missionProgress: save.missionProgress,
            } });
        });
        await expectUiAuditBoot(page, runtime, screen);
        if (screen === 'missions') await page.locator('#mission-tab-field').click();
        const card = page.locator('.mh-field-card.mh-field-accepted, .mission-card').filter({ hasText: 'D Rank Supply Trail Sweep' }).first();
        const claim = card.locator('button').filter({ hasText: 'Claim reward' });
        await expect(claim).toBeEnabled();
        await card.getByRole('button', { name: 'Abandon', exact: true }).click();
        const prompt = page.getByRole('alertdialog', { name: 'Abandon contract' });
        await expect(prompt).toBeVisible();
        await expect(claim).toBeDisabled();
        await prompt.getByRole('button', { name: 'Cancel' }).click();
        await expect(claim).toBeEnabled();
        expect(mutations).toEqual([]);
    });
}

test('a paid Apex week still lets the hunter collect a late win from Sunday', async ({ page }) => {
    const monday = Date.parse('2027-01-04T00:00:00Z');
    await installDateOnlyClock(page, monday - 60_000);
    const save = uiAuditSave();
    save.character = { ...save.character, hunterRank: 5, ryo: 2_000 };
    const runtime = await installUiAuditRuntime(page, save);
    const weeks: string[] = [];
    await page.route('**/api/missions/claim-mission', async route => {
        const body = route.request().postDataJSON();
        expect(body.missionType).toBe('apex');
        expect(body.missionId).toBe('apex-weekly');
        weeks.push(weeks.length ? '2026-W53' : '2027-W01');
        runtime.commitServerCharacter({
            ...runtime.serverSave().character,
            apexWeekClaimed: '2027-W01',
            claimedServerMissions: weeks.map(week => `apex:${week}`),
            ryo: 2_000 + weeks.length * 8_000,
        }, runtime.currentVersion() + 1);
        return route.fulfill({ json: {
            ok: true, applied: true, completion: 'total',
            reward: { ryo: 8_000, stamina: 40, statPoints: 25, currency: { fateShards: 3 } },
            character: runtime.serverSave().character, _saveVersion: runtime.currentVersion(),
        } });
    });
    await expectUiAuditBoot(page, runtime, 'hunting');
    const card = page.locator('.apex-contract');
    await expect(card).toContainText('2026-W53');
    await setDateOnlyClock(page, monday + 30_000);
    await expect(card).toContainText('2027-W01');
    const notice = page.getByRole('alertdialog', { name: 'Notice' });
    const acknowledgePurse = async () => {
        await expect(notice).toContainText('Apex Contract complete!');
        await notice.getByRole('button').last().click();
        await expect(notice).toHaveCount(0);
    };
    await card.getByRole('button', { name: 'Claim purse' }).click();
    await acknowledgePurse();
    await expect(card).toContainText('Claimed this week');
    await expect(card.locator('.apex-fight')).toHaveCount(0);
    const checkPrevious = card.getByRole('button', { name: 'Check last week' });
    await expect(checkPrevious).toBeVisible();
    await expect.poll(() => card.locator('.apex-actions').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await checkPrevious.click();
    await acknowledgePurse();
    await expect(card.locator('.apex-claim')).toHaveCount(0);
    await expect(card).toContainText('Claimed this week');
    expect(weeks).toEqual(['2027-W01', '2026-W53']);
    expect(runtime.serverSave().character.ryo).toBe(18_000);
});
