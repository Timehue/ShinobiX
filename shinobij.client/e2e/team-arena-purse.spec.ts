import { expect, test } from '@playwright/test';
import {
    activateReadyTowerPvpMatch, createTowerPvpMatch, projectTowerPvpMatchForViewer,
    projectTowerPvpTerminal, TOWER_PVP_FLOOR,
} from '../../api/towers/_pvp-session';
import { checkTowerWinner } from '../../api/towers/_engine';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test('a confirmed Team Arena purse reaches the wallet before the next tab opens', async ({ page }) => {
    test.setTimeout(120_000);
    const save = uiAuditSave();
    save.character = { ...save.character, ryo: 10_000 };
    const runtime = await installUiAuditRuntime(page, save);
    const name = String(save.character.name);
    const me = name.toLowerCase();
    const now = Date.now();
    const match = createTowerPvpMatch({
        matchId: 'tpvp-44444444444444444444444444444444', seed: 21, now,
        fighters: [name, 'Yui', 'Taku', 'Kaede'].map((displayName, i) => ({
            slug: displayName.toLowerCase(), displayName, skill: 200 + i,
            character: { ...save.character, name: displayName },
        })),
    });
    for (const member of match.roster) member.ready = true;
    activateReadyTowerPvpMatch(match, now);
    const winner = match.roster.find(member => member.slug === me)!.teamId;
    for (const member of match.roster) {
        if (member.teamId !== winner) match.combat.actors.find(actor => actor.id === member.actorId)!.hp = 0;
    }
    checkTowerWinner(match.combat, TOWER_PVP_FLOOR);
    expect(projectTowerPvpTerminal(match)).toBe(true);
    const view = projectTowerPvpMatchForViewer(match, me)!;
    expect(view.combat.winner).toBe('squad');
    let left = false;
    let credits = 0;
    await page.route('**/api/towers/pvp-queue**', route => {
        if (route.request().method() === 'POST') {
            expect(route.request().postDataJSON().action).toBe('leave');
            left = true;
        }
        return route.fulfill({ json: { replayed: false, presence: left
            ? { state: 'idle', match: null, queuePosition: null }
            : { state: 'matched', match: view, queuePosition: null } } });
    });
    await page.route('**/api/towers/pvp-settle', route => {
        expect(route.request().postDataJSON().matchId).toBe(match.matchId);
        if (!credits++) runtime.commitServerCharacter({ ...runtime.serverSave().character, ryo: 10_120 }, runtime.currentVersion() + 1);
        return route.fulfill({ json: {
            settled: true, replayed: credits > 1, match: view, purse: { ryo: 120, minutes: 2 },
            character: runtime.serverSave().character, _saveVersion: runtime.currentVersion(),
        } });
    });
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1', 'battleArena'));
    await expectUiAuditBoot(page, runtime, 'battleArena');
    const bounties = page.getByRole('button', { name: 'Bounty Board', exact: true });
    await bounties.click();
    await expect(page.getByText('Your ryo: 10,000.', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Team Arena 2v2' }).click();
    await expect(page.getByTestId('tower-activity-purse')).toContainText('+120 ryo purse', { timeout: 30_000 });
    await page.getByRole('button', { name: 'Return to Team Arena' }).click();
    await bounties.click();
    await expect(page.getByText('Your ryo: 10,120.', { exact: false })).toBeVisible();
    expect(credits).toBe(1);
    expect(left).toBe(true);
});

test('a lost Team Arena cancellation cannot remove a newly joined seat', async ({ page }) => {
    test.setTimeout(120_000);
    const runtime = await installUiAuditRuntime(page);
    const first = 'tpvp_queue_first_001';
    const second = 'tpvp_queue_again_002';
    const commands: Array<{ action: string; queueRequestId: string; requestId: string }> = [];
    let seat = first;
    await page.route('**/api/towers/pvp-queue**', route => {
        if (route.request().method() === 'POST') {
            commands.push(route.request().postDataJSON());
            if (commands.length === 1) {
                // The first exit committed, another tab rejoined, and the receipt was truncated.
                seat = second;
                return route.fulfill({ status: 200, contentType: 'application/json', body: '{' });
            }
            if (commands.at(-1)?.queueRequestId !== seat) {
                return route.fulfill({ status: 409, json: { errorCode: 'queue-changed', error: 'Your new queue position is unchanged.' } });
            }
            seat = '';
        }
        return route.fulfill({ json: { replayed: false, presence: seat ? {
            state: 'queued', match: null, queuePosition: seat === first ? 1 : 2, queuedAt: 1234, queueRequestId: seat,
        } : { state: 'idle', match: null, queuePosition: null } } });
    });
    await page.addInitScript(() => localStorage.setItem('lastScreen.v1', 'battleArena'));
    await expectUiAuditBoot(page, runtime, 'battleArena');
    await page.getByRole('button', { name: 'Team Arena 2v2' }).click();
    const panel = page.locator('.tower-pvp-panel');
    await expect(panel).toContainText('Eligible fights count toward clan objectives.');
    await expect(panel).toContainText('the third qualifying fight pays half, the fourth pays a quarter and later fights pay nothing');
    const cancel = panel.getByRole('button', { name: 'Cancel', exact: true });
    const confirm = page.getByRole('alertdialog', { name: 'Confirm' });
    await expect(panel).toContainText('Queue position 1');
    await cancel.click();
    await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
    expect(commands).toHaveLength(0);
    await cancel.click();
    await confirm.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(panel).toContainText('Queue position 2');
    await expect(panel.getByRole('alert')).toContainText('unchanged');
    expect(commands).toHaveLength(2);
    expect(commands[0]).toMatchObject({ action: 'leave', queueRequestId: first });
    expect(commands[1]).toEqual(commands[0]);
    await cancel.click();
    await confirm.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Find 2v2 match' })).toBeEnabled();
    expect(commands).toHaveLength(3);
    expect(commands[2].queueRequestId).toBe(second);
    expect(commands[2].requestId).not.toBe(commands[0].requestId);
});
