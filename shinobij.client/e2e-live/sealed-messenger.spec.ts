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
import { arrivalStandTile, travelArrivalTile } from '../../shared/sector-links';
import { gateSpot, roadSpot, watchWalk } from './road-spot';
import { MERCHANT_STARTS } from '../../shared/merchant-run';

/*
 * The sealed messenger, played by two real browsers against the real Express
 * server: a defender of the village sending the message and a raider of the
 * village told to stop it. Nothing is mocked.
 * Captures go to the gitignored .ci-evidence/sealed-messenger/.
 */

const ADMIN = { 'x-admin-password': 'live-express-e2e-admin' };
const DEFENDERS = 'Ashen Leaf Village', RAIDERS = 'Moonshadow Village';
const GATE = VILLAGE_OUTSKIRTS[DEFENDERS]!;
const EVIDENCE = '../.ci-evidence/sealed-messenger';
const COURIERS = ['First courier', 'Second courier', 'Third courier'] as const;

/** A player of a village standing in a sector, with one of the two starter figures like any real new player. */
async function villager(request: APIRequestContext, context: BrowserContext, side: string, village: string, starterWorldModel: 'starter-one' | 'starter-two', sector: number, tile: number) {
    const name = uniquePlayerName(stamp => `msgr${side}${stamp}`);
    const registered = await registerPlayer(request, name, 'SealedRoad!1234');
    expect(registered.status(), await registered.text()).toBe(200);
    const token = String((await registered.json()).token), headers = { 'x-player-name': name, 'x-player-token': token };
    const save = uiAuditSave();
    save.character = { ...save.character, name, village, storyVillage: village, starterWorldModel, equippedJutsuIds: [], jutsuMastery: [],
        wandererCooldowns: quietRoadCooldowns(Array.from({ length: 65 }, (_, i) => i + 1)) };
    save.triggeredEvents = (save.triggeredEvents as string[]).map(event => event.replace('stormveil-village', village.toLowerCase().replace(/\s+/g, '-')));
    save.worldGeoV = 2; save.currentSector = sector; save.currentTile = tile; save.currentBiome = sectorBiomeOf(sector);
    const seeded = await request.post(`/api/save/${name}?signal=1`, { headers: ADMIN, data: save });
    expect(seeded.status(), await seeded.text()).toBe(200);
    await request.post(`/api/save/${name}?ack=1`, { headers });
    const canonical = await (await request.get(`/api/save/${name}`, { headers })).json();
    await context.addInitScript(({ name, token, canonical, patch }) => {
        localStorage.setItem('ninjav-admin-build-v1', JSON.stringify({ currentAccountName: name }));
        localStorage.setItem('ninjav-player-accounts-v1', JSON.stringify({ [name]: { token } }));
        localStorage.setItem('shinobix:activePlayerPersist', name); localStorage.setItem('shinobix:activeTokenPersist', token);
        localStorage.setItem(`ninjav-save-preview-v1:${name.toLowerCase()}`, JSON.stringify(canonical));
        localStorage.setItem('shinobix:storage-notice-ack', '1'); localStorage.setItem('patchNotes.lastSeenVersion.v1', patch);
        localStorage.setItem('dailyBriefing.seen.v1', new Date().toISOString().slice(0, 10));
        localStorage.setItem('legacyRumors.seen.v1:' + name, JSON.stringify([10, 20, 30, 40, 45])); localStorage.setItem('liteFx.v1', '0');
    }, { name, token, canonical, patch: LATEST_PATCH_NOTE?.version ?? '' });
    return { name, slug: name.toLowerCase(), headers };
}

const courier = (page: Page, index: number) => page.getByRole('button', { name: COURIERS[index]!, exact: true });
const informant = (page: Page) => page.getByRole('button', { name: 'Informant', exact: true });
const sheet = (page: Page) => page.locator('.sector-life-dialog[data-messenger-dialog]');

type Row = {
    id: string; status: string; real: number | null; gate: number; relay: number; informantSector: number;
    couriers: Array<{ route: number[]; at: number; status: string; npcGuards: number; marks: Record<string, string>; stop: { enteredAt: number; engaged: Record<string, number>; duels: Record<string, { by: string }> } }>;
    votes: Record<string, number>; escorts: Record<string, { courier: number; seenAt: number }>; waylaid: Record<string, number[]>; clues: Record<string, string[]>;
};

/**
 * One admin order. The endpoint allows eight a minute and the desktop and phone
 * runs share that allowance, so a refused order waits out the limit and is sent again.
 */
