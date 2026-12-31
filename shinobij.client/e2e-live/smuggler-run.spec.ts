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
import type { SmugglerOffer, SmugglerRunView } from '../../shared/smuggler-run';

/*
 * The smuggler's run, played by a real browser against the real Express server:
 * a player takes a load in the Mission Hall, picks it up at their own gate,
 * pays a lookout, chooses a road, walks it, and deals with whoever is on it.
 * Nothing is mocked. Captures go to the gitignored .ci-evidence/smuggler-run/.
 */

const ADMIN = { 'x-admin-password': 'live-express-e2e-admin' };
const VILLAGE = 'Ashen Leaf Village';
const GATE = VILLAGE_OUTSKIRTS[VILLAGE]!;
const EVIDENCE = '../.ci-evidence/smuggler-run';

/** A player of the village standing at its gate, with a starter figure like any real new player. */
async function smuggler(request: APIRequestContext, context: BrowserContext) {
    const name = uniquePlayerName(stamp => `smug${stamp}`);
    const registered = await registerPlayer(request, name, 'SmugglerRoad!1234');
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
        if (!sessionStorage.getItem('smuggler-seeded')) localStorage.setItem(`ninjav-save-preview-v1:${name.toLowerCase()}`, JSON.stringify(canonical));
        sessionStorage.setItem('smuggler-seeded', '1');
        localStorage.setItem('shinobix:storage-notice-ack', '1'); localStorage.setItem('patchNotes.lastSeenVersion.v1', patch);
        localStorage.setItem('dailyBriefing.seen.v1', new Date().toISOString().slice(0, 10));
        localStorage.setItem('legacyRumors.seen.v1:' + name, JSON.stringify([10, 20, 30, 40, 45])); localStorage.setItem('liteFx.v1', '0');
    }, { name, token, canonical, patch: LATEST_PATCH_NOTE?.version ?? '' });
    return { name, headers };
}

const card = (page: Page) => page.locator('[data-smuggler-run]');
const sheet = (page: Page) => page.locator('.sector-life-dialog[data-smuggler-dialog]');

test('a player takes a load, picks it up at the gate, chooses a road and deals with a crossing', async ({ context, page, request }, testInfo) => {
    test.setTimeout(420_000);
    mkdirSync(EVIDENCE, { recursive: true });
    const shot = (label: string) => page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-${label}.png` });
    const player = await smuggler(request, context);
    const read = async () => (await (await request.get(`/api/world/smuggler-run?playerName=${player.name}`, { headers: player.headers })).json()) as { run: SmugglerRunView | null; offer: SmugglerOffer | null };
    const step = (data: Record<string, unknown>) => request.post('/api/world/smuggler-run', { headers: player.headers, data: { playerName: player.name, ...data } });

    // The Mission Hall's Field tab offers the run and its three loads.
    await openWorld(page);
    await page.goto('/#/missions', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#mission-tab-field').click();
    await expect(card(page)).toHaveAttribute('data-smuggler-run', 'offer', { timeout: 45_000 });
    await expect(card(page)).toContainText(`from your gate in sector ${GATE}`);
    await expect(card(page).locator('[data-smuggler-load]')).toHaveCount(3);
    await shot('1-field-tab-offer');
    await card(page).locator('[data-smuggler-load="standard"]').click();
    await expect(card(page)).toHaveAttribute('data-smuggler-run', 'moving');
    await expect(card(page)).toContainText(`Go to your gate in sector ${GATE} to pick up the load.`);
    await shot('2-field-tab-load-taken');

    // At the gate the load is picked up without a press, and the lookout offers the roads.
    await card(page).getByRole('button', { name: 'Open the world map', exact: true }).click();
    await openWorld(page);
    await expect(sheet(page)).toHaveAttribute('data-smuggler-dialog', 'choosing', { timeout: 60_000 });
    await expect(sheet(page)).toContainText('Cargo 100 of 100');
    // The lookout stands on the board behind the dialog while the roads are being chosen.
    await expect(page.locator('[aria-label="Road Lookout"]')).toBeAttached();
    await sheet(page).getByRole('button', { name: /^Pay the lookout 4 cargo/ }).click();
    await expect(sheet(page)).toContainText('Cargo 96 of 100');
    await expect(sheet(page).locator('[data-smuggler-road]').first()).toContainText(/: (clear|bandits on it|a border patrol on it)$/);
    await shot('3-lookout-roads-known');
    const road = Number(await sheet(page).locator('[data-smuggler-road]').first().getAttribute('data-smuggler-road'));
    await sheet(page).locator('[data-smuggler-road]').first().click();
    await expect(sheet(page)).toBeHidden();
    expect((await read()).run).toMatchObject({ status: 'moving', next: road, cargo: 96 });

    // A step taken away from where it happens is refused: the player is still at the gate.
    expect((await step({ action: 'arrive' })).status()).toBe(409);

    // The player walks the road. Whoever is on it stops them in the next sector; a clear road just leads on.
    const travel = await request.post('/api/player/travel', { headers: player.headers, data: { playerName: player.name, mode: 'map', destinationSector: road } });
    expect(travel.status(), await travel.text()).toBe(200);
    await expect.poll(async () => (await (await request.get(`/api/save/${player.name}`, { headers: player.headers })).json()).currentSector, { timeout: 30_000, intervals: [1_500] }).toBe(road);
    await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    await openWorld(page);
    await expect(sheet(page)).toBeVisible({ timeout: 60_000 });
    let run = (await read()).run!;
    expect(run.sector).toBe(road);
    await shot(run.status === 'crossing' ? '4-crossing' : '4-clear-road');
    if (run.status === 'crossing') {
        const crossing = run.crossing!;
        // The open dialog makes the board behind it inert, so the figure is found by its label.
        await expect(page.locator(`[aria-label="${crossing.name}"]`).first()).toBeAttached();
        await expect(sheet(page).getByRole('button', { name: /^Fight for the road/ })).toBeEnabled();
        await expect(sheet(page).getByRole('button', { name: /^Slip past \(50 in 100/ })).toBeEnabled();
        await sheet(page).getByRole('button', { name: `Pay them ${crossing.bribe} cargo`, exact: true }).click();
        await expect(sheet(page)).toHaveAttribute('data-smuggler-dialog', 'choosing');
        run = (await read()).run!;
        expect(run.cargo).toBe(96 - crossing.bribe);
        await shot('5-after-paying');
    } else {
        expect(run.status).toBe('choosing');
        expect(run.cargo).toBe(96);
    }

    // The Mission Hall follows the run.
    await page.goto('/#/missions', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#mission-tab-field').click();
    await expect(card(page)).toHaveAttribute('data-smuggler-run', 'choosing', { timeout: 45_000 });
    await expect(card(page)).toContainText(`Cargo ${run.cargo} of 100`);
    await shot('6-field-tab-on-the-road');
});
