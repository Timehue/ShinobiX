import { mkdirSync } from 'node:fs';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { test } from './helpers/reconnecting-request';
import { ADMIN, STURDY, missionPlayer, rest, savedCharacter, travelTo, winFight } from './helpers/mission-player';
import { openWorld } from './helpers/world-actor';
import { walkToLandmark } from './walk-to-landmark';
import { VILLAGE_OUTSKIRTS } from '../../shared/sector-geo';
import type { Infiltration, InfiltrationView } from '../../shared/infiltration';
import { infilGhostRoute } from '../../shared/infiltration-solver';
import { MANHUNT_TRAITS, type ManhuntView } from '../../shared/manhunt';
import type { WeeklyOpView } from '../../shared/weekly-operation';
import type { MessengerView } from '../../shared/sealed-messenger';

/*
 * The weekly operation from its first part to its pay, with the manhunt's own
 * ending inside it, and a sealed message brought to the relay post. The
 * infiltration and the tracking are asked of the server directly here, because
 * infiltration.spec.ts and manhunt.spec.ts already press every button of them;
 * every fight is fought on the fight screen. Captures go to the gitignored
 * .ci-evidence/mission-endings/.
 */
const VILLAGE = 'Ashen Leaf Village';
const GATE = VILLAGE_OUTSKIRTS[VILLAGE]!;
const EVIDENCE = '../.ci-evidence/mission-endings';
const shots = (page: Page, testInfo: TestInfo, mode: string) => {
    mkdirSync(EVIDENCE, { recursive: true });
    return (label: string) => page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-${mode}-${label}.png` });
};

test('the weekly operation: the ledger, the lieutenant, and the captain broken with his writ', async ({ context, page, request }, testInfo) => {
    test.setTimeout(1_500_000);
    const shot = shots(page, testInfo, 'weekly');
    const player = await missionPlayer(request, context, { prefix: 'endw', village: VILLAGE, sector: GATE, extra: STURDY });
    const get = async <T,>(mode: string) => (await (await request.get(`/api/world/${mode}?playerName=${player.name}`, { headers: player.headers })).json()) as T;
    const act = async (mode: string, action: string, input: Record<string, unknown> = {}) => {
        const reply = await request.post(`/api/world/${mode}`, { headers: player.headers, data: { playerName: player.name, action, ...input } });
        expect(reply.status(), `${mode} ${action}: ${await reply.text()}`).toBe(200);
    };
    const purse = async () => Number((await savedCharacter(request, player)).character.ryo);
    const op = async () => (await get<{ op: WeeklyOpView }>('weekly-operation')).op;
    await openWorld(page);

    // Part 1: the ledger, unseen.
    await act('infiltration', 'accept');
    await travelTo(request, page, player, (await get<{ run: InfiltrationView }>('infiltration')).run.sector);
    await act('infiltration', 'enter');
    const job = (await (await request.get(`/api/admin/infiltration?playerName=${player.name}`, { headers: ADMIN })).json()).run as Infiltration;
    for (const [dx, dy] of infilGhostRoute(job)!) await act('infiltration', 'step', { dx, dy });
    await act('infiltration', 'extract');
    await expect.poll(async () => (await op()).stage, { timeout: 30_000, intervals: [1_500] }).toBe(2);

    // Part 2: the lieutenant, tracked without a wrong turn, then beaten on the fight screen.
    await act('manhunt', 'accept');
    const read = async () => (await get<{ hunt: ManhuntView }>('manhunt')).hunt;
    const taken = await read();
    const his: string[] = taken.notice.map((line) => MANHUNT_TRAITS.find((trait) => trait.label === line.label)!.values.find((value) => value.notice === line.text)!.track);
    let sector = taken.lastSeen;
    for (let leg = 0; leg < 10; leg += 1) {
        await travelTo(request, page, player, sector);
        await expect.poll(async () => (await read()).here?.sector, { timeout: 45_000, intervals: [2_000] }).toBe(sector);
        let here = (await read()).here!;
        if (here.kind === 'target') break;
        if (here.kind === 'unsearched') await act('manhunt', 'search');
        await act('manhunt', 'study');
        await expect.poll(async () => { here = (await read()).here!; return here.kind === 'sign' && here.sign.studied; }, { timeout: 90_000, intervals: [3_000] }).toBe(true);
        if (here.kind !== 'sign') throw new Error('the ground was not read');
        sector = here.sign.roads.find((road) => road.marks.every((mark) => his.includes(mark.text)))!.sector;
    }
    const found = await read();
    expect(found.here).toMatchObject({ kind: 'target', opening: 'cornered' });
    const hunted = page.locator('.sector-life-dialog[data-manhunt-dialog]');
    await page.getByRole('button', { name: found.name, exact: true }).click({ timeout: 60_000 });
    const beforeHunt = await purse();
    await hunted.locator('[data-manhunt-confront]').click();
    await winFight(page, (label) => shot(`1-manhunt-${label}`));
    await expect.poll(async () => (await read()).status, { timeout: 30_000, intervals: [1_500] }).toBe('caught');
    const caught = await read();
    expect(caught.paid!.ryo).toBeGreaterThan(0);
    await expect.poll(purse, { timeout: 30_000, intervals: [1_500] }).toBeGreaterThanOrEqual(beforeHunt + caught.paid!.ryo);

    // Part 3: nobody saw the ledger go, so there is no outer guard, and the captain is next.
    await expect.poll(async () => (await op()).stage, { timeout: 30_000, intervals: [1_500] }).toBe(3);
    const camp = (await op()).camp!;
    expect(camp).toMatchObject({ guardsLeft: 0, forms: 1, writs: 2, next: { stage: 'captain' } });
    await rest(request, player);
    await travelTo(request, page, player, camp.sector);
    await walkToLandmark(page, camp.sector);
    const camp3 = page.getByRole('button', { name: `${(await op()).captain}'s Camp`, exact: true });
    await expect(camp3).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1500);
    await shot('2-captain-on-the-board');
    await camp3.click({ timeout: 60_000 });
    const sheet = page.locator('.sector-life-dialog[data-weekly-op-dialog]');
    await expect(sheet).toHaveAttribute('data-weekly-op-dialog', 'captain', { timeout: 30_000 });
    await shot('2-the-camp');
    const beforeCaptain = await purse();
    await sheet.locator('[data-weekly-op-fight]').click();
    await winFight(page, (label) => shot(`3-captain-${label}`), /Stand-Down Writ/);
    await expect.poll(async () => (await op()).stage, { timeout: 30_000, intervals: [1_500] }).toBe(4);
    const end = await op();
    expect(end.paid).toMatchObject({ ryo: end.pay.ryo });
    await expect.poll(purse, { timeout: 30_000, intervals: [1_500] }).toBeGreaterThanOrEqual(beforeCaptain + end.pay.ryo);
    await page.goto('/#/missions', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#mission-tab-weekly').click();
    await expect(page.locator('[data-weekly-op-pay]')).toContainText('Paid this week', { timeout: 45_000 });
    await shot('4-weekly-tab-paid');
});

