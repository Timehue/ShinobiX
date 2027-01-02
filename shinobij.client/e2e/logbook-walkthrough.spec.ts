import { expect, test } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

const stages = [
    { id: 'early-career', character: { level: 10, rankTitle: 'Academy Student', examsPassed: [], profession: null, totalMissionsCompleted: 4, totalAiKills: 3, totalStatsTrained: 40 } },
    { id: 'advancement-hold', character: { level: 39, rankTitle: 'Chunin', examsPassed: ['genin'], clan: null, elements: ['Fire', 'Water'], element: 'Fire' } },
    { id: 'veteran', character: { examsPassed: ['genin', 'chunin', 'jonin', 'specialJonin'], profession: 'petTamer', professionRank: 5 } },
    { id: 'legacy', character: { level: 10, rankTitle: 'Academy Student', examsPassed: [], unlockedAchievements: ['exam-genin', 'exam-chunin', 'exam-jonin', 'exam-special-jonin'], legacy: { legacyId: 'storm-born', stage: 1, eraBorn: 2, acceptedAt: 1, titles: [] } } },
];

for (const stage of stages) {
    test(`${stage.id}: next goal and career record remain readable and connected`, async ({ page }, testInfo) => {
        const base = uiAuditSave();
        const runtime = await installUiAuditRuntime(page, { ...base, character: { ...base.character, ...stage.character } });
        await expectUiAuditBoot(page, runtime, 'logbook');
        const priority = page.locator('.logbook-priority');
        await expect(priority).toBeVisible();
        await page.screenshot({ path: testInfo.outputPath('next-goal.png') });
        const review = priority.getByRole('button', { name: 'Review milestone' });
        if (await review.count()) {
            await review.click();
            await expect(page.locator('[id^="logbook-"][tabindex="-1"]:focus')).toBeVisible();
            await page.screenshot({ path: testInfo.outputPath('milestone-requirements.png') });
            if (stage.id === 'early-career') {
                await page.locator('.logbook-chapter-card.active').getByRole('button', { name: 'Go jutsu', exact: true }).click();
                await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'jutsuTraining');
                await page.screenshot({ path: testInfo.outputPath('next-action.png') });
                const logbook = page.getByRole('button', { name: 'Logbook', exact: true }).filter({ visible: true });
                if (await logbook.count() === 0) await page.getByRole('button', { name: 'Menu', exact: true }).filter({ visible: true }).click();
                await logbook.click();
                await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'logbook');
            }
        }
        const career = page.getByRole('region', { name: 'Career record' });
        await career.scrollIntoViewIfNeeded();
        await expect(career).toBeVisible();
        const heading = career.getByRole('heading', { name: 'Career Record', exact: true });
        expect(await heading.evaluate((element) => element.getBoundingClientRect().height)).toBeLessThan(35);
        expect(await career.locator('p').first().evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(13);
        if (stage.id === 'veteran') {
            await expect(career.getByText('Profession: Pet Tamer · Rank 5', { exact: true })).toBeVisible();
            const passedExam = page.locator('#logbook-exam-chunin');
            await expect(passedExam).toContainText('Passed · Trusted in the Field');
            await expect(passedExam).not.toContainText('Progression hold');
            await passedExam.getByText('Review exam requirements', { exact: true }).click();
            await expect(passedExam.getByText(/This milestone is already earned; you do not need to repeat/)).toBeVisible();
            await expect(passedExam.getByRole('button')).toHaveCount(0);
            await page.screenshot({ path: testInfo.outputPath('earned-requirements.png') });
            await passedExam.getByText('Review exam requirements', { exact: true }).click();
            await career.scrollIntoViewIfNeeded();
        }
        await page.screenshot({ path: testInfo.outputPath('career-record.png') });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        await career.getByRole('button', { name: 'View achievements' }).click();
        await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'profile');
        await expect(page.getByRole('heading', { name: 'Achievements', exact: true })).toBeInViewport();
        if (stage.id === 'legacy' || stage.id === 'veteran') {
            for (const name of ['Field Proven', 'Trusted in the Field', "Veteran's Resolve", 'Service and Steel']) {
                const badge = page.locator('.achievement-badge').filter({ has: page.getByText(name, { exact: true }) });
                await expect(badge).toHaveClass(/unlocked/);
            }
        }
        await page.screenshot({ path: testInfo.outputPath('achievement-gallery.png') });
    });
}

test('a Logbook reload finishes the same village war mission after a lost claim response', async ({ page }) => {
    const village = 'Stormveil Village', enemy = 'Moonshadow Village';
    const day = new Date().toISOString().slice(0, 10);
    const save = uiAuditSave();
    save.character = { ...save.character, village, villageWarMissionDate: day,
        villageWarRaidProgress: 6, villageWarMissionsCompleted: 0 };
    const runtime = await installUiAuditRuntime(page, save);
    const clock = Date.now() - 3_600_000;
    const war = { id: 'moonshadowvillage-vs-stormveilvillage', startedAt: clock, updatedAt: clock,
        declarationGeneration: 2, villages: [village, enemy], hp: { [village]: 4000, [enemy]: 3000 },
        warGroundSector: 47, warGroundHp: 800 };
    const claims: string[] = [];
    const hits: string[] = [];
    await page.route('**/api/world-state', async route => {
        if (route.request().method() !== 'POST') return route.fulfill({ json: { territories: [], standings: [], wars: [war] } });
        const body = route.request().postDataJSON();
        if (body.kind !== 'war') return route.fallback();
        hits.push(body.warMissionToken);
        war.hp[enemy] = 2970;
        war.updatedAt = Date.now();
        return route.fulfill({ json: { war, dealt: 30 } });
    });
    await page.route('**/api/village/war-mission', async route => {
        const body = route.request().postDataJSON();
        expect(body.missionDay).toBe(day);
        expect(body.missionIndex).toBe(0);
        expect(body.war).toEqual({ id: war.id, startedAt: clock, declarationGeneration: 2 });
        claims.push(body.requestId);
        if (claims.length === 1) {
            runtime.commitServerCharacter({ ...runtime.serverSave().character, villageWarMissionsCompleted: 1 }, runtime.currentVersion() + 1);
            // The server committed, but the first response did not arrive intact.
            return route.fulfill({ status: 200, body: '{' });
        }
        return route.fulfill({ json: {
            ok: true, replayed: true, completed: 1, requestId: body.requestId, warMissionToken: 'first-hit',
            character: runtime.serverSave().character, _saveVersion: runtime.currentVersion(),
        } });
    });
    await expectUiAuditBoot(page, runtime, 'logbook');
    await expect(page.getByRole('button', { name: 'Claim Mission 1 first' })).toBeDisabled();
    await page.getByRole('button', { name: 'Claim war damage' }).click();
    await expect.poll(() => claims.length).toBe(1);
    expect(hits).toEqual([]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Finish claim' }).click();
    await expect(page.getByRole('button', { name: 'Complete today' })).toBeVisible();
    expect(claims[0]).toBeTruthy();
    expect(claims).toEqual([claims[0], claims[0]]);
    expect(hits).toEqual(['first-hit']);
    expect(runtime.serverSave().character?.villageWarMissionsCompleted).toBe(1);
});
