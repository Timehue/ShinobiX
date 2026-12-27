import { expect, test, type Locator, type Page } from '@playwright/test';
import { visiblePageSize } from './helpers/visible-page-size';

/*
 * Gear schematics at the Crafter (owner rulings 2026-12-23). Rare gear and
 * above is built from a schematic, materials and a fee; the server rolls the
 * result and every roll is kept. The screen names only the schematic, the armor
 * piece and the Stat Seal's stat. The real roll, spend and replay are proven by
 * api/craft/_schematic.test.ts; this mocks the endpoint's contract.
 */

type Body = { playerName: string; schematicId: string; slot?: string; stat?: string; requestId: string };

async function setup(page: Page, options: { ryo?: number; fail?: boolean; replayed?: boolean } = {}) {
    const requests: Body[] = [];
    await page.route('**/api/**', async route => {
        if (new URL(route.request().url()).pathname !== '/api/craft/schematic') {
            return route.fulfill({ json: { ok: true, bloodlines: [], images: {}, wars: [] } });
        }
        const body = route.request().postDataJSON() as Body;
        requests.push(body);
        if (options.fail) return route.fulfill({ status: 409, json: { error: 'You are short on Pristine Timber.' } });
        const weapon = body.schematicId.includes('-weapon');
        const item = weapon
            ? { id: 'forged-legendary-weapon-1234567890abcdef1234567890abcdef', name: 'Elderbranch Katana', lookId: 'elderbranch-katana',
                slot: 'hand', rarity: 'legendary', levelReq: 65, cost: 0, description: 'Built from a schematic.',
                weaponEffect: 'Absorb', weaponEffectValue: 31, weaponEp: 22, weaponRange: 4, weaponCooldown: 5,
                bonuses: { [body.stat ?? 'ninjutsuOffense']: 131 } }
            : body.slot !== 'hand' ? { id: 'forged-rare-armor-1234567890abcdef1234567890abcdef', name: 'Iron Kabuto', lookId: 'iron-kabuto',
                slot: body.slot, rarity: 'rare', levelReq: 30, cost: 0, description: 'Built from a schematic.',
                armorQuality: 'Rare', armorReduction: 0.055, bonuses: { ninjutsuDefense: 21 } }
            : { id: 'forged-rare-armor-1234567890abcdef1234567890abcdef', name: 'Rare Handwraps', lookId: 'rare-gloves',
                slot: body.slot, rarity: 'rare', levelReq: 30, cost: 0, description: 'Built from a schematic.', weaponCooldown: 5,
                bonuses: { taijutsuOffense: 52, taijutsuDefense: 21 } };
        const state = JSON.parse((await page.getByTestId('forge-state').textContent())!);
        const spent: Record<string, number> = { [body.schematicId]: 1, ...(body.stat ? { 'schematic-stat-seal': 1 } : {}) };
        const character = { ...state.character, ryo: state.character.ryo - (weapon ? 140_000 : 24_000), inventory: [...state.character.inventory, item.id],
            itemStacks: state.character.itemStacks.map((stack: { itemId: string; count: number }) => ({ ...stack, count: stack.count - (spent[stack.itemId] ?? 0) })) };
        return route.fulfill({ json: { ok: true, replayed: options.replayed ?? false, item, character, _saveVersion: state.saveVersion + 1 } });
    });
    await page.goto(`/e2e/fixtures/named-forge.html?schematics=1&ryo=${options.ryo ?? 500_000}`);
    await expect(page.getByRole('dialog', { name: 'Crafter', exact: true })).toBeVisible();
    return requests;
}

const choice = (card: Locator, legend: string) => card.getByRole('group', { name: legend });
const tab = (page: Page, name: 'Weapons' | 'Armor') => page.locator('.cf-tabs').getByRole('button', { name, exact: true }).click();

test('each weapon tier shows its price, materials and exact odds, and what blocks a build', async ({ page }, testInfo) => {
    await setup(page);
    await tab(page, 'Weapons');
    const forge = page.getByTestId('schematic-forge-weapon');
    await expect(forge.locator('[data-testid^="schematic-card-"]')).toHaveCount(4);

    const legendary = forge.getByTestId('schematic-card-legendary');
    await expect(legendary).toContainText('140,000 ryo');
    for (const material of ['Pristine Iron Sand', 'Timber', 'Binding Fiber', 'Forge fuel', 'relic']) await expect(legendary).toContainText(material);
    await expect(choice(legendary, 'Schematic')).toContainText('Basic ×2');
    await expect(choice(legendary, 'Schematic')).toContainText('Inscribed: Absorb ×1');
    await legendary.getByText('Roll odds').click();
    for (const effect of ['Absorb', 'Reflect', 'Shield', 'Life Steal']) await expect(legendary.locator('details')).toContainText(effect);
    await expect(legendary.locator('details')).toContainText('25%');
    await expect(legendary.getByRole('button', { name: 'Build', exact: true })).toBeEnabled();

    // No rare weapon schematic is held, so that card cannot build.
    await expect(forge.getByTestId('schematic-card-rare').getByRole('button', { name: 'No schematic' })).toBeDisabled();
    await expect(forge.getByTestId('schematic-card-rare')).toContainText('You hold none.');
    // With nothing to build, the card offers no choices.
    await expect(forge.getByTestId('schematic-card-rare').getByRole('radio')).toHaveCount(0);

    // The cards stay inside the dialog at every project's width.
    const viewport = await visiblePageSize(page);
    for (const card of await forge.locator('[data-testid^="schematic-card-"]').all()) {
        const box = (await card.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
    }
    await legendary.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('schematic-weapons.png') });
});