async function order(request: APIRequestContext, data: Record<string, unknown>) {
    for (let attempt = 0; ; attempt += 1) {
        const reply = await request.post('/api/admin/sealed-messenger', { headers: ADMIN, data });
        if (reply.status() !== 429 || attempt >= 2) return reply;
        const wait = Number((await reply.json().catch(() => ({}))).retryAfterMs) || 30_000;
        await new Promise(resolve => setTimeout(resolve, Math.min(61_000, wait + 1_000)));
    }
}
const row = async (request: APIRequestContext) => (await (await request.get('/api/admin/sealed-messenger', { headers: ADMIN })).json()).run as Row | null;

/** Muster the couriers. An event left over from a test that died is stopped first. */
async function startEvent(request: APIRequestContext, options: { musterMs: number; hopMs: number; npcGuards?: number }): Promise<Row> {
    const data = { action: 'start', defendVillage: DEFENDERS, raidVillage: RAIDERS, ...options };
    let started = await order(request, data);
    if (started.status() === 409) {
        await order(request, { action: 'stop' });
        started = await order(request, data);
    }
    expect(started.status(), await started.text()).toBe(200);
    return (await started.json()).run as Row;
}

/** Wait for the couriers to leave the gate. From then each stands in the second sector of its road. */
async function onTheRoad(request: APIRequestContext): Promise<Row> {
    await expect.poll(async () => (await row(request))?.status, { timeout: 90_000, intervals: [3_000] }).toBe('running');
    return (await row(request))!;
}

/** The tile the informant waits on in a sector, and one a few steps from it: a phone only shows the board around the player. */
function beside(sector: number, towards: number, steps: number): number {
    const post = arrivalStandTile(sector, travelArrivalTile(towards, sector) ?? 66);
    return post + (post % 12 >= 6 ? -steps : steps);
}

