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
import { roadSpot } from './road-spot';
import { MERCHANT_STARTS } from '../../shared/merchant-run';

/*
 * The merchant run, played by two real browsers against the real Express
 * server: a guard of the village he is bound for, and a raider of another
 * village, both standing in the sector beside Central he sets out from.
 * Nothing is mocked.
 * Captures go to the gitignored .ci-evidence/merchant-run/.
 */

const ADMIN = { 'x-admin-password': 'live-express-e2e-admin' };
const GUARDS = 'Ashen Leaf Village', RAIDERS = 'Moonshadow Village';
const GATE = VILLAGE_OUTSKIRTS[GUARDS]!;
const EVIDENCE = '../.ci-evidence/merchant-run';

/** A player of a village standing in a sector, with one of the two starter figures like any real new player. */
async function villager(request: APIRequestContext, context: BrowserContext, side: string, village: string, starterWorldModel: 'starter-one' | 'starter-two', sector: number, tile: number) {
    const name = uniquePlayerName(stamp => `mrun${side}${stamp}`);
    const registered = await registerPlayer(request, name, 'MerchantRoad!1234');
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
    return { name, headers };
}

const merchant = (page: Page) => page.getByRole('button', { name: 'Merchant\'s Cart', exact: true });
const sheet = (page: Page) => page.locator('.sector-life-dialog[data-merchant-run]');
type Row = { id: string; path: number[]; next: number; destination: number; cargo: number };

/**
 * One admin order. The endpoint allows eight a minute and the desktop and phone
 * runs share that allowance, so a refused order waits out the limit and is sent again.
 */
async function order(request: APIRequestContext, data: Record<string, unknown>) {
    for (let attempt = 0; ; attempt += 1) {
        const reply = await request.post('/api/admin/merchant-run', { headers: ADMIN, data });
        if (reply.status() !== 429 || attempt >= 2) return reply;
        const wait = Number((await reply.json().catch(() => ({}))).retryAfterMs) || 30_000;
        await new Promise(resolve => setTimeout(resolve, Math.min(61_000, wait + 1_000)));
    }
}

/** Put a cart on the road. A run left over from a test that died is stopped first. */
async function startRun(request: APIRequestContext, caravanGuards: number): Promise<Row> {
    const data = { action: 'start', guardVillage: GUARDS, raidVillage: RAIDERS, hopMs: 15 * 60_000, caravanGuards };
    let started = await order(request, data);
    if (started.status() === 409) {
        await order(request, { action: 'stop' });
        started = await order(request, data);
    }
    expect(started.status(), await started.text()).toBe(200);
    return (await started.json()).run as Row;
}

/** A guard and a raider put down a few steps from where the cart waits: a phone only shows the board around the player. */
async function bothBeside(request: APIRequestContext, context: BrowserContext, raiderContext: BrowserContext, run: Row) {
    const from = run.path[0]!;
    const beside = (steps: number) => roadSpot(from, null, run.next, 15 * 60_000, steps);
    const guard = await villager(request, context, 'g', GUARDS, 'starter-one', from, beside(3));
    const raider = await villager(request, raiderContext, 'r', RAIDERS, 'starter-two', from, beside(2));
    return { guard, raider };
}

