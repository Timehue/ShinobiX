import { expect, test, type Page } from '@playwright/test';
import { isWalkableTile, tileNeighbors } from '../../shared/sector-walk-mask';
import { PLAYABLE_WILD_SECTOR_IDS } from '../../shared/sector-geo';
import { rollWanderers, WANDERER_BUCKET_MS } from '../../shared/wanderer-roster';
import { quietRoadCooldowns } from '../e2e-live/helpers/quiet-road';
import { contractHunterIdFor } from '../../shared/contract-hunter';
import { interiorTileFromKey } from '../src/lib/world-interior-tile';
import { installDateOnlyClock, setDateOnlyClock } from './helpers/date-only-clock';
import { waitForCurrentSectorMap } from './helpers/sector-navigation';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

function giftVisit() {
    const first = Math.floor(Date.UTC(2026, 9, 10) / WANDERER_BUCKET_MS);
    for (let bucket = first; bucket < first + 48; bucket++) {
        for (const sector of PLAYABLE_WILD_SECTOR_IDS) {
            if (sector < 5 || sector > 18) continue;
            const traveler = rollWanderers(sector, bucket).find(w => w.verb === 'gift');
            if (!traveler) continue;
            const tile = tileNeighbors(traveler.homeTile).find(t => isWalkableTile(sector, t));
            if (tile !== undefined) return { now: bucket * WANDERER_BUCKET_MS + 60_000, traveler, sector, tile };
        }
    }
    throw Error('No gift visit available');
}

test('a road gift needs a confirmed receipt before the traveler moves on', async ({ page }) => {
    const { now, traveler, sector, tile } = giftVisit();
    await installDateOnlyClock(page, now);
    const cooldowns = quietRoadCooldowns([sector], now);
    delete cooldowns[traveler.id];
    const save = uiAuditSave();
    save.currentSector = sector;
    save.currentTile = tile;
    save.character = {
        ...save.character, starterCardsClaimed: true, wandererCooldowns: cooldowns,
        ryo: 455, boneCharms: 5, fateShards: 4, unspentStats: 0,
    };
    const runtime = await installUiAuditRuntime(page, save);
    await page.addInitScript(() => localStorage.setItem('legacyRumors.seen.v1:auditninja', JSON.stringify([10, 20, 30, 40, 45])));
    const requests: unknown[] = [];
    await page.route('**/api/sector/wanderer-gift', async route => {
        requests.push(route.request().postDataJSON());
        if (requests.length === 1) return route.fulfill({ json: { ok: false, reason: 'daily-cap' } });
        const totals = { ryo: 855, boneCharms: 8, fateShards: 5 };
        const character = { ...runtime.serverSave().character, ...totals,
            wandererCooldowns: { ...cooldowns, [traveler.id]: now + 10_800_000 } };
        const version = runtime.currentVersion() + 1;
        const reply = {
            ok: true, action: 'gift', wandererId: traveler.id, character, totals, _saveVersion: version,
            gift: { ryo: 400, boneCharms: 3, fateShards: 1 },
        };
        if (requests.length === 2) return route.fulfill({ json: { ...reply, wandererId: 'wrong-traveler' } });
        runtime.commitServerCharacter(character, version);
        return route.fulfill({ json: reply });
    });
    await page.goto('/#/worldMap');
    await waitForCurrentSectorMap(page, sector);
    const visitor = page.locator('.sector-wanderer-figure').filter({ has: page.getByAltText(traveler.name, { exact: true }) });
    const dialog = page.getByRole('dialog');
    const ask = async () => {
        await visitor.click();
        await dialog.getByRole('button', { name: 'Accept gift', exact: true }).click();
    };
    for (const message of ['nothing left to give today', 'Road service unconfirmed']) {
        await ask();
        await expect(dialog).toContainText(message);
        await dialog.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(visitor).toBeVisible();
    }
    await ask();
    await expect(dialog).toContainText('400 ryo, 1 fate shard, 3 bone charms');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(visitor).toHaveCount(0);
    expect(requests).toHaveLength(3);
    for (const request of requests) expect(request).toMatchObject({ sector, playerName: save.character.name, wandererId: traveler.id });
});

