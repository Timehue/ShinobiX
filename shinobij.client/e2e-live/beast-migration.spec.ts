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
import {
    MIGRATION_BEASTS, MIGRATION_MAX_HOP_MS, MIGRATION_MOVES, MIGRATION_OPENING_FIGHT, MIGRATION_SIGN_TEXT, MIGRATION_STALKS, MIGRATION_STARTS, migrationGrade,
    type Migration, type MigrationStalk, type MigrationView,
} from '../../shared/beast-migration';
import { roadSpot, watchWalk } from './road-spot';
import { walkToLandmark } from './walk-to-landmark';

/*
 * The Beast migration, played by a real browser against the real Express
 * server: an admin sets a herd walking, a player reads about it in the Mission
 * Hall, travels to it, picks the straggler, reads it right until it is caught
 * dozing, throws, and the ordinary wild pet capture opens with the beast already
 * weakened. Nothing is mocked. Runs on the desktop and phone projects. Captures
 * go to the gitignored .ci-evidence/beast-migration/.
 *
 * The player is never sent the beast's temper, so the right answers come from
 * the admin's read of the stalk.
 */

const ADMIN = { 'x-admin-password': 'live-express-e2e-admin' };
const VILLAGE = 'Ashen Leaf Village';
const GATE = VILLAGE_OUTSKIRTS[VILLAGE]!;
const EVIDENCE = '../.ci-evidence/beast-migration';
/** The sector nearest the player's gate a herd can set out from, so the walk there is short. */
const SECTOR = [...MIGRATION_STARTS].sort((a, b) => merchantDistance(GATE, a) - merchantDistance(GATE, b) || a - b)[0]!;

/** A player of the village standing at its gate, with a starter figure like any real new player. */
async function tracker(request: APIRequestContext, context: BrowserContext, sector = GATE, tile = 66) {
    const name = uniquePlayerName(stamp => `herd${stamp}`);
    const registered = await registerPlayer(request, name, 'DownwindOf!1234');
    expect(registered.status(), await registered.text()).toBe(200);
    const token = String((await registered.json()).token), headers = { 'x-player-name': name, 'x-player-token': token };
    const save = uiAuditSave();
    save.character = { ...save.character, name, village: VILLAGE, storyVillage: VILLAGE, starterWorldModel: 'starter-one', equippedJutsuIds: [], jutsuMastery: [],
        // The one seal every new character is given.
        itemStacks: [{ itemId: 'beast-seal-reinforced', count: 1 }],
        wandererCooldowns: quietRoadCooldowns(Array.from({ length: 65 }, (_, i) => i + 1)) };
    save.triggeredEvents = (save.triggeredEvents as string[]).map(event => event.replace('stormveil-village', VILLAGE.toLowerCase().replace(/\s+/g, '-')));
    save.worldGeoV = 2; save.currentSector = sector; save.currentTile = tile; save.currentBiome = sectorBiomeOf(sector);
    const seeded = await request.post(`/api/save/${name}?signal=1`, { headers: ADMIN, data: save });
    expect(seeded.status(), await seeded.text()).toBe(200);
    await request.post(`/api/save/${name}?ack=1`, { headers });
    const canonical = await (await request.get(`/api/save/${name}`, { headers })).json();
    await context.addInitScript(({ name, token, canonical, patch }) => {
        localStorage.setItem('ninjav-admin-build-v1', JSON.stringify({ currentAccountName: name }));
        localStorage.setItem('ninjav-player-accounts-v1', JSON.stringify({ [name]: { token } }));
        localStorage.setItem('shinobix:activePlayerPersist', name); localStorage.setItem('shinobix:activeTokenPersist', token);
        if (!sessionStorage.getItem('beast-migration-seeded')) localStorage.setItem(`ninjav-save-preview-v1:${name.toLowerCase()}`, JSON.stringify(canonical));
        sessionStorage.setItem('beast-migration-seeded', '1');
        localStorage.setItem('shinobix:storage-notice-ack', '1'); localStorage.setItem('patchNotes.lastSeenVersion.v1', patch);
        localStorage.setItem('dailyBriefing.seen.v1', new Date().toISOString().slice(0, 10));
        localStorage.setItem('legacyRumors.seen.v1:' + name, JSON.stringify([10, 20, 30, 40, 45])); localStorage.setItem('liteFx.v1', '0');
    }, { name, token, canonical, patch: LATEST_PATCH_NOTE?.version ?? '' });
    return { name, headers };
}

const card = (page: Page) => page.locator('[data-migration-card]');
const sheet = (page: Page) => page.locator('.sector-life-dialog[data-migration-dialog]');

