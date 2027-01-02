import { expect, test, type Page } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';
import { rollAwakening } from '../../api/awakening/_roll';

async function openStone(page: Page, elements: string[], claims = ['awakening-free-lv2', 'awakening-free-lv20']) {
    const save = uiAuditSave();
    save.character = { ...save.character, element: elements[0], elements, claimedAwakenings: claims, fateShards: 10 };
    const runtime = await installUiAuditRuntime(page, save);
    const requests: Array<{ kind: string; target?: string; actionId: string }> = [];
    await page.route('**/api/awakening/roll', async route => {
        const order = route.request().postDataJSON();
        requests.push(order);
        const { character } = runtime.serverSave();
        if (!character) throw new Error('Missing character for the Awakening Stone.');
        const result = rollAwakening(character, order.kind, order.actionId, () => 0, order.target);
        if (!result.ok) return route.fulfill({ status: 409, json: { error: result.reason } });
        if (!result.alreadyApplied) runtime.commitServerCharacter(result.character, runtime.currentVersion() + 1);
        await route.fulfill({ json: { ...result, _saveVersion: runtime.currentVersion() } });
    });
    await expectUiAuditBoot(page, runtime, 'centralHub');
    await page.locator('.central-card').filter({ hasText: 'Awakening Stone' }).click();
    await expect(page.locator('.aw-section--element')).toBeVisible();
    return { runtime, requests };
}

test('Secondary reroll shows the real pool and replaces only the chosen element', async ({ page }) => {
    const { runtime, requests } = await openStone(page, ['Water', 'Earth', 'Wind']);
    const section = page.locator('.aw-section--element');
    await expect(section).toContainText('Lightning or Fire');
    await expect(section.locator('.aw-paid-btn--both')).toBeDisabled();
    await section.getByRole('button', { name: /^Reroll element\b/ }).click();
    await section.getByRole('button', { name: 'Reroll Earth' }).click();
    await expect(page.getByText(/Reroll your Earth element for 10 Fate Shards/)).toContainText('Lightning or Fire');
    expect(requests).toHaveLength(0);
    await page.getByRole('button', { name: 'Reroll', exact: true }).click();
    await expect(page.locator('.aw-msg')).toContainText('reveals Lightning');
    await expect(page.locator('.aw-element-badge')).toHaveText(['Water', 'Lightning', 'Wind']);
    await expect(section.locator('.aw-paid-btn').first()).toBeDisabled();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ kind: 'paid-single', target: 'Earth' });
    expect(runtime.serverSave().character).toMatchObject({
        element: 'Water', elements: ['Water', 'Lightning', 'Wind'], fateShards: 0,
    });
});

for (const claimed of [true, false]) {
    test(`Full awakening leaves the bloodline forge available without offering empty rolls (claimed ${claimed})`, async ({ page }) => {
        const { requests } = await openStone(page, ['Wind', 'Fire', 'Earth', 'Lightning', 'Water'], claimed ? undefined : []);
        const section = page.locator('.aw-section--element');
        await expect(section.getByRole('status')).toContainText(/all five elements/i);
        await expect(section.getByRole('button')).toHaveCount(0);
        await expect(page.locator('.aw-forge-card').first()).toBeVisible();
        expect(requests).toHaveLength(0);
    });
}
