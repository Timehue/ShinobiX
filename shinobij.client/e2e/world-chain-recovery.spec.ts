import { expect, test } from '@playwright/test';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

for (const failure of ['world-ambush-ineligible', 'world-sector-mismatch', 'lost-response'] as const) {
    test(`rejected pending chain pauses, permits Return and manual Retry: ${failure}`, async ({ page }) => {
        // This covers two cold app loads plus three start attempts. Keep the
        // individual assertions strict while allowing browser startup time.
        test.setTimeout(90_000);
        await installUiAuditRuntime(page, { ...uiAuditSave(), currentSector: 60 });
        const pending = { request: { kind: 'wanderer-ambush', sourceId: 'wanderer-ambush', sector: 60,
            stage: 3, chainId: 'recovery_chain' }, displayName: 'Road Bandit', createdAt: 1 };
        let starts = 0;
        await page.route('**/api/missions/ai-fight-start', async route => {
            const body = route.request().postDataJSON();
            if (body.resumeWorldFight) return route.fulfill({ json: { resumed: true, pendingWorldChain: pending } });
            if (body.resumeAiFight) return route.fulfill({ status: 204 });
            starts++;
            if (failure === 'lost-response') return route.abort('failed');
            return route.fulfill({ status: 409, json: { error: failure } });
        });
        await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' });
        const failureHeading = page.getByRole('heading', { name: 'Fight unavailable', exact: true });
        await expect(failureHeading).toBeVisible();
        await expect(page.getByText(failure === 'world-sector-mismatch'
            ? /This encounter belongs to sector 60/
            : failure === 'world-ambush-ineligible'
                ? /This ambush is no longer available/
                : /The next fight could not be confirmed/)).toBeVisible();
        // Long enough to catch both the immediate recovery loop and its queued start.
        await page.waitForTimeout(1200);
        expect(starts).toBe(1);
        await page.getByRole('button', { name: 'Retry', exact: true }).click();
        await expect.poll(() => starts).toBe(2);
        await expect(failureHeading).toBeVisible();
        await page.getByRole('button', { name: 'Return', exact: true }).click();
        await expect(page.locator('.app-shell[data-screen="worldMap"][data-sealed-fight-engaged="false"]')).toBeVisible();
        await expect(failureHeading).toHaveCount(0);
        await page.waitForTimeout(1200);
        expect(starts).toBe(2);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(failureHeading).toBeVisible();
        await page.waitForTimeout(1200);
        expect(starts).toBe(3);
    });
}

test('a quest boss retries an unconfirmed turn-in without clearing the next attempt', async ({ page }) => {
    test.setTimeout(120_000);
    const save = uiAuditSave();
    const quest = { id: 'qb-bell', stage: 3, baseline: 12, target: 1, choices: { curse: 'cleanse' } };
    const worldContext = {
        kind: 'questbook-boss', sourceId: quest.id, sector: 31, stage: quest.stage,
        displayName: 'Bell-Wraith', sealVersion: 'qb-bell:3:12:123', finalStage: true,
    };
    await installUiAuditRuntime(page, {
        ...save, currentSector: 31,
        character: {
            ...save.character,
            activeQuestbook: quest, totalAiKills: 13,
            worldAiContextWins: [{ ...worldContext, proofId: 'bell-win', at: Date.now() }],
        },
    });
    const key = 'wandererFight.pending.v1';
    const marker = {
        playerName: save.character!.name, mode: 'questboss', sourceId: quest.id,
        sector: 31, stage: quest.stage, at: Date.now() - 5_000, result: 'win',
        settlement: { outcome: 'win', worldContext, _saveVersion: 1 },
    };
    await page.addInitScript(({ key, marker }) => {
        if (sessionStorage.getItem('startedQuest')) return;
        sessionStorage.setItem('startedQuest', 'true');
        localStorage.setItem(key, JSON.stringify(marker));
    }, { key, marker });
    const readPending = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null'), key);
    const attempts: Array<{ action: string; expectedQuest: typeof quest }> = [];
    const next = { ...marker, at: marker.at + 1_000 };
    await page.route('**/api/sector/questbook', async route => {
        attempts.push(route.request().postDataJSON());
        if (attempts.length === 1) return route.fulfill({ status: 503, json: { ok: false } });
        if (attempts.length === 2) {
            await page.evaluate(({ key, next }) => localStorage.setItem(key, JSON.stringify(next)), { key, next });
        }
        return route.fulfill({ json: { ok: true, readyToClaim: true } });
    });
    const waitForReply = () => page.waitForResponse('**/api/sector/questbook');
    const first = waitForReply();
    await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' });
    expect((await first).status()).toBe(503);
    expect(await readPending()).toEqual(marker);
    const retry = waitForReply();
    await page.reload({ waitUntil: 'domcontentloaded' });
    expect((await retry).ok()).toBe(true);
    await expect(page.locator('.app-shell[data-screen="worldMap"]')).toBeVisible();
    expect(await readPending()).toEqual(next);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect.poll(readPending).toBeNull();
    expect(attempts).toHaveLength(3);
    for (const body of attempts) expect(body).toMatchObject({ action: 'advance', expectedQuest: quest });
});
