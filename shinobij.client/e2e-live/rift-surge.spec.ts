import { mkdirSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { test } from './helpers/reconnecting-request';
import { openWorld, seedWorldActor } from './helpers/world-actor';
import { VILLAGE_OUTSKIRTS } from '../../shared/sector-geo';
import { merchantDistance } from '../../shared/merchant-run';
import { SURGE_CONDITION_POINTS, SURGE_RANK_POINTS, SURGE_SECTORS, type RiftSurgeView } from '../../shared/rift-surge';
import { walkToLandmark } from './walk-to-landmark';
import { sectorFloorLayout } from '../src/lib/sector-floor-layout';

/*
 * The rift surge, played by a real browser against the real Express server: an
 * admin opens a mouth, a player reads about it in the Mission Hall, stands at
 * it, compares the rifts, takes the hardest, finds it open on the same board,
 * goes down, takes on its breach condition, and arrives in the Hollow Gate with
 * the condition sealed. Captures go to the gitignored .ci-evidence/rift-surge/.
 */

const ADMIN = { 'x-admin-password': 'live-express-e2e-admin' };
const EVIDENCE = '../.ci-evidence/rift-surge';
const GATE = VILLAGE_OUTSKIRTS['Ashen Leaf Village']!;
const SECTOR = [...SURGE_SECTORS].sort((a, b) => merchantDistance(GATE, a) - merchantDistance(GATE, b) || a - b)[0]!;
const sheet = (page: Page) => page.locator('.sector-life-dialog[data-surge-dialog]');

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

        // The rift taken stands on this same board. Down into it.
        const rift = page.getByRole('button', { name: new RegExp(`^Rift: ${best.bossName}`) });
        await expect(rift).toBeVisible({ timeout: 30_000 });
        await shot('4-the-rift-taken');
        await walkToLandmark(page, SECTOR, sectorFloorLayout(SECTOR)!.sites.rift!.approach);
        await rift.click({ timeout: 30_000 });
        const descend = page.getByRole('button', { name: /^Descend/ });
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
    } finally {
        await admin({ action: 'stop' });
    }
});
