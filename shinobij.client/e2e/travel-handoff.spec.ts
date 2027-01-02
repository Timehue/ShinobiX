import { expect, test, type Page } from '@playwright/test';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';
import { quietRoadCooldowns } from '../e2e-live/helpers/quiet-road';
import { nearestWalkableTile, isWalkableTile } from '../../shared/sector-walk-mask';
import { CLAN_WAR_RULES, createClanWarCampaign, projectClanWarCampaign } from '../../shared/clan-war-campaign';
import { riftPosts } from '../src/lib/world-posts';

test('an origin autosave and stale heartbeat preserve an accepted arrival', async ({ page }) => {
    const save = uiAuditSave();
    save.currentSector = 2;
    save.currentTile = 78;
    await installUiAuditRuntime(page, save);
    await page.route('**/handoff-fixture', route => route.fulfill({ contentType: 'text/html', body: '<title>Travel fixture</title>' }));
    await page.goto('/handoff-fixture');
    const result = await page.evaluate(async initialSave => {
        async function post(path: string, body: unknown) {
            return fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        }
        const origin = await (await fetch('/api/player/world-move')).json();
        const accepted = await post('player/travel', { destinationSector: 57 });
        const saved = await post('save/auditninja', { ...initialSave, _baseSaveVersion: 1 });
        const compressed = async (version: number) => {
            const raw = new Blob([JSON.stringify({ ...initialSave, _baseSaveVersion: version })]);
            const body = await new Response(raw.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
            return fetch('/api/save/auditninja', { method: 'POST', headers: {
                'Content-Type': 'application/json', 'Content-Encoding': 'gzip',
            }, body });
        };
        const conflict = await compressed(1);
        const retried = await compressed(2);
        const persisted = await (await fetch('/api/save/auditninja')).json();
        const arrival = await (await fetch('/api/player/world-move')).json();
        const heartbeat = await post('player/world-move', { expectedSequence: arrival.sequence, worldPosition: origin.worldPosition });
        const final = await (await fetch('/api/player/world-move')).json();
        return { accepted: accepted.status, saved: saved.status, conflict: conflict.status, retried: retried.status,
            persisted: persisted.currentSector, arrival: arrival.sector, stale: heartbeat.status, final: final.sector };
    }, save);
    expect(result).toEqual({ accepted: 200, saved: 200, conflict: 409, retried: 200, persisted: 57, arrival: 57, stale: 409, final: 57 });
});

async function assertArrivalAndWalk(page: Page, sector: number, touch: boolean) {
    await expect(page.locator('.map-instance')).toHaveAttribute('data-gamepad-mode', 'sector');
    const floor = page.locator('.sector-image-map').first();
    await expect(floor).toBeVisible();
    const canvas = page.locator('.continuous-world-map > canvas');
    if (await canvas.count()) {
        await expect(canvas).toHaveAttribute('data-world-sector', String(sector));
        await expect(page.locator('.continuous-world-map')).toHaveAttribute('aria-busy', 'false');
    }
    const avatar = page.locator('[data-world-self], .sector-avatar-overlay > .sector-avatar-figure');
    await expect(avatar).toHaveCount(1);
    const before = page.getByRole('button', { name: /^Current tile row/ });
    await expect(before).toHaveCount(1);
    const label = await before.getAttribute('aria-label');
    const match = /row (\d+) column (\d+)/.exec(label!)!;
    const tile = (Number(match[1]) - 1) * 12 + Number(match[2]) - 1;
    const next = [tile - 12, tile + 12, tile - 1, tile + 1].find(candidate =>
        candidate >= 0 && candidate < 144 && isWalkableTile(sector, candidate)
        && Math.abs(candidate % 12 - tile % 12) + Math.abs(Math.floor(candidate / 12) - Math.floor(tile / 12)) === 1)!;
    expect(next).toBeDefined();
    const target = page.getByRole('button', { name: `Move to tile row ${Math.floor(next / 12) + 1} column ${next % 12 + 1}`, exact: true });
    if (await canvas.count()) {
        // Continuous-world tiles are keyboard landmarks; pointer input goes
        // through the terrain canvas, exactly as it does for a player.
        const cell = await target.boundingBox(), surface = await canvas.boundingBox();
        const position = { x: cell!.x + cell!.width / 2 - surface!.x, y: cell!.y + cell!.height / 2 - surface!.y };
        if (touch) await canvas.tap({ position });
        else await canvas.click({ position });
    } else await target.click();
    if (await canvas.count()) {
        // Pointer navigation selects the nearest reachable world anchor. The
        // current-tile label changes only after a server movement reply, so
        // this proves both movement and its projection into the sector UI.
        await expect.poll(() => before.getAttribute('aria-label')).not.toBe(label);
        await expect(canvas).toHaveAttribute('data-world-sector', String(sector));
    } else {
        await expect(page.getByRole('button', { name: `Current tile row ${Math.floor(next / 12) + 1} column ${next % 12 + 1}`, exact: true })).toBeVisible();
    }
    const bounds = await floor.boundingBox(), actor = await avatar.boundingBox();
    expect(actor!.x + actor!.width / 2).toBeGreaterThan(bounds!.x);
    expect(actor!.x + actor!.width / 2).toBeLessThan(bounds!.x + bounds!.width);
    expect(actor!.y + actor!.height).toBeGreaterThan(bounds!.y);
    expect(actor!.y + actor!.height).toBeLessThan(bounds!.y + bounds!.height);
}

async function showSavedSector(page: Page, id: number) {
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'worldMap');
    const here = page.locator('.village-back-button').filter({ hasText: `Return to Sector ${id}` });
    // Login can restore the saved sector directly, skipping the atlas.
    const sector = page.locator('.map-instance');
    await expect(here.or(sector).first()).toBeVisible();
    if (await here.isVisible()) await here.click();
    await expect(sector).toBeVisible();
    return sector;
}

