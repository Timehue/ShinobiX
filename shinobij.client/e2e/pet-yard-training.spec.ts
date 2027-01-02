import { expect, test } from '@playwright/test';
import { STARTER_PETS } from '../src/data/starter-pets';
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from './helpers/ui-audit-runtime';

test('a paid training start survives leaving the yard without posting on the next screen', async ({ page }) => {
    const pet = { ...STARTER_PETS[0].pet, level: 35, unlockedForPve: true };
    const save = uiAuditSave();
    save.character = { ...save.character, unspentStats: 0, auraDust: 200, activePetId: pet.id, pets: [pet] };
    const runtime = await installUiAuditRuntime(page, save);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const starts: unknown[] = [];
    await page.route('**/api/pet/progress', async route => {
        const input = route.request().postDataJSON();
        starts.push(input);
        await gate;
        const now = Date.now();
        const training = { type: 'bond', durationMs: 3_600_000, startedAt: now, endsAt: now + 2_700_000, sealedXp: 112 };
        const trained = { ...pet, training };
        const character = { ...runtime.serverSave().character, auraDust: 0, pets: [trained] };
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(character, version);
        // An expired previous session can settle with the requested start.
        await route.fulfill({ json: {
            ok: true, action: 'start-training', pet: trained, settledTraining: 'bond', _saveVersion: version, character,
        } });
    });
    try {
        await expectUiAuditBoot(page, runtime, 'pets');
        await page.getByRole('navigation', { name: 'Pet Yard activities' }).getByRole('button', { name: /Growth & training/ }).click();
        await page.locator('#pet-training-duration').selectOption('3600000');
        const boost = page.getByRole('button', { name: '25% faster · 200 Aura Dust' });
        await boost.click();
        await expect(boost).toBeDisabled();
        await expect.poll(() => starts.length).toBe(1);
        expect(starts[0]).toMatchObject({
            action: 'start-training', playerName: save.character.name, petId: pet.id,
            durationMs: 3_600_000, focus: 'bond', dustBoost: true,
        });
        await expect(page.locator('.training-in-progress')).toHaveCount(0);
        await page.getByRole('button', { name: 'Back to Village', exact: true }).click();
        await expect(page.locator('.app-shell[data-screen="village"]')).toBeVisible();
        await page.evaluate(() => {
            // The toast host disappears when its last notice expires.
            const watch = new MutationObserver(() => {
                if (document.querySelector('.game-toast-stack')?.textContent?.includes('previous bond training')) {
                    document.body.dataset.trainingNotice = 'shown';
                    watch.disconnect();
                }
            });
            watch.observe(document.body, { subtree: true, childList: true, characterData: true });
        });
        release();
        // A same-player reply needs to reach the save coordinator after unmount.
        await expect.poll(() => page.evaluate(() => {
            const key = Object.keys(localStorage).find(k => k.includes('save-preview-v1:'));
            const stored = key && JSON.parse(localStorage.getItem(key) ?? 'null')?.character;
            return [stored?.auraDust, stored?.pets?.[0]?.training?.sealedXp];
        })).toEqual([0, 112]);
        const notice = await page.evaluate(() => new Promise<string | undefined>(resolve =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(document.body.dataset.trainingNotice)))));
        expect(notice).toBeUndefined();
        await expect(page.getByRole('alertdialog')).toHaveCount(0);
        expect(starts).toHaveLength(1);
    } finally { release(); }
});

test('a Sunscar race keeps its companion between heats', async ({ page }) => {
    const pet = { ...STARTER_PETS[0].pet, level: 35, unlockedForPve: true };
    const save = uiAuditSave();
    save.character = {
        ...save.character, unspentStats: 0, activePetId: pet.id, pets: [pet],
        sunscarRally: { current: { status: 'between', pet: { id: pet.id } } },
    };
    const runtime = await installUiAuditRuntime(page, save);
    await expectUiAuditBoot(page, runtime, 'pets');
    await page.getByRole('navigation', { name: 'Pet Yard activities' }).getByRole('button', { name: /Expeditions/ }).click();
    const panel = page.locator('.pet-expedition-action');
    await expect(panel).toContainText('Sunscar');
    await expect(panel.getByRole('button', { name: 'Launch expedition' })).toBeDisabled();
});

test('the escort notice uses the awarded XP even when the route rounds down', async ({ page }) => {
    const pet = { ...STARTER_PETS[0].pet, level: 35, unlockedForPve: true };
    const endsAt = Date.now() - 30_000;
    const expedition = {
        type: 'scout', token: 'fieldreport', durationMs: 2_700_000, startedAt: endsAt - 2_700_000, endsAt,
        choiceVersion: 1, place: 'Moongrotto', risk: 'safe', provision: 'none',
    };
    const save = uiAuditSave();
    save.character = {
        ...save.character, unspentStats: 0, activePetId: pet.id, pets: [{ ...pet, expedition }],
        profession: 'petTamer', petEscortBonusReady: true,
    };
    const runtime = await installUiAuditRuntime(page, save);
    const requests: unknown[] = [];
    await page.route('**/api/missions/report-pet-event', async route => {
        requests.push(route.request().postDataJSON());
        const previous = runtime.serverSave().character;
        const character = {
            ...previous, pets: [{ ...pet, xp: 37 }], petEscortBonusReady: false, ryo: Number(previous?.ryo) + 162,
        };
        const version = runtime.currentVersion() + 1;
        runtime.commitServerCharacter(character, version);
        await route.fulfill({ json: {
            ok: true, _saveVersion: version, character, petId: pet.id, expeditionToken: expedition.token,
            returnChoice: 'secure', returnOutcome: 'secured', expeditionXp: 135, escortXp: 23,
            ryoEarned: 162, foundAura: 0, foundBone: 0, foundFate: 0, happinessCost: 0,
            petXpEarned: 37, materialRewards: [], missionsCompleted: [],
        } });
    });
    await expectUiAuditBoot(page, runtime, 'pets');
    await page.evaluate(() => {
        window.addEventListener('profession-mission-complete', event => {
            const { name, xp } = (event as CustomEvent).detail;
            if (name === 'Pet Escort Bonus') document.body.dataset.escort = String(xp);
        });
    });
    await page.getByRole('navigation', { name: 'Pet Yard activities' }).getByRole('button', { name: /Expeditions/ }).click();
    await page.getByRole('button', { name: 'Secure haul', exact: true }).click();
    const receipt = page.locator('.expedition-result-backdrop');
    await expect(receipt).toContainText('+162');
    await expect(receipt).toContainText('+135');
    await expect(page.locator('body')).toHaveAttribute('data-escort', '23');
    expect(requests).toEqual([expect.objectContaining({
        petId: pet.id, event: 'expedition', expeditionToken: expedition.token, returnChoice: 'secure',
    })]);
});