test('a weapon build sends only the schematic and the Stat Seal stat, and keeps the roll', async ({ page }, testInfo) => {
    const requests = await setup(page);
    await tab(page, 'Weapons');
    const legendary = page.getByTestId('schematic-card-legendary');
    await choice(legendary, 'Schematic').getByRole('radio', { name: 'Inscribed: Absorb' }).check();
    await expect(legendary).toContainText('You hold 2.');
    await choice(legendary, 'Stat').getByRole('radio', { name: 'Taijutsu' }).check();
    await legendary.getByRole('button', { name: 'Build', exact: true }).click();

    const result = page.getByTestId('schematic-result');
    await expect(result).toContainText('Elderbranch Katana');
    await expect(result).toContainText('Legendary weapon, level 65');
    await expect(result).toContainText('Absorb 31%');
    await expect(result).toContainText('Taijutsu offense +131');
    await expect(result.locator('img')).toHaveAttribute('src', /elderbranch/i);
    // The result comes to the player, however far down the pressed card was.
    await expect(result).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath('schematic-built.png') });

    expect(requests).toHaveLength(1);
    expect(Object.keys(requests[0]).sort()).toEqual(['playerName', 'requestId', 'schematicId', 'stat']);
    expect(requests[0]).toMatchObject({ schematicId: 'schematic-legendary-weapon-absorb', stat: 'taijutsuOffense' });
    expect(requests[0].requestId).toMatch(/^[A-Za-z0-9]{16,96}$/);

    const { character, saveVersion } = JSON.parse((await page.getByTestId('forge-state').textContent())!);
    expect(saveVersion).toBe(2);
    expect(character.ryo).toBe(360_000);
    expect(character.inventory).toEqual(['forged-legendary-weapon-1234567890abcdef1234567890abcdef']);
    expect(character.itemStacks).toContainEqual({ itemId: 'schematic-legendary-weapon-absorb', count: 0 });
    expect(character.itemStacks).toContainEqual({ itemId: 'schematic-stat-seal', count: 1 });
    // The Inscribed one is spent: the picker falls back to the basic schematics.
    await expect(choice(legendary, 'Schematic')).not.toContainText('Inscribed');
});

test('rare armor builds every slot, gloves included, and names the piece', async ({ page }) => {
    const requests = await setup(page);
    await tab(page, 'Armor');
    const forge = page.getByTestId('schematic-forge-armor');
    // Armor stops at legendary.
    await expect(forge.locator('[data-testid^="schematic-card-"]')).toHaveCount(3);
    const rare = forge.getByTestId('schematic-card-rare');
    const piece = choice(rare, 'Piece');
    await expect(piece.locator('label')).toHaveText(['Head', 'Body', 'Waist', 'Legs', 'Feet', 'Gloves']);
    await piece.getByRole('radio', { name: 'Gloves' }).check();
    await rare.getByRole('button', { name: 'Build', exact: true }).click();
    await expect(page.getByTestId('schematic-result')).toContainText('Rare Handwraps');
    expect(requests).toHaveLength(1);
    expect(Object.keys(requests[0]).sort()).toEqual(['playerName', 'requestId', 'schematicId', 'slot']);
    expect(requests[0]).toMatchObject({ schematicId: 'schematic-rare-armor', slot: 'hand' });
    // The only rare armor schematic is spent.
    await expect(rare.getByRole('button', { name: 'No schematic' })).toBeDisabled();
});

test('a built armor piece shows its rolled protection as a percent', async ({ page }) => {
    await setup(page);
    await tab(page, 'Armor');
    const rare = page.getByTestId('schematic-card-rare');
    await choice(rare, 'Piece').getByRole('radio', { name: 'Head' }).check();
    await rare.getByRole('button', { name: 'Build', exact: true }).click();
    await expect(page.getByTestId('schematic-result')).toContainText('Iron Kabuto');
    await expect(page.getByTestId('schematic-result')).toContainText('Protection 5.5%');
});

test('a build recovered from a lost reply says nothing new was spent', async ({ page }) => {
    await setup(page, { replayed: true });
    await tab(page, 'Weapons');
    await page.getByTestId('schematic-card-legendary').getByRole('button', { name: 'Build', exact: true }).click();
    await expect(page.getByTestId('schematic-result')).toContainText('Elderbranch Katana');
    await expect(page.getByTestId('schematic-replayed')).toHaveText('Your last build had already made this piece. Nothing was spent this time.');
});

test('the fee gates a build, and a refusal is shown without spending', async ({ page }) => {
    const poor = await setup(page, { ryo: 100 });
    await tab(page, 'Weapons');
    await expect(page.getByTestId('schematic-card-legendary').getByRole('button', { name: 'Not enough ryo' })).toBeDisabled();
    expect(poor).toEqual([]);

    const requests = await setup(page, { fail: true });
    await tab(page, 'Weapons');
    await page.getByTestId('schematic-card-legendary').getByRole('button', { name: 'Build', exact: true }).click();
    await expect(page.getByTestId('schematic-error')).toHaveText('You are short on Pristine Timber.');
    await expect(page.getByTestId('schematic-result')).toHaveCount(0);
    expect(requests).toHaveLength(1);
    const { character, saveVersion } = JSON.parse((await page.getByTestId('forge-state').textContent())!);
    expect(saveVersion).toBe(1);
    expect(character.ryo).toBe(500_000);
});