test('a guard boards the merchant\'s cart and a raider attacks it', async ({ browser, context, page, request }, testInfo) => {
    test.setTimeout(420_000);
    mkdirSync(EVIDENCE, { recursive: true });
    const shot = (target: Page, label: string) => target.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-${label}.png` });
    const use = testInfo.project.use;
    const raiderContext = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, isMobile: use.isMobile, hasTouch: use.hasTouch, reducedMotion: 'reduce' });
    let stopped = false;
    try {
        const run = await startRun(request, 2);
        // He sets out from a sector beside Central, bound for the guarding village's own gate.
        expect(MERCHANT_STARTS).toContain(run.path[0]!);
        expect(run.destination).toBe(GATE);
        const { guard, raider } = await bothBeside(request, context, raiderContext, run);
        const raiderPage = await raiderContext.newPage();
        await openWorld(page);
        await openWorld(raiderPage);

        // The guard: the cart appears, and boarding it opens the road choice.
        await expect(merchant(page)).toBeVisible({ timeout: 45_000 });
        await shot(page, '1-cart-on-the-board');
        await merchant(page).click();
        await expect(sheet(page)).toHaveAttribute('data-merchant-run', 'guard');
        await expect(sheet(page)).toContainText('Cargo 100 of 100');
        await expect(sheet(page).locator('[data-merchant-cart]')).toContainText('0 of 6 seats taken, 2 caravan guards free');
        await expect(sheet(page).locator('[data-merchant-stake]')).toContainText(/the delivery pays [\d,]+ Ryō, 4 Bone Charms, 1 \w+ (?:Weapon|Armor) Schematic and resources/);
        await sheet(page).getByRole('button', { name: 'Board the cart', exact: true }).click();
        await expect(sheet(page).getByText('His next road')).toBeVisible();
        await expect(sheet(page).locator('[data-merchant-cart]')).toContainText('1 of 6 seats taken');
        await expect(sheet(page).getByRole('button', { name: /^Sector \d+/ }).first()).toBeVisible();
        await shot(page, '2-guard-aboard');

        // The raider sees the cart and what a win pays, and cannot board it.
        await expect(merchant(raiderPage)).toBeVisible({ timeout: 45_000 });
        await merchant(raiderPage).click();
        await expect(sheet(raiderPage)).toHaveAttribute('data-merchant-run', 'raid');
        await expect(sheet(raiderPage).locator('[data-merchant-stake]')).toContainText(/Each win pays [\d,]+ Ryō, 1 Bone Charm and resources.* Wins so far: 0/);
        await expect(sheet(raiderPage).getByRole('button', { name: 'Attack the cart', exact: true })).toBeEnabled();
        expect((await request.post('/api/world/merchant-run', { headers: raider.headers, data: { playerName: raider.name, action: 'stand' } })).status()).toBe(409);
        await shot(raiderPage, '3-raider-beside-the-cart');

        // While the guard is away scouting, only the caravan guards are free, so the attack meets one of them.
        await sheet(page).getByRole('button', { name: /^Scout ahead/ }).click();
        await expect(sheet(page).getByRole('button', { name: /no bandits|bandits ahead/ }).first()).toBeVisible();
        await sheet(raiderPage).getByRole('button', { name: 'Attack the cart', exact: true }).click();
        await expect(raiderPage.locator('body > .combat-instance')).toBeVisible({ timeout: 60_000 });
        await shot(raiderPage, '4-raider-fights-a-caravan-guard');

        // The server's row: one rider aboard, one caravan guard tied up by the raider, no cargo lost yet.
        const row = (await (await request.get('/api/admin/merchant-run', { headers: ADMIN })).json()).run;
        expect(Object.keys(row.guards)).toEqual([guard.name.toLowerCase()]);
        expect(row.stop.engaged[raider.name.toLowerCase()]?.foe).toBe('guard');
        expect(row.stop.duels).toEqual({});
        expect(row.cargo).toBe(100);

        // The Mission Hall's World tab carries him too.
        await page.goto('/#/missions', { waitUntil: 'domcontentloaded' });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#mission-tab-wandering').click();
        await expect(page.locator('[data-merchant-run-card="guard"]')).toContainText('A merchant is on the road');
        await expect(page.locator('[data-merchant-run-card="guard"]')).toContainText(/the delivery pays [\d,]+ Ryō, 4 Bone Charms, 1 \w+ (?:Weapon|Armor) Schematic and resources/);
        await shot(page, '5-mission-hall-world-tab');

        // With no merchant out, the same tab says when the next one walks and whose turn it is.
        // (The admin endpoint allows eight calls a minute, so this is the run's one stop: see `finally`.)
        const stop = await order(request, { action: 'stop' });
        expect(stop.status(), await stop.text()).toBe(200);
        stopped = true;
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#mission-tab-wandering').click();
        await expect(page.locator('[data-merchant-next]')).toContainText(/He sets out .*in \d+ (day|hour|minute)/, { timeout: 45_000 });
        // Every village plays every merchant day, so the line is about this player's own village.
        await expect(page.locator('[data-merchant-next]')).toHaveAttribute('data-merchant-next', /^(guard|raid)$/);
        await expect(page.locator('[data-merchant-next]')).toContainText('Two merchants walk every other day, one after the other');
        await shot(page, '6-mission-hall-next-merchant');
    } finally {
        if (!stopped) await order(request, { action: 'stop' });
        await raiderContext.close();
    }
});

test('the cart rolls along the road without a jump', async ({ context, page, request }, testInfo) => {
    test.setTimeout(300_000);
    mkdirSync(EVIDENCE, { recursive: true });
    try {
        const data = { action: 'start', guardVillage: GUARDS, raidVillage: RAIDERS, hopMs: 100_000 };
        let started = await order(request, data);
        if (started.status() === 409) { await order(request, { action: 'stop' }); started = await order(request, data); }
        expect(started.status(), await started.text()).toBe(200);
        const run = (await started.json()).run as Row, from = run.path[0]!;
        await villager(request, context, 'g', GUARDS, 'starter-one', from, roadSpot(from, null, run.next, data.hopMs, 1));
        await openWorld(page);
        await expect(merchant(page)).toBeVisible({ timeout: 45_000 });
        const broken: string[] = [];
        page.on('pageerror', (error) => broken.push(String(error)));
        // Every frame until he leaves the sector: where he is, and which way he faces.
        const watching = page.evaluate(() => new Promise<{ t: number; col: number; row: number; view: string }[]>((done) => {
            const seen: { t: number; col: number; row: number; view: string }[] = [], first = document.querySelector<HTMLElement>('.merchant-cart'), end = performance.now() + 105_000;
            const look = (t: number) => {
                const at = first?.dataset.cartAt?.split(',').map(Number);
                if (at) seen.push({ t, col: at[0]!, row: at[1]!, view: first!.dataset.cartView ?? '' });
                if (first?.isConnected && t < end) requestAnimationFrame(look); else done(seen);
            };
            requestAnimationFrame(look);
        }));
        for (let i = 0; i < 9; i += 1) { await page.waitForTimeout(8_000); await page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-roll-${i}.png` }); }
        const seen = await watching;
        let travelled = 0;
        for (let i = 1; i < seen.length; i += 1) {
            const a = seen[i - 1]!, b = seen[i]!, step = Math.hypot(b.col - a.col, b.row - a.row);
            travelled += step;
            // Never faster than a hurried walk, however long the browser took over the frame.
            if (b.t - a.t < 1500) expect(step, `frame ${i} at ${Math.round(b.t - seen[0]!.t)} ms`).toBeLessThan(.02 + (b.t - a.t) / 1000 * .8);
        }
        expect(travelled).toBeGreaterThan(3);
        expect(broken).toEqual([]);
    } finally {
        await order(request, { action: 'stop' });
    }
});

