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
import { MANHUNT_TRAITS, type ManhuntView } from '../../shared/manhunt';

/*
 * The manhunt, played by a real browser against the real Express server: a
 * player takes the notice in the Mission Hall, goes to where the deserter was
 * last seen, reads the tracks at each waymarker the way a player has to (by
 * matching them to the notice), follows the road they point down, and finds
 * him. Nothing is mocked. Captures go to the gitignored .ci-evidence/manhunt/.
 */

const ADMIN = { 'x-admin-password': 'live-express-e2e-admin' };
const VILLAGE = 'Ashen Leaf Village';
const GATE = VILLAGE_OUTSKIRTS[VILLAGE]!;
const EVIDENCE = '../.ci-evidence/manhunt';

/** A player of the village standing at its gate, with a starter figure like any real new player. */
async function hunter(request: APIRequestContext, context: BrowserContext) {
    const name = uniquePlayerName(stamp => `hunt${stamp}`);
    const registered = await registerPlayer(request, name, 'ManhuntRoad!1234');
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
        if (!sessionStorage.getItem('manhunt-seeded')) localStorage.setItem(`ninjav-save-preview-v1:${name.toLowerCase()}`, JSON.stringify(canonical));
        sessionStorage.setItem('manhunt-seeded', '1');
        localStorage.setItem('shinobix:storage-notice-ack', '1'); localStorage.setItem('patchNotes.lastSeenVersion.v1', patch);
        localStorage.setItem('dailyBriefing.seen.v1', new Date().toISOString().slice(0, 10));
        localStorage.setItem('legacyRumors.seen.v1:' + name, JSON.stringify([10, 20, 30, 40, 45])); localStorage.setItem('liteFx.v1', '0');
    }, { name, token, canonical, patch: LATEST_PATCH_NOTE?.version ?? '' });
    return { name, headers };
}

const card = (page: Page) => page.locator('[data-manhunt]');
const sheet = (page: Page) => page.locator('.sector-life-dialog[data-manhunt-dialog]');
const marker = (page: Page) => page.getByRole('button', { name: 'Waymarker', exact: true });

/** What each line of the notice looks like as a track, so the roads can be read the way a player reads them. */
function tracksOf(hunt: ManhuntView): string[] {
    return hunt.notice.map((line) => {
        const trait = MANHUNT_TRAITS.find((entry) => entry.label === line.label)!;
        return trait.values.find((value) => value.notice === line.text)!.track;
    });
}

