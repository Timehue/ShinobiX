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
import { INFIL_DIRS, infilStep, infilThrow, type Infiltration, type InfiltrationView } from '../../shared/infiltration';
import { infilGhostRoute } from '../../shared/infiltration-solver';
import { walkToLandmark } from './walk-to-landmark';

/*
 * The infiltration, played by a real browser against the real Express server:
 * a player takes the job in the Mission Hall, goes to the storehouse, slips
 * into the cellars, throws a stone, walks an unseen route past four sentries
 * to the key and the ledger with the board's own direction pad, and walks out
 * paid at the unseen rate. Nothing is mocked. Captures go to the gitignored
 * .ci-evidence/infiltration/.
 */

const ADMIN = { 'x-admin-password': 'live-express-e2e-admin' };
const VILLAGE = 'Ashen Leaf Village';
const GATE = VILLAGE_OUTSKIRTS[VILLAGE]!;
const EVIDENCE = '../.ci-evidence/infiltration';

/** A player of the village standing at its gate, with a starter figure like any real new player. */
async function sneak(request: APIRequestContext, context: BrowserContext) {
    const name = uniquePlayerName(stamp => `infil${stamp}`);
    const registered = await registerPlayer(request, name, 'CellarHatch!1234');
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
        if (!sessionStorage.getItem('infiltration-seeded')) localStorage.setItem(`ninjav-save-preview-v1:${name.toLowerCase()}`, JSON.stringify(canonical));
        sessionStorage.setItem('infiltration-seeded', '1');
        localStorage.setItem('shinobix:storage-notice-ack', '1'); localStorage.setItem('patchNotes.lastSeenVersion.v1', patch);
        localStorage.setItem('dailyBriefing.seen.v1', new Date().toISOString().slice(0, 10));
        localStorage.setItem('legacyRumors.seen.v1:' + name, JSON.stringify([10, 20, 30, 40, 45])); localStorage.setItem('liteFx.v1', '0');
    }, { name, token, canonical, patch: LATEST_PATCH_NOTE?.version ?? '' });
    return { name, headers, ryo: Number(canonical.character?.ryo) || 0 };
}

const card = (page: Page) => page.locator('[data-infiltration]');
const sheet = (page: Page) => page.locator('.sector-life-dialog[data-infiltration-dialog]');
const board = (page: Page) => page.locator('[data-infiltration-board]');
const PAD = new Map([['1,0', 'Move right'], ['-1,0', 'Move left'], ['0,1', 'Move down'], ['0,-1', 'Move up']]);

