import { mkdirSync } from 'node:fs';
import { expect, type APIRequestContext, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { test } from './helpers/reconnecting-request';
import { openWorld, seedWorldActor } from './helpers/world-actor';
import { STURDY, missionPlayer, savedCharacter } from './helpers/mission-player';
import { beatTheRiftBoss } from './helpers/rift-walk';
import { VILLAGE_OUTSKIRTS } from '../../shared/sector-geo';
import { merchantDistance } from '../../shared/merchant-run';
import { SURGE_CONDITION_POINTS, SURGE_RANK_POINTS, SURGE_SECTORS, type RiftSurgeView } from '../../shared/rift-surge';
import { riftConditionBonusRyo } from '../../shared/rift-conditions';
import { walkToLandmark } from './walk-to-landmark';
import { sectorFloorLayout } from '../src/lib/sector-floor-layout';

/*
 * The rift surge, played by a real browser against the real Express server: an
 * admin opens a mouth, a player reads about it in the Mission Hall, stands at
 * it, compares the rifts, takes the hardest, finds it open on the same board,
 * goes down, takes on its breach condition, and arrives in the Hollow Gate with
 * the condition sealed. A second player beats a rift's boss under its
 * condition, is paid the bonus, and shuts the mouth with it. Captures go to the
 * gitignored .ci-evidence/rift-surge/.
 */

const ADMIN = { 'x-admin-password': 'live-express-e2e-admin' };
const EVIDENCE = '../.ci-evidence/rift-surge';
// A dive is a few hundred presses, and one traced on GitHub took the job's evidence past 250 MB.
test.use({ trace: 'off' });
const GATE = VILLAGE_OUTSKIRTS['Ashen Leaf Village']!;
const SECTOR = [...SURGE_SECTORS].sort((a, b) => merchantDistance(GATE, a) - merchantDistance(GATE, b) || a - b)[0]!;
const sheet = (page: Page) => page.locator('.sector-life-dialog[data-surge-dialog]');

/** From the mouth's sheet to the first floor, by the buttons a player presses, taking the breach condition on. */
async function goDown(page: Page, bossName: string, shot: (label: string) => Promise<unknown>) {
    // The rift taken stands on this same board. Down into it.
    const rift = page.getByRole('button', { name: new RegExp(`^Rift: ${bossName}`) });
    await expect(rift).toBeVisible({ timeout: 30_000 });
    await shot('4-the-rift-taken');
    await walkToLandmark(page, SECTOR, sectorFloorLayout(SECTOR)!.sites.rift!.approach);
    await rift.click({ timeout: 30_000 });
    const descend = page.getByRole('button', { name: /^(Descend|I'll stop you)\b/ });
    const next = page.getByRole('button', { name: /^(Next|Continue)\b/ });
    await expect(async () => {
        if (!await descend.first().isVisible()) await next.first().click({ timeout: 2_000 });
        await expect(descend.first()).toBeVisible({ timeout: 1_500 });
    }).toPass({ timeout: 90_000 });
    await shot('5-at-the-rift');
    await descend.first().click();
    await page.getByRole('button', { name: 'Enter', exact: true }).click({ timeout: 60_000 });

    // The day's breach condition is offered in plain words; taking it is sealed in the run.
    const takeOn = page.getByRole('button', { name: 'Take it on', exact: true });
    await expect(takeOn).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'Go without', exact: true })).toBeVisible();
    await shot('6-breach-condition');
    await takeOn.click();
    await expect(page.locator('.app-shell[data-screen="hollowGateShrine"]')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByText(/Breach condition taken:/).first()).toBeVisible({ timeout: 30_000 });
    await shot('7-in-the-rift');
}

test('a player takes a rift at the mouth of a surge and goes down into it under its condition', async ({ context, page, request }, testInfo) => {
    test.setTimeout(420_000);
    mkdirSync(EVIDENCE, { recursive: true });
    const shot = (label: string) => page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-${label}.png` });
    const admin = (data: Record<string, unknown>) => request.post('/api/admin/rift-surge', { headers: ADMIN, data });
    await admin({ action: 'stop' });
    const opened = await admin({ action: 'start', sector: SECTOR });
    expect(opened.status(), await opened.text()).toBe(200);
    try {
        const player = await seedWorldActor(request, context, undefined as never, { sector: SECTOR, tile: 66 }, { character: { name: '', level: 85, starterWorldModel: 'starter-one' } } as never);
        const read = async () => (await (await request.get(`/api/world/rift-surge?playerName=${player.name}`, { headers: player.headers })).json()).surge as RiftSurgeView & { rifts: Array<{ id: string; bossName: string; points: number }>; carrying: string | null };

        // The Mission Hall tells of it.
        await openWorld(page);
        await page.goto('/#/missions', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#mission-tab-wandering').click();
        const card = page.locator('[data-surge-card="open"]');
        await expect(card).toContainText(`sector ${SECTOR}`, { timeout: 45_000 });
        await card.scrollIntoViewIfNeeded();
        await shot('1-world-tab-card');

        // The mouth on the board, and the choice of rift.
        await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
        await openWorld(page);
        await walkToLandmark(page, SECTOR);
        const mouth = page.getByRole('button', { name: 'Rift Mouth', exact: true });
        await expect(mouth).toBeVisible({ timeout: 60_000 });
        await shot('2-mouth-on-the-board');
        await mouth.click();
        await expect(sheet(page)).toHaveAttribute('data-surge-dialog', 'open', { timeout: 30_000 });
        const seen = await read();
        expect(seen.rifts.length).toBeGreaterThan(2);
        expect(seen.rifts[0]!.points).toBe(SURGE_RANK_POINTS[0]);
        const best = seen.rifts[0]!;
        await expect(sheet(page).locator(`[data-surge-rift="${best.id}"]`)).toContainText(`Closes ${best.points}, or ${best.points + SURGE_CONDITION_POINTS} if you keep its condition`);
        await shot('3-choose-a-rift');
        await sheet(page).locator(`[data-surge-take="${best.id}"]`).click();
        await expect(sheet(page)).toBeHidden({ timeout: 30_000 });
        expect((await read()).carrying).toBe(best.bossName);

        await goDown(page, best.bossName, shot);
    } finally {
        await admin({ action: 'stop' });
    }
});

const RIFT_DIVER = { level: 12, extra: STURDY };

/** One dive by a player of its own. False when a fight down there was fairly lost, which ends the run. */
async function closeARift(request: APIRequestContext, context: BrowserContext, testInfo: TestInfo): Promise<boolean> {
    const page = await context.newPage();
    const shot = (label: string) => page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-boss-${label}.png` });
    // Level 12 has one rift in reach, of one floor. From level 20 the Gate opens card duels on the way, and a
    // level 19 player can reach 20 on what the first fight pays, so this one starts well below it.
    const player = await missionPlayer(request, context, { prefix: 'rift', village: 'Ashen Leaf Village', sector: SECTOR, ...RIFT_DIVER });
    const read = async () => (await (await request.get(`/api/world/rift-surge?playerName=${player.name}`, { headers: player.headers })).json()).surge as RiftSurgeView & { rifts: Array<{ id: string; bossName: string }> };
    await openWorld(page);
    await walkToLandmark(page, SECTOR);
    await page.getByRole('button', { name: 'Rift Mouth', exact: true }).click({ timeout: 60_000 });
    await expect(sheet(page)).toHaveAttribute('data-surge-dialog', 'open', { timeout: 30_000 });
    const { rifts } = await read();
    expect(rifts).toHaveLength(1);
    await sheet(page).locator(`[data-surge-take="${rifts[0]!.id}"]`).click();
    await expect(sheet(page)).toBeHidden({ timeout: 30_000 });
    const sealing = page.waitForResponse((reply) => reply.url().includes('/api/hollow-gate/floor-seal') && reply.request().method() === 'POST', { timeout: 240_000 });
    sealing.catch(() => undefined);
    console.log(`[rift] taken: ${rifts[0]!.bossName}`);
    await goDown(page, rifts[0]!.bossName, async () => undefined);
    if (!await beatTheRiftBoss(page, await (await sealing).json(), shot)) return false;

    // Out of the rift, and the report files itself: the boss, the condition and the mouth.
    const report = page.waitForResponse((reply) => reply.url().includes('/api/sector/rift-quest') && /"action":"complete"/.test(reply.request().postData() ?? '') && reply.ok(), { timeout: 180_000 });
    await page.getByRole('button', { name: 'Leave the Rift', exact: true }).click({ timeout: 60_000 });
    const paid = await (await report).json() as { ok: boolean; ryo: number; conditionMet: boolean; conditionBonusRyo: number; surgeCounted: boolean };
    expect(paid).toMatchObject({ ok: true, conditionMet: true, surgeCounted: true });
    expect(paid.conditionBonusRyo).toBe(riftConditionBonusRyo(paid.ryo));
    expect(paid.conditionBonusRyo).toBeGreaterThan(0);
    await expect(page.getByText(/Breach condition kept: \+\d+ ryo\. It helped to shut the surge's mouth\./).first()).toBeVisible({ timeout: 30_000 });
    await shot('4-report-paid');

    const over = await read();
    expect(over.status).toBe('shut');
    expect(over.me).toMatchObject({ rifts: 1, kept: 1, points: SURGE_RANK_POINTS[0] + SURGE_CONDITION_POINTS });
    expect(over.paid!.ryo).toBeGreaterThan(0);
    await expect.poll(async () => Number((await savedCharacter(request, player)).character.ryo), { timeout: 30_000, intervals: [1_500] })
        .toBeGreaterThanOrEqual(player.ryo + paid.ryo + paid.conditionBonusRyo + over.paid!.ryo);
    // The rift's story ends with a scene of its own, which opens over the page and stays until it is read or skipped.
    await page.addLocatorHandler(page.getByRole('dialog', { name: /visual novel scene$/ }), (scene) => scene.getByRole('button', { name: 'Skip', exact: true }).click());
    await page.goto('/#/missions', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#mission-tab-wandering').click();
    await expect(page.locator('[data-surge-card="shut"]')).toBeVisible({ timeout: 45_000 });
    await shot('5-mouth-shut');
    return true;
}

test('a player beats a rift boss under its condition, is paid the bonus, and shuts the mouth', async ({ browser, request }, testInfo) => {
    test.setTimeout(900_000);
    mkdirSync(EVIDENCE, { recursive: true });
    const admin = (data: Record<string, unknown>) => request.post('/api/admin/rift-surge', { headers: ADMIN, data });
    await admin({ action: 'stop' });
    const opened = await admin({ action: 'start', sector: SECTOR, needed: SURGE_RANK_POINTS[0] + SURGE_CONDITION_POINTS });
    expect(opened.status(), await opened.text()).toBe(200);
    const { baseURL, viewport, isMobile, hasTouch } = testInfo.project.use;
    try {
        // The fights are real and can be lost. Another player tries again, three times at most.
        for (let attempt = 1; attempt <= 3; attempt += 1) {
            const context = await browser.newContext({ baseURL, viewport, isMobile, hasTouch, reducedMotion: 'reduce' });
            try { if (await closeARift(request, context, testInfo)) return; } catch (error) {
                // Say what went wrong and what was on the screen here, before anything below can fail as well.
                console.log(`[rift] attempt ${attempt} broke: ${error instanceof Error ? error.message : String(error)}`);
                for (const page of context.pages()) console.log((await page.locator('body').ariaSnapshot({ timeout: 10_000 }).catch(() => 'the page is gone')).slice(0, 6_000));
                throw error;
            } finally { await context.close(); }
            console.log(`[rift] attempt ${attempt} lost a fight`);
        }
        throw new Error('Three players in a row lost in the rift.');
    } finally { await admin({ action: 'stop' }).catch(() => undefined); }
});