test('the map starts campaign reads and opens a shrine marker only after joining a clan', async ({ page }, info) => {
    const save = uiAuditSave();
    const origin = 12;
    save.currentSector = origin;
    save.currentTile = nearestWalkableTile(origin, 78);
    save.worldGeoV = 2;
    save.character = { ...save.character, clan: undefined, starterCardsClaimed: true,
        wandererCooldowns: quietRoadCooldowns([origin]) };
    const runtime = await installUiAuditRuntime(page, save);
    let reads = 0;
    const clan = 'Stone Vale';
    await page.route('**/api/clan/war/list', route => {
        reads++;
        const now = Date.now();
        const campaign = createClanWarCampaign({
            now: now - CLAN_WAR_RULES.preparationMs - 5000, instanceId: 'cw2-valley-travel',
            rosters: [
                { clan, members: ['auditninja','rill','leaf','reed'].map(name => ({name,level:52})) },
                { clan:'Copper Hill', members: ['hill','ridge','peak','stone'].map(name => ({name,level:52})) },
            ],
            sectors: Array(6).fill(origin), offsets: Array(6).fill(0),
            modes: ['pvp1v1','pet1v1','tilecards','pvp1v1','pet1v1','tilecards'],
        });
        return route.fulfill({ json: { wars: [{ id: 'valley', clans: [clan, 'Copper Hill'], updatedAt: now,
            startedAt: campaign.declaredAt, hp: {}, pendingChallenges: [], completedChallenges: [],
            campaignView: projectClanWarCampaign(campaign, clan, 'auditninja', now) }] } });
    });
    const marker = page.getByRole('button', { name: 'Clan Golden Shrine · Open now' });
    await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' });
    await showSavedSector(page, origin);
    await assertArrivalAndWalk(page, origin, info.project.name === 'mobile');
    expect(reads).toBe(0);
    await expect(marker).toHaveCount(0);

    runtime.commitServerCharacter({ ...runtime.serverSave().character, clan }, runtime.currentVersion() + 1);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await showSavedSector(page, origin);
    await expect(marker).toBeEnabled();
    expect(reads).toBeGreaterThan(0);
});

