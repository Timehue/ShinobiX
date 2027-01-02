import { expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { API_CONNECTION_RETRIES, test } from './helpers/reconnecting-request';
import { uiAuditSave } from '../e2e/helpers/ui-audit-runtime';
import { uniquePlayerName } from './helpers/player-names';
import { quietRoadCooldowns } from './helpers/quiet-road';
import { LATEST_PATCH_NOTE } from '../src/data/patch-notes';
import { FRACTURE_TEMPLATES } from '../../shared/fracture-chain';
import { kunaiFish, kunaiFlightMs, kunaiSeed } from '../../shared/kunai-fishing';
import { readResourceGathering } from '../../shared/resource-gathering';
import { expectVisibleTouchTarget } from '../e2e/helpers/visible-target';
import { walkUntilOnMap } from '../e2e/helpers/world-camera';

test.use({ contextOptions: { reducedMotion: 'no-preference' } });
// These journeys cross the map, shops, inventory, Outpost and crafting. Budget
// for full-motion Firefox/WebKit startup; individual minigame deadlines stay real.
test.setTimeout(300_000);
test('real map approaches, both minigames, Outpost tabs and fish cooking persist together', async ({ page, request, context }, info) => {
    const name = uniquePlayerName(stamp => `resource${stamp}`);
    const registered = await request.post('/api/player-auth', { data: { action: 'register', name, password: 'GatheringJourney!1234' } });
    expect(registered.status(), await registered.text()).toBe(200);
    const token = String((await registered.json()).token), headers = { 'x-player-name': name, 'x-player-token': token };
    const save = uiAuditSave(); save.currentSector = 2; save.currentTile = 74; save.worldGeoV = 2; save.currentBiome = 'central';
    save.character = { ...save.character, name, equippedJutsuIds: [], jutsuMastery: [],
        equipment: { pickaxe: 'tool-golden-pickaxe', fishingPole: 'tool-golden-fishing-pole' },
        inventory: [], itemStacks: [{ itemId: 'gather-river-fish-fine', count: 8 }, { itemId: 'gather-field-herb', count: 2 }, { itemId: 'gather-heartwood-bark', count: 2 }],
        resourceGathering: { ...readResourceGathering(null), fishingXp: 3200, miningXp: 3200 },
        wandererCooldowns: quietRoadCooldowns(Array.from({ length: 65 }, (_, i) => i + 1)) };
    const seeded = await request.post(`/api/save/${name}?signal=1`, { headers: { 'x-admin-password': 'live-express-e2e-admin' }, data: save });
    expect(seeded.status(), await seeded.text()).toBe(200);
    expect((await request.post(`/api/save/${name}?ack=1`, { headers })).status()).toBe(200);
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
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' });
    const enter = page.getByRole('button', { name: 'Enter World Map', exact: true });
    await expect(page.locator('.app-shell[data-screen="worldMap"]').or(enter)).toBeVisible({ timeout: 60_000 });
    if (await enter.isVisible()) await enter.click();
    const returnButton = page.getByRole('button', { name: /Return to Sector \d+\b/ });
    await expect.poll(async () => await returnButton.isVisible() || await page.locator('.continuous-world-map').isVisible()).toBe(true);
    if (await returnButton.isVisible()) await returnButton.click();
    await expect(page.locator('.continuous-world-map')).toHaveAttribute('aria-busy', 'false');
    await expect.poll(() => page.locator('.resource-node-art').evaluateAll(images => images.length > 0 && images.every(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
    await page.screenshot({ path: info.outputPath('live-resource-markers.png'), fullPage: true });
    // On a phone the camera may lean toward a nearby resident and leave a node off the map: walk until it shows.
    const ironSeam = page.getByRole('button', { name: /^Harbor iron seam, mining/ });
    await walkUntilOnMap(page, ironSeam);
    await ironSeam.click();
    await expect(page.getByRole('dialog', { name: 'Harbor iron seam', exact: true })).toBeVisible();
    const approach = page.getByRole('button', { name: 'Approach rock base', exact: true });
    if (await approach.isVisible()) {
        await approach.click();
        await expect.poll(async () => (await (await request.get('/api/player/world-move', { headers })).json()).tile, { timeout: 30_000 }).toBe(74);
        await expect(page.locator('.sector-player-tile')).toHaveAttribute('aria-label', 'Current tile row 7 column 3');
        await page.getByRole('button', { name: /^Harbor iron seam, mining/ }).click();
    }
    await page.getByRole('button', { name: 'Begin mining · 1 attempt' }).click();
    await expect(page.locator('.vein-scene')).toBeVisible();
    const admitted = await (await request.get(`/api/save/${name}`, { headers })).json();
    const state = readResourceGathering(admitted.character.resourceGathering);
    for (const key of ['successDraw', 'qualityDraw', 'traceDraw', 'rules', 'authorityEpoch']) expect(state.active).not.toHaveProperty(key);
    const formation = FRACTURE_TEMPLATES[state.active!.template];
    for (const site of formation.sites.slice(0, formation.charges)) await page.getByRole('button', { name: new RegExp(`^${site.label}`) }).click();
    await page.screenshot({ path: info.outputPath('live-mining.png'), fullPage: true });
    await page.getByRole('button', { name: 'Release fracture', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Mining result' })).toBeVisible();
    await page.screenshot({ path: info.outputPath('live-mining-result.png'), fullPage: true });
    await page.getByRole('button', { name: 'Back to map', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const shoal = page.getByRole('button', { name: /^Dockside shoal, fishing/ });
    await walkUntilOnMap(page, shoal);
    await shoal.click();
    await page.getByRole('button', { name: 'Approach shore', exact: true }).click();
    await expect.poll(async () => (await (await request.get('/api/player/world-move', { headers })).json()).tile, { timeout: 30_000 }).toBe(99);
    await expect(page.locator('.sector-player-tile')).toHaveAttribute('aria-label', 'Current tile row 9 column 4');
    await shoal.click();
    await page.getByRole('button', { name: 'Ready kunai · 1 attempt' }).click();
    const throwButton = page.getByRole('button', { name: 'Throw kunai', exact: true });
    await expect(throwButton).toBeEnabled();
    if (info.project.name.includes('landscape')) await expectVisibleTouchTarget(throwButton);
    const fishingSave = await (await request.get(`/api/save/${name}`, { headers })).json();
    const attempt = readResourceGathering(fishingSave.character.resourceGathering).active!;
    const pool = (await page.getByRole('application', { name: 'Kunai fishing pool' }).boundingBox())!;
    const shot = { kind: 'throw' as const, at: Date.now() - attempt.startedAt + 30, x: 50, y: 45 };
    for (let n = 0; n < 15; n++) {
        const point = kunaiFish(kunaiSeed(attempt), 0, shot.at + kunaiFlightMs(shot));
        shot.x = point.x; shot.y = point.y;
    }
    await page.mouse.click(pool.x + shot.x / 100 * pool.width, pool.y + shot.y / 100 * pool.height);
    await expect(page.locator('.kunai-game')).toHaveAttribute('data-phase', 'hauling');
    await page.screenshot({ path: info.outputPath('live-kunai-retrieval.png'), fullPage: true });
    await expect(page.getByRole('region', { name: 'Fishing result' })).toBeVisible();
    const finished = await (await request.get(`/api/save/${name}`, { headers })).json();
    expect(readResourceGathering(finished.character.resourceGathering).attemptsToday).toBe(2);
    expect(readResourceGathering(finished.character.resourceGathering).miningAttemptsToday).toBe(1);
    expect(readResourceGathering(finished.character.resourceGathering).fishingAttemptsToday).toBe(1);
    expect(readResourceGathering(finished.character.resourceGathering).receipts).toHaveLength(2);
    expect(readResourceGathering(finished.character.resourceGathering).active).toBeUndefined();
    await page.screenshot({ path: info.outputPath('live-fishing-result.png'), fullPage: true });
    await page.getByRole('button', { name: 'Back to map', exact: true }).click();
    await expect(page.locator('.sector-hud-explore')).toContainText('0/100');
    const you = page.locator('.mobile-bottom-nav').getByRole('button', { name: 'You', exact: true });
    if (await you.isVisible()) {
        await you.click();
        const profile = page.getByRole('dialog', { name: 'Your shinobi' });
        await expect(profile.locator('.left-caps-field')).toContainText('0/100');
        await profile.getByRole('button', { name: 'Close', exact: true }).click();
    } else {
        await expect(page.locator('.left-profile-card .left-caps-field')).toContainText('0/100');
    }
    // A new document checks server persistence without reloading a half-mounted
    // page and cancelling its startup requests (WebKit reports those as CORS errors).
    await page.goto('/?gathering-step=outpost#/hunting', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Shinobi Outpost', exact: true })).toBeVisible();
    await page.getByRole('tab', { name: 'Fishing', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Fishing · Level 10' })).toBeVisible();
    await page.getByRole('tab', { name: 'Mining', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Mining · Level 10' })).toBeVisible();
    await page.goto('/?gathering-step=kitchen#/cafeteria', { waitUntil: 'domcontentloaded' });
    const recipe = page.locator('article').filter({ hasText: 'Fine Fish Rations' });
    await recipe.getByRole('button').click();
    await expect.poll(async () => (await (await request.get(`/api/save/${name}`, { headers })).json()).character.rationsCookedToday).toBe(10);
    expect(errors).toEqual([]);
});

test('shop tools equip, survive reload, spend durability, and connect to refining and weapon forging', async ({ page, request, context }, info) => {
    page.setDefaultTimeout(20_000);
    const name = uniquePlayerName(stamp => `fieldkit${stamp}`);
    const registered = await request.post('/api/player-auth', { data: { action: 'register', name, password: 'GatheringJourney!1234' } });
    expect(registered.status(), await registered.text()).toBe(200);
    const token = String((await registered.json()).token), headers = { 'x-player-name': name, 'x-player-token': token };
    // The minigame journey uses the iron seam. Keep this journey on the other
    // real seam so desktop and mobile share charges without exhausting it.
    const save = uiAuditSave(); save.currentSector = 2; save.currentTile = 130; save.worldGeoV = 2; save.currentBiome = 'central';
    save.character = { ...save.character, name, level: 85, ryo: 100_000, fateShards: 200, elderFocus: undefined,
        villageUpgrades: {}, clanUpgradeLevels: {}, clanDoctrine: undefined,
        equippedJutsuIds: [], jutsuMastery: [], equipment: {}, inventory: [], tileCards: [], gatheringToolUses: {},
        itemStacks: [{ itemId: 'gather-iron-sand-fine', count: 34 }, { itemId: 'gather-iron-sand-superior', count: 2 },
            { itemId: 'gather-iron-sand-pristine', count: 2 }, { itemId: 'hunt-torn-hide', count: 100 },
            { itemId: 'gather-heartwood-bark', count: 3 }, { itemId: 'gather-binding-fiber', count: 24 },
            { itemId: 'gather-timber-fine', count: 36 }, { itemId: 'schematic-rare-weapon', count: 1 }],
        resourceGathering: { ...readResourceGathering(null), fishingXp: 3200, miningXp: 3200 },
        wandererCooldowns: quietRoadCooldowns(Array.from({ length: 65 }, (_, i) => i + 1)) };
    const seeded = await request.post(`/api/save/${name}?signal=1`, { headers: { 'x-admin-password': 'live-express-e2e-admin' }, data: save });
    expect(seeded.status(), await seeded.text()).toBe(200);
    expect((await request.post(`/api/save/${name}?ack=1`, { headers })).status()).toBe(200);
    const canonical = await (await request.get(`/api/save/${name}`, { headers })).json();
    await context.addInitScript(({ name, token, canonical, patch }) => {
        if (localStorage.getItem('fieldkit-installed') === name) return;
        localStorage.setItem('ninjav-admin-build-v1', JSON.stringify({ currentAccountName: name }));
        localStorage.setItem('ninjav-player-accounts-v1', JSON.stringify({ [name]: { token } }));
        localStorage.setItem('shinobix:activePlayerPersist', name); localStorage.setItem('shinobix:activeTokenPersist', token);
        localStorage.setItem(`ninjav-save-preview-v1:${name.toLowerCase()}`, JSON.stringify(canonical));
        localStorage.setItem('shinobix:storage-notice-ack', '1'); localStorage.setItem('patchNotes.lastSeenVersion.v1', patch);
        localStorage.setItem('dailyBriefing.seen.v1', new Date().toISOString().slice(0, 10));
        localStorage.setItem('legacyRumors.seen.v1:' + name, JSON.stringify([10, 20, 30, 40, 45]));
        localStorage.setItem('liteFx.v1', '0'); localStorage.setItem('fieldkit-installed', name);
    }, { name, token, canonical, patch: LATEST_PATCH_NOTE?.version ?? '' });
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => void dialog.accept());
    const readSave = async () => (await (await request.get(`/api/save/${name}`, { headers })).json()).character;
    let navigation = 0;
    const navigate = async (screen: string) => {
        // Change the query so this is one complete document navigation, including
        // repeat visits, rather than a hash change followed by an immediate reload.
        await page.goto(`/?gathering-step=${++navigation}#/${screen}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await expect(page.locator(`.app-shell[data-screen="${screen}"]`)).toBeVisible({ timeout: 60_000 });
    };
    const healthy = async () => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        const failed = await page.locator('img:visible').evaluateAll(images => images
            .filter(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth === 0)
            .map(image => (image as HTMLImageElement).src));
        expect(failed).toEqual([]);
    };
    await navigate('shop');
    for (const tool of [{ id: 'tool-basic-pickaxe', name: 'Basic Pickaxe' }, { id: 'tool-basic-fishing-pole', name: 'Basic Fishing Kunai' }]) {
        await page.getByRole('button', { name: new RegExp(tool.name) }).click();
        const popup = page.getByRole('dialog', { name: `${tool.name} item details` });
        await expect(popup).toContainText('125 gathering attempts');
        await healthy(); await page.screenshot({ path: info.outputPath(`${tool.id}-shop.png`), fullPage: true });
        const purchased = page.waitForResponse(response => response.url().endsWith('/shop/purchase') && response.request().postDataJSON().itemId === tool.id);
        await popup.getByRole('button', { name: 'Buy for 11,250 ryo', exact: true }).click();
        expect((await purchased).status()).toBe(200);
        await expect(popup).toHaveCount(0);
    }
    let current = await readSave(); expect(current.ryo).toBe(100_000 - 2 * 11_250);
    expect(current.gatheringToolUses).toMatchObject({ 'tool-basic-pickaxe': 0, 'tool-basic-fishing-pole': 0 });
    await navigate('inventory');
    // The tools equip into the active loadout, like any other gear.
    const loadout = page.locator('.inventory-equipped-panel');
    const equipTool = async (name: string, slot: string) => {
        await page.getByRole('button', { name: `Inspect ${name}`, exact: true }).click();
        const details = page.getByRole('dialog', { name: `${name} item details` });
        await details.getByRole('button', { name: `Equip to ${slot}`, exact: true }).click();
        await expect(details).toHaveCount(0);
    };
    await equipTool('Basic Pickaxe', 'Pickaxe');
    await equipTool('Basic Fishing Kunai', 'Fishing Kunai');
    const basicSlots = [
        loadout.getByRole('button', { name: 'Mining equipment slot, equipped with Basic Pickaxe, 125 of 125 uses left', exact: true }),
        loadout.getByRole('button', { name: 'Fishing equipment slot, equipped with Basic Fishing Kunai, 125 of 125 uses left', exact: true }),
    ];
    for (const slot of basicSlots) await expect(slot).toBeVisible();
    await loadout.screenshot({ path: info.outputPath('basic-tool-kit.png') });
    await healthy(); await page.screenshot({ path: info.outputPath('basic-tools-equipped.png'), fullPage: true });
    await page.reload();
    for (const slot of basicSlots) await expect(slot).toBeVisible();
    current = await readSave(); expect(current.equipment).toMatchObject({ pickaxe: 'tool-basic-pickaxe', fishingPole: 'tool-basic-fishing-pole' });
    await navigate('worldMap');
    const enter = page.getByRole('button', { name: 'Enter World Map', exact: true });
    const returnButton = page.getByRole('button', { name: /Return to Sector \d+\b/ });
    await expect(page.locator('.continuous-world-map').or(enter).or(returnButton)).toBeVisible({ timeout: 60_000 });
    if (await enter.isVisible()) await enter.click();
    await expect.poll(async () => await returnButton.isVisible() || await page.locator('.continuous-world-map').isVisible()).toBe(true);
    if (await returnButton.isVisible()) await returnButton.click();
    await expect(page.locator('.continuous-world-map')).toHaveAttribute('aria-busy', 'false');
    // On a phone the camera may lean toward a nearby resident and leave the seam off the map: walk until it shows.
    const seam = page.getByRole('button', { name: /^Harbor stormglass seam, mining/ });
    await walkUntilOnMap(page, seam);
    await seam.click();
    await expect(page.getByRole('dialog', { name: 'Harbor stormglass seam', exact: true })).toBeVisible();
    const approach = page.getByRole('button', { name: 'Approach rock base', exact: true });
    if (await approach.isVisible()) {
        await approach.click();
        await expect.poll(async () => (await (await request.get('/api/player/world-move', { headers })).json()).tile, { timeout: 30_000 }).toBe(130);
        await expect(page.locator('.sector-player-tile')).toHaveAttribute('aria-label', 'Current tile row 11 column 11');
        await page.getByRole('button', { name: /^Harbor stormglass seam, mining/ }).click();
    }
    await page.getByRole('radio', { name: /Watch animation/ }).check();
    const availability = await request.post('/api/world/resource', { headers, data: { action: 'nodes' } });
    expect(availability.status(), await availability.text()).toBe(200);
    const chargesBefore = (await availability.json()).nodes['resource-14'].remaining as number;
    expect(chargesBefore).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Begin mining · 1 attempt' }).click();
    await expect(page.getByRole('button', { name: 'Abandon attempt (attempt stays spent)', exact: true })).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Abandon attempt (attempt stays spent)', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Mining result' })).toContainText(`${chargesBefore - 1}/3`);
    await expect(page.getByRole('button', { name: 'Mine again' })).toBeVisible();
    current = await readSave(); expect(current.gatheringToolUses['tool-basic-pickaxe']).toBe(1);
    expect(readResourceGathering(current.resourceGathering).attemptsToday).toBe(1);
    await page.getByRole('button', { name: 'Back to map', exact: true }).click();
    await navigate('grandMarketplace');
    for (const tool of [{ id: 'tool-golden-pickaxe', name: 'Golden Pickaxe' }, { id: 'tool-golden-fishing-pole', name: 'Golden Fishing Kunai' }]) {
        await page.getByRole('button', { name: new RegExp(tool.name) }).click();
        const popup = page.getByRole('dialog', { name: `${tool.name} item details` });
        await expect(popup).toContainText('Permanent · never breaks');
        const purchased = page.waitForResponse(response => response.url().endsWith('/shop/purchase') && response.request().postDataJSON().itemId === tool.id);
        await popup.getByRole('button', { name: 'Buy for 50 Fate Shards', exact: true }).click();
        expect((await purchased).status()).toBe(200); await expect(popup).toHaveCount(0);
    }
    current = await readSave(); expect(current.fateShards).toBe(100);
    await navigate('inventory');
    await page.getByRole('button', { name: 'Inspect Golden Pickaxe', exact: true }).click();
    const toolDetails = page.getByRole('dialog');
    await expect(toolDetails).toContainText('Gathering Tool');
    await expect(toolDetails).toContainText('Marketplace price: 50 Fate Shards');
    await expect(toolDetails).toContainText('Permanent · never breaks');
    await expect(toolDetails).not.toContainText('Equip for passive bonuses');
    await toolDetails.getByRole('button', { name: 'Close', exact: true }).last().click();
    await equipTool('Golden Pickaxe', 'Pickaxe');
    await equipTool('Golden Fishing Kunai', 'Fishing Kunai');
    await expect(loadout.getByRole('button', { name: 'Mining equipment slot, equipped with Golden Pickaxe, never breaks', exact: true })).toBeVisible();
    await expect(loadout.getByRole('button', { name: 'Fishing equipment slot, equipped with Golden Fishing Kunai, never breaks', exact: true })).toBeVisible();
    await loadout.screenshot({ path: info.outputPath('golden-tool-kit.png') });
    await healthy(); await page.screenshot({ path: info.outputPath('golden-tools-equipped.png'), fullPage: true });
    current = await readSave(); expect(current.inventory).toEqual(expect.arrayContaining(['tool-basic-pickaxe', 'tool-basic-fishing-pole']));
    expect(current.gatheringToolUses['tool-basic-pickaxe']).toBe(1);
    await navigate('hunting');
    await page.getByRole('tab', { name: 'Mining', exact: true }).click();
    await page.getByRole('button', { name: 'Visit the Crafter in Central', exact: true }).click();
    const crafter = page.getByRole('dialog', { name: 'Crafter', exact: true });
    await expect(crafter).toBeVisible();
    await crafter.getByRole('button', { name: 'Weapons', exact: true }).click();
    // Rare weapons are built from a schematic. The lowest grade that qualifies is spent first.
    const rare = crafter.getByTestId('schematic-card-rare');
    await expect(rare.locator('.cf-check-row[data-ingredient="Fine Iron Sand or better"] .cf-check-count')).toContainText('36/36 +2');
    const beforeForgeRyo = (await readSave()).ryo;
    const buildResponse = page.waitForResponse(response => response.url().endsWith('/craft/schematic'));
    await rare.getByRole('button', { name: 'Build', exact: true }).click();
    const reply = await buildResponse;
    expect(reply.status(), await reply.text()).toBe(200);
    const { item: weapon, character: afterBuild } = await reply.json() as { item: { id: string; name: string; weaponEffect: string }; character: { ryo: number } };
    // Achievement sync may reward this first forge immediately after settlement.
    expect(afterBuild.ryo).toBe(beforeForgeRyo - 24_000); // the rare build fee, shared/schematic-recipes.ts
    expect(weapon.id).toMatch(/^forged-rare-weapon-[a-f0-9]{32}$/); expect(weapon.weaponEffect).toBeTruthy();
    await expect(crafter.getByTestId('schematic-result')).toContainText(weapon.name);
    await expect.poll(async () => (await readSave()).inventory.includes(weapon.id)).toBe(true);
    current = await readSave();
    const quantity = (id: string) => current.itemStacks.find((stack: { itemId: string }) => stack.itemId === id)?.count ?? 0;
    expect(quantity('gather-iron-sand-fine')).toBe(0); expect(quantity('gather-iron-sand-superior')).toBe(0);
    expect(quantity('gather-iron-sand-pristine')).toBe(2); expect(quantity('hunt-torn-hide')).toBe(100);
    expect(quantity('gather-heartwood-bark')).toBe(0); expect(quantity('gather-binding-fiber')).toBe(0);
    expect(quantity('gather-timber-fine')).toBe(0); expect(quantity('schematic-rare-weapon')).toBe(0);
    await healthy(); await page.screenshot({ path: info.outputPath('graded-weapon-forge.png'), fullPage: true });
    await navigate('hunting');
    await page.getByRole('tab', { name: 'Mining', exact: true }).click();
    const refinery = page.locator('.outpost-refinery').locator('article').filter({ hasText: 'Pristine Iron Sand' });
    await refinery.getByRole('button', { name: 'Refine 1 → 4 Iron Sand', exact: true }).click();
    await expect.poll(async () => (await readSave()).itemStacks.find((stack: { itemId: string }) => stack.itemId === 'gather-iron-sand')?.count).toBe(4);
    current = await readSave(); expect(quantity('gather-iron-sand-pristine')).toBe(1);
    expect(readResourceGathering(current.resourceGathering).attemptsToday).toBe(1);
    await healthy(); await page.screenshot({ path: info.outputPath('outpost-refinery.png'), fullPage: true });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Mining · Level 10' })).toBeVisible();
    current = await readSave(); expect(current.equipment).toMatchObject({ pickaxe: 'tool-golden-pickaxe', fishingPole: 'tool-golden-fishing-pole' });
    expect(current.inventory).toContain(weapon.id); expect(quantity('gather-iron-sand')).toBe(4);
    expect(errors).toEqual([]);
});

async function shopAccount(page: Page, request: APIRequestContext, context: BrowserContext, ryo: number) {
    page.setDefaultTimeout(20_000);
    const name = uniquePlayerName(stamp => `overtake${stamp}`);
    const registered = await request.post('/api/player-auth', { data: { action: 'register', name, password: 'GatheringJourney!1234' } });
    expect(registered.status(), await registered.text()).toBe(200);
    const token = String((await registered.json()).token), headers = { 'x-player-name': name, 'x-player-token': token };
    const save = uiAuditSave(); save.currentSector = 2; save.currentTile = 74; save.worldGeoV = 2; save.currentBiome = 'central';
    save.character = { ...save.character, name, level: 85, ryo, elderFocus: undefined, villageUpgrades: {}, clanUpgradeLevels: {},
        clanDoctrine: undefined, equippedJutsuIds: [], jutsuMastery: [], equipment: {}, inventory: [], itemStacks: [], tileCards: [], gatheringToolUses: {},
        wandererCooldowns: quietRoadCooldowns(Array.from({ length: 65 }, (_, i) => i + 1)) };
    expect('unlockedAchievements' in save.character, 'a first achievement sync runs at boot').toBe(false);
    expect((await request.post(`/api/save/${name}?signal=1`, { headers: { 'x-admin-password': 'live-express-e2e-admin' }, data: save })).status()).toBe(200);
    expect((await request.post(`/api/save/${name}?ack=1`, { headers })).status()).toBe(200);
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
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    const readSave = async () => (await (await request.get(`/api/save/${name}`, { headers })).json()).character;
    return { readSave, errors };
}

// The server serializes a player's writes, but their replies can arrive in any
// order. Here the boot achievement sync is settled AFTER the purchase and its
// reply lands first: the page holds a newer version whose character is the old
// local one plus the stored wallet, so it has no pickaxe, and the purchase reply
// reads as stale. That left the popup open with Buy live, and the next autosave
// stored the pickaxe-less inventory: the player paid and lost the tool.
test('a tool purchase overtaken by a later save keeps the tool and closes its popup', async ({ page, request, context }) => {
    const { readSave, errors } = await shopAccount(page, request, context, 100_000);
    // Hold the boot sync until the purchase is stored, then deliver its newer
    // reply before the purchase reply. Both writes are real; only delivery order is set.
    let releaseSync!: () => void; const purchaseStored = new Promise<void>(resolve => { releaseSync = resolve; });
    let syncDelivered!: () => void; const syncLanded = new Promise<void>(resolve => { syncDelivered = resolve; });
    const order: string[] = [];
    await page.route('**/api/achievements/sync', async route => {
        if (order.includes('sync')) return route.continue();
        order.push('sync-held');
        await purchaseStored;
        const response = await route.fetch({ maxRetries: API_CONNECTION_RETRIES });
        order.push('sync'); await route.fulfill({ response }); syncDelivered();
    });
    await page.route('**/api/shop/purchase', async route => {
        const response = await route.fetch({ maxRetries: API_CONNECTION_RETRIES });
        releaseSync();
        await Promise.race([syncLanded, new Promise(resolve => setTimeout(resolve, 10_000))]);
        // Let the page adopt the sync's reply before this one arrives.
        await new Promise(resolve => setTimeout(resolve, 500));
        order.push('purchase'); await route.fulfill({ response });
    });
    await page.goto('/?gathering-step=overtake#/shop', { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await expect(page.locator('.app-shell[data-screen="shop"]')).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => order).toContain('sync-held');
    await page.getByRole('button', { name: /Basic Pickaxe/ }).click();
    const popup = page.getByRole('dialog', { name: 'Basic Pickaxe item details' });
    const purchased = page.waitForResponse(response => response.url().endsWith('/shop/purchase'));
    await popup.getByRole('button', { name: 'Buy for 11,250 ryo', exact: true }).click();
    expect((await purchased).status()).toBe(200);
    expect(order).toEqual(['sync-held', 'sync', 'purchase']);
    await expect(popup).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Basic Pickaxe/ })).toContainText('Owned');
    // Give the autosave its debounce window: it must not store a copy without the tool.
    await page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith(`/save/${name}`), { timeout: 10_000 }).catch(() => null);
    const stored = await readSave();
    expect(stored.ryo).toBe(100_000 - 11_250);
    expect(stored.inventory).toContain('tool-basic-pickaxe');
    expect(errors).toEqual([]);
});

test('a shop order paid before a lost reply recovers the same quantity after reloading with an empty wallet', async ({ page, request, context }) => {
    const { readSave, errors } = await shopAccount(page, request, context, 3_600);
    const orders: { requestId: string; qty: number }[] = [];
    const receipts: { replayed: boolean; purchase: { qty: number; totalCost: number } }[] = [];
    let release!: () => void;
    const holdReplay = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/shop/purchase', async route => {
        orders.push(route.request().postDataJSON());
        const response = await route.fetch({ maxRetries: API_CONNECTION_RETRIES });
        expect(response.status()).toBe(200);
        receipts.push(await response.json());
        if (orders.length === 1) return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,' });
        await holdReplay;
        await route.fulfill({ response });
    });
    const open = async () => {
        await page.goto('/?shop-attempt=' + orders.length + '#/shop', { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await expect(page.locator('.app-shell[data-screen="shop"]')).toBeVisible({ timeout: 60_000 });
        await page.getByRole('button', { name: /Worn Beast Seal/ }).click();
        return page.getByRole('dialog', { name: 'Worn Beast Seal item details' });
    };
    const first = await open();
    await first.getByRole('spinbutton').fill('3');
    await first.getByRole('button', { name: 'Buy 3 for 3,600 ryo', exact: true }).click();
    await expect(page.getByText(/That action may not have gone through/)).toBeVisible();
    expect((await readSave()).ryo).toBe(0);
    const retry = await open();
    const recover = retry.getByRole('button', { name: 'Retry 3 for 3,600 ryo', exact: true });
    await expect(recover).toBeEnabled();
    await expect(retry.getByRole('spinbutton')).toHaveCount(0);
    try {
        await recover.click();
        await expect(retry.getByRole('button', { name: 'Checking order for 3…', exact: true })).toBeDisabled();
        await expect(retry.getByRole('button', { name: 'Need more ryo' })).toHaveCount(0);
        await expect(retry.getByRole('spinbutton')).toHaveCount(0);
    } finally { release(); }
    await expect(retry.getByRole('button', { name: 'Need more ryo' })).toBeDisabled();
    await expect(retry).toContainText('In bag: 3 / 99');
    expect(orders).toHaveLength(2);
    expect(orders[0]).toMatchObject({ itemId: 'beast-seal-worn', qty: 3 });
    expect(orders[1]).toEqual(orders[0]);
    expect(receipts.map(r => r.replayed)).toEqual([false, true]);
    expect(receipts[1].purchase).toEqual(receipts[0].purchase);
    const stored = await readSave();
    expect(stored.ryo).toBe(0);
    expect(stored.itemStacks.filter((s: { itemId: string }) => s.itemId === 'beast-seal-worn'))
        .toEqual([expect.objectContaining({ count: 3 })]);
    expect(errors).toEqual([]);
});
