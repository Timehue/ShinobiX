import { expect, test, type Page } from '@playwright/test';
import { WORLD_GEO_VERSION } from '../../shared/sector-geo';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

async function visitTown(page: Page, tier = 1) {
    const save = uiAuditSave();
    const clan = 'Stone Pine', sector = 102;
    save.currentSector = sector;
    save.worldGeoV = WORLD_GEO_VERSION;
    save.character = { ...save.character, clan, clanFounder: true };
    save.questLines = { v: 1, active: {}, done: {
        'shuttered-boat': { at: 1, marks: 1, opensRegion: 1, unlocks: ['boat'] },
    } };
    const runtime = await installUiAuditRuntime(page, save);
    const { COAST_WORLD, coastExits } = await import('../../shared/coast-world');
    const { coastWalkSpace } = await import('../../api/_coast-walk-space');
    const sectors = Object.fromEntries(Object.entries(COAST_WORLD.layouts).map(([id, layout]) => [id, {
        name: layout.name, biome: layout.biome, mask: layout.mask, floor: layout.floor ?? `s${id}.webp`,
        exits: coastExits(Number(id)), sites: [], contestable: layout.contestable,
    }]));
    await page.route('**/api/coast/world', route => route.fulfill({ json: {
        ok: true, version: COAST_WORLD.version, space: coastWalkSpace, sectors, points: COAST_WORLD.points,
        roads: COAST_WORLD.roads, atlas: COAST_WORLD.atlas, regions: COAST_WORLD.regions,
    } }));
    let unreadable = true;
    let inTown = true;
    const changes: string[] = [];
    await page.route('**/api/coast/landing', async route => {
        const { action } = route.request().postDataJSON();
        if (action === 'status') {
            if (unreadable) return route.fulfill({ json: { ok: true } });
            return route.fulfill({ json: {
                ok: true, inTown, clan, officer: true, canFound: false,
                rules: { tiers: [], materials: [], perContribution: 1, memberWeeklyCap: 3 },
                holds: { sector, name: 'Wrack Strand' },
                landing: { sector, tier, name: 'Pine Landing', status: 'active', town: ['hospital'],
                    works: [], stores: {}, next: null, yours: { used: 0, cap: 3 }, thisWeek: {} },
            } });
        }
        changes.push(action);
        inTown = action === 'town-enter';
        return route.fulfill({ json: { ok: true, sector } });
    });

    await expectUiAuditBoot(page, runtime, 'worldMap');
    const field = page.locator('.app-shell[data-screen="worldMap"] .map-instance');
    await expect(page.getByText(/Could not confirm whether you are in town/)).toBeVisible();
    await expect(field).toHaveCount(0);
    expect(changes).toEqual([]);
    unreadable = false;
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    // The town is a labelled region inside the app's one main landmark.
    const town = page.getByRole('region', { name: 'Clan town' });
    await expect(town.getByRole('heading', { name: 'Pine Landing' })).toBeVisible();
    await expect(field).toHaveCount(0);
    return { field, town, changes };
}

test('a missing coast location holds the field until retry, town return and exit', async ({ page }) => {
    const { town, field, changes } = await visitTown(page);
    await town.getByRole('button', { name: 'Walk out to sector 102' }).click();
    await expect(town).toHaveCount(0);
    await expect(field).toBeVisible();
    expect(changes).toEqual(['town-enter', 'town-leave']);
});

test('a broken hall plan retries in town and the first command on the lookout works', async ({ page }) => {
    const { town, changes } = await visitTown(page, 3);
    await page.route('**/coast-landing/plans.json', route => route.fulfill({ json: [] }), { times: 1 });
    await town.getByRole('button', { name: 'Walk inside the hall' }).click();
    await expect(page.getByRole('button', { name: 'Return to town' })).toBeVisible();
    await page.getByRole('button', { name: 'Retry loading plans' }).click();
    const hall = page.locator('.coast-room-board');
    await expect(hall).toHaveAttribute('data-floor', '1');
    const climb = page.locator('.coast-room .coast-list').getByRole('button', { name: 'Climb to the lookout' });
    await expect(climb).toBeEnabled();
    // Act as soon as the next controls are published. A second Playwright
    // round trip can miss the gap before the old floor's passive cleanup.
    const label = await climb.evaluate(button => new Promise<string>(resolve => {
        const room = button.closest('.coast-room')!;
        const observer = new MutationObserver(() => {
            const descend = Array.from(room.querySelectorAll<HTMLButtonElement>('.coast-list button'))
                .find(control => control.textContent === 'Descend to the gate hall');
            if (!room.querySelector('[data-floor="2"]') || !descend) return;
            observer.disconnect();
            descend.click();
            resolve(descend.textContent ?? '');
        });
        observer.observe(room, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-floor'] });
        (button as HTMLButtonElement).click();
    }));
    expect(label).toBe('Descend to the gate hall');
    await expect(hall).toHaveAttribute('data-floor', '1');
    await expect(hall).toHaveAttribute('data-tile', '81');
    await page.getByRole('button', { name: 'Walk outside', exact: true }).click();
    await expect(town.getByRole('heading', { name: 'Pine Landing' })).toBeVisible();
    expect(changes).toEqual(['town-enter', 'town-enter']);
});


test('a changed clan closes the facility until the right town is confirmed again', async ({ page }) => {
    const { town, field, changes } = await visitTown(page, 2);
    const hospital = town.getByRole('button', { name: 'Enter Hospital', exact: true });
    await expect(hospital).toBeEnabled();
    await page.route('**/api/coast/landing', route => route.fulfill({ json: {
        ok: true, inTown: true, clan: 'Stone Reed',
        landing: { sector: 102, tier: 2, name: 'Reed Landing', status: 'active', town: ['hospital'], works: [] },
    } }), { times: 1 });
    await hospital.click();
    await expect(town.getByRole('status')).toContainText('This facility is closed');
    await expect(hospital).toHaveCount(0);
    await expect(field).toHaveCount(0);
    await town.getByRole('button', { name: 'Try again', exact: true }).click();
    await expect(town.getByRole('heading', { name: 'Pine Landing' })).toBeVisible();
    await expect(hospital).toBeEnabled();
    await town.getByRole('button', { name: 'Walk out to sector 102' }).click();
    await expect(field).toBeVisible();
    expect(changes).toEqual(['town-enter', 'town-enter', 'town-leave']);
});
