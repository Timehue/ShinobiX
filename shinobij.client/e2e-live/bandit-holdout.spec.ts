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
import { infilStep, type Infiltration } from '../../shared/infiltration';
import { infilGhostRoute } from '../../shared/infiltration-solver';
import { merchantDistance } from '../../shared/merchant-run';
import { HOLDOUT_GHOST_SABOTAGE, HOLDOUT_SABOTAGE_NEEDED, HOLDOUT_SECTORS, HOLDOUT_SNEAK_ATTEMPTS, type HoldoutView } from '../../shared/bandit-holdout';
import { walkToLandmark } from './walk-to-landmark';

/*
 * The Bandit Holdout, played by a real browser against the real Express
 * server: an admin raises a holdout, a player reads about it in the Mission
 * Hall, travels to its sector, opens the stockade, takes a sabotage job against
 * the watchtower, walks an unseen route through the cellars with the board's
 * own direction pad, carries the roster out, and sees the watchtower's tally
 * move by the unseen amount. Nothing is mocked. Captures go to the gitignored
 * .ci-evidence/bandit-holdout/.
 *
 * The player is never sent the seed of their cellars (which room holds the key,
 * where the sentries start), so the route is planned from the admin's read of
 * the job, exactly as the infiltration's play-through does.
 */

const ADMIN = { 'x-admin-password': 'live-express-e2e-admin' };
const VILLAGE = 'Ashen Leaf Village';
const GATE = VILLAGE_OUTSKIRTS[VILLAGE]!;
const EVIDENCE = '../.ci-evidence/bandit-holdout';
/** The wild sector nearest the player's gate where a holdout can stand, so the walk there is short. */
const SECTOR = [...HOLDOUT_SECTORS].sort((a, b) => merchantDistance(GATE, a) - merchantDistance(GATE, b) || a - b)[0]!;

/** A player of the village standing at its gate, with a starter figure like any real new player. */
async function saboteur(request: APIRequestContext, context: BrowserContext) {
    const name = uniquePlayerName(stamp => `hold${stamp}`);
    const registered = await registerPlayer(request, name, 'StockadeGate!1234');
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
        if (!sessionStorage.getItem('bandit-holdout-seeded')) localStorage.setItem(`ninjav-save-preview-v1:${name.toLowerCase()}`, JSON.stringify(canonical));
        sessionStorage.setItem('bandit-holdout-seeded', '1');
        localStorage.setItem('shinobix:storage-notice-ack', '1'); localStorage.setItem('patchNotes.lastSeenVersion.v1', patch);
        localStorage.setItem('dailyBriefing.seen.v1', new Date().toISOString().slice(0, 10));
        localStorage.setItem('legacyRumors.seen.v1:' + name, JSON.stringify([10, 20, 30, 40, 45])); localStorage.setItem('liteFx.v1', '0');
    }, { name, token, canonical, patch: LATEST_PATCH_NOTE?.version ?? '' });
    return { name, headers, ryo: Number(canonical.character?.ryo) || 0 };
}

const card = (page: Page) => page.locator('[data-holdout-card]');
const sheet = (page: Page) => page.locator('.sector-life-dialog[data-holdout-dialog]');
const board = (page: Page) => page.locator('[data-infiltration-board]');
const tower = (page: Page) => sheet(page).locator('[data-holdout-defence="tower"]');
const PAD = new Map([['1,0', 'Move right'], ['-1,0', 'Move left'], ['0,1', 'Move down'], ['0,-1', 'Move up']]);

