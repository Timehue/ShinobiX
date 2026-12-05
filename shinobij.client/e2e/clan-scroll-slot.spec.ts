import { expect, test, type Route } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';
import { CLAN_JUTSU_ID } from '../../shared/clan-jutsu';
import { CLAN_SPIRIT_SCROLL_ID } from '../../shared/clan-spirits';

test.beforeEach(({ browserName }) => {
    // Same reason as gathering-tool-loadout: WebKit's page.route drops boot
    // requests under load. Chromium covers every width (360 to 1366 px).
    test.skip(browserName !== 'chromium', 'The Scroll slot is checked at every width in Chromium.');
});

// The clan's scrolls (the Forbidden Scroll and the Summoning Contract) are worn
// in the inventory's Scroll slot, one at a time. They are not items, so the slot
// equips through the clan objective endpoint, shows the member's uses left of
// each (5 per clan win) and the days left on the grant, and overlaps no other
// slot at any width.
test('the clan scroll equips into its own inventory slot and shows its uses left', async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const save = uiAuditSave();
    save.currentSector = 0;
    let character: Record<string, unknown> = { ...save.character, clan: 'Ash Lotus', equipment: {}, tileCards: [] };
    save.character = character;
    const until = Date.now() + 12.5 * 86_400_000;
    const contractUntil = Date.now() + 20.5 * 86_400_000;
    const runtime = await installUiAuditRuntime(page, save);
    // Registered after the runtime, so it answers first. Mirrors api/clan/_clan-jutsu.ts.
    await page.route('**/api/clan/objective**', async (route: Route) => {
        const status = () => {
            const worn = (character.equipment as Record<string, string>).scroll ?? null;
            return { until, contractUntil, equipped: worn === CLAN_JUTSU_ID, worn, uses: { [CLAN_JUTSU_ID]: 3, [CLAN_SPIRIT_SCROLL_ID]: 5 } };
        };
        if (route.request().method() === 'GET') return route.fulfill({ json: { scroll: status() } });
        const { action, scrollId } = route.request().postDataJSON() as { action: string; scrollId?: string };
        const equipment = { ...(character.equipment as Record<string, string>) };
        if (action === 'scroll-equip') equipment.scroll = scrollId ?? CLAN_JUTSU_ID; else delete equipment.scroll;
        character = { ...character, equipment };
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(character, version);
        await route.fulfill({ json: { scroll: status(), character, _saveVersion: version } });
    });
    await expectUiAuditBoot(page, runtime, 'inventory');

    const loadout = page.locator('.inventory-equipped-panel');
    const scroll = loadout.getByRole('button', { name: /^Scroll equipment slot/ });
    await expect(scroll).toHaveAccessibleName(/holds Forbidden Scroll: Binding Circle \(3 uses\) and Summoning Contract \(5 uses\)\. Click to equip Forbidden Scroll/);
    await scroll.click();
    await expect(scroll).toHaveAccessibleName(/Binding Circle, 3 of 5 uses left for 13 days: its jutsu joins your party PvE fights\. Click to wear Summoning Contract instead/);
    await expect(scroll.locator('.equip-slot-count')).toHaveText('3/5');
    await expect(scroll.locator('img')).toBeVisible();

    // The slot sits inside the figure's box and overlaps no other slot.
    const boxes = await loadout.locator('.character-equip-slot').evaluateAll(slots => slots.map(slot => {
        const rect = slot.getBoundingClientRect();
        return { name: slot.getAttribute('aria-label') ?? '', left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    }));
    const layout = (await loadout.locator('.inventory-character-layout').boundingBox())!;
    const mine = boxes.find(box => box.name.startsWith('Scroll '))!;
    expect(mine.left).toBeGreaterThanOrEqual(layout.x - 1);
    expect(mine.right).toBeLessThanOrEqual(layout.x + layout.width + 1);
    for (const other of boxes.filter(box => box !== mine)) {
        const overlaps = mine.left < other.right && other.left < mine.right && mine.top < other.bottom && other.top < mine.bottom;
        expect(overlaps, `the Scroll slot overlaps ${other.name}`).toBe(false);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath('clan-scroll-slot.png') });

    // The slot holds one scroll: the next click swaps in the Summoning Contract.
    await scroll.click();
    await expect(scroll).toHaveAccessibleName(/Summoning Contract, 5 of 5 uses left for 21 days: you can call a clan spirit.*Click to take it off/);
    await expect(scroll.locator('.equip-slot-count')).toHaveText('5/5');
    expect(character.equipment).toEqual({ scroll: CLAN_SPIRIT_SCROLL_ID });

    await scroll.click();
    await expect(scroll).toHaveAccessibleName(/Click to equip Forbidden Scroll/);
    await expect(scroll.locator('img')).toHaveCount(0);
    expect(character.equipment).toEqual({});
    expect(errors).toEqual([]);
});
