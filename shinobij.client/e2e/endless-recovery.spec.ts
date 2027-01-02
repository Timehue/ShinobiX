import { test, expect, type Page } from '@playwright/test';
import { startEndlessRun } from '../../api/endless/_run';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave, type UiAuditRuntime } from './helpers/ui-audit-runtime';

async function visitSoloTower(page: Page, runtime: UiAuditRuntime, resume: boolean) {
    await expectUiAuditBoot(page, runtime, 'centralHub');
    await page.locator('.central-card').filter({ hasText: 'Celestial Tower' }).click();
    await page.getByRole('dialog', { name: 'Celestial Tower' }).getByRole('button', { name: /Battle Towers/ }).click();
    await page.getByRole('button', { name: resume ? /Resume at wave 1/ : /Enter the Endless Tower/ }).click();
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'endlessTower');
}

const run = { runToken: 'evening-tower', startedAt: 1000, wave: 1, bankedRyo: 0, bankedXp: 0 };

test('leaving the Endless Tower during entry saves the paid run without opening a wave', async ({ page }) => {
    const save = uiAuditSave();
    const day = new Date().toISOString().slice(0, 10);
    save.character = { ...save.character, ryo: 9_000, dailyEndlessDate: day, dailyEndlessRuns: 1 };
    const runtime = await installUiAuditRuntime(page, save);
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    let entries = 0, waves = 0;
    await page.route('**/api/endless/wave-start', async route => {
        waves++;
        return route.fulfill({ status: 409, json: { error: 'Left the tower.' } });
    });
    await page.route('**/api/endless/run', async route => {
        expect(route.request().postDataJSON().action).toBe('start');
        entries++;
        const started = startEndlessRun(runtime.serverSave().character ?? {}, run.runToken, day);
        if (!started.ok) throw new Error(started.reason);
        const { character, cost, resumed } = started;
        expect(cost).toBe(3_000);
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(character, version);
        await held;
        return route.fulfill({ json: { ok: true, character, _saveVersion: version, run: started.run, resumed, cost } });
    });
    await visitSoloTower(page, runtime, false);
    const response = page.waitForResponse(r => r.url().endsWith('/api/endless/run'));
    try {
        await page.getByRole('button', { name: /Enter Tower.*3\D?000 ryo/ }).click();
        await expect.poll(() => entries).toBe(1);
        await page.getByRole('button', { name: /Back to Battle Towers/ }).click();
        await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'battleTowers');
    } finally { release(); }
    await (await response).finished();
    const resume = page.getByRole('button', { name: /Resume at wave 1/ });
    await expect(resume).toBeVisible();
    expect(waves).toBe(0);
    expect(entries).toBe(1);
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'battleTowers');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await resume.click();
    await expect(page.getByRole('button', { name: 'Resume: Floor 1' })).toBeVisible();
    expect(runtime.serverSave().character).toMatchObject({ ryo: 6_000, dailyEndlessRuns: 2 });
    expect(runtime.saveConflictCount()).toBe(0);
});

test('the Endless Tower recovers a lost zero-ryo bank receipt without claiming a payout', async ({ page }) => {
    const save = uiAuditSave();
    save.character = { ...save.character, endlessTowerRun: run };
    const runtime = await installUiAuditRuntime(page, save);
    const attempts: string[] = [];
    await page.route('**/api/endless/run', async route => {
        const body = route.request().postDataJSON();
        expect(body.action).toBe('cashout');
        attempts.push(body.runToken);
        if (attempts.length === 1) {
            runtime.commitServerCharacter({ ...runtime.serverSave().character, endlessTowerRun: null }, runtime.currentVersion() + 1);
            return route.abort();
        }
        return route.fulfill({ json: { ok: true, character: runtime.serverSave().character,
            _saveVersion: runtime.currentVersion(), creditedXp: 0, creditedRyo: 0, replayed: true } });
    });
    await visitSoloTower(page, runtime, true);
    await page.getByRole('button', { name: 'End run', exact: true }).click();
    await expect(page.getByText('Run ended. No ryo was banked.', { exact: true })).toBeVisible();
    await expect(page.getByText('No active run.', { exact: true })).toBeVisible();
    expect(attempts).toEqual([run.runToken, run.runToken]);
    expect(runtime.saveConflictCount()).toBe(0);
});
