import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

function contractSave(firstContract: Record<string, unknown>): ReturnType<typeof uiAuditSave> & {
    character: Record<string, unknown> & { firstContract: Record<string, unknown> };
} {
    const save = uiAuditSave();
    return { ...save, currentSector: 0, character: { ...save.character, level: 2, rankTitle: 'Academy Student', firstContract, academyVow: 'unbound' } };
}
const offered = () => ({ version: 1, offeredAt: Date.now(), source: 'skip' });

test('first contract is optional, accessible, responsive and survives a failed route save', async ({ page }, testInfo) => {
    test.setTimeout(90_000); // includes axe, keyboard traversal, a failed request and a reload on every engine
    const save = contractSave(offered());
    const runtime = await installUiAuditRuntime(page, save);
    let rejectNext = true;
    await page.route('**/api/player/academy-narrative', async (route) => {
        if (rejectNext) { rejectNext = false; return route.fulfill({ status: 503, json: { error: 'Connection interrupted. Try again.' } }); }
        const latest = runtime.lastCommit();
        const current = latest ? JSON.parse(latest.postedState).character : save.character;
        const action = route.request().postDataJSON().action as string;
        expect(['combat', 'discovery', 'companion']).toContain(action);
        // This fixture tests presentation/retry/version adoption. The real
        // authority rules are exercised by the shared and built-Express suites.
        const character = { ...current, firstContract: { ...current.firstContract, route: action, selectedAt: Date.now() } };
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(character, version);
        return route.fulfill({ json: { ok: true, action, replayed: false, character, _saveVersion: version } });
    });
    await expectUiAuditBoot(page, runtime, 'village');
    const journal = page.getByRole('dialog', { name: 'First Contract field journal' });
    await expect(journal).toHaveCount(0);
    const trigger = page.locator('.fc-ribbon').getByRole('button', { name: /View assignments/ });
    await trigger.click();
    await expect(journal).toBeVisible();
    await expect(journal.getByRole('heading', { name: 'Your legend starts here.' })).toBeVisible();
    await expect(journal.locator('.fc-route-art')).toHaveCount(3);
    await expect.poll(() => journal.locator('.fc-route-art').evaluateAll((images) => images.every((image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0))).toBe(true);
    await expect(journal.getByRole('button', { name: /Discovery Beyond the village gate/ })).toBeDisabled();
    await expect(journal.getByRole('button', { name: /Companion needed/ })).toBeDisabled();
    await expect(journal.getByRole('button', { name: /Companion needed/ })).toHaveCSS('opacity', '1');
    const viewport = page.viewportSize();
    if (viewport && viewport.width >= 1100 && viewport.height >= 768) {
        await expect(journal.getByRole('button', { name: /Two-minute refresher/ })).toBeInViewport({ ratio: 1 });
    }
    await journal.getByRole('button', { name: /Two-minute refresher/ }).click();
    await expect(journal.getByText('Prepare.', { exact: true })).toBeVisible();
    await journal.locator('.fc-journal-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await expect(journal.getByRole('button', { name: 'Close field journal' })).toBeInViewport({ ratio: 1 });
    expect(await journal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    const audit = await new AxeBuilder({ page }).include('.fc-journal').analyze();
    expect(audit.violations).toEqual([]);
    await journal.getByRole('button', { name: /Two-minute refresher/ }).click();
    await journal.locator('.fc-journal-scroll').evaluate((el) => { el.scrollTop = 0; });
    await page.screenshot({ path: testInfo.outputPath('first-contract-routes.png') });
    await journal.getByRole('button', { name: 'Close field journal' }).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(journal.getByRole('button', { name: /Two-minute refresher/ })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(journal.getByRole('button', { name: 'Close field journal' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(journal).toHaveCount(0);
    await expect(trigger).toBeFocused();
    const railTrigger = page.locator('.fc-rail');
    if (await railTrigger.isVisible()) {
        await railTrigger.click();
        await expect(journal).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(journal).toHaveCount(0);
        await expect(railTrigger).toBeFocused();
    }
    await trigger.click();
    await journal.getByRole('button', { name: /Combat Prove your technique/ }).click();
    await expect(journal.getByRole('alert')).toHaveText('Connection interrupted. Try again.');
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'village');
    await journal.getByRole('button', { name: /Combat Prove your technique/ }).click();
    await expect(journal).toHaveCount(0);
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'missions');
    await expect(page.getByRole('heading', { name: 'Mission Hall', exact: true })).toBeVisible();
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('.fc-ribbon')).toContainText('Prove your technique');
    await page.locator('.fc-ribbon').getByRole('button').click();
    await expect(journal.getByRole('button', { name: 'Open Mission Hall' })).toBeVisible();
    await expect(journal.locator('.fc-routes')).toHaveCount(0);
});

test('a saved first-step completion reopens the guide with step one grayed out and step two unlocked', async ({ page }) => {
    test.setTimeout(90_000);
    const save = contractSave({
        ...offered(), route: 'combat', completedRoutes: ['combat'],
        selectedAt: Date.now() - 60_000, completedAt: Date.now(), evidence: { kind: 'combat-claim' },
    });
    // A real Academy graduate can now get the level-5+ daily notice:
    // claiming Combat ends today's automatic first-session hold.
    Object.assign(save.character, { level: 10, element: 'Fire' });
    Object.assign(save.character.firstContract, { source: 'academy' });
    const runtime = await installUiAuditRuntime(page, save, true);
    await page.route('**/api/player/academy-narrative', async (request) => {
        expect(request.request().postDataJSON().action).toBe('discovery');
        const character = {
            ...save.character,
            firstContract: { ...save.character.firstContract, route: 'discovery', selectedAt: Date.now(), completedAt: undefined, evidence: undefined },
        };
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(character, version);
        await request.fulfill({ json: { ok: true, action: 'discovery', replayed: false, character, _saveVersion: version } });
    });
    await expectUiAuditBoot(page, runtime, 'village');
    const journal = page.getByRole('dialog', { name: 'First Contract field journal' });
    await expect(journal).toBeVisible();
    const briefing = page.getByRole('dialog', { name: 'Daily Briefing' });
    // Check its DOM too, not just its accessible role: the regression had
    // a visible journal which the briefing had made inert.
    await expect(page.locator('.daily-briefing-modal-shell')).toHaveCount(0);
    await expect(journal.getByRole('button', { name: 'Close field journal' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(journal.getByRole('button', { name: /Discovery Beyond the village gate/ })).toBeFocused();
    await expect(journal).toContainText('Step 1 of 3 complete');
    await expect(journal.getByRole('button', { name: /Combat Prove your technique/ })).toBeDisabled();
    await expect(journal.getByRole('button', { name: /Discovery Beyond the village gate/ })).toBeEnabled();
    await journal.getByRole('button', { name: /Discovery Beyond the village gate/ }).click();
    await expect(journal).toHaveCount(0);
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'worldMap');
    await expect(briefing).toBeVisible();
    await expect(briefing.getByRole('button', { name: /claim/i }).first()).toBeVisible();
    await briefing.getByRole('button', { name: 'Close briefing' }).click();
    await expect(briefing).toHaveCount(0);
});

test('a saved second-step completion grays out steps one and two and unlocks the companion assignment', async ({ page }) => {
    test.setTimeout(90_000);
    const save = contractSave({
        ...offered(), route: 'discovery', completedRoutes: ['combat', 'discovery'],
        selectedAt: Date.now() - 60_000, completedAt: Date.now(), evidence: { kind: 'field-explore', sector: 4 },
    });
    save.character.pets = [{
        id: 'step-companion', name: 'Rill', rarity: 'standard', level: 1, xp: 0, maxLevel: 100,
        hp: 100, attack: 20, defense: 20, speed: 20, jutsus: [], unlockedForPve: true,
    }];
    const runtime = await installUiAuditRuntime(page, save);
    await page.route('**/api/player/academy-narrative', async (route) => {
        expect(route.request().postDataJSON().action).toBe('companion');
        const character = {
            ...save.character,
            firstContract: { ...save.character.firstContract, route: 'companion', selectedAt: Date.now(), completedAt: undefined, evidence: undefined },
        };
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(character, version);
        await route.fulfill({ json: { ok: true, action: 'companion', replayed: false, character, _saveVersion: version } });
    });
    await expectUiAuditBoot(page, runtime, 'village');
    const journal = page.getByRole('dialog', { name: 'First Contract field journal' });
    await expect(journal).toBeVisible();
    await expect(journal).toContainText('Step 2 of 3 complete');
    await expect(journal.getByRole('button', { name: /Combat Prove your technique/ })).toBeDisabled();
    await expect(journal.getByRole('button', { name: /Discovery Beyond the village gate/ })).toBeDisabled();
    await expect(journal.getByRole('button', { name: /A moment for your companion/ })).toBeEnabled();
    await journal.getByRole('button', { name: /A moment for your companion/ }).click();
    await expect(journal).toHaveCount(0);
    await expect(page.locator('.app-shell')).toHaveAttribute('data-screen', 'pets');
});

test('a saved completion shows a factual recap and the player’s vow, never a new payout', async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const save = contractSave({ ...offered(), route: 'discovery', selectedAt: Date.now(), completedAt: Date.now(), evidence: { kind: 'field-explore', sector: 4 } });
    const runtime = await installUiAuditRuntime(page, { ...save, activeTraining: { label: 'Training', stat: 'strength', endsAt: Date.now() - 1000, xp: 0, statGain: 1, staminaCost: 0 } });
    await expectUiAuditBoot(page, runtime, 'village');
    await page.locator('.fc-ribbon').getByRole('button', { name: 'Read your entry' }).click();
    const journal = page.getByRole('dialog', { name: 'First Contract field journal' });
    await expect(journal).toContainText('You explored a field tile beyond the village.');
    await expect(journal).toContainText('Field record: Sector 4.');
    await expect(journal).toContainText('Your answer to Shiranui');
    await expect(journal).not.toContainText('bonus reward');
    await page.screenshot({ path: testInfo.outputPath('first-contract-recap.png') });
});

test('return handoff appears on a later UTC day and stays off the Arena gateway', async ({ page }) => {
    test.setTimeout(90_000);
    const save = contractSave({ ...offered(), route: 'combat', completedAt: Date.now() - 86_400_000, acknowledgedAt: Date.now() - 86_400_000, evidence: { kind: 'combat-claim' } });
    const runtime = await installUiAuditRuntime(page, save);
    await expectUiAuditBoot(page, runtime, 'village');
    await page.locator('.fc-ribbon').getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('heading', { name: 'Welcome back to the road.' })).toBeVisible();
    await page.getByRole('button', { name: 'Close field journal' }).click();
    // Arena lobbies are restorable, but deliberately not hash-deep-linkable.
    // Restore through the real last-screen contract on a fresh document.
    await page.addInitScript(() => {
        // The account-scoped trail is authoritative over the legacy breadcrumb.
        // Seed that real restore path and discard the just-closed village visit.
        sessionStorage.removeItem('navigation.v1:auditninja');
        localStorage.setItem('navigation.v1:auditninja:screen', 'battleArena');
        localStorage.setItem('lastScreen.owner.v1', 'auditninja');
        localStorage.setItem('lastScreen.v1', 'battleArena');
    });
    await page.goto('/?first-contract-arena-check=1#/battleArena', { waitUntil: 'domcontentloaded' });
    await page.locator('.app-shell[data-screen="battleArena"]').waitFor({ state: 'visible' });
    await expect(page.locator('.fc-ribbon')).toHaveCount(0);
    await expect(page.locator('.fc-journal')).toHaveCount(0);
});
