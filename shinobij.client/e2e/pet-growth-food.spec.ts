import { expect, test } from '@playwright/test';
import { STARTER_PETS } from '../src/data/starter-pets';
import { normalizePetGrowth } from '../src/lib/pet-balance';
import { emptyPetGrowthAllocation } from '../src/lib/pet-balance';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test('growth specializes beyond five with rounded previews, persisted investment and free refunds', async ({ page }, testInfo) => {
    const save = uiAuditSave();
    let pet = normalizePetGrowth({ ...STARTER_PETS[0].pet, trait: 'Lucky', level: 10, xp: 50, growthVersion: 2, growthAllocation: emptyPetGrowthAllocation(), growthBaseStats: { hp: 320, attack: 40, defense: 28, speed: 30 } });
    save.character = { ...save.character, pets: [pet], activePetId: pet.id };
    const runtime = await installUiAuditRuntime(page, save);
    await page.route('**/api/pet/progress', async route => {
        if (route.request().method() === 'GET') return route.fulfill({ json: { prodigy: { owned: false, available: false } } });
        const body = route.request().postDataJSON();
        pet = normalizePetGrowth({ ...pet, growthAllocation: body.action === 'reset-growth' ? emptyPetGrowthAllocation() : body.allocation });
        save.character = { ...save.character, pets: [pet] };
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(save.character, version);
        await route.fulfill({ json: { ok: true, action: body.action, pet, character: save.character, _saveVersion: version } });
    });
    await expectUiAuditBoot(page, runtime, 'pets');
    const openGrowth = () => page.getByRole('navigation', { name: 'Pet Yard activities' }).getByRole('button', { name: /Growth & training/ }).click();
    await openGrowth();
    await expect(page.getByText('27 unspent / 27 earned points')).toBeVisible();
    // Exercise all 27 real button activations through keyboard input. Repeating
    // pointer geometry stabilization for every point dominates slow WebKit runs.
    const addPower = page.getByRole('button', { name: 'Add Power point', exact: true });
    for (let i = 0; i < 27; i++) await addPower.press('Enter');
    await expect(page.getByText('ATTACK: 43 → 52 (+9)', { exact: true })).toBeVisible();
    await expect(page.getByText('0 unspent / 27 earned points')).toBeVisible();
    await page.locator('.pet-evolve-panel').first().screenshot({ path: testInfo.outputPath('growth-specialization-preview.png') });
    await page.getByRole('button', { name: 'Commit build', exact: true }).click();
    await expect(page.getByText(/27 points invested; 0 staged/)).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.app-shell[data-screen="pets"]')).toBeVisible();
    await openGrowth();
    await expect(page.getByLabel('Power points', { exact: true })).toHaveText('27');
    await page.getByRole('button', { name: 'Respec', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Respec', exact: true }).click();
    await expect(page.getByText('27 unspent / 27 earned points')).toBeVisible();
    await expect(page.getByText(/currently has no combat effect for adventure summons/)).toBeVisible();
    await page.locator('.pet-evolve-panel').first().screenshot({ path: testInfo.outputPath('growth-preview.png') });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    expect(overflow).toBe(false);
});

test('feeding displays the shared allowance, keeps stack counts and leaves no-XP care available', async ({ page }, testInfo) => {
    await page.addInitScript(() => Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true }));
    const save = uiAuditSave();
    const today = Math.floor(Date.now() / 86400000);
    let pet = normalizePetGrowth({ ...STARTER_PETS[0].pet, level: 50, happiness: 60, foodXpDay: today, foodXpUsed: 1900 });
    save.character = { ...save.character, pets: [pet], activePetId: pet.id, inventory: [], itemStacks: [{ itemId: 'pet-treat', count: 12 }, { itemId: 'golden-apple', count: 3 }] };
    const runtime = await installUiAuditRuntime(page, save);
    await page.route('**/api/pet/progress', async route => {
        if (route.request().method() === 'GET') return route.fulfill({ json: { prodigy: { owned: false, available: false } } });
        const body = route.request().postDataJSON();
        expect(body.action).toBe('feed'); expect(body.itemId).toBe('pet-treat'); expect(body.requestId).toMatch(/^[A-Za-z0-9_-]{16,80}$/);
        pet = { ...pet, foodXpUsed: 2000, xp: pet.xp + 100 };
        save.character = { ...save.character, pets: [pet], itemStacks: [{ itemId: 'pet-treat', count: 11 }, { itemId: 'golden-apple', count: 3 }] };
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(save.character, version);
        await route.fulfill({ json: { ok: true, action: body.action, requestId: body.requestId, replayed: false, pet, character: save.character, _saveVersion: version } });
    });
    await expectUiAuditBoot(page, runtime, 'pets');
    const foods = page.locator('.pet-feed-grid');
    await expect(page.getByText(/100 \/ 2,000 food XP remaining/)).toBeVisible();
    await expect(foods.getByRole('button', { name: /Golden Apple/ })).toBeDisabled();
    await foods.getByRole('button', { name: /^Treats / }).click();
    await expect(page.getByText(/0 \/ 2,000 food XP remaining/)).toBeVisible();
    await expect(foods.getByRole('button', { name: /^Treats / })).toBeDisabled();
    await expect(page.getByRole('button', { name: /^Pet \+/ })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Care with 1 Treat (+10 happiness, no XP)', exact: true })).toBeEnabled();
    await expect(page.getByText(/Petting is happiness care only \(\+0 XP\)/)).toBeVisible();
    await expect(foods.getByRole('button', { name: /Golden Apple/ })).toContainText('3');
    await page.locator('.pet-feed-panel').screenshot({ path: testInfo.outputPath('food-allowance.png') });
});

test('training includes mastery and morale and then displays the amount sealed by the server', async ({ page }) => {
    const save = uiAuditSave();
    const pet = normalizePetGrowth({ ...STARTER_PETS[0].pet, trait: 'Lucky', level: 10, xp: 0, happiness: 100 });
    save.character = { ...save.character, pets: [pet], activePetId: pet.id, profession: 'petTamer', masterySpec: { 'train-xp': 3 } };
    const runtime = await installUiAuditRuntime(page, save);
    await page.route('**/api/village/war-debuff?*', route => route.fulfill({
        json: { warLossDebuffUntil: Date.now() + 3_600_000 },
    }));
    const starts: unknown[] = [];
    await page.route('**/api/pet/progress', async route => {
        if (route.request().method() === 'GET') return route.fulfill({ json: { prodigy: { available: false } } });
        const body = route.request().postDataJSON();
        starts.push(body);
        // The rally ended between the estimate and the server accepting the timer.
        const trained = { ...pet, training: { type: 'bond', endsAt: Date.now() + 12_000_000, durationMs: 14_400_000, sealedXp: 543 } };
        save.character = { ...save.character, pets: [trained] };
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(save.character, version);
        return route.fulfill({ json: { ok: true, action: body.action, pet: trained, character: save.character, _saveVersion: version } });
    });
    await expectUiAuditBoot(page, runtime, 'pets');
    await page.getByRole('navigation', { name: 'Pet Yard activities' }).getByRole('button', { name: /Growth & training/ }).click();
    const panel = page.locator('.pet-training-panel');
    await expect(panel).toContainText('Estimated +45 XP');
    await panel.getByLabel('Duration', { exact: true }).selectOption('14400000');
    await expect(panel).toContainText('Estimated +597 XP');
    await panel.getByRole('button', { name: 'Start training', exact: true }).click();
    await expect(panel.locator('.training-in-progress')).toContainText('543 XP');
    await expect(panel).not.toContainText('597 XP');
    expect(starts).toEqual([expect.objectContaining({ action: 'start-training', petId: pet.id, focus: 'bond', durationMs: 14_400_000 })]);
});

test('a spent PvE piece can be cleared and replaced by another owned copy', async ({ page }) => {
    const save = uiAuditSave();
    const itemId = 'pve-frenzy-claw';
    const pet = normalizePetGrowth({ ...STARTER_PETS[0].pet, level: 30, loadout: { pve: itemId, pveDurability: 0 } });
    save.character = { ...save.character, pets: [pet], activePetId: pet.id, itemStacks: [{ itemId, count: 1 }] };
    const runtime = await installUiAuditRuntime(page, save);
    const changes: string[] = [];
    await page.route('**/api/pet/progress', async route => {
        if (route.request().method() === 'GET') return route.fulfill({ json: { prodigy: { available: false } } });
        const body = route.request().postDataJSON();
        changes.push(body.slot + '/' + (body.itemId || 'empty'));
        const equipped = { ...pet, loadout: body.itemId ? { pve: body.itemId, pveDurability: 20 } : {} };
        save.character = { ...save.character, pets: [equipped], itemStacks: body.itemId ? [] : [{ itemId, count: 1 }] };
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(save.character, version);
        return route.fulfill({ json: { ok: true, action: body.action, pet: equipped, character: save.character, _saveVersion: version } });
    });
    await expectUiAuditBoot(page, runtime, 'pets');
    await page.getByRole('navigation', { name: 'Pet Yard activities' }).getByRole('button', { name: /Equipment/ }).click();
    const gear = page.locator('#pet-pve-gear');
    await expect(page.getByText('Spent · no bonus')).toBeVisible();
    await expect(gear.locator('option:checked')).toContainText('spent');
    await gear.selectOption('');
    await expect(page.getByText(/Choose None to clear spent gear/)).toHaveCount(0);
    await expect(gear).toHaveValue('');
    await gear.selectOption(itemId);
    await expect(page.getByText('20/20 summons left')).toBeVisible();
    expect(changes).toEqual(['pve/empty', 'pve/' + itemId]);
});
