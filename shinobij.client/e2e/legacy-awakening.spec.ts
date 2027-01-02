import { expect, test } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';
import { visibleViewport } from './helpers/visible-viewport';

for (const stage of [1, 2]) test(`Legacy stage ${stage} shows the correct signature access and trial guidance`, async ({ page }, testInfo) => {
    const duplicateKeys: string[] = [];
    page.on('console', message => {
        if (message.type() === 'error' && message.text().includes('two children with the same key')) {
            duplicateKeys.push(message.text());
        }
    });
    const save = uiAuditSave();
    const legacy = { legacyId: 'first-steps', stage, acceptedAt: 1, ...(stage === 2 ? { awakenedAt: 2 } : {}), titles: [] };
    save.character = { ...save.character, level: 50, legacy };
    const runtime = await installUiAuditRuntime(page, save);
    await page.route('**/api/legacy/**', async route => {
        const path = new URL(route.request().url()).pathname;
        const body = path.endsWith('/definitions') ? { minLevel: 50, legacies: [{ id: 'first-steps',
            name: 'Legacy of the First Steps', category: 'explorer', villageAffinity: null, title: 'Trailblazer',
            flavor: 'The trail marks help the next traveler find the way home.', badge: 'first-steps' }] }
            : path.endsWith('/stats') ? { level: 50, minLevelReached: true, legacy, legacyCategory: 'explorer', offer: null,
                strongest: [], eligibleCount: 0, trial: stage === 2 ? { id: 'legacy-browser-trial', legacyId: 'first-steps',
                    kind: 'bind', startedAt: 1, attempt: 1, objectives: [
                        { stat: 'gatheringClaims', delta: 30, progress: 12, done: false },
                        { stat: 'riftQuests', delta: 3, progress: 1, done: false },
                    ] } : null }
                : { spawn: false, reason: 'accepted' };
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await expectUiAuditBoot(page, runtime, 'profile');
    const tabs = page.locator('.profile-mobile-tabs');
    if (await tabs.isVisible()) await tabs.getByRole('button', { name: 'Legacy', exact: true }).click();
    await expect(page.getByText('Trailblaze Dash', { exact: true })).toBeVisible();
    if (stage === 1) {
        await expect(page.getByText('Sealed until the Trial of Awakening', { exact: true })).toBeVisible();
        await expect(page.getByText(/reach Stage II \(Awakened\)/)).toBeVisible();
    } else {
        await expect(page.getByText(/mastery 20\/50/)).toBeVisible();
        await expect(page.getByText('Sealed until the Trial of Awakening', { exact: true })).toHaveCount(0);
        const guidance = page.getByText('Collect saved gathering finds or succeed at Fishing, Mining, Harvesting or Woodcutting. Each successful claim counts once.', { exact: true });
        await expect(guidance).toBeVisible();
        await guidance.scrollIntoViewIfNeeded();
        const box = await guidance.boundingBox();
        expect(box).not.toBeNull();
        const viewport = await visibleViewport(page);
        expect(box!.x).toBeGreaterThanOrEqual(viewport.left);
        expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.left + viewport.width + 1);
        await expect(page.getByText(/Finish the Rift run, exit it, then claim its quest/)).toBeVisible();
        await page.screenshot({ path: testInfo.outputPath('legacy-awakened-trial.png') });
    }
    expect(duplicateKeys).toEqual([]);
});