test('an idle sector retires an expired courier and brings a traveler back at the cooldown boundary', async ({ page }) => {
    const { now, traveler, sector, tile } = giftVisit();
    await installDateOnlyClock(page, now);
    const until = now + 600_000;
    const save = uiAuditSave();
    save.currentSector = sector;
    save.currentTile = tile;
    save.character = {
        ...save.character, starterCardsClaimed: true,
        wandererCooldowns: { ...quietRoadCooldowns([sector], now), [traveler.id]: until },
        activeWandererFavor: { id: 'road-clock-delivery', giver: 'Reed', originSector: sector + 1, targetSector: sector, expiresAt: until },
    };
    await installUiAuditRuntime(page, save);
    await page.goto('/#/worldMap');
    await waitForCurrentSectorMap(page, sector);
    const courier = page.locator('.sector-wanderer-figure[aria-label="Road Courier"]');
    const travelerBody = page.locator('.sector-wanderer-figure').filter({ has: page.getByAltText(traveler.name, { exact: true }) });
    await expect(courier).toBeAttached();
    await expect(travelerBody).toHaveCount(0);
    await setDateOnlyClock(page, until + 1000);
    await expect.poll(async () => [await courier.count(), await travelerBody.count()], { timeout: 20_000 })
        .toEqual([0, 1]);
});

async function openReturningHunter(page: Page) {
    const now = Date.UTC(2026, 9, 10, 10);
    const until = now + 600_000;
    await installDateOnlyClock(page, now);
    const save = uiAuditSave();
    const entry = { target: String(save.character!.name), amount: 100_000, updatedAt: now - 1000, expiresAt: until + 300_000 };
    const hunterId = contractHunterIdFor(entry.target, entry);
    // The hunter approaches a nearby target automatically. Start one tile
    // away so its dialog cannot race a tap on the figure behind it.
    const visit = PLAYABLE_WILD_SECTOR_IDS.flatMap(sector => {
        if (sector < 5 || sector > 18) return [];
        const home = interiorTileFromKey(`${hunterId}:${sector}`);
        if (!isWalkableTile(sector, home)) return [];
        const tile = tileNeighbors(home).find(t => isWalkableTile(sector, t));
        return tile === undefined ? [] : [{ sector, tile }];
    })[0];
    if (!visit) throw Error('No path to a returning hunter');
    const { sector, tile } = visit;
    save.currentSector = sector;
    save.currentTile = tile;
    save.character = { ...save.character, starterCardsClaimed: true,
        wandererCooldowns: { ...quietRoadCooldowns([sector], now), [hunterId]: until } };
    await installUiAuditRuntime(page, save);
    let reads = 0;
    const gates: unknown[] = [];
    await page.route('**/api/pvp/bounty', async route => {
        if (route.request().method() === 'GET') {
            reads++;
            return route.fulfill({ json: { bounties: [entry] } });
        }
        gates.push(route.request().postDataJSON());
        return route.fulfill({ json: { ok: false, reason: 'no-bounty' } });
    });
    await page.goto('/#/worldMap');
    await waitForCurrentSectorMap(page, sector);
    await expect.poll(() => reads).toBeGreaterThan(0);
    const hunter = page.locator('.sector-wanderer-figure[aria-label="Contract Hunter"]');
    const dialog = page.getByRole('dialog', { name: /Contract Hunter/ });
    await expect(hunter).toHaveCount(0);
    await setDateOnlyClock(page, until + 1000);
    await expect(hunter).toBeAttached({ timeout: 20_000 });
    await expect(dialog.getByRole('button', { name: 'Fight', exact: true })).toBeVisible({ timeout: 20_000 });
    return { entry, hunter, hunterId, dialog, gates };
}

test('a hunter returns on an unchanged board and checks the current contract before opening combat', async ({ page }) => {
    const { entry, hunter, hunterId, dialog, gates } = await openReturningHunter(page);
    await dialog.getByRole('button', { name: 'Fight', exact: true }).click();
    await expect(dialog).toContainText('The bounty is gone.');
    await expect(hunter).toHaveCount(0);
    expect(gates).toEqual([{ action: 'ai-hunter-start', playerName: entry.target, hunterId }]);
});

test('a hunter already facing the player leaves for free at contract expiry', async ({ page }) => {
    const { entry, hunter, dialog, gates } = await openReturningHunter(page);
    await setDateOnlyClock(page, entry.expiresAt);
    await expect(dialog).toContainText('The contract is no longer active.', { timeout: 20_000 });
    await expect(dialog.getByRole('button', { name: /^(Fight|Flee)$/ })).toHaveCount(0);
    await expect(hunter).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(gates).toEqual([]);
});
