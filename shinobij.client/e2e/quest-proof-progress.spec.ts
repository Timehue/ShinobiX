import { expect, test } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';
import { quietRoadCooldowns } from '../e2e-live/helpers/quiet-road';

for (const verified of [false, true]) test(`epic boss progress uses its fight receipt (${verified ? 'verified win' : 'unrelated wins'})`, async ({ page }, info) => {
    // Sister Yuki keeps the Bell quest at Hollow Temple, even above its offer level.
    const now = Date.UTC(2026, 9, 20, 6);
    await page.clock.setFixedTime(now);
    const sector = 57;
    const save = uiAuditSave();
    save.currentSector = sector; save.currentTile = 78; save.worldGeoV = 2;
    save.wandererCooldowns = quietRoadCooldowns([sector], now);
    save.character = { ...save.character, totalAiKills: 500,
        activeQuestbook: { id: 'qb-bell', stage: 3, baseline: 10, target: 1, choices: { curse: 'cleanse' } },
        worldAiContextWins: verified ? [{ kind: 'questbook-boss', sourceId: 'qb-bell', stage: 3, sealVersion: 'qb-bell:3:10:1234', proofId: 'verified-wraith' }] : [],
    };
    const runtime = await installUiAuditRuntime(page, save);
    await expectUiAuditBoot(page, runtime, 'worldMap');
    const returnButton = page.getByRole('button', { name: 'Return to sector' });
    await expect.poll(async () => await returnButton.isVisible() || await page.locator('.sector-image-map').isVisible()).toBe(true);
    if (await returnButton.isVisible()) await returnButton.click();
    const giver = page.getByRole('button', { name: 'Sister Yuki', exact: true });
    await expect(giver).toHaveCount(1);
    await giver.press('Enter');
    const objective = page.getByText("Defeat the Bell-Wraith using this quest's Fight button to stop the temple guardian.", { exact: true });
    await expect(objective).toBeVisible();
    const card = page.locator('.card').filter({ has: objective });
    await expect(card).toContainText(`Progress: ${verified ? 1 : 0} / 1 AI battles won`);
    await expect(card.getByRole('button', { name: /Fight The Bell-Wraith/ })).toHaveCount(verified ? 0 : 1);
    await expect(card.getByRole('button', { name: 'Claim reward', exact: true })).toHaveCount(verified ? 1 : 0);
    await page.screenshot({ path: info.outputPath('quest-proof-progress.png'), fullPage: true });
});