test('a player stalks a straggler, catches it dozing, and the capture opens with it weakened', async ({ context, page, request }, testInfo) => {
    test.setTimeout(600_000);
    mkdirSync(EVIDENCE, { recursive: true });
    const shot = (label: string) => page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-${label}.png` });
    const admin = (data: Record<string, unknown>) => request.post('/api/admin/beast-migration', { headers: ADMIN, data });

    // One herd walks at a time: call off whatever an earlier test left. This one stays put for the whole test.
    await admin({ action: 'stop' });
    const started = await admin({ action: 'start', sector: SECTOR, hopMs: MIGRATION_MAX_HOP_MS });
    expect(started.status(), await started.text()).toBe(200);
    const herd = (await started.json()).migration as Migration;
    expect(herd.route[0]).toBe(SECTOR);
    const straggler = herd.herds[0]!.straggler;

    try {
        const player = await tracker(request, context);
        const read = async () => ((await (await request.get(`/api/world/beast-migration?playerName=${player.name}`, { headers: player.headers })).json()) as { migration: MigrationView }).migration;

        // The Mission Hall's World tab says where the herd is and where it is heading.
        await openWorld(page);
        await page.goto('/#/missions', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#mission-tab-wandering').click();
        await expect(card(page)).toHaveAttribute('data-migration-card', 'walking', { timeout: 45_000 });
        await expect(card(page)).toContainText(`in sector ${SECTOR}`);
        await expect(card(page)).toContainText(`heading for sector ${herd.route[1]}`);
        await card(page).scrollIntoViewIfNeeded();
        await shot('1-world-tab-card');

        // Nothing is stalked from anywhere but the herd's sector.
        expect((await request.post('/api/world/beast-migration', { headers: player.headers, data: { playerName: player.name, action: 'stalk', kind: 'straggler' } })).status()).toBe(409);

        // The player goes there. The three beasts stand on the sector's board.
        const travel = await request.post('/api/player/travel', { headers: player.headers, data: { playerName: player.name, mode: 'map', destinationSector: SECTOR } });
        expect(travel.status(), await travel.text()).toBe(200);
        await expect.poll(async () => (await (await request.get(`/api/save/${player.name}`, { headers: player.headers })).json()).currentSector, { timeout: 60_000, intervals: [1_500] }).toBe(SECTOR);
        await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
        await openWorld(page);
        await walkToLandmark(page, SECTOR, roadSpot(SECTOR, null, herd.route[1]!, herd.hopMs, 0, .6));
        const figure = page.getByRole('button', { name: `${straggler.name}, straggler`, exact: true });
        await expect(figure).toBeVisible({ timeout: 60_000 });
        await expect(page.getByRole('button', { name: `${herd.herds[0]!.leader.name}, herd leader`, exact: true })).toBeVisible();
        await shot('2-herd-on-the-board');
        await figure.click();
        await expect(sheet(page)).toHaveAttribute('data-migration-dialog', 'herd', { timeout: 30_000 });
        await expect(sheet(page).locator('[data-migration-stalks]')).toContainText(`${MIGRATION_STALKS} stalks`);
        await shot('3-pick-a-beast');

        // The stalk: the first sign, the distance, and what a throw would earn now.
        await sheet(page).locator('[data-migration-beast="straggler"] button').click();
        const state = sheet(page).locator('[data-migration-state]'), opening = sheet(page).locator('[data-migration-opening]');
        await expect(sheet(page)).toHaveAttribute('data-migration-dialog', 'stalking', { timeout: 30_000 });
        await expect(state).toHaveAttribute('data-distance', String(MIGRATION_BEASTS.straggler.distance));
        await expect(opening).toHaveAttribute('data-migration-opening', 'enraged');
        await shot('4-the-first-sign');

        // What the player is sent holds neither the key nor the temper. The right answers come from the admin's read.
        const stored = await admin({ action: 'stalk', player: player.name });
        expect(stored.status(), await stored.text()).toBe(200);
        const stalk = (await stored.json()).stalk as MigrationStalk;
        const sent = JSON.stringify(await read());
        expect(sent).not.toContain(stalk.key);
        expect(sent).not.toContain(stalk.temper);

        let baits = stalk.baits;
        for (let beat = 0; await opening.getAttribute('data-migration-opening') !== 'asleep'; beat += 1) {
            const sign = stalk.signs[beat]!;
            await expect(sheet(page).locator('[data-migration-sign]')).toContainText(MIGRATION_SIGN_TEXT[sign]);
            const moves = MIGRATION_MOVES.filter((move) => move !== 'bait' || baits > 0);
            const move = moves.find((option) => migrationGrade(stalk.temper, sign, option) === 'quiet') ?? moves.find((option) => migrationGrade(stalk.temper, sign, option) === 'stirred')!;
            if (move === 'bait') baits -= 1;
            await sheet(page).locator(`[data-migration-move="${move}"]`).click();
            await expect(state).toHaveAttribute('data-beat', String(beat + 1), { timeout: 30_000 });
            await expect(sheet(page).locator('[data-migration-last]')).toHaveAttribute('data-migration-last', migrationGrade(stalk.temper, sign, move));
            if (beat === 0) await shot('5-how-it-took-it');
        }
        await shot('6-caught-dozing');

        // The throw opens the ordinary wild pet capture, on the beast that was stalked.
        await sheet(page).locator('[data-migration-throw]').click();
        const encounter = page.getByRole('region', { name: 'Wild companion encounter' });
        const skip = page.getByRole('button', { name: /^(Skip|Skip visual novel scene)$/ });
        await expect(encounter.or(skip).first()).toBeVisible({ timeout: 45_000 });
        await shot('7-the-encounter-scene');
        // Skipping the scene goes on to the capture. It does not leave the beast.
        if (!await encounter.isVisible()) await skip.click();
        await expect(encounter.getByRole('heading', { name: straggler.name, exact: true })).toBeVisible({ timeout: 30_000 });
        await shot('8-capture-intro');

        // The fight opens as the throw earned it.
        const begun = page.waitForResponse((response) => response.url().includes('/api/pet/wild-binding') && response.request().method() === 'POST');
        await encounter.locator('.wild-binding-primary').click();
        const fight = await (await begun).json() as { ok: boolean; wild: { name: string; hpPercent: number; resolvePercent: number } };
        expect(fight.wild.name).toBe(straggler.name);
        expect(Math.abs(fight.wild.hpPercent - 100 * MIGRATION_OPENING_FIGHT.asleep.hp)).toBeLessThanOrEqual(1);
        // A player's first capture is a lesson with a Resolve of its own, which may already be lower.
        expect(fight.wild.resolvePercent).toBeLessThanOrEqual(MIGRATION_OPENING_FIGHT.asleep.resolve);
        await expect(encounter).toHaveCount(0, { timeout: 60_000 });
        await expect(page.locator('.wild-binding-overlay')).toBeAttached({ timeout: 60_000 });
        await shot('9-the-capture-battle');

        const after = await read();
        expect(after.stalk).toMatchObject({ status: 'thrown', kind: 'straggler' });
        expect(after.thrown).toMatchObject({ opening: 'asleep', open: true, met: true });
        expect(after.me.stalksLeft).toBe(MIGRATION_STALKS - 1);

        // The capture is played to its end: the lesson, the seal, and the beast in the player's own company.
        const panel = page.locator('.wild-binding-panel');
        if (!await panel.isVisible()) await page.locator('.wild-binding-toggle').click({ timeout: 60_000 });
        const lesson = panel.locator('.wild-binding-tutorial').getByRole('button', { name: 'Continue', exact: true });
        while (await lesson.isVisible()) await lesson.click();
        await panel.locator('.wild-binding-capture').click({ timeout: 90_000 });
        const result = page.getByRole('dialog', { name: 'Binding result' });
        await expect(result.getByRole('heading', { name: 'Bond formed', exact: true })).toBeVisible({ timeout: 60_000 });
        await shot('10-bond-formed');
        await result.getByRole('button', { name: 'Continue', exact: true }).click();
        const saved = await (await request.get(`/api/save/${player.name}`, { headers: player.headers })).json();
        expect(JSON.stringify(saved.character.pets ?? [])).toContain(straggler.name);
        await expect.poll(async () => (await read()).thrown?.result, { timeout: 30_000, intervals: [2_000] }).toBe('bound');
    } finally {
        // Leave no herd walking for the tests that follow.
        await admin({ action: 'stop' });
    }
});

test.describe('in full motion', () => {
    // The suite asks for reduced motion, where the game moves people in still steps.
    test.use({ contextOptions: { reducedMotion: 'no-preference' } });

    test('the herd walks the road through a sector without a jump', async ({ context, page, request }, testInfo) => {
        test.setTimeout(420_000);
        mkdirSync(EVIDENCE, { recursive: true });
        const admin = (data: Record<string, unknown>) => request.post('/api/admin/beast-migration', { headers: ADMIN, data });
        const hopMs = 120_000, spot = (next: number | null) => roadSpot(SECTOR, null, next, hopMs, 1, .6);
        try {
            await admin({ action: 'stop' });
            // The road it takes is drawn when it sets out, so the player stands on the way in, which every road shares.
            await tracker(request, context, SECTOR, spot(null));
            const started = await admin({ action: 'start', sector: SECTOR, hopMs });
            expect(started.status(), await started.text()).toBe(200);
            const herd = (await started.json()).migration as Migration, leader = `${herd.herds[0]!.leader.name}, herd leader`;
            await openWorld(page);
            await expect(page.getByRole('button', { name: leader, exact: true })).toBeVisible({ timeout: 45_000 });
            const covered = await watchWalk(page, leader, hopMs, .6, (i) => page.screenshot({ path: `${EVIDENCE}/${testInfo.project.name}-walk-${i}.png` }));
            expect(covered).toBeGreaterThan(3);
        } finally {
            await admin({ action: 'stop' });
        }
    });
});