for (const refused of [false, true]) {
test(refused ? 'Senna travel refusal keeps the original avatar and movement working'
    : 'Senna acceptance travels to sector 57, shows the avatar, and permits movement', async ({ page }, info) => {
    // At level 12 only the first rift is available, so Senna is the only
    // eligible giver. Start at her post so the handoff runs from the same
    // location players see in directions.
    const origin = riftPosts['rift-legacy-echo'];
    const save = uiAuditSave(); save.currentSector = origin; save.currentTile = nearestWalkableTile(origin, 78); save.worldGeoV = 2;
    save.character = { ...save.character, level: 12, starterCardsClaimed: true,
        wandererCooldowns: quietRoadCooldowns(Array.from({ length: 65 }, (_, i) => i + 1)) };
    const runtime = await installUiAuditRuntime(page, save);
    const requests: number[] = [];
    await page.route('**/api/player/travel', async route => {
        requests.push(route.request().postDataJSON().destinationSector);
        if (refused) return route.fulfill({ status: 409, json: { error: 'Road blocked for handoff verification' } });
        await route.fallback();
    });
    await page.route('**/api/sector/rift-quest', async route => {
        const activeRiftQuest = { id: 'rift-legacy-echo', targetSector: 57, stage: 'travel', baseline: 0, bossName: 'The Unremembered' };
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter({ ...save.character, activeRiftQuest }, version);
        await route.fulfill({ json: { ok: true, activeRiftQuest, _saveVersion: version } });
    });
    await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' });
    await showSavedSector(page, origin);
    const senna = page.locator('.sector-wanderer-figure[aria-label="Senna Graveward"]');
    await expect(senna).toBeVisible(); await senna.click();
    const accept = page.getByRole('button', { name: 'I will recover the mark and stop the copy.', exact: true });
    for (let i = 0; i < 20 && !await accept.isVisible(); i++) {
        await page.getByRole('button', { name: 'Next', exact: true }).click();
    }
    await expect(accept).toBeEnabled(); await accept.click();
    await expect.poll(() => requests).toEqual([57]);
    if (refused) await expect(page.getByText('Road blocked for handoff verification', { exact: true })).toBeVisible();
    await assertArrivalAndWalk(page, refused ? origin : 57, info.project.name === 'mobile');
    await page.screenshot({ path: info.outputPath(refused ? 'senna-refused-still-walking.png' : 'senna-sector-57-walking.png'), fullPage: true });
});
}

test('leaving a Rift keeps the marker after an outage and removes it only on confirmation', async ({ page }) => {
    const save = uiAuditSave();
    const quest = { id: 'rift-legacy-echo', targetSector: 57, stage: 'travel', baseline: 0, bossName: 'The Unremembered' };
    save.currentSector = quest.targetSector;
    save.currentTile = nearestWalkableTile(quest.targetSector, 78);
    save.worldGeoV = 2;
    save.character = { ...save.character, level: 12, starterCardsClaimed: true, activeRiftQuest: quest,
        wandererCooldowns: quietRoadCooldowns([quest.targetSector]) };
    const runtime = await installUiAuditRuntime(page, save);
    const attempts: unknown[] = [];
    await page.route('**/api/sector/rift-quest', async route => {
        const body = route.request().postDataJSON();
        attempts.push(body.expectedQuest);
        if (attempts.length === 1) return route.fulfill({ status: 503, json: { error: 'Save unavailable' } });
        const version = runtime.currentVersion() + 1;
        const character = { ...runtime.serverSave().character, activeRiftQuest: null, riftQuestBossReceipt: null };
        runtime.commitServerCharacter(character, version);
        await route.fulfill({ json: { ok: true, character, _saveVersion: version } });
    });
    await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' });
    const sector = await showSavedSector(page, quest.targetSector);
    const marker = page.getByRole('button', { name: /Rift: The Unremembered/ });
    const leave = page.getByRole('button', { name: 'Leave the marker undisturbed.', exact: true });
    for (const count of [1, 2]) {
        await expect(marker).toBeVisible();
        await marker.click();
        for (let line = 0; line < 20 && !await leave.isVisible(); line++) {
            await page.getByRole('button', { name: 'Next', exact: true }).click();
        }
        await leave.click();
        await expect.poll(() => attempts.length).toBe(count);
        expect(attempts.at(-1)).toEqual(quest);
        await expect(page.locator('.vn-conclusion-text')).toContainText('paper still blank');
        await page.getByRole('button', { name: 'Continue', exact: true }).click();
        await expect(sector).toBeVisible();
    }
    await expect(marker).toHaveCount(0);
    expect(runtime.serverSave().character.activeRiftQuest).toBeNull();
});

