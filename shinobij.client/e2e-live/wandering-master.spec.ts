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
import { merchantDistance } from '../../shared/merchant-run';
import { MASTER_FIGHTS_PER_DAY, MASTER_HALT_SHARE, MASTER_MATCHES_PER_DAY, MASTER_SECTORS, MASTER_TABLE_HEAL, type MasterView } from '../../shared/wandering-master';
import { walkToLandmark } from './walk-to-landmark';

/*
 * The Wandering Master, met by a real browser against the real Express server:
 * an admin sends one out, a player reads about him in the Mission Hall, travels
 * to his sector, talks to him, sits down at his table for a companion match and
 * then a card match, each opened as its own full screen, and comes back to the
 * sector from both. Nothing is mocked. Captures go to the gitignored
 * .ci-evidence/wandering-master/. It runs on both live projects, 1366x768 and
 * 390x844.
 *
 * The road fight itself is skipped: winning a whole fight takes minutes and is
 * not certain. The admin action `seat` puts this player's bout at the halt, and
 * exists for this test alone. A won match is not played here either; the server
 * tests cover what each result settles.
 */

const ADMIN = { 'x-admin-password': 'live-express-e2e-admin' };
const VILLAGE = 'Ashen Leaf Village';
const GATE = VILLAGE_OUTSKIRTS[VILLAGE]!;
const EVIDENCE = '../.ci-evidence/wandering-master';
/** The wild sector nearest the player's gate where he can stand, so the walk there is short. */
const SECTOR = [...MASTER_SECTORS].sort((a, b) => merchantDistance(GATE, a) - merchantDistance(GATE, b) || a - b)[0]!;

const pet = (id: string, templateId: string, name: string, element: string) => ({
    id, templateId, name, element, rarity: 'rare', level: 60, xp: 0, maxLevel: 100,
    hp: 420, attack: 72, defense: 58, speed: 64, jutsus: [], unlockedForPve: true,
    trait: 'Loyal', happiness: 88, origin: 'wild', generation: 0, breedingUsesMax: 8, breedingUsesRemaining: 8,
});
const PETS = [
    pet('wm-p1', 'rare-26', 'Ember Ocelot', 'Fire'),
    pet('wm-p2', 'rare-1', 'Tideback Otter', 'Water'),
    pet('wm-p3', 'rare-16', 'Gale Heron', 'Wind'),
    pet('wm-p4', 'rare-21', 'Stoneback Tanuki', 'Earth'),
];

/** A player of the village standing at its gate with four companions, and a starter figure like any real new player. */
async function challenger(request: APIRequestContext, context: BrowserContext) {
    const name = uniquePlayerName(stamp => `mast${stamp}`);
    const registered = await registerPlayer(request, name, 'LongRoadBout!1234');
    expect(registered.status(), await registered.text()).toBe(200);
    const token = String((await registered.json()).token), headers = { 'x-player-name': name, 'x-player-token': token };
    const save = uiAuditSave();
    save.character = { ...save.character, name, village: VILLAGE, storyVillage: VILLAGE, starterWorldModel: 'starter-one', equippedJutsuIds: [], jutsuMastery: [], pets: PETS, activePetId: 'wm-p1',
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
        if (!sessionStorage.getItem('wandering-master-seeded')) localStorage.setItem(`ninjav-save-preview-v1:${name.toLowerCase()}`, JSON.stringify(canonical));
        sessionStorage.setItem('wandering-master-seeded', '1');
        localStorage.setItem('shinobix:storage-notice-ack', '1'); localStorage.setItem('patchNotes.lastSeenVersion.v1', patch);
        localStorage.setItem('dailyBriefing.seen.v1', new Date().toISOString().slice(0, 10));
        localStorage.setItem('legacyRumors.seen.v1:' + name, JSON.stringify([10, 20, 30, 40, 45])); localStorage.setItem('liteFx.v1', '0');
    }, { name, token, canonical, patch: LATEST_PATCH_NOTE?.version ?? '' });
    return { name, headers, ryo: Number(canonical.character?.ryo) || 0 };
}

const card = (page: Page) => page.locator('[data-master-card]');
const sheet = (page: Page) => page.locator('.sector-life-dialog[data-master-dialog]');
/** A match covers the whole window, whatever its size. */
async function fillsTheWindow(page: Page, selector: string) {
    const box = await page.locator(selector).first().boundingBox(), size = page.viewportSize()!;
    expect(box).toBeTruthy();
    expect(Math.round(box!.x)).toBeLessThanOrEqual(1);
    expect(box!.width).toBeGreaterThanOrEqual(size.width - 2);
    expect(box!.height).toBeGreaterThanOrEqual(size.height - 2);
}