test('a player takes the job, slips into the cellars, gets the ledger out unseen and is paid for it', async ({ context, page, request }, testInfo) => {
    test.setTimeout(900_000);
    mkdirSync(EVIDENCE, { recursive: true });
    const shot = (label: string) => page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-${label}.png` });
    const player = await sneak(request, context);
    const read = async () => (await (await request.get(`/api/world/infiltration?playerName=${player.name}`, { headers: player.headers })).json()) as { run: InfiltrationView | null };
    const post = (data: Record<string, unknown>) => request.post('/api/world/infiltration', { headers: player.headers, data: { playerName: player.name, ...data } });

    // The Mission Hall's Field tab offers the job.
    await openWorld(page);
    await page.goto('/#/missions', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#mission-tab-field').click();
    await expect(card(page)).toHaveAttribute('data-infiltration', 'offer', { timeout: 45_000 });
    await card(page).scrollIntoViewIfNeeded();
    await shot('1-field-tab-offer');
    await card(page).locator('[data-infiltration-accept]').click();
    await expect(card(page)).toHaveAttribute('data-infiltration', 'briefed');
    await shot('2-field-tab-job-taken');
    const taken = (await read()).run!;
    expect(taken.status).toBe('briefed');

    // Going in is refused from anywhere but the storehouse's sector.
    expect((await post({ action: 'enter' })).status()).toBe(409);

    // The player goes to the storehouse. The hatch stands on the sector's board.
    const travel = await request.post('/api/player/travel', { headers: player.headers, data: { playerName: player.name, mode: 'map', destinationSector: taken.sector } });
    expect(travel.status(), await travel.text()).toBe(200);
    await expect.poll(async () => (await (await request.get(`/api/save/${player.name}`, { headers: player.headers })).json()).currentSector, { timeout: 30_000, intervals: [1_500] }).toBe(taken.sector);
    await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    await openWorld(page);
    await walkToLandmark(page, taken.sector);
    const hatch = page.getByRole('button', { name: 'Storehouse Hatch', exact: true });
    await expect(hatch).toBeVisible({ timeout: 60_000 });
    await shot('3-hatch-on-the-board');
    await hatch.click();
    await expect(sheet(page)).toHaveAttribute('data-infiltration-dialog', 'briefed', { timeout: 30_000 });
    await shot('4-briefing');
    await sheet(page).locator('[data-infiltration-enter]').click();
    await expect(board(page)).toHaveAttribute('data-infiltration-board', 'inside', { timeout: 30_000 });
    await expect(board(page).locator('[data-infiltration-forecast]')).toContainText('Your next step:');
    await shot('5-in-the-cellars');

    // The player is never sent the rounds or the key room, so the route is planned from the admin's view of the job.
    const stored = await request.get(`/api/admin/infiltration?playerName=${player.name}`, { headers: ADMIN });
    expect(stored.status(), await stored.text()).toBe(200);
    const made = (await stored.json()).run as Infiltration;
    expect(made.key).toBeTruthy();
    let local = made;
    expect(local.pos).toBe(Number(await board(page).getAttribute('data-pos')));
    const press = async (dx: number, dy: number) => {
        const steps = Number(await board(page).getAttribute('data-steps'));
        if (dx || dy) await board(page).getByRole('button', { name: PAD.get(`${dx},${dy}`)!, exact: true }).click();
        else await board(page).locator('[data-infiltration-wait]').click();
        await expect(board(page)).toHaveAttribute('data-steps', String(steps + 1), { timeout: 30_000 });
    };

    // A stone first: it costs a step and draws off whoever hears it.
    const way = INFIL_DIRS.findIndex(([dx, dy]) => infilThrow(local, dx, dy, 0).ok);
    expect(way).toBeGreaterThanOrEqual(0);
    await board(page).locator('[data-infiltration-stone]').click();
    await expect(board(page).locator('[data-infiltration-forecast]')).toContainText('Choose a direction to throw the stone.');
    await press(INFIL_DIRS[way]![0], INFIL_DIRS[way]![1]);
    local = (infilThrow(local, INFIL_DIRS[way]![0], INFIL_DIRS[way]![1], 0) as { run: typeof made }).run;
    await expect(board(page).locator('[data-infiltration-stone]')).toContainText('1 left');

    // Then the unseen route, one press of the board's own pad at a time.
    const route = infilGhostRoute(local);
    expect(route, 'an unseen route exists from here').toBeTruthy();
    let shotKey = false, shotSentry = false;
    for (const [dx, dy] of route!) {
        await press(dx, dy);
        local = (infilStep(local, dx, dy, 0) as { run: typeof made }).run;
        expect(Number(await board(page).getAttribute('data-pos')), 'the server and the plan agree on where the player stands').toBe(local.pos);
        if (!shotSentry && await board(page).locator('[data-infiltration-guard]').count()) { shotSentry = true; await shot('6-a-sentry-in-view'); }
        if (!shotKey && local.hasKey) { shotKey = true; await shot('7-key-taken'); }
    }
    await expect(board(page).locator('[data-infiltration-alert]')).toHaveAttribute('data-infiltration-alert', 'quiet');
    await expect(board(page).locator('[data-infiltration-alert]')).toContainText('You have the ledger.');
    await expect(board(page).locator('[data-infiltration-alert]')).toContainText('Seen 0 times');
    await shot('8-back-at-the-way-out');
    const before = (await read()).run!;
    expect(before).toMatchObject({ canExtract: true, spotted: 0, hasLedger: true });
    // What the player is sent never includes a sentry they cannot see, or the rounds.
    expect(JSON.stringify(before)).not.toContain('lanes');
    expect(JSON.stringify(before)).not.toContain(made.key!);

    await board(page).locator('[data-infiltration-extract]').click();
    await expect(sheet(page)).toBeHidden({ timeout: 30_000 });
    const out = (await read()).run!;
    expect(out).toMatchObject({ status: 'done', rating: 'ghost' });
    expect(out.paid?.ryo).toBe(out.pay.ghost);
    const wallet = Number((await (await request.get(`/api/save/${player.name}`, { headers: player.headers })).json()).character.ryo);
    expect(wallet).toBe(player.ryo + out.paid!.ryo);
    await shot('9-paid');
});