test('an escort brings the real message to the relay post and is paid', async ({ context, page, request }, testInfo) => {
    test.setTimeout(900_000);
    const shot = shots(page, testInfo, 'messenger');
    const admin = async (data: Record<string, unknown>) => {
        for (let attempt = 0; ; attempt += 1) {
            const reply = await request.post('/api/admin/sealed-messenger', { headers: ADMIN, data });
            if (reply.status() !== 429 || attempt >= 2) return reply;
            await new Promise((resolve) => setTimeout(resolve, 61_000));
        }
    };
    await admin({ action: 'stop' });
    const player = await missionPlayer(request, context, { prefix: 'ende', village: VILLAGE, sector: GATE });
    const started = await admin({ action: 'start', defendVillage: VILLAGE, raidVillage: 'Moonshadow Village', musterMs: 90_000, hopMs: 45_000 });
    expect(started.status(), await started.text()).toBe(200);
    try {
        const read = async () => ((await (await request.get(`/api/world/sealed-messenger?playerName=${player.name}`, { headers: player.headers })).json()) as { run: MessengerView }).run;
        const send = (action: string, courier: number) => request.post('/api/world/sealed-messenger', { headers: player.headers, data: { playerName: player.name, action, courier } });
        await openWorld(page);
        // The only defender votes, so the courier they escort is the one that carries the message.
        await expect.poll(async () => (await send('escort', 0)).status(), { timeout: 60_000, intervals: [3_000] }).toBe(200);
        expect((await send('vote', 0)).status()).toBe(200);
        await expect.poll(async () => (await read()).status, { timeout: 800_000, intervals: [4_000] }).toBe('delivered');
        const end = await read();
        expect(end.couriers.findIndex((courier) => courier.real)).toBe(0);
        await expect.poll(async () => (await savedCharacter(request, player)).currentSector, { timeout: 60_000, intervals: [2_000] }).toBe(end.relay);
        await shot('1-delivered');
        expect(end.paid!.ryo).toBeGreaterThan(0);
        await expect.poll(async () => Number((await savedCharacter(request, player)).character.ryo), { timeout: 30_000, intervals: [1_500] }).toBeGreaterThanOrEqual(player.ryo + end.paid!.ryo);
    } finally { await admin({ action: 'stop' }); }
});
