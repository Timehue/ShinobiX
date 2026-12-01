import { expect, test, type Page } from '@playwright/test';
import { expectUiAuditBoot, installUiAuditRuntime } from './helpers/ui-audit-runtime';

// The suite runs with the device's Reduce Motion ON. This spec is about a player
// whose device setting is OFF, so it opts out.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

/** What the page believes about motion: the script answer, the lite class, and any stylesheet condition still waiting on the device. */
const motionState = (page: Page) => page.evaluate(() => {
    let waiting = 0;
    const walk = (rules: CSSRuleList) => {
        for (const rule of Array.from(rules) as Array<CSSRule & { media?: MediaList; cssRules?: CSSRuleList }>) {
            if (rule.media?.mediaText.includes('prefers-reduced-motion')) waiting += 1;
            if (rule.cssRules) walk(rule.cssRules);
        }
    };
    for (const sheet of Array.from(document.styleSheets)) { try { walk(sheet.cssRules); } catch { /* unreadable */ } }
    return {
        reduce: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        noPreference: window.matchMedia('(prefers-reduced-motion: no-preference)').matches,
        lite: document.documentElement.classList.contains('lite-fx'),
        waiting,
    };
});

async function openSettings(page: Page) {
    const desktop = page.locator('.right-menu-section--system');
    const mobileMenu = page.getByRole('button', { name: 'Menu', exact: true });
    await expect.poll(async () => await desktop.isVisible() || await mobileMenu.isVisible()).toBe(true);
    if (await desktop.isVisible()) await desktop.getByRole('button', { name: 'Settings', exact: true }).click();
    else {
        await mobileMenu.click();
        await page.locator('.mobile-menu-section').filter({ has: page.getByRole('heading', { name: 'System', exact: true }) })
            .getByRole('button', { name: 'Settings', exact: true }).click();
    }
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
}

test('Reduce motion in Settings turns on the reduced-motion presentation and survives a reload', async ({ page }) => {
    test.setTimeout(90_000);
    const runtime = await installUiAuditRuntime(page);
    await page.route('**/api/player/account-status', route => route.fulfill({ json: {
        ok: true, account: { name: 'auditninja', guest: false, google: false, hasPassword: true, socialLocked: false },
    } }));
    await page.route('**/api/player/account-deletion', route => route.fulfill({ json: { ok: true, name: 'auditninja', requestedAt: null, availableAt: null, serverNow: Date.now(), ready: false } }));
    await expectUiAuditBoot(page, runtime, 'profile');

    const before = await motionState(page);
    expect(before.reduce, 'the device setting is off in this spec').toBe(false);
    expect(before.waiting, 'the game ships reduced-motion rules to turn on').toBeGreaterThan(0);

    await openSettings(page);
    const toggle = page.getByRole('checkbox', { name: 'Reduce motion and effects', exact: true });
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await expect.poll(() => motionState(page)).toMatchObject({ reduce: true, noPreference: false, lite: true, waiting: 0 });

    // A reload keeps the screen (a hash-only goto would not change it), so wait for the shell itself.
    await page.reload();
    await page.locator('.app-shell').waitFor({ state: 'visible' });
    await expect.poll(() => motionState(page)).toMatchObject({ reduce: true, noPreference: false, lite: true, waiting: 0 });
    if (!await page.getByRole('heading', { name: 'Settings', exact: true }).isVisible()) await openSettings(page);
    await expect(toggle).toBeChecked();
    // A stylesheet that arrived with the Settings screen is covered too.
    expect((await motionState(page)).waiting).toBe(0);

    await toggle.uncheck();
    await expect.poll(async () => (await motionState(page)).reduce).toBe(false);
    expect((await motionState(page)).waiting, 'the original conditions are back').toBeGreaterThan(0);
});
