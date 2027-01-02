import { expect, test } from '@playwright/test';
import { isWalkableTile, tileNeighbors } from '../../shared/sector-walk-mask';
import { PLAYABLE_WILD_SECTOR_IDS } from '../../shared/sector-geo';
import { createSoloPveSession } from '../../api/solo-pve/_session';
import { ordinaryWandererEncounter, rollWanderers, WANDERER_BUCKET_MS } from '../../shared/wanderer-roster';
import { quietRoadCooldowns } from '../e2e-live/helpers/quiet-road';
import { installDateOnlyClock } from './helpers/date-only-clock';
import { waitForCurrentSectorMap } from './helpers/sector-navigation';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

function banditVisit() {
    const first = Math.floor(Date.UTC(2026, 9, 10) / WANDERER_BUCKET_MS);
    for (let bucket = first; bucket < first + 48; bucket++) {
        for (const sector of PLAYABLE_WILD_SECTOR_IDS) {
            if (sector < 5 || sector > 18) continue;
            const traveler = rollWanderers(sector, bucket).find(w => w.archetype === 'bandit');
            if (!traveler) continue;
            const tile = tileNeighbors(traveler.homeTile).find(t => isWalkableTile(sector, t));
            if (tile !== undefined) return { now: bucket * WANDERER_BUCKET_MS + 60_000, traveler, sector, tile };
        }
    }
    throw Error('No bandit visit available');
}

for (const streak of [4, 5]) {
    test(`Road fight after ${streak} wins previews and recovers the correct opponent`, async ({ page }) => {
        const { now, traveler, sector, tile } = banditVisit();
        await installDateOnlyClock(page, now);
        const cooldowns = quietRoadCooldowns([sector], now);
        delete cooldowns[traveler.id];
        const save = uiAuditSave();
        save.currentSector = sector;
        save.currentTile = tile;
        save.character = {
            ...save.character, starterCardsClaimed: true, wandererCooldowns: cooldowns,
            ryo: 750, robberStreak: streak, questStandings: [],
        };
        const runtime = await installUiAuditRuntime(page, save);
        await page.addInitScript(() => localStorage.setItem('legacyRumors.seen.v1:auditninja', JSON.stringify([10, 20, 30, 40, 45])));
        const gang = streak === 5;
        const kind = gang ? 'wanderer-ambush' : 'wanderer';
        const sourceId = gang ? kind : traveler.id;
        const encounter = gang ? null : ordinaryWandererEncounter(traveler, Number(save.character.level), sector);
        const enemy = gang ? 'Road Bandit' : traveler.name;
        const worldContext = { kind, sourceId, stage: 0, sector, displayName: enemy,
            ...(gang ? { chainId: 'road_quartet', nextStage: 1 } : { encounter }) };
        const fighter = (name: string, pos: number) => ({ name, pos, hp: 1000, maxHp: 1000, chakra: 400, maxChakra: 400,
            stamina: 400, maxStamina: 400, shield: 0, statuses: [], character: { ...save.character, name, jutsu: [] } });
        const session = createSoloPveSession({ sessionId: 'road-recovery', ownerSlug: 'auditninja', now,
            player: fighter('AuditNinja', 62), enemy: fighter(enemy, 33),
            encounter: { kind: 'world-ai', id: kind, sourceId, bindingId: worldContext.chainId, metadata: { sector, stage: 0 } },
        });
        const requests: unknown[] = [];
        await page.route('**/api/missions/ai-fight-start', async route => {
            const request = route.request().postDataJSON();
            if (request.resumeWorldFight || request.resumeAiFight) return route.fulfill({ status: 204 });
            requests.push(request.worldEncounter);
            const board = requests.length === 1 ? { ...session, ownerSlug: 'brook' } : session;
            return route.fulfill({ json: { ok: true, token: 'encounter-token', sessionId: session.sessionId,
                session: board, worldContext, resumed: requests.length > 1 } });
        });
        await page.route('**/api/solo-pve/state**', route => route.fulfill({ json: { session } }));
        await page.goto('/#/worldMap');
        await waitForCurrentSectorMap(page, sector);
        const dialog = page.locator('.world-wanderer-dialog');
        // The player starts next to a hunting bandit. Let it reach the player.
        // Trying to click the moving figure can race the very dialog it opens.
        await expect(dialog).toBeVisible({ timeout: 30_000 });
        await expect(dialog).toContainText(traveler.name);
        await expect(dialog.getByRole('button', { name: 'Pay 500 ryo' })).toBeEnabled();
        if (gang) await expect(dialog).toContainText('Bandit Warlord');
        else await expect(dialog).not.toContainText('Bandit Warlord');
        await expect(dialog.locator('.encounter-difficulty')).toHaveCount(gang ? 0 : 1);
        await dialog.getByRole('button', { name: 'Fight', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Fight unavailable' })).toBeVisible();
        await expect(page.locator('#combat')).toHaveCount(0);
        await page.getByRole('button', { name: 'Retry', exact: true }).click();
        await expect(page.locator('#combat')).toBeVisible();
        const expected = { kind, sourceId, sector, stage: 0, ...(encounter ? { encounterId: encounter.id } : {}) };
        expect(requests).toEqual([expected, expected]);
        expect(runtime.serverSave().character?.ryo).toBe(750);
    });
}
