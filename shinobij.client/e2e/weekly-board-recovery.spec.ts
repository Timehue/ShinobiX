import { expect, test } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test('a weekly claim with a lost reply updates the phone wallet once on recovery', async ({ page }, info) => {
    test.skip(!info.project.name.endsWith('-mobile'), 'The mobile wallet displays the exact balance in its title.');
    const save = uiAuditSave();
    save.currentSector = 18;
    if (!save.character) throw new Error('Missing weekly test character');
    save.character.ryo = 120;
    const runtime = await installUiAuditRuntime(page, save);
    const mission = {
        id: 'ore', name: 'Ore Seeker', desc: 'Earn mining XP.', progress: 500, target: 500,
        complete: true, reward: { ryo: 50 },
    };
    const weekKey = 'w188';
    let paid = false;
    const posts: unknown[] = [];
    await page.route('**/api/missions/weekly-board*', async route => {
        const request = route.request();
        if (request.method() === 'GET') {
            return route.fulfill({ json: { weekKey, endsAt: Date.now() + 86_400_000, missions: [{ ...mission, claimed: paid }] } });
        }
        posts.push(request.postDataJSON());
        const first = !paid;
        if (first) {
            paid = true;
            const before = runtime.serverSave().character;
            if (!before) throw new Error('Missing character before payout');
            runtime.commitServerCharacter({ ...before, ryo: Number(before.ryo) + 50 }, runtime.currentVersion() + 1);
        }
        const character = runtime.serverSave().character;
        if (!character) throw new Error('Missing character after payout');
        const balances = { ryo: character.ryo, boneCharms: character.boneCharms, fateShards: character.fateShards };
        // The first response lost its character and version in transit.
        return route.fulfill({ json: {
            ok: true, missionId: mission.id, weekKey, balances,
            ...(first ? { reward: mission.reward } : { alreadyClaimed: true, character, _saveVersion: runtime.currentVersion() }),
        } });
    });
    await expectUiAuditBoot(page, runtime, 'missions');
    await page.locator('#mission-tab-weekly').click();
    const card = page.locator('.mh-fetch-card').filter({ hasText: mission.name });
    const claim = card.getByRole('button', { name: /Claim reward/ });
    const wallet = page.locator('.mobile-top-hud .mthd-ryo');
    await expect(wallet).toHaveAttribute('title', 'Ryo 120');
    await claim.click();
    await expect(page.locator('.game-toast-stack')).toContainText('Could not confirm your claim');
    await expect(claim).toBeEnabled();
    await expect(wallet).toHaveAttribute('title', 'Ryo 120');
    await claim.click();
    await expect(card.getByRole('button', { name: /Claimed/ })).toBeDisabled();
    await expect(wallet).toHaveAttribute('title', 'Ryo 170');
    const expected = { playerName: save.character.name, missionId: mission.id, weekKey };
    expect(posts).toEqual([expected, expected]);
    expect(runtime.serverSave().character?.ryo).toBe(170);
    expect(runtime.saveConflictCount()).toBe(0);
});

test('an unavailable board can be retried and a delayed Monday rotation refreshes the same goal', async ({ page }) => {
    const save = uiAuditSave();
    save.currentSector = 18;
    const runtime = await installUiAuditRuntime(page, save);
    const mission = {
        id: 'ore', name: 'Ore Seeker', desc: 'Earn mining XP.', progress: 500, target: 500,
        complete: true, reward: { ryo: 50 },
    };
    let ready = false;
    let rotated = false;
    let posts = 0;
    await page.route('**/api/missions/weekly-board*', async route => {
        if (route.request().method() !== 'GET') {
            posts++;
            return route.fulfill({ status: 409, json: { reason: 'week-changed' } });
        }
        if (!ready) return route.fulfill({ status: 503, json: { error: 'Unavailable' } });
        return route.fulfill({ json: {
            weekKey: rotated ? 'w189' : 'w188',
            endsAt: Date.now() + (rotated ? 7 * 86_400_000 : -60_000),
            missions: [{ ...mission, claimed: !rotated }],
        } });
    });
    await expectUiAuditBoot(page, runtime, 'missions');
    await page.clock.install();
    await page.locator('#mission-tab-weekly').click();
    const retry = page.getByRole('button', { name: 'Retry weekly board' });
    await expect(retry).toBeVisible();
    ready = true;
    await retry.click();
    const card = page.locator('.mh-fetch-card').filter({ hasText: mission.name });
    await expect(card.getByRole('button', { name: /Claimed/ })).toBeDisabled();
    rotated = true;
    await page.clock.fastForward(31_000);
    await expect(card.getByRole('button', { name: /Claim reward/ })).toBeEnabled();
    expect(posts).toBe(0);
    expect(runtime.saveConflictCount()).toBe(0);
});
