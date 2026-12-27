import { mkdirSync } from 'node:fs';
import { expect, type APIRequestContext, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { test } from './helpers/reconnecting-request';
import { ADMIN, missionPlayer, rest, savedCharacter, travelTo, winFight, type MissionPlayer } from './helpers/mission-player';
import { openWorld } from './helpers/world-actor';
import { walkToLandmark } from './walk-to-landmark';
import { VILLAGE_OUTSKIRTS } from '../../shared/sector-geo';
import { merchantDistance } from '../../shared/merchant-run';
import { MASTER_SECTORS, type MasterView } from '../../shared/wandering-master';
import type { HoldoutView } from '../../shared/bandit-holdout';
import type { SmugglerRunView } from '../../shared/smuggler-run';

/*
 * How the missions and world events end: the last fight won on the fight screen
 * itself, and the pay the server puts in the player's purse. The other specs
 * cover how each one begins. The player is the owner's own build scaled to
 * level 20, pressing the same buttons a player presses. Nothing is mocked.
 * Captures go to the gitignored .ci-evidence/mission-endings/.
 */
const VILLAGE = 'Ashen Leaf Village';
const GATE = VILLAGE_OUTSKIRTS[VILLAGE]!;
const EVIDENCE = '../.ci-evidence/mission-endings';
/** The wild sector nearest the gate, so the walk there is short. */
const WILD = [...MASTER_SECTORS].sort((a, b) => merchantDistance(GATE, a) - merchantDistance(GATE, b) || a - b)[0]!;

const shots = (page: Page, testInfo: TestInfo, mode: string) => {
    mkdirSync(EVIDENCE, { recursive: true });
    return (label: string) => page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-${mode}-${label}.png` });
};
/** The purse has grown by at least what the mode says it paid (a fight on the road may add a little of its own). */
async function paidInto(request: APIRequestContext, player: MissionPlayer, ryo: number) {
    expect(ryo).toBeGreaterThan(0);
    await expect.poll(async () => Number((await savedCharacter(request, player)).character.ryo), { timeout: 30_000, intervals: [1_500] }).toBeGreaterThanOrEqual(player.ryo + ryo);
}

test('the wandering master is beaten on the road and again after his table, and pays', async ({ context, page, request }, testInfo) => {
    test.setTimeout(900_000);
    const shot = shots(page, testInfo, 'master');
    const admin = (data: Record<string, unknown>) => request.post('/api/admin/wandering-master', { headers: ADMIN, data });
    await admin({ action: 'stop' });
    const sent = await admin({ action: 'start', who: 'rokuro', sector: WILD, moveMs: 24 * 60 * 60_000 });
    expect(sent.status(), await sent.text()).toBe(200);
    try {
        const player = await missionPlayer(request, context, { prefix: 'endm', village: VILLAGE, sector: WILD });
        const read = async () => ((await (await request.get(`/api/world/wandering-master?playerName=${player.name}`, { headers: player.headers })).json()) as { master: MasterView }).master;
        const sheet = page.locator('.sector-life-dialog[data-master-dialog]');
        await openWorld(page);
        await walkToLandmark(page, WILD);
        const figure = page.getByRole('button', { name: 'Rokuro Ash-Hand', exact: true });
        await expect(figure).toBeVisible({ timeout: 60_000 });
        await shot('1-on-the-board');
        await figure.click();
        await expect(sheet).toHaveAttribute('data-master-dialog', 'road', { timeout: 30_000 });
        await sheet.locator('[data-master-fight]').click();
        await winFight(page, (label) => shot(`2-road-${label}`));
        // He calls the halt, and the talk opens again by itself.
        await expect(sheet).toHaveAttribute('data-master-dialog', 'halt', { timeout: 60_000 });
        expect((await read()).me).toMatchObject({ stage: 'halt', fightsLost: 0 });

        // The table itself is another spec's work, and what a won match settles is the server tests'.
        const seated = await admin({ action: 'seat', player: player.name, settled: 'pets' });
        expect(seated.status(), await seated.text()).toBe(200);
        await rest(request, player);
        await travelTo(request, page, player, WILD);
        await walkToLandmark(page, WILD);
        await figure.click();
        await expect(sheet).toHaveAttribute('data-master-dialog', 'last', { timeout: 30_000 });
        await sheet.locator('[data-master-fight]').click();
        await winFight(page, (label) => shot(`3-last-${label}`));
        await expect(sheet).toHaveAttribute('data-master-dialog', 'beaten', { timeout: 60_000 });
        await shot('4-beaten');
        const end = (await read()).me;
        await paidInto(request, player, end.paid!.ryo);
    } finally { await admin({ action: 'stop' }); }
});

test('a holdout untouched by sabotage is assaulted from the gate to the chief', async ({ context, page, request }, testInfo) => {
    test.setTimeout(1_500_000);
    const shot = shots(page, testInfo, 'holdout');
    const admin = (data: Record<string, unknown>) => request.post('/api/admin/bandit-holdout', { headers: ADMIN, data });
    await admin({ action: 'stop' });
    const raised = await admin({ action: 'start', sector: WILD });
    expect(raised.status(), await raised.text()).toBe(200);
    try {
        const player = await missionPlayer(request, context, { prefix: 'endh', village: VILLAGE, sector: WILD });
        const read = async () => ((await (await request.get(`/api/world/bandit-holdout?playerName=${player.name}`, { headers: player.headers })).json()) as { holdout: HoldoutView }).holdout;
        const sheet = page.locator('.sector-life-dialog[data-holdout-dialog]');
        await openWorld(page);
        await walkToLandmark(page, WILD);
        const stockade = page.getByRole('button', { name: 'Bandit Stockade', exact: true });
        await expect(stockade).toBeVisible({ timeout: 60_000 });
        await stockade.click();
        await sheet.locator('[data-holdout-assault]').click();
        const total = (await read()).plan.stages.length;
        expect(total).toBe(5);
        for (let index = 0; index < total; index += 1) {
            await expect(sheet.locator('[data-holdout-assault-state]')).toContainText(`fight ${index + 1} of ${total}`, { timeout: 60_000 });
            if (index > 0) {
                await rest(request, player);
                await travelTo(request, page, player, WILD);
                await walkToLandmark(page, WILD);
                await stockade.click();
            }
            await sheet.locator('[data-holdout-fight]').click();
            await winFight(page, index === 0 || index === total - 1 ? (label) => shot(`${index + 1}-${label}`) : undefined);
        }
        await expect(sheet).toHaveAttribute('data-holdout-dialog', 'standing', { timeout: 60_000 });
        await shot('6-chief-beaten');
        const after = await read();
        expect(after.bossDefeats).toBe(1);
        expect(after.me.stages).toBe(total);
        expect(after.me.ryoIfFallen).toBeGreaterThan(0);
    } finally { await admin({ action: 'stop' }); }
});

/** One whole run by a player of its own. False when a fight for the road was fairly lost or drawn, which costs the load. */
async function smugglerRun(request: APIRequestContext, context: BrowserContext, testInfo: TestInfo): Promise<boolean> {
    const page = await context.newPage(), shot = shots(page, testInfo, 'smuggler');
    const player = await missionPlayer(request, context, { prefix: 'ends', village: VILLAGE, sector: GATE });
    const read = async () => ((await (await request.get(`/api/world/smuggler-run?playerName=${player.name}`, { headers: player.headers })).json()) as { run: SmugglerRunView }).run;
    const taken = await request.post('/api/world/smuggler-run', { headers: player.headers, data: { playerName: player.name, action: 'accept', load: 'light' } });
    expect(taken.status(), await taken.text()).toBe(200);
    const sheet = page.locator('.sector-life-dialog[data-smuggler-dialog]');
    await openWorld(page);
    let fights = 0;
    for (let hop = 0; hop < 12; hop += 1) {
        await expect.poll(async () => (await read()).status, { timeout: 60_000, intervals: [1_500] }).not.toBe('moving');
        let run = await read();
        if (run.status === 'delivered' || run.status === 'lost') break;
        await expect(sheet, `hop ${hop}, ${run.status} in ${run.sector}, after ${fights} fights`).toBeVisible({ timeout: 60_000 });
        if (hop === 0) {
            // A reload in the middle of a stop puts the same choice back in front of the player.
            await page.reload({ waitUntil: 'domcontentloaded' });
            await openWorld(page);
            await expect(sheet, 'the stop opens again after a reload').toBeVisible({ timeout: 60_000 });
        }
        if (run.status === 'crossing') {
            await sheet.getByRole('button', { name: /^Fight for the road/ }).click();
            try { await winFight(page, fights === 0 ? (label) => shot(`1-${label}`) : undefined); } catch (error) {
                if (await page.getByRole('dialog', { name: /^Fight (lost|drawn)$/ }).isVisible()) return false;
                throw error;
            }
            fights += 1;
            await expect.poll(async () => (await read()).status, { timeout: 60_000, intervals: [1_500] }).not.toBe('crossing');
            run = await read();
            if (run.status === 'delivered') break;
            await expect(sheet).toHaveAttribute('data-smuggler-dialog', 'choosing', { timeout: 60_000 });
        }
        await sheet.locator('[data-smuggler-road]').first().click();
        await expect(sheet).toBeHidden({ timeout: 30_000 });
        await rest(request, player);
        await travelTo(request, page, player, (await read()).next!);
    }
    const end = await read();
    expect(end).toMatchObject({ status: 'delivered', cargo: end.startCargo });
    await shot('2-delivered');
    await paidInto(request, player, end.paid!.ryo);
    return true;
}

test('a smuggler fights for every held road and is paid by the buyer', async ({ browser, request }, testInfo) => {
    test.setTimeout(2_400_000);
    const { baseURL, viewport, isMobile, hasTouch } = testInfo.project.use;
    // The fights are real and can be lost. A run that loses one is started over by another player, three times at most.
    for (let attempt = 1; attempt <= 3; attempt += 1) {
        const context = await browser.newContext({ baseURL, viewport, isMobile, hasTouch, reducedMotion: 'reduce' });
        try {
            if (await smugglerRun(request, context, testInfo)) return;
            testInfo.annotations.push({ type: 'fight lost', description: `attempt ${attempt}` });
            console.log(`[smuggler] attempt ${attempt} lost a fight for the road`);
        } finally { await context.close(); }
    }
    throw new Error('Three smugglers in a row lost a fight for the road.');
});

test('a rider brings the merchant home to the village gate and is paid', async ({ context, page, request }, testInfo) => {
    test.setTimeout(900_000);
    const shot = shots(page, testInfo, 'merchant');
    const admin = async (data: Record<string, unknown>) => {
        for (let attempt = 0; ; attempt += 1) {
            const reply = await request.post('/api/admin/merchant-run', { headers: ADMIN, data });
            if (reply.status() !== 429 || attempt >= 2) return reply;
            await new Promise((resolve) => setTimeout(resolve, 61_000));
        }
    };
    await admin({ action: 'stop' });
    const started = await admin({ action: 'start', guardVillage: VILLAGE, raidVillage: 'Moonshadow Village', hopMs: 45_000 });
    expect(started.status(), await started.text()).toBe(200);
    try {
        const first = (await started.json()).run as { path: number[] };
        const player = await missionPlayer(request, context, { prefix: 'endr', village: VILLAGE, sector: first.path[0]! });
        type Run = { status: string; sector: number; paid: { ryo: number; boneCharms: number; items: unknown[] } | null };
        const read = async () => ((await (await request.get(`/api/world/merchant-run?playerName=${player.name}`, { headers: player.headers })).json()) as { run: Run }).run;
        await openWorld(page);
        // On a slow machine the cart can have left before the player was ready: go to where it is now, as a player would.
        let at = first.path[0]!;
        await expect.poll(async () => {
            const { sector } = await read();
            if (sector !== at) { await travelTo(request, page, player, sector); at = sector; }
            const reply = await request.post('/api/world/merchant-run', { headers: player.headers, data: { playerName: player.name, action: 'stand' } });
            return reply.ok() ? 'aboard' : await reply.text();
        }, { timeout: 150_000, intervals: [3_000] }).toBe('aboard');
        // The rider presses nothing more: the cart carries them from sector to sector to their own gate.
        await expect.poll(async () => (await read()).status, { timeout: 800_000, intervals: [4_000] }).toBe('arrived');
        await expect.poll(async () => (await savedCharacter(request, player)).currentSector, { timeout: 60_000, intervals: [2_000] }).toBe(GATE);
        await shot('1-home');
        const end = await read();
        expect(end.paid!.boneCharms).toBeGreaterThan(0);
        expect(end.paid!.items.length).toBeGreaterThan(0);
        await paidInto(request, player, end.paid!.ryo);
    } finally { await admin({ action: 'stop' }); }
});