test('a player sabotages the watchtower of a bandit holdout unseen, and the tally moves for everyone', async ({ context, page, request }, testInfo) => {
    test.setTimeout(900_000);
    mkdirSync(EVIDENCE, { recursive: true });
    const shot = (label: string) => page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-${label}.png` });
    const admin = (data: Record<string, unknown>) => request.post('/api/admin/bandit-holdout', { headers: ADMIN, data });

    // One holdout stands at a time: call off whatever an earlier test left, then raise this one near the gate.
    await admin({ action: 'stop' });
    const raised = await admin({ action: 'start', sector: SECTOR });
    expect(raised.status(), await raised.text()).toBe(200);
    const row = (await raised.json()).holdout as { id: string; sector: number; secret?: string };
    expect(row.sector).toBe(SECTOR);
    expect(row.secret, 'the admin page is not sent the secret either').toBeUndefined();

    try {
        const player = await saboteur(request, context);
        const read = async () => (await (await request.get(`/api/world/bandit-holdout?playerName=${player.name}`, { headers: player.headers })).json()) as { holdout: HoldoutView | null };
        const post = (data: Record<string, unknown>) => request.post('/api/world/bandit-holdout', { headers: player.headers, data: { playerName: player.name, ...data } });

        // The Mission Hall's World tab tells of it.
        await openWorld(page);
        await page.goto('/#/missions', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#mission-tab-wandering').click();
        await expect(card(page)).toHaveAttribute('data-holdout-card', 'standing', { timeout: 45_000 });
        await expect(card(page)).toContainText(`sector ${SECTOR}`);
        await card(page).scrollIntoViewIfNeeded();
        await shot('1-world-tab-card');
        const first = (await read()).holdout!;
        expect(first).toMatchObject({ id: row.id, status: 'standing', sector: SECTOR });
        expect(first.defences.map((defence) => [defence.id, defence.standing, defence.points])).toEqual([['tower', true, 0], ['powder', true, 0], ['supply', true, 0]]);
        expect(first.me.attemptsLeft).toBe(HOLDOUT_SNEAK_ATTEMPTS);

        // Nothing is done from anywhere but the holdout's sector.
        expect((await post({ action: 'accept', defence: 'tower' })).status()).toBe(409);
        expect((await post({ action: 'assault' })).status()).toBe(409);

        // The player goes there. The stockade stands on the sector's board.
        const travel = await request.post('/api/player/travel', { headers: player.headers, data: { playerName: player.name, mode: 'map', destinationSector: SECTOR } });
        expect(travel.status(), await travel.text()).toBe(200);
        await expect.poll(async () => (await (await request.get(`/api/save/${player.name}`, { headers: player.headers })).json()).currentSector, { timeout: 60_000, intervals: [1_500] }).toBe(SECTOR);
        await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
        await openWorld(page);
        await walkToLandmark(page, SECTOR);
        const stockade = page.getByRole('button', { name: 'Bandit Stockade', exact: true });
        await expect(stockade).toBeVisible({ timeout: 60_000 });
        await shot('2-stockade-on-the-board');
        await stockade.click();
        await expect(sheet(page)).toHaveAttribute('data-holdout-dialog', 'standing', { timeout: 30_000 });

        // The dialog states the three defences, what each still adds, the assault as it would be now, and the time left.
        for (const id of ['tower', 'powder', 'supply']) await expect(sheet(page).locator(`[data-holdout-defence="${id}"]`)).toHaveAttribute('data-standing', 'yes');
        await expect(tower(page)).toContainText(`0 of ${HOLDOUT_SABOTAGE_NEEDED} sabotage`);
        await expect(tower(page)).toContainText('lookouts join the gate fight');
        await expect(sheet(page).locator('[data-holdout-plan]')).toContainText(`An assault now is ${first.plan.stages.length} fights`);
        await expect(sheet(page).locator('[data-holdout-left]')).toContainText('The stockade stands for another');
        await expect(sheet(page).locator('[data-holdout-assault]')).toBeEnabled();
        await shot('3-defences');

        // The sabotage: take the watchtower's job, then slip inside.
        await sheet(page).locator('[data-holdout-sabotage="tower"]').click();
        await expect(sheet(page)).toHaveAttribute('data-holdout-dialog', 'sneak-briefed', { timeout: 30_000 });
        await shot('4-briefing');
        await sheet(page).locator('[data-holdout-enter]').click();
        await expect(board(page)).toHaveAttribute('data-infiltration-board', 'inside', { timeout: 30_000 });
        await expect(sheet(page)).toHaveAttribute('data-holdout-dialog', 'sneak-inside');
        await expect(board(page).locator('[data-infiltration-forecast]')).toContainText('Your next step:');
        await shot('5-in-the-cellars');

        // What the player is sent names only the cellar's walls. The job's key comes from the admin's read.
        const inside = (await read()).holdout!;
        expect(inside.sneak).toMatchObject({ defence: 'tower', live: true });
        expect(inside.sneak!.run.id).toMatch(/^holdout-cellar-\d{1,2}$/);
        const stored = await admin({ action: 'sneak-seed', player: player.name });
        expect(stored.status(), await stored.text()).toBe(200);
        const job = await stored.json() as { id: string; key: string; defence: string; run: Infiltration };
        expect(job).toMatchObject({ id: inside.sneak!.run.id, defence: 'tower' });
        expect(job.key).toMatch(/^[a-f0-9]{32}$/);
        expect(JSON.stringify(inside), 'the key is in nothing the player is sent').not.toContain(job.key);
        expect(JSON.stringify(inside)).not.toContain('lanes');

        // The unseen route, one press of the board's own pad at a time.
        let local = job.run;
        expect(local.pos).toBe(Number(await board(page).getAttribute('data-pos')));
        const press = async (dx: number, dy: number) => {
            const steps = Number(await board(page).getAttribute('data-steps'));
            if (dx || dy) await board(page).getByRole('button', { name: PAD.get(`${dx},${dy}`)!, exact: true }).click();
            else await board(page).locator('[data-infiltration-wait]').click();
            await expect(board(page)).toHaveAttribute('data-steps', String(steps + 1), { timeout: 30_000 });
        };
        const route = infilGhostRoute(local);
        expect(route, 'an unseen route exists').toBeTruthy();
        let shotSentry = false;
        for (const [dx, dy] of route!) {
            await press(dx, dy);
            local = (infilStep(local, dx, dy, 0) as { run: Infiltration }).run;
            expect(Number(await board(page).getAttribute('data-pos')), 'the server and the plan agree on where the player stands').toBe(local.pos);
            if (!shotSentry && await board(page).locator('[data-infiltration-guard]').count()) { shotSentry = true; await shot('6-a-sentry-in-view'); }
        }
        await expect(board(page).locator('[data-infiltration-alert]')).toContainText('You have the watch roster.');
        await expect(board(page).locator('[data-infiltration-alert]')).toContainText('Seen 0 times');
        await shot('7-back-at-the-way-out');

        // Out with the roster: the dialog goes back to the defences, and the watchtower's tally has moved by the unseen amount.
        await board(page).locator('[data-infiltration-extract]').click();
        await expect(sheet(page)).toHaveAttribute('data-holdout-dialog', 'standing', { timeout: 30_000 });
        await expect(tower(page)).toHaveAttribute('data-points', String(HOLDOUT_GHOST_SABOTAGE));
        await expect(tower(page)).toContainText(`${HOLDOUT_GHOST_SABOTAGE} of ${HOLDOUT_SABOTAGE_NEEDED} sabotage`);
        await expect(tower(page)).toContainText(`${HOLDOUT_GHOST_SABOTAGE} of that sabotage is yours.`);
        await expect(sheet(page).locator('[data-holdout-mine]')).toContainText('Your part so far');
        await expect(sheet(page).locator('[data-holdout-attempts]')).toContainText(`${HOLDOUT_SNEAK_ATTEMPTS - 1} attempts`);
        await shot('8-watchtower-tally');

        const after = (await read()).holdout!;
        expect(after.sneak).toMatchObject({ live: false });
        expect(after.sneak!.run).toMatchObject({ status: 'done', rating: 'ghost' });
        expect(after.defences[0]).toMatchObject({ id: 'tower', standing: HOLDOUT_GHOST_SABOTAGE < HOLDOUT_SABOTAGE_NEEDED, points: HOLDOUT_GHOST_SABOTAGE });
        expect(after.me).toMatchObject({ jobs: 1, attemptsLeft: HOLDOUT_SNEAK_ATTEMPTS - 1 });
        expect(after.me.sabotage.tower).toBe(HOLDOUT_GHOST_SABOTAGE);
        expect(after.me.ryoIfFallen).toBeGreaterThan(0);
        // Nothing is paid while the holdout stands.
        expect(after.paid).toBeNull();
        expect(Number((await (await request.get(`/api/save/${player.name}`, { headers: player.headers })).json()).character.ryo)).toBe(player.ryo);
        // The job is over, so the admin has no seed to read for it.
        expect((await admin({ action: 'sneak-seed', player: player.name })).status()).toBe(404);
    } finally {
        // Leave no holdout standing for the tests that follow.
        await admin({ action: 'stop' });
    }
});
