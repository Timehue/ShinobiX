import { expect, test } from '@playwright/test';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';
import { quietRoadCooldowns } from '../e2e-live/helpers/quiet-road';

test('the final hunt reads each opening from the trail and sends only the contract to combat', async ({ page }) => {
    const missionId = 'hunt-wild-boar';
    const save = uiAuditSave();
    save.currentSector = 25;
    save.acceptedMissionIds = [missionId];
    save.missionProgress = { [missionId]: 2 };
    save.character = { ...save.character, wandererCooldowns: quietRoadCooldowns([25]) };
    const runtime = await installUiAuditRuntime(page, save);
    let quality = 2;
    await page.route('**/api/missions/hunt-trail', route => route.fulfill({ json: {
        ok: true, _saveVersion: runtime.currentVersion(), missionId,
        acceptedMissionIds: [missionId], missionProgress: { [missionId]: 2 },
        state: { missionId, runId: 'hunt-signs', quality, progress: 2, requiredTracks: 3, ready: true, sector: 25 },
    } }));
    const requests: unknown[] = [];
    await page.route('**/api/missions/ai-fight-start', route => {
        const body = route.request().postDataJSON();
        if (!body.worldEncounter) return route.fallback();
        requests.push(body.worldEncounter);
        return route.fulfill({ status: 409, json: { error: 'The trail has changed.' } });
    });
    await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' });
    const back = page.getByRole('button', { name: /Return to Sector 25/ });
    await expect(back.or(page.locator('.sector-image-map')).first()).toBeVisible();
    if (await back.isVisible()) await back.click();

    const fight = page.getByRole('button', { name: 'Fight Wild Boar', exact: true });
    const card = page.getByRole('dialog', { name: 'Wild Boar breaks cover' });
    for (const [next, tier, effect] of [
        [2, 'Cornered', 'Wild Boar fights at 80% health.'],
        [0, 'Even ground', 'No advantage either way.'],
        [-2, 'Enraged', 'Wild Boar fights with +6 to every stat.'],
    ] as const) {
        quality = next;
        await fight.click();
        await expect(card).toContainText(tier);
        await expect(card).toContainText(effect);
        if (next !== -2) await card.getByRole('button', { name: 'Back off' }).click();
    }
    expect(requests).toHaveLength(0);
    await card.getByRole('button', { name: 'Close in' }).click();
    await expect.poll(() => requests).toEqual([{ kind: 'hunt-target', sourceId: missionId, sector: 25, stage: 0 }]);
});

test('the last track explains the opening before either choice and can be left unspent', async ({ page }) => {
    const missionId = 'hunt-wild-boar';
    const sector = 19;
    const save = uiAuditSave();
    save.worldGeoV = 2;
    save.currentSector = sector;
    save.acceptedMissionIds = [missionId];
    save.missionProgress = { [missionId]: 1 };
    save.character = { ...save.character, wandererCooldowns: quietRoadCooldowns([sector]) };
    const runtime = await installUiAuditRuntime(page, save);
    const changes: string[] = [];
    await page.route('**/api/missions/hunt-trail', route => {
        const { action } = route.request().postDataJSON();
        if (action !== 'state') changes.push(action);
        return route.fulfill({ json: {
            ok: true, _saveVersion: runtime.currentVersion(), missionId, acceptedMissionIds: [missionId],
            missionProgress: { [missionId]: 1 },
            state: { missionId, runId: 'saved', quality: 0, progress: 1, requiredTracks: 3, ready: false, sector },
        } });
    });
    await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' });
    const back = page.getByRole('button', { name: /Return to Sector 19/ });
    await expect(back.or(page.locator('.sector-image-map')).first()).toBeVisible();
    if (await back.isVisible()) await back.click();
    const track = page.getByRole('button', { name: 'Track Wild Boar', exact: true });
    await track.click();
    const card = page.getByRole('dialog', { name: 'Hunt trail' });
    await expect(card).toContainText('80% health');
    await expect(card).toContainText('same reward');
    await expect(card.getByRole('button', { name: /Lie in wait/ })).toBeVisible();
    await expect(card.getByRole('button', { name: /Smoke it out/ })).toBeVisible();
    await card.getByRole('button', { name: 'Leave the trail for now' }).click();
    await expect(card).toHaveCount(0);
    await expect(track).toBeEnabled();
    expect(changes).toEqual([]);
});