test('the cart carries a rider aboard to its next sector', async ({ context, page, request }, testInfo) => {
    test.setTimeout(420_000);
    mkdirSync(EVIDENCE, { recursive: true });
    try {
        // The shortest stop the rules allow, so the cart moves while the test watches.
        const data = { action: 'start', guardVillage: GUARDS, raidVillage: RAIDERS, hopMs: 20_000 };
        let started = await order(request, data);
        if (started.status() === 409) { await order(request, { action: 'stop' }); started = await order(request, data); }
        expect(started.status(), await started.text()).toBe(200);
        const run = (await started.json()).run as Row;
        const from = run.path[0]!;
        const guard = await villager(request, context, 'g', GUARDS, 'starter-one', from, roadSpot(from, null, run.next, data.hopMs, 1));
        await openWorld(page);
        const boarded = await request.post('/api/world/merchant-run', { headers: guard.headers, data: { playerName: guard.name, action: 'stand' } });
        expect(boarded.status(), await boarded.text()).toBe(200);

        // The rider presses nothing: the cart moves on, and the server next sees them aboard in its new sector.
        const slug = guard.name.toLowerCase();
        await expect.poll(async () => {
            const row = (await (await request.get('/api/admin/merchant-run', { headers: ADMIN })).json()).run;
            if (!row || row.path.length < 2) return 'waiting';
            const seat = row.guards?.[slug];
            return seat && seat.seenAt > row.times[row.times.length - 1] ? 'carried' : row.status === 'travelling' ? 'waiting' : `ended ${row.status}`;
        }, { timeout: 120_000, intervals: [3_000] }).toBe('carried');
        const saved = await (await request.get(`/api/save/${guard.name}`, { headers: guard.headers })).json();
        expect(saved.currentSector).not.toBe(from);
        await page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-9-rider-carried-to-the-next-sector.png` });
    } finally {
        await order(request, { action: 'stop' });
    }
});

test('a raider who attacks the cart is sent against the rider aboard, and both are put in the fight', async ({ browser, context, page, request }, testInfo) => {
    test.setTimeout(420_000);
    mkdirSync(EVIDENCE, { recursive: true });
    const shot = (target: Page, label: string) => target.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-${label}.png` });
    const use = testInfo.project.use;
    const raiderContext = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, isMobile: use.isMobile, hasTouch: use.hasTouch, reducedMotion: 'reduce' });
    try {
        // No caravan guards ride this cart, so the rider is the only defender the server can pick.
        const run = await startRun(request, 0);
        const { guard, raider } = await bothBeside(request, context, raiderContext, run);
        const raiderPage = await raiderContext.newPage();
        await openWorld(page);
        await openWorld(raiderPage);

        await expect(merchant(page)).toBeVisible({ timeout: 45_000 });
        await merchant(page).click();
        await sheet(page).getByRole('button', { name: 'Board the cart', exact: true }).click();
        await expect(sheet(page).locator('[data-merchant-cart]')).toContainText('1 of 6 seats taken, 0 caravan guards free');

        await expect(merchant(raiderPage)).toBeVisible({ timeout: 45_000 });
        await merchant(raiderPage).click();
        await expect(sheet(raiderPage).locator('[data-merchant-cart]')).toContainText('1 of 6 seats taken');
        await sheet(raiderPage).getByRole('button', { name: 'Attack the cart', exact: true }).click();

        // The raider did not choose who to fight: the server's row names the rider it picked.
        await expect.poll(async () => (await (await request.get('/api/admin/merchant-run', { headers: ADMIN })).json()).run?.stop?.duels?.[guard.name.toLowerCase()]?.by, { timeout: 30_000 })
            .toBe(raider.name.toLowerCase());
        // Both are put into the same fight, the rider without pressing anything.
        await expect(raiderPage.locator('.pvp-battle-layout')).toBeVisible({ timeout: 60_000 });
        await expect(page.locator('.pvp-battle-layout')).toBeVisible({ timeout: 60_000 });
        await shot(raiderPage, '7-raider-fights-the-rider');
        await shot(page, '8-rider-pulled-into-the-fight');
    } finally {
        await order(request, { action: 'stop' });
        await raiderContext.close();
    }
});