test('a player meets the wandering master, sits at both of his tables, and comes back to the sector', async ({ context, page, request }, testInfo) => {
    test.setTimeout(600_000);
    mkdirSync(EVIDENCE, { recursive: true });
    const shot = (label: string) => page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-${label}.png` });
    const admin = (data: Record<string, unknown>) => request.post('/api/admin/wandering-master', { headers: ADMIN, data });

    // One master walks at a time: call home whatever an earlier test left. This one stays put for the whole test.
    await admin({ action: 'stop' });
    const sent = await admin({ action: 'start', who: 'genzo', sector: SECTOR, moveMs: 24 * 60 * 60_000 });
    expect(sent.status(), await sent.text()).toBe(200);
    const row = (await sent.json()).master as { id: string; sector: number; secret?: string };
    expect(row.sector).toBe(SECTOR);
    expect(row.secret, 'the admin page is not sent the secret either').toBeUndefined();

    try {
        const player = await challenger(request, context);
        const read = async () => (await (await request.get(`/api/world/wandering-master?playerName=${player.name}`, { headers: player.headers })).json()) as { master: MasterView | null; petsReady?: boolean };
        const post = (data: Record<string, unknown>) => request.post('/api/world/wandering-master', { headers: player.headers, data: { playerName: player.name, ...data } });

        // The Mission Hall's World tab tells of him.
        await openWorld(page);
        await page.goto('/#/missions', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#mission-tab-wandering').click();
        await expect(card(page)).toHaveAttribute('data-master-card', 'walking', { timeout: 45_000 });
        await expect(card(page)).toContainText(`sector ${SECTOR}`);
        await card(page).scrollIntoViewIfNeeded();
        await shot('1-world-tab-card');
        expect((await read()).master).toMatchObject({ id: row.id, status: 'walking', sector: SECTOR, me: { stage: 'road', healthPct: 100, fightsLeft: MASTER_FIGHTS_PER_DAY } });

        // Nothing is done from anywhere but his sector, even once he has sat down.
        expect((await admin({ action: 'seat', player: player.name })).status()).toBe(200);
        expect((await post({ action: 'sit', table: 'cards' })).status()).toBe(409);

        const travel = await request.post('/api/player/travel', { headers: player.headers, data: { playerName: player.name, mode: 'map', destinationSector: SECTOR } });
        expect(travel.status(), await travel.text()).toBe(200);
        await expect.poll(async () => (await (await request.get(`/api/save/${player.name}`, { headers: player.headers })).json()).currentSector, { timeout: 60_000, intervals: [1_500] }).toBe(SECTOR);
        await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
        await openWorld(page);
        await walkToLandmark(page, SECTOR);
        const figure = page.getByRole('button', { name: 'Genzo of the Long Road', exact: true });
        await expect(figure).toBeVisible({ timeout: 60_000 });
        await shot('2-on-the-board');
        await figure.click();

        // The halt: a hint for each table, what the choice settles, and what is left of the day.
        await expect(sheet(page)).toHaveAttribute('data-master-dialog', 'halt', { timeout: 30_000 });
        await expect(sheet(page)).toHaveAttribute('data-master-health', String(Math.round(MASTER_HALT_SHARE * 100)));
        await expect(sheet(page).locator('[data-master-fight]')).toHaveCount(0);
        await expect(sheet(page).locator('[data-master-table]')).toHaveCount(2);
        await expect(sheet(page).locator('[data-master-matches]')).toContainText(`${MASTER_MATCHES_PER_DAY} more matches`);
        const overflow = await sheet(page).evaluate((node) => node.scrollWidth - node.clientWidth);
        expect(overflow, 'the dialog fits the window').toBeLessThanOrEqual(1);
        await shot('3-the-halt');

        // Companions: a full screen of its own, conceded from inside it, and back to the talk with him rested.
        await sheet(page).locator('[data-master-sit="pets"]').click();
        await expect(page.getByTestId('pet-showdown-root')).toBeVisible({ timeout: 90_000 });
        await expect(sheet(page)).toHaveCount(0);
        await fillsTheWindow(page, '[data-testid="pet-showdown-root"]');
        expect((await read()).master!.me.match).toMatchObject({ table: 'pets' });
        await page.getByRole('button', { name: 'Forfeit the battle', exact: true }).click({ timeout: 60_000 });
        await shot('4-companions');
        await page.getByRole('alertdialog', { name: 'Forfeit the battle?', exact: true }).getByRole('button', { name: 'Yes, concede', exact: true }).click();
        await expect(page.getByTestId('pet-showdown-root')).toHaveCount(0, { timeout: 60_000 });
        await expect(sheet(page)).toHaveAttribute('data-master-health', String(Math.round((MASTER_HALT_SHARE + MASTER_TABLE_HEAL) * 100)), { timeout: 30_000 });
        await expect(sheet(page).locator('[data-master-log]')).toContainText('enjoyed the rest');
        await shot('5-he-is-rested');

        // Cards: a full screen of its own. Left early, the match waits; asked for again, it is the same one.
        await sheet(page).locator('[data-master-sit="cards"]').click();
        const duel = page.locator('[data-master-match="cards"]');
        await expect(duel.locator('.chronicle-shell--duel-active')).toBeVisible({ timeout: 60_000 });
        await expect(sheet(page)).toHaveCount(0);
        await fillsTheWindow(page, '[data-master-match="cards"]');
        await shot('6-cards');
        const begun = (await read()).master!.me.match!;
        expect(begun.table).toBe('cards');
        await duel.getByRole('button', { name: 'Leave encounter', exact: true }).click();
        await expect(duel).toHaveCount(0, { timeout: 30_000 });
        await expect(sheet(page).locator('[data-master-concede]')).toBeVisible({ timeout: 30_000 });
        expect((await read()).master!.me.match!.id).toBe(begun.id);
        await sheet(page).locator('[data-master-sit="cards"]').click();
        await expect(duel.locator('.chronicle-shell--duel-active')).toBeVisible({ timeout: 60_000 });
        expect((await read()).master!.me.match!.id).toBe(begun.id);

        // Neither match has paid anything, and his bout still stands at the halt.
        const after = (await read()).master!;
        expect(after.me).toMatchObject({ stage: 'halt', matchesLost: 1, matchesLeft: MASTER_MATCHES_PER_DAY - 2, paid: null });
        expect(Number((await (await request.get(`/api/save/${player.name}`, { headers: player.headers })).json()).character.ryo)).toBe(player.ryo);
    } finally {
        // Leave no master on the road for the tests that follow.
        await admin({ action: 'stop' });
    }
});
