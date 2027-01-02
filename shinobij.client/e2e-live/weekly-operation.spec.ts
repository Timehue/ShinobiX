import { mkdirSync } from 'node:fs';
import { expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { test } from './helpers/reconnecting-request';
import { uiAuditSave } from '../e2e/helpers/ui-audit-runtime';
import { uniquePlayerName } from './helpers/player-names';
import { registerPlayer } from './helpers/register-player';
import { quietRoadCooldowns } from './helpers/quiet-road';
import { openWorld } from './helpers/world-actor';
import { LATEST_PATCH_NOTE } from '../src/data/patch-notes';
import { VILLAGE_OUTSKIRTS, sectorBiomeOf } from '../../shared/sector-geo';
import { infilStep, type Infiltration, type InfiltrationView } from '../../shared/infiltration';
import { infilGhostRoute } from '../../shared/infiltration-solver';
import type { WeeklyOpView } from '../../shared/weekly-operation';
import { walkToLandmark } from './walk-to-landmark';

/*
 * The weekly Operation's first part, played by a real browser against the real
 * Express server: the Mission Hall's Weekly tab shows this week's crew with
 * part 1 to do; the player finishes the day's infiltration unseen; and the
 * Weekly tab then shows part 1 done, with what an unseen job changed at the
 * captain's camp. Nothing is mocked. Parts 2 and 3 need a manhunt and a boss
 * fight and are covered by api/world/_weekly-operation.test.ts. Captures go to
 * the gitignored .ci-evidence/weekly-operation/.
 */

const ADMIN = { 'x-admin-password': 'live-express-e2e-admin' };
const VILLAGE = 'Ashen Leaf Village';
const GATE = VILLAGE_OUTSKIRTS[VILLAGE]!;
const EVIDENCE = '../.ci-evidence/weekly-operation';

/** A player of the village standing at its gate, with a starter figure like any real new player. */
async function operative(request: APIRequestContext, context: BrowserContext) {
    const name = uniquePlayerName(stamp => `wkop${stamp}`);
    const registered = await registerPlayer(request, name, 'CaptainsCamp!1234');
    expect(registered.status(), await registered.text()).toBe(200);
    const token = String((await registered.json()).token), headers = { 'x-player-name': name, 'x-player-token': token };
    const save = uiAuditSave();
    save.character = { ...save.character, name, village: VILLAGE, storyVillage: VILLAGE, starterWorldModel: 'starter-one', equippedJutsuIds: [], jutsuMastery: [],
        wandererCooldowns: quietRoadCooldowns(Array.from({ length: 65 }, (_, i) => i + 1)) };
    save.triggeredEvents = (save.triggeredEvents as string[]).map(event => event.replace('stormveil-village', VILLAGE.toLowerCase().replace(/\s+/g, '-')));
    save.worldGeoV = 2; save.currentSector = GATE; save.currentTile = 66; save.currentBiome = sectorBiomeOf(GATE);
    const seeded = await request.post(`/api/save/${name}?signal=1`, { headers: ADMIN, data: save });
    expect(seeded.status(), await seeded.text()).toBe(200);
    await request.post(`/api/save/${name}?ack=1`, { headers });
    const canonical = await (await request.get(`/api/save/${name}`, { headers })).json();
    await context.addInitScript(({ name, token, canonical, patch }) => {
        localStorage.setItem('ninjav-admin-build-v1', JSON.stringify({ currentAccountName: name }));
        localStorage.setItem('ninjav-player-accounts-v1', JSON.stringify({ [name]: { token } }));
        localStorage.setItem('shinobix:activePlayerPersist', name); localStorage.setItem('shinobix:activeTokenPersist', token);
        if (!sessionStorage.getItem('weekly-operation-seeded')) localStorage.setItem(`ninjav-save-preview-v1:${name.toLowerCase()}`, JSON.stringify(canonical));
        sessionStorage.setItem('weekly-operation-seeded', '1');
        localStorage.setItem('shinobix:storage-notice-ack', '1'); localStorage.setItem('patchNotes.lastSeenVersion.v1', patch);
        localStorage.setItem('dailyBriefing.seen.v1', new Date().toISOString().slice(0, 10));
        localStorage.setItem('legacyRumors.seen.v1:' + name, JSON.stringify([10, 20, 30, 40, 45])); localStorage.setItem('liteFx.v1', '0');
    }, { name, token, canonical, patch: LATEST_PATCH_NOTE?.version ?? '' });
    return { name, headers };
}

const operation = (page: Page) => page.locator('[data-weekly-op]');
const part = (page: Page, n: 1 | 2 | 3) => operation(page).locator(`[data-weekly-op-stage="${n}"]`);
const jobCard = (page: Page) => page.locator('[data-infiltration]');
const sheet = (page: Page) => page.locator('.sector-life-dialog[data-infiltration-dialog]');
const board = (page: Page) => page.locator('[data-infiltration-board]');
const PAD = new Map([['1,0', 'Move right'], ['-1,0', 'Move left'], ['0,1', 'Move down'], ['0,-1', 'Move up']]);

async function openWeeklyTab(page: Page) {
    await page.goto('/#/missions', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#mission-tab-weekly').click();
    await expect(operation(page)).toBeVisible({ timeout: 45_000 });
    await operation(page).scrollIntoViewIfNeeded();
}

test('the Weekly tab shows the operation, and an unseen infiltration marks part 1 done with its carry-over', async ({ context, page, request }, testInfo) => {
    test.setTimeout(900_000);
    mkdirSync(EVIDENCE, { recursive: true });
    const shot = (label: string) => page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-${label}.png` });
    const player = await operative(request, context);
    const readJob = async () => (await (await request.get(`/api/world/infiltration?playerName=${player.name}`, { headers: player.headers })).json()) as { run: InfiltrationView | null };
    const readOp = async () => (await (await request.get(`/api/world/weekly-operation?playerName=${player.name}`, { headers: player.headers })).json()) as { ok?: boolean; op: WeeklyOpView | null };

    // The Weekly tab names this week's crew, with part 1 to do and the others not open yet.
    await openWorld(page);
    await openWeeklyTab(page);
    await expect(operation(page)).toHaveAttribute('data-weekly-op', '1');
    await expect(part(page, 1)).toHaveAttribute('data-weekly-op-state', 'open');
    await expect(part(page, 2)).toHaveAttribute('data-weekly-op-state', 'locked');
    await expect(part(page, 3)).toHaveAttribute('data-weekly-op-state', 'locked');
    const fresh = (await readOp()).op!;
    expect(fresh).toMatchObject({ stage: 1, camp: null, paid: null });
    await expect(operation(page)).toContainText(fresh.crew);
    await expect(operation(page).locator('[data-weekly-op-pay]')).toContainText('Ryō');
    await shot('1-weekly-tab-part-1-to-do');

    // The day's infiltration is taken on the Field tab.
    await page.locator('#mission-tab-field').click();
    await expect(jobCard(page)).toHaveAttribute('data-infiltration', 'offer', { timeout: 45_000 });
    await jobCard(page).scrollIntoViewIfNeeded();
    await jobCard(page).locator('[data-infiltration-accept]').click();
    await expect(jobCard(page)).toHaveAttribute('data-infiltration', 'briefed');
    const taken = (await readJob()).run!;
    expect(taken.status).toBe('briefed');

    // The player goes to the storehouse and slips inside.
    const travel = await request.post('/api/player/travel', { headers: player.headers, data: { playerName: player.name, mode: 'map', destinationSector: taken.sector } });
    expect(travel.status(), await travel.text()).toBe(200);
    await expect.poll(async () => (await (await request.get(`/api/save/${player.name}`, { headers: player.headers })).json()).currentSector, { timeout: 30_000, intervals: [1_500] }).toBe(taken.sector);
    await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    await openWorld(page);
    await walkToLandmark(page, taken.sector);
    const hatch = page.getByRole('button', { name: 'Storehouse Hatch', exact: true });
    await expect(hatch).toBeVisible({ timeout: 60_000 });
    await hatch.click();
    await expect(sheet(page)).toHaveAttribute('data-infiltration-dialog', 'briefed', { timeout: 30_000 });
    await sheet(page).locator('[data-infiltration-enter]').click();
    await expect(board(page)).toHaveAttribute('data-infiltration-board', 'inside', { timeout: 30_000 });

    // The player is never sent the rounds or the key room, so the route is planned from the admin's view of the job.
    const stored = await request.get(`/api/admin/infiltration?playerName=${player.name}`, { headers: ADMIN });
    expect(stored.status(), await stored.text()).toBe(200);
    const made = (await stored.json()).run as Infiltration;
    let local = made;
    expect(local.pos).toBe(Number(await board(page).getAttribute('data-pos')));
    const press = async (dx: number, dy: number) => {
        const steps = Number(await board(page).getAttribute('data-steps'));
        if (dx || dy) await board(page).getByRole('button', { name: PAD.get(`${dx},${dy}`)!, exact: true }).click();
        else await board(page).locator('[data-infiltration-wait]').click();
        await expect(board(page)).toHaveAttribute('data-steps', String(steps + 1), { timeout: 30_000 });
    };
    const route = infilGhostRoute(local);
    expect(route, 'an unseen route exists from the way in').toBeTruthy();
    for (const [dx, dy] of route!) {
        await press(dx, dy);
        local = (infilStep(local, dx, dy, 0) as { run: typeof made }).run;
        expect(Number(await board(page).getAttribute('data-pos')), 'the server and the plan agree on where the player stands').toBe(local.pos);
    }
    expect((await readJob()).run).toMatchObject({ canExtract: true, spotted: 0, hasLedger: true });
    await board(page).locator('[data-infiltration-extract]').click();
    await expect(sheet(page)).toBeHidden({ timeout: 30_000 });
    expect((await readJob()).run).toMatchObject({ status: 'done', rating: 'ghost' });

    // The server recorded the job as the operation's ledger, with its rating.
    await expect.poll(async () => (await readOp()).op?.stage, { timeout: 30_000, intervals: [1_000] }).toBe(2);
    const after = (await readOp()).op!;
    expect(after.stages[0]).toMatchObject({ state: 'done', result: 'ghost' });
    expect(after.stages[1].state).toBe('open');
    expect(after.camp).toBeNull();

    // The Weekly tab says so, and says what an unseen job changed at the camp.
    await openWeeklyTab(page);
    await expect(operation(page)).toHaveAttribute('data-weekly-op', '2');
    await expect(part(page, 1)).toHaveAttribute('data-weekly-op-state', 'done');
    await expect(part(page, 1)).toHaveAttribute('data-weekly-op-result', 'ghost');
    await expect(part(page, 1).locator('[data-weekly-op-carry]')).toContainText("the camp's two outer guards are away");
    await expect(part(page, 2)).toHaveAttribute('data-weekly-op-state', 'open');
    await expect(part(page, 3)).toHaveAttribute('data-weekly-op-state', 'locked');
    await shot('2-weekly-tab-part-1-done-ghost');
});
