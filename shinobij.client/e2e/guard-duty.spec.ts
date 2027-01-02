import { expect, test } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

for (const screen of ['townHall', 'clan'] as const) {
    test(`${screen} guard duty requires confirmation and a delayed renewal finishes before leaving`, async ({ page }) => {
        const save = uiAuditSave();
        const clan = 'Cloud Path';
        save.character = { ...save.character, clan, clanFounder: false, guardQueued: false };
        const runtime = await installUiAuditRuntime(page, save);
        const { name, village, level } = save.character;
        await page.route('**/api/save/clan-cloudpath', route => route.fulfill({ json: {
            name: clan, village, founderName: 'Fern', createdAt: Date.now() - 86_400_000, level: 4, xp: 0,
            treasury: { ryo: 0, fateShards: 0, boneCharms: 0, auraStones: 0, mythicSeals: 0, warSupply: 0, items: [] },
            members: [{ name, village, level, specialty: 'Ninjutsu', battleContrib: 0, eventContrib: 0, missionContrib: 0, isFounder: false }],
            roleOverrides: {}, joinRequests: [], notices: [], warHistory: [],
        } }));
        const requests: string[] = [];
        let resume!: () => void;
        const renewal = new Promise<void>(resolve => { resume = resolve; });
        await page.route('**/api/village-guard/list', route => route.fulfill({ json: [] }));
        await page.route('**/api/village-guard/queue', async route => {
            expect(route.request().postDataJSON()).toMatchObject({ name, village });
            requests.push('join');
            if (requests.length === 1) return route.fulfill({ json: {} });
            if (requests.length === 3) await renewal;
            return route.fulfill({ json: { ok: true } });
        });
        await page.route('**/api/village-guard/dequeue', route => {
            expect(route.request().postDataJSON()).toMatchObject({ name, village });
            requests.push('leave');
            return route.fulfill({ json: { ok: true } });
        });
        await expectUiAuditBoot(page, runtime, screen);
        const tabs = screen === 'townHall'
            ? page.getByRole('navigation', { name: 'Town Hall sections' })
            : page.locator('.clan-tabs');
        await tabs.getByRole('button', { name: 'Guard', exact: true }).click();
        const join = page.getByRole('button', { name: 'Queue as Village Guard', exact: true });
        await join.click();
        await expect.poll(() => requests.length).toBe(1);
        const warning = page.getByRole('alertdialog');
        await expect(warning).toContainText('Your guard status could not be confirmed');
        await warning.getByRole('button', { name: 'OK', exact: true }).click();
        await expect(join).toBeEnabled();
        await join.click();
        const leave = page.getByRole('button', { name: 'Leave guard queue', exact: true });
        try {
            await expect(leave).toBeEnabled();
            await expect.poll(() => requests.length).toBe(3);
            await leave.click();
            await expect(page.getByRole('button', { name: 'Updating…', exact: true })).toBeDisabled();
            expect(requests).toEqual(['join', 'join', 'join']);
        } finally { resume(); }
        await expect(join).toBeEnabled();
        expect(requests).toEqual(['join', 'join', 'join', 'leave']);
    });
}
