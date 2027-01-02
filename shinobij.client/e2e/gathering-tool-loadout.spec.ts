import { expect, test, type Route } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';
import { gatheringTool } from '../../shared/gathering-tools';

test.beforeEach(({ browserName }) => {
    // Chromium covers every width here (360, 390, 768 and 1366 px). WebKit's
    // page.route drops boot requests under load, which the page-error check
    // would report as a failure that has nothing to do with this layout.
    test.skip(browserName !== 'chromium', 'The loadout row is checked at every width in Chromium.');
});

// The pickaxe and fishing kunai live in the active loadout, on their own row
// under the feet, and still equip through the server-owned gathering endpoint.
test('gathering tools equip into their own row of the active loadout', async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const save = uiAuditSave();
    save.currentSector = 0;
    let character: Record<string, unknown> = {
        ...save.character, inventory: ['tool-golden-pickaxe'], itemStacks: [], tileCards: [],
        equipment: { fishingPole: 'tool-basic-fishing-pole' }, gatheringToolUses: { 'tool-basic-fishing-pole': 122 },
    };
    save.character = character;
    const runtime = await installUiAuditRuntime(page, save);
    // Registered after the runtime, so it answers first. Mirrors equipGatheringTool.
    await page.route('**/api/world/resource', async (route: Route) => {
        const body = route.request().postDataJSON() as { action: string; itemId: string; unequip?: boolean };
        const tool = gatheringTool(body.itemId)!;
        const equipment = { ...(character.equipment as Record<string, string>) };
        let inventory = (character.inventory as string[]).filter(id => id !== body.itemId);
        if (body.unequip) { delete equipment[tool.slot]; inventory = [...inventory, body.itemId]; }
        else { if (equipment[tool.slot]) inventory = [...inventory, equipment[tool.slot]]; equipment[tool.slot] = body.itemId; }
        character = { ...character, equipment, inventory };
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(character, version);
        await route.fulfill({ json: { ok: true, character, _saveVersion: version } });
    });
    await expectUiAuditBoot(page, runtime, 'inventory');

    await expect(page.getByRole('region', { name: 'Gathering equipment' })).toHaveCount(0);
    const loadout = page.locator('.inventory-equipped-panel');
    const fishing = loadout.getByRole('button', { name: /^Fishing equipment slot/ });
    const mining = loadout.getByRole('button', { name: /^Mining equipment slot/ });
    await expect(fishing).toHaveAccessibleName('Fishing equipment slot, equipped with Basic Fishing Kunai, 3 of 125 uses left');
    await expect(fishing.locator('.equip-slot-durability.low')).toHaveCount(1);
    await expect(mining).toHaveAccessibleName('Mining equipment slot, empty');
    const harvesting = loadout.getByRole('button', { name: /^Harvesting equipment slot/ });
    await expect(harvesting).toHaveAccessibleName('Harvesting equipment slot, empty');

    const felling = loadout.getByRole('button', { name: /^Felling equipment slot/ });
    await expect(felling).toHaveAccessibleName('Felling equipment slot, empty');

    // The tool row sits under the feet, inside the figure's box, and overlaps no other slot.
    // The harvest kama and the felling axe share the middle of that row, between the kunai and the pickaxe.
    const boxes = await loadout.locator('.character-equip-slot').evaluateAll(slots => slots.map(slot => {
        const rect = slot.getBoundingClientRect();
        return { name: slot.getAttribute('aria-label') ?? '', left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    }));
    const layout = (await loadout.locator('.inventory-character-layout').boundingBox())!;
    const feet = boxes.find(box => box.name.startsWith('Feet '))!;
    const tools = boxes.filter(box => /^(Fishing|Mining|Harvesting|Felling) /.test(box.name));
    expect(tools.map(tool => tool.name.split(' ')[0])).toEqual(['Fishing', 'Mining', 'Harvesting', 'Felling']);
    for (const tool of tools) {
        expect(tool.top).toBeGreaterThanOrEqual(feet.bottom);
        expect(tool.left).toBeGreaterThanOrEqual(layout.x - 1);
        expect(tool.right).toBeLessThanOrEqual(layout.x + layout.width + 1);
        expect(tool.bottom).toBeLessThanOrEqual(layout.y + layout.height + 1);
        for (const other of boxes.filter(box => box !== tool)) {
            const overlaps = tool.left < other.right && other.left < tool.right && tool.top < other.bottom && other.top < tool.bottom;
            expect(overlaps, `${tool.name} overlaps ${other.name}`).toBe(false);
        }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await expect(loadout.locator('.inventory-panel-count')).toHaveAttribute('aria-label', '1 of 18 equipment slots filled');
    await loadout.screenshot({ path: info.outputPath('gathering-tool-loadout.png') });

    // An empty tool slot filters the backpack to that tool, which then equips into it.
    await mining.click();
    await expect(page.locator('.slot-filter-bar')).toContainText('Showing Pickaxe items');
    await page.getByRole('button', { name: 'Inspect Golden Pickaxe', exact: true }).click();
    const golden = page.getByRole('dialog', { name: 'Golden Pickaxe item details' });
    await golden.getByRole('button', { name: 'Equip to Pickaxe', exact: true }).click();
    await expect(golden).toHaveCount(0);
    await expect(mining).toHaveAccessibleName('Mining equipment slot, equipped with Golden Pickaxe, never breaks');
    await expect(mining.locator('.equip-slot-durability')).toHaveCount(0);

    // A filled tool slot opens the tool, whose durability and Unequip still work.
    await fishing.click();
    const rod = page.getByRole('dialog', { name: 'Basic Fishing Kunai item details' });
    await expect(rod).toContainText('Durability: 3 / 125 uses remaining');
    await rod.getByRole('button', { name: 'Unequip', exact: true }).click();
    await expect(rod).toHaveCount(0);
    await expect(fishing).toHaveAccessibleName('Fishing equipment slot, empty');
    expect(character.equipment).toEqual({ pickaxe: 'tool-golden-pickaxe' });
    expect(errors).toEqual([]);
});

test('stack counts and gathering wear leave the slot names and tool art visible', async ({ page }) => {
    const save = uiAuditSave();
    save.currentSector = 0;
    save.character = {
        ...save.character,
        inventory: Array.from({ length: 101 }, () => 'thrown-shuriken'),
        itemStacks: [],
        equipment: { thrown: 'thrown-shuriken', kama: 'tool-basic-harvest-kama' },
        gatheringToolUses: { 'tool-basic-harvest-kama': 120 },
    };
    const runtime = await installUiAuditRuntime(page, save);
    await expectUiAuditBoot(page, runtime, 'inventory');
    const thrown = page.getByRole('button', { name: /^Thrown equipment slot/ });
    const harvest = page.getByRole('button', { name: /^Harvesting equipment slot/ });
    await expect(thrown.locator('.equip-slot-count')).toHaveText('×101');
    await expect(harvest.locator('.equip-slot-item-name')).toHaveText('Basic Harvest Kama');
    await expect(harvest.locator('.equip-slot-durability')).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    const stack = page.locator('.backpack-item').filter({ hasText: '×101' });
    await expect(stack.locator('.stack-count')).toBeVisible();
    const card = await stack.evaluate(el => {
        const rarity = el.querySelector('.backpack-item-rarity')!.getBoundingClientRect();
        const count = el.querySelector('.stack-count')!.getBoundingClientRect();
        const category = el.querySelector('.backpack-item-type')!;
        const labels = el.querySelectorAll('.backpack-item-rarity, .backpack-item-type, .stack-count, .backpack-item-action');
        return {
            separate: rarity.right <= count.left || rarity.bottom <= count.top,
            categoryFits: category.scrollHeight <= category.clientHeight + 1,
            badgeFits: rarity.height <= 26,
            readable: labels.length === 4 && Array.from(labels).every(label =>
                parseFloat(getComputedStyle(label).fontSize) >= 11 && label.scrollWidth <= label.clientWidth + 1),
        };
    });
    expect(card).toEqual({ separate: true, categoryFits: true, badgeFits: true, readable: true });

    for (const slot of [thrown, harvest]) {
        const layout = await slot.evaluate(button => {
            const box = (selector: string) => button.querySelector(selector)!.getBoundingClientRect();
            const label = button.querySelector('.equip-slot-label')!;
            const text = document.createRange();
            text.selectNodeContents(label);
            const bounds = button.getBoundingClientRect();
            const title = text.getBoundingClientRect();
            const center = button.querySelector('.equip-slot-count')?.getBoundingClientRect() ?? box('img');
            const name = box('.equip-slot-item-name');
            const bar = button.querySelector('.equip-slot-durability');
            return {
                titleInside: title.left >= bounds.left && title.right <= bounds.right,
                readableLabel: parseFloat(getComputedStyle(label).fontSize) >= 11,
                labelClear: box('.equip-slot-label').bottom <= center.top + 1,
                nameClear: center.bottom <= name.top + 1,
                wearClear: name.bottom <= (bar?.getBoundingClientRect().top ?? bounds.bottom) + 1,
            };
        });
        expect(layout).toEqual({
            titleInside: true, readableLabel: true, labelClear: true, nameClear: true, wearClear: true,
        });
    }
});