test('the admin logbook raid destination survives map navigation and arrives playable', async ({ page }, info) => {
    const save = uiAuditSave(); save.currentSector = 12; save.currentTile = nearestWalkableTile(12, 78); save.worldGeoV = 2;
    save.character = { ...save.character, name: 'Admin1', starterCardsClaimed: true,
        wandererCooldowns: quietRoadCooldowns(Array.from({ length: 65 }, (_, i) => i + 1)) };
    save.creatorRaids = [{ id: 'qa-sector-raid', name: 'Travel Handoff Guard', biome: 'shadow', targetSector: 57,
        icon: 'guard', levelReq: 1, aiProfileId: 'bandit', waves: 1, xpReward: 0, ryoReward: 0, staminaReward: 0, description: 'Travel verification' }];
    await installUiAuditRuntime(page, save, false, 'Admin1');
    await page.route('**/api/save/**', async route => {
        const slot = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-1)!).toLowerCase();
        if (slot === 'admin 1' || slot === 'admin 2') {
            return route.fulfill({ json: { ...save, character: { ...save.character, name: 'Admin 1' }, _saveVersion: 1 } });
        }
        await route.fallback();
    });
    const requests: number[] = [];
    await page.route('**/api/player/travel', async route => {
        requests.push(route.request().postDataJSON().destinationSector);
        await route.fallback();
    });
    await page.goto('/#/logbook', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'logbook');
    await page.getByRole('button', { name: 'Go to raid sector', exact: true }).click();
    await expect.poll(() => requests).toEqual([57]);
    await assertArrivalAndWalk(page, 57, info.project.name === 'mobile');
    await page.screenshot({ path: info.outputPath('logbook-sector-57-walking.png'), fullPage: true });
});

test('a compressed origin autosave preserves the accepted sector and rejects replay', async ({ page }) => {
    const save = { ...uiAuditSave(), currentSector: 2, currentTile: 78 };
    await installUiAuditRuntime(page, save);
    await page.route('**/handoff-fixture', route => route.fulfill({ contentType: 'text/html', body: '<title>Travel fixture</title>' }));
    await page.goto('/handoff-fixture');
    const result = await page.evaluate(async origin => {
        const path = '/api/save/auditninja';
        const headers = { 'Content-Type': 'application/json' };
        const json = JSON.stringify({ ...origin, _baseSaveVersion: 1 });
        const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
        const body = await new Response(stream).arrayBuffer();
        const post = () => fetch(path, { method: 'POST', body, headers: { ...headers, 'Content-Encoding': 'gzip' } });
        const travel = await fetch('/api/player/travel', { method: 'POST', headers, body: JSON.stringify({ destinationSector: 57 }) });
        const saved = await post();
        const replay = await post();
        const readBack = await (await fetch(path)).json();
        return [travel.status, saved.status, replay.status, readBack.currentSector, readBack._saveVersion];
    }, save);
    expect(result).toEqual([200, 200, 409, 57, 2]);
});
