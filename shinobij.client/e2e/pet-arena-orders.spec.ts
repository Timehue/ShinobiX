import { expect, test } from '@playwright/test';
import { createRequire } from 'node:module';
import { installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

const load = createRequire(import.meta.url);
const { createOwnedPet }: typeof import('../../api/pet/_owned-pet') = load('../../dist/api/pet/_owned-pet.js');
const { chooseArenaPets, sealArenaTeam }: typeof import('../../api/_pet-tactics/arena-showdown') = load('../../dist/api/_pet-tactics/arena-showdown.js');
const { createArenaSession, joinArenaSession, lockTacticsLeads, tacticsView }: typeof import('../../api/_pet-tactics/session') =
    load('../../dist/api/_pet-tactics/session.js');

function team(side: string, ids: string[]) {
    const pets = ids.map(template => ({
        ...createOwnedPet(template, { origin: 'wild', instanceId: side + '-' + template, trait: 'Loyal', secureInt: low => low }),
        level: 50,
    }));
    const owned = ids.map(template => side + '-' + template);
    return chooseArenaPets({ pets, activePetId: owned[0], activePetId2v2: owned[1] }, owned);
}

test('2v2 landscape orders leave room for move names, Cover and Undo', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 568, height: 320 });
    const pets = team('rill', ['standard-0', 'standard-3', 'rare-21', 'rare-3']);
    const opponents = team('away', ['rare-40', 'rare-4', 'standard-34', 'rare-14']);
    const save = uiAuditSave();
    save.character = { ...save.character, name: 'RILL', level: 50, pets, activePetId: pets[0].id, activePetId2v2: pets[1].id };
    await installUiAuditRuntime(page, save, false, 'RILL');
    await page.addInitScript(() => {
        localStorage.setItem('navigation.v1:rill:screen', 'petArena');
        sessionStorage.setItem('navigation.v1:rill', JSON.stringify({ screen: 'petArena', trail: ['pets', 'petArena'] }));
    });
    const room = createArenaSession('landscape-orders', 'RILL', sealArenaTeam(pets, 'a'), 7925, Date.now());
    joinArenaSession(room, 'Sparring team', sealArenaTeam(opponents, 'b'), Date.now());
    for (const seat of ['a', 'b'] as const) lockTacticsLeads(room, seat, [0, 1], Date.now());
    await page.route('**/api/pet/tactics*', async route => {
        const { action } = route.request().postDataJSON();
        const json = action === 'invitations' ? { invitations: [] } : tacticsView(room, 'a', Date.now());
        await route.fulfill({ json });
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const entry = page.locator('button.pet-arena-destination.is-live');
    const orders = page.getByRole('region', { name: 'Battle commands' });
    await expect(entry.or(orders).first()).toBeVisible({ timeout: 45_000 });
    if (!await orders.count()) await entry.click();
    await expect(orders).toBeVisible({ timeout: 30_000 });
    const labels = orders.locator('.showdown-tech-pill .showdown-menu-label');
    await expect(labels.first()).toBeAttached();
    await page.evaluate(() => document.fonts.ready);
    // The text can be zero pixels wide even when the button itself is visible.
    const widths = await labels.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().width));
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(80);
    const stances = orders.locator('button.showdown-stance-chip');
    await expect(stances).toHaveCount(4);
    const sizes = await stances.evaluateAll(nodes => nodes.map(node => {
        const { width, height } = node.getBoundingClientRect();
        return Math.min(width, height);
    }));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44);
    const cover = stances.filter({ hasText: 'Cover' });
    await cover.click();
    await orders.getByRole('button', { name: /Undo Cover/ }).click();
    await expect(cover).toBeEnabled();
});