test('a defender votes and signs on at the gate, and a raider there is shown the satchels and nothing more', async ({ browser, context, page, request }, testInfo) => {
    test.setTimeout(420_000);
    mkdirSync(EVIDENCE, { recursive: true });
    const shot = (target: Page, label: string) => target.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-${label}.png` });
    const use = testInfo.project.use;
    const raiderContext = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, isMobile: use.isMobile, hasTouch: use.hasTouch, reducedMotion: 'reduce' });
    try {
        // A muster long enough that the couriers stay at the gate for the whole test.
        const run = await startEvent(request, { musterMs: 20 * 60_000, hopMs: 15 * 60_000 });
        expect(run.gate).toBe(GATE);
        expect(MERCHANT_STARTS).toContain(run.relay);
        expect(run.real).toBeNull();
        expect(new Set(run.couriers.map(entry => entry.route.join('>'))).size).toBe(3);
        for (const entry of run.couriers) expect([entry.route[0], entry.route[entry.route.length - 1]]).toEqual([GATE, run.relay]);

        const second = run.couriers[1]!;
        const defender = await villager(request, context, 'd', DEFENDERS, 'starter-one', GATE, gateSpot(GATE, second.route[1]!, 1, 3));
        const raider = await villager(request, raiderContext, 'r', RAIDERS, 'starter-two', GATE, gateSpot(GATE, second.route[1]!, 1, 2));
        const raiderPage = await raiderContext.newPage();
        await openWorld(page);
        await openWorld(raiderPage);

        // The defender: all three couriers stand at the gate. The second gets the vote and an escort.
        for (const index of [0, 1, 2]) await expect(courier(page, index)).toBeVisible({ timeout: 45_000 });
        await shot(page, '1-couriers-at-the-gate');
        await courier(page, 1).click();
        await expect(sheet(page)).toHaveAttribute('data-messenger-dialog', 'defend');
        await expect(sheet(page)).toHaveAttribute('data-messenger-courier', '1');
        await expect(sheet(page).locator('[data-messenger-marks]')).toContainText(`a ${second.marks.cord} cord, ${second.marks.wax} wax and a ${second.marks.stamp} stamp`);
        await expect(sheet(page).locator('[data-messenger-route]')).toContainText(second.route.join(', '));
        await expect(sheet(page).locator('[data-messenger-stake]')).toContainText(/is paid [\d,]+ Ryō, \d+ Bone Charms and resources/);
        await expect(sheet(page).locator('[data-messenger-real]')).toHaveCount(0);
        await sheet(page).locator('[data-messenger-vote]').click();
        await expect(sheet(page).locator('[data-messenger-vote]')).toHaveText('You voted for this courier');
        await expect(sheet(page).locator('[data-messenger-votes]')).toContainText('Votes for this courier: 1.');
        await sheet(page).locator('[data-messenger-escort]').click();
        await expect(sheet(page).locator('[data-messenger-leave]')).toBeVisible();
        await expect(sheet(page).locator('[data-messenger-guard]')).toContainText('1 of 3 escorts, and 1 guard of its own free');
        await shot(page, '2-defender-voted-and-escorting');

        // The raider at the same gate: the satchel and its escort, and no vote, no road and no word on which is real.
        await expect(courier(raiderPage, 1)).toBeVisible({ timeout: 45_000 });
        await courier(raiderPage, 1).click();
        await expect(sheet(raiderPage)).toHaveAttribute('data-messenger-dialog', 'raid');
        await expect(sheet(raiderPage).locator('[data-messenger-marks]')).toContainText(`a ${second.marks.cord} cord`);
        await expect(sheet(raiderPage).locator('[data-messenger-guard]')).toContainText('1 of 3 escorts');
        for (const hidden of ['[data-messenger-real]', '[data-messenger-route]', '[data-messenger-votes]', '[data-messenger-vote]', '[data-messenger-escort]', '[data-messenger-waylay]']) {
            await expect(sheet(raiderPage).locator(hidden)).toHaveCount(0);
        }
        await shot(raiderPage, '3-raider-at-the-gate');
        // The server's own answers to the raider say no more than the page does.
        expect((await request.post('/api/world/sealed-messenger', { headers: raider.headers, data: { playerName: raider.name, action: 'vote', courier: 1 } })).status()).toBe(409);
        expect((await request.post('/api/world/sealed-messenger', { headers: raider.headers, data: { playerName: raider.name, action: 'waylay', courier: 1 } })).status()).toBe(409);
        const seen = await (await request.get(`/api/world/sealed-messenger?playerName=${raider.name}`, { headers: raider.headers })).json();
        expect(seen.run.side).toBe('raid');
        expect(seen.run.couriers.map((entry: { real: unknown; route: unknown; votes: unknown }) => [entry.real, entry.route, entry.votes])).toEqual([[null, null, null], [null, null, null], [null, null, null]]);
        expect(JSON.stringify(seen)).not.toContain('"secret"');

        // The server's row: one vote and one escort, both for the second courier.
        const stored = (await row(request))!;
        expect(stored.votes).toEqual({ [defender.slug]: 1 });
        expect(stored.escorts[defender.slug]?.courier).toBe(1);
        expect(stored.status).toBe('muster');

        // The Mission Hall's World tab carries the event too.
        await page.goto('/#/missions', { waitUntil: 'domcontentloaded' });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#mission-tab-wandering').click();
        await expect(page.locator('[data-messenger-card="defend"]')).toContainText('Three couriers are mustering');
        await expect(page.locator('[data-messenger-card="defend"] [data-messenger-brief]')).toContainText(/you are paid [\d,]+ Ryō, \d+ Bone Charms and resources/);
        await shot(page, '4-mission-hall-world-tab');
    } finally {
        await order(request, { action: 'stop' });
        await raiderContext.close();
    }
});

test('a raider is told a mark by the informant, and another waylays a courier and fights its guard', async ({ browser, context, page, request }, testInfo) => {
    test.setTimeout(420_000);
    mkdirSync(EVIDENCE, { recursive: true });
    const shot = (target: Page, label: string) => target.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-${label}.png` });
    const use = testInfo.project.use;
    const roadContext = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, isMobile: use.isMobile, hasTouch: use.hasTouch, reducedMotion: 'reduce' });
    try {
        // The shortest muster the rules allow, then stops long enough that no courier moves again during the test.
        const run = await startEvent(request, { musterMs: 10_000, hopMs: 15 * 60_000 });
        const first = run.couriers[0]!, stop = first.route[1]!;
        // One raider with the informant, one where the first courier will be standing once it leaves the gate.
        const asker = await villager(request, context, 'a', RAIDERS, 'starter-one', run.informantSector, beside(run.informantSector, run.informantSector, 2));
        const waylayer = await villager(request, roadContext, 'w', RAIDERS, 'starter-two', stop, roadSpot(stop, GATE, first.route[2] ?? null, 15 * 60_000, 2, .8));
        const live = await onTheRoad(request);
        expect(live.real).not.toBeNull();
        expect(live.couriers.map(entry => entry.at)).toEqual([1, 1, 1]);
        const roadPage = await roadContext.newPage();
        await openWorld(page);
        await openWorld(roadPage);

        // The informant: one true mark of the real satchel, told to this raider alone, and a price for the second.
        await expect(informant(page)).toBeVisible({ timeout: 45_000 });
        await informant(page).click();
        await expect(sheet(page)).toHaveAttribute('data-messenger-dialog', 'raid');
        await sheet(page).locator('[data-messenger-ask]').click();
        const real = live.couriers[live.real!]!.marks;
        const told = sheet(page).locator('[data-messenger-clues]');
        await expect(told).toContainText(/He told you that the (cord is \w+|wax is \w+|stamp is a \w+)\./);
        const clue = (await told.textContent())!;
        expect([`the cord is ${real.cord}.`, `the wax is ${real.wax}.`, `the stamp is a ${real.stamp}.`].some(mark => clue.includes(mark)), clue).toBe(true);
        await expect(sheet(page).locator('[data-messenger-buy]')).toHaveText(/^Pay [\d,]+ Ryō for a second mark$/);
        await expect(sheet(page).locator('[data-messenger-minder]')).toBeEnabled();
        await shot(page, '5-informant-tells-one-mark');
        expect((await row(request))!.clues[asker.slug]).toHaveLength(1);

        // The other raider, beside the first courier: its satchel and guard, and still no word on which is real.
        await expect(courier(roadPage, 0)).toBeVisible({ timeout: 45_000 });
        await courier(roadPage, 0).click();
        await expect(sheet(roadPage)).toHaveAttribute('data-messenger-courier', '0');
        await expect(sheet(roadPage).locator('[data-messenger-marks]')).toContainText(`a ${first.marks.cord} cord, ${first.marks.wax} wax and a ${first.marks.stamp} stamp`);
        await expect(sheet(roadPage).locator('[data-messenger-guard]')).toContainText('0 of 3 escorts, and 1 guard of its own free');
        await expect(sheet(roadPage).locator('[data-messenger-real]')).toHaveCount(0);
        await expect(sheet(roadPage).locator('[data-messenger-fits]')).toHaveCount(0);
        await expect(sheet(roadPage).locator('[data-messenger-waylays]')).toContainText('You may waylay 2 more couriers');
        await expect(sheet(roadPage).locator('[data-messenger-stake]')).toContainText(/Each fight won pays [\d,]+ Ryō, 1 Bone Charm and resources/);
        await shot(roadPage, '6-raider-beside-a-courier');
        // The first raider's clue is not this raider's.
        const other = await (await request.get(`/api/world/sealed-messenger?playerName=${waylayer.name}`, { headers: waylayer.headers })).json();
        expect(other.run.me.clues).toEqual([]);
        expect(other.run.couriers.every((entry: { real: unknown }) => entry.real === null)).toBe(true);

        // No escort walks with it, so the waylay meets the courier's own guard.
        await sheet(roadPage).locator('[data-messenger-waylay]').click();
        await expect(roadPage.locator('body > .combat-instance')).toBeVisible({ timeout: 60_000 });
        await shot(roadPage, '7-raider-fights-the-guard');
        const stored = (await row(request))!;
        expect(stored.waylaid[waylayer.slug]).toEqual([0]);
        expect(stored.couriers[0]!.stop.engaged[waylayer.slug]).toBeGreaterThan(0);
        expect(stored.couriers[0]!.status).toBe('walking');

        // The Mission Hall's World tab reminds the first raider of what they were told.
        await page.goto('/#/missions', { waitUntil: 'domcontentloaded' });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#mission-tab-wandering').click();
        await expect(page.locator('[data-messenger-card="raid"]')).toContainText('A sealed message is on the road');
        await expect(page.locator('[data-messenger-card="raid"] [data-messenger-clues]')).toContainText('The informant told you that the');
        await shot(page, '8-mission-hall-raider');
    } finally {
        await order(request, { action: 'stop' });
        await roadContext.close();
    }
});