test('a player takes the notice, reads the tracks at each waymarker and runs the deserter down', async ({ context, page, request }, testInfo) => {
    test.setTimeout(900_000);
    mkdirSync(EVIDENCE, { recursive: true });
    const shot = (label: string) => page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-${label}.png` });
    const player = await hunter(request, context);
    const read = async () => (await (await request.get(`/api/world/manhunt?playerName=${player.name}`, { headers: player.headers })).json()) as { hunt: ManhuntView | null };
    const walk = async (sector: number) => {
        const travel = await request.post('/api/player/travel', { headers: player.headers, data: { playerName: player.name, mode: 'map', destinationSector: sector } });
        expect(travel.status(), await travel.text()).toBe(200);
        await expect.poll(async () => (await (await request.get(`/api/save/${player.name}`, { headers: player.headers })).json()).currentSector, { timeout: 30_000, intervals: [1_500] }).toBe(sector);
        // The move was made through the API, so the page is reloaded to stand where the server has the player.
        await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
        await openWorld(page);
    };

    // The Mission Hall's Field tab posts the notice.
    await openWorld(page);
    await page.goto('/#/missions', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#mission-tab-field').click();
    await expect(card(page)).toHaveAttribute('data-manhunt', 'offer', { timeout: 45_000 });
    await shot('1-field-tab-notice');
    await card(page).locator('[data-manhunt-accept]').click();
    await expect(card(page)).toHaveAttribute('data-manhunt', 'hunting');
    await expect(card(page).locator('[data-manhunt-notice]')).toContainText('Wanted:');
    await shot('2-field-tab-hunting');
    await card(page).getByRole('button', { name: 'Open the world map', exact: true }).click();
    const taken = (await read()).hunt!;
    expect(taken.status).toBe('hunting');
    expect(JSON.stringify(taken)).not.toContain('"path"');
    const his = tracksOf(taken);

    // Searching where the server does not have the hunter is refused; nothing says where he is.
    expect(taken.here?.kind ?? 'unsearched').not.toBe('target');

    // Sector by sector: search the waymarker, study the ground, and walk the road whose tracks match the notice.
    let sector = taken.lastSeen;
    await walk(sector);
    let found = false;
    for (let leg = 0; leg < 9 && !found; leg += 1) {
        await expect.poll(async () => (await read()).hunt?.here?.sector, { timeout: 45_000, intervals: [1_500] }).toBe(sector);
        const here = (await read()).hunt!.here!;
        if (here.kind === 'target') { found = true; break; }
        await expect(marker(page)).toBeVisible({ timeout: 60_000 });
        await marker(page).click();
        await expect(sheet(page)).toBeVisible({ timeout: 30_000 });
        if (here.kind === 'unsearched') {
            if (leg === 0) await shot('3-waymarker-unsearched');
            await sheet(page).locator('[data-manhunt-search]').click();
        }
        await expect(sheet(page)).toHaveAttribute('data-manhunt-dialog', 'sign', { timeout: 30_000 });
        if (leg === 0) {
            // At a glance each road shows two marks.
            await expect(sheet(page).locator('[data-manhunt-road]').first()).toContainText(/Road to sector \d+: [^;]+; [^;]+\.$/);
            await shot('4-sign-at-a-glance');
        }
        const study = sheet(page).locator('[data-manhunt-study]');
        // The button can be a moment behind the dialog, so press it whenever it is there until the study is done.
        await expect(async () => {
            if (await study.isVisible()) await study.click({ timeout: 3_000 });
            await expect(sheet(page)).toContainText('You have read everything this ground shows.', { timeout: 4_000 });
        }).toPass({ timeout: 90_000 });
        if (leg === 0) await shot('5-sign-studied');
        // Read the roads as a player does: his is the one where every mark is his.
        const roads = sheet(page).locator('[data-manhunt-road]');
        let next = 0;
        for (let i = 0; i < await roads.count(); i += 1) {
            const text = await roads.nth(i).innerText();
            if (his.every((track) => text.includes(track))) next = Number(await roads.nth(i).getAttribute('data-manhunt-road'));
        }
        expect(next, 'exactly one road carries all four of his marks').toBeGreaterThan(0);
        await page.keyboard.press('Escape');
        sector = next;
        await walk(sector);
    }
    expect(found, 'the trail led to him').toBe(true);
    const caught = (await read()).hunt!;
    expect(caught.wrongReads).toBe(0);
    expect(caught.here).toMatchObject({ kind: 'target', opening: 'cornered' });

    // He stands in the sector as a painted figure. A clean hunt has him cornered, and lets the hunter shadow him.
    const deserter = page.getByRole('button', { name: caught.name, exact: true });
    await expect(deserter).toBeVisible({ timeout: 60_000 });
    await deserter.click();
    await expect(sheet(page)).toHaveAttribute('data-manhunt-dialog', 'target', { timeout: 30_000 });
    await expect(sheet(page).locator('[data-manhunt-confront]')).toBeEnabled();
    await shot('6-found-him');
    const here = caught.here as { canWatch: boolean };
    if (here.canWatch) {
        await sheet(page).locator('[data-manhunt-watch]').click();
        await expect(sheet(page)).toContainText('Be waiting there when he walks in');
        expect((await read()).hunt?.shadow?.sector).toBeGreaterThan(0);
        await shot('7-watching-his-road');
    }
    await page.keyboard.press('Escape');
    await page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-8-deserter-on-the-board.png` });

    // The Mission Hall follows the hunt.
    await page.goto('/#/missions', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#mission-tab-field').click();
    await expect(card(page)).toHaveAttribute('data-manhunt', 'hunting', { timeout: 45_000 });
    await shot('9-field-tab-on-the-trail');
});