test('a final sign with an unsettled pack sends the hunter back to the ambush', async ({ page }) => {
    const missionId = 'hunt-wild-boar';
    const sector = 19;
    const decisionId = 'hunt_saved_1_smoke';
    const save = uiAuditSave();
    save.worldGeoV = 2;
    save.currentSector = sector;
    const other = 'hunt-worldstorm-dragon';
    save.acceptedMissionIds = [missionId, other];
    save.missionProgress = { [missionId]: 2, [other]: 0 };
    save.character = { ...save.character, wandererCooldowns: quietRoadCooldowns([sector]) };
    const runtime = await installUiAuditRuntime(page, save);
    let waiting = false;
    let release!: () => void;
    const unavailable = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/missions/hunt-trail', async route => {
        if (route.request().postDataJSON().missionId === other) {
            waiting = true;
            await unavailable;
            return route.fulfill({ status: 503, json: { error: 'Trail temporarily unavailable.' } });
        }
        return route.fulfill({ json: {
            ok: true, _saveVersion: runtime.currentVersion(), missionId,
            acceptedMissionIds: [missionId, other], missionProgress: { [missionId]: 2, [other]: 0 },
            state: { missionId, runId: 'saved', quality: 2, progress: 2, requiredTracks: 3,
                ready: true, sector, packPending: true, packSettled: false, decisionId },
        } });
    });
    const requests: unknown[] = [];
    await page.route('**/api/missions/ai-fight-start', route => {
        const body = route.request().postDataJSON();
        if (!body.worldEncounter) return route.fallback();
        requests.push(body.worldEncounter);
        return route.fulfill({ status: 409, json: { error: 'A newer encounter has started.' } });
    });
    await page.goto('/#/hunting', { waitUntil: 'domcontentloaded' });
    const card = page.locator('.hunt-contract-card').filter({ hasText: 'Wild Boar' });
    // Opening a second contract must never hide a confirmed ambush on the first.
    try {
        await expect.poll(() => waiting).toBe(true);
        await expect(card.locator('.hunt-progress-label')).toHaveText('Pack ambush');
    } finally {
        release();
    }
    await expect(card).toContainText('Resolve the pack ambush in Sector 19');
    await expect(card.getByRole('button', { name: 'Claim reward' })).toHaveCount(0);
    // A hunter already in the right sector should go straight to the pack.
    // Even a short-lived atlas can steal input or move focus during the return.
    const checkRoute = await page.evaluateHandle(() => {
        let showedAtlas = false;
        const observer = new MutationObserver(() => {
            if (document.querySelector('.world-atlas-card')) showedAtlas = true;
        });
        observer.observe(document.body, { childList: true, subtree: true });
        return () => { observer.disconnect(); return showedAtlas; };
    });
    await card.getByRole('button', { name: 'Open World Map' }).click();
    await expect(page.locator('.sector-image-map')).toBeVisible();
    expect(await checkRoute.evaluate(read => read())).toBe(false);
    await checkRoute.dispose();
    const pack = page.getByRole('button', { name: 'Fight pack · Wild Boar', exact: true });
    await expect(pack).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Fight Wild Boar', exact: true })).toHaveCount(0);
    await pack.click();
    await expect.poll(() => requests).toEqual([{ kind: 'hunt-pack', sourceId: missionId, sector, stage: 0, decisionId }]);
    await expect(page.getByRole('dialog', { name: 'Wild Boar breaks cover' })).toHaveCount(0);
});