test('a raider who waylays an escorted courier is sent against the escort, and both are put in the fight', async ({ browser, context, page, request }, testInfo) => {
    test.setTimeout(420_000);
    mkdirSync(EVIDENCE, { recursive: true });
    const shot = (target: Page, label: string) => target.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-${label}.png` });
    const use = testInfo.project.use;
    const raiderContext = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, isMobile: use.isMobile, hasTouch: use.hasTouch, reducedMotion: 'reduce' });
    try {
        // No courier has a guard of its own, so the escort is the only defender the server can pick.
        const run = await startEvent(request, { musterMs: 10_000, hopMs: 15 * 60_000, npcGuards: 0 });
        const first = run.couriers[0]!, stop = first.route[1]!;
        const escort = await villager(request, context, 'e', DEFENDERS, 'starter-one', stop, roadSpot(stop, GATE, first.route[2] ?? null, 15 * 60_000, 3, .8));
        const raider = await villager(request, raiderContext, 'r', RAIDERS, 'starter-two', stop, roadSpot(stop, GATE, first.route[2] ?? null, 15 * 60_000, 2, .8));
        const live = await onTheRoad(request);
        const raiderPage = await raiderContext.newPage();
        await openWorld(page);
        await openWorld(raiderPage);

        // The defender is told which courier is real, and signs on with the first.
        await expect(courier(page, 0)).toBeVisible({ timeout: 45_000 });
        await courier(page, 0).click();
        await expect(sheet(page).locator('[data-messenger-real]')).toHaveAttribute('data-messenger-real', live.real === 0 ? 'real' : 'decoy');
        await sheet(page).locator('[data-messenger-escort]').click();
        await expect(sheet(page).locator('[data-messenger-guard]')).toContainText('1 of 3 escorts, and 0 guards of its own free');
        await shot(page, '9-escort-signed-on');

        await expect(courier(raiderPage, 0)).toBeVisible({ timeout: 45_000 });
        await courier(raiderPage, 0).click();
        await expect(sheet(raiderPage).locator('[data-messenger-guard]')).toContainText('1 of 3 escorts');
        await expect(sheet(raiderPage).locator('[data-messenger-real]')).toHaveCount(0);
        await sheet(raiderPage).locator('[data-messenger-waylay]').click();

        // The raider did not choose who to fight: the server's row names the escort it picked.
        await expect.poll(async () => (await row(request))?.couriers[0]?.stop.duels[escort.slug]?.by, { timeout: 30_000, intervals: [3_000] }).toBe(raider.slug);
        // Both are put into the same fight, the escort without pressing anything.
        await expect(raiderPage.locator('.pvp-battle-layout')).toBeVisible({ timeout: 60_000 });
        await expect(page.locator('.pvp-battle-layout')).toBeVisible({ timeout: 60_000 });
        await shot(raiderPage, '10-raider-fights-the-escort');
        await shot(page, '11-escort-pulled-into-the-fight');
    } finally {
        await order(request, { action: 'stop' });
        await raiderContext.close();
    }
});

test('a courier leaving the gate takes its escort with it', async ({ context, page, request }, testInfo) => {
    test.setTimeout(420_000);
    mkdirSync(EVIDENCE, { recursive: true });
    try {
        // A muster long enough to load the game and sign on, then the couriers leave while the test watches.
        const run = await startEvent(request, { musterMs: 90_000, hopMs: 15 * 60_000 });
        const first = run.couriers[0]!;
        const escort = await villager(request, context, 'e', DEFENDERS, 'starter-one', GATE, gateSpot(GATE, first.route[1]!, 0, 2));
        await openWorld(page);
        // The server must have the escort at the gate before it will take the sign-on.
        await expect.poll(async () => (await request.post('/api/world/sealed-messenger', { headers: escort.headers, data: { playerName: escort.name, action: 'escort', courier: 0 } })).status(),
            { timeout: 60_000, intervals: [3_000] }).toBe(200);

        // The escort presses nothing: the courier leaves, and the server next sees them beside it in its new sector.
        await expect.poll(async () => {
            const stored = await row(request);
            if (!stored || stored.status === 'muster') return 'waiting';
            const seat = stored.escorts[escort.slug];
            return seat && seat.seenAt > stored.couriers[0]!.stop.enteredAt ? 'carried' : stored.status === 'running' ? 'waiting' : `ended ${stored.status}`;
        }, { timeout: 180_000, intervals: [3_000] }).toBe('carried');
        const saved = await (await request.get(`/api/save/${escort.name}`, { headers: escort.headers })).json();
        expect(saved.currentSector).toBe(first.route[1]);
        await page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-12-escort-carried-to-the-next-sector.png` });
    } finally {
        await order(request, { action: 'stop' });
    }
});

test.describe('in full motion', () => {
    // The suite asks for reduced motion, where the game moves people in still steps.
    test.use({ contextOptions: { reducedMotion: 'no-preference' } });

    test('a courier sets out from the gate and walks the road without a jump', async ({ context, page, request }, testInfo) => {
        test.setTimeout(420_000);
        mkdirSync(EVIDENCE, { recursive: true });
        try {
            const run = await startEvent(request, { musterMs: 75_000, hopMs: 15 * 60_000 }), first = run.couriers[0]!;
            await villager(request, context, 'g', DEFENDERS, 'starter-one', GATE, gateSpot(GATE, first.route[1]!, 0, 2));
            await openWorld(page);
            await expect(courier(page, 0)).toBeVisible({ timeout: 45_000 });
            const covered = await watchWalk(page, COURIERS[0], 75_000, .8, (i) => page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-walk-${i}.png` }));
            expect(covered).toBeGreaterThan(2);
        } finally {
            await order(request, { action: 'stop' });
        }
    });
});
