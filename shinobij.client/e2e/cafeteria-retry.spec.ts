import { expect, test } from '@playwright/test';
import { applyCafeteriaMeal, applyCookRecipe, CAFETERIA_MEALS, COOK_RECIPES } from '../../api/player/_cafeteria';
import { installUiAuditRuntime, expectUiAuditBoot, uiAuditSave } from './helpers/ui-audit-runtime';

for (const ration of [false, true]) {
    test((ration ? 'the last fish and fuel' : 'the last 20 ryo') + ' can be confirmed after a lost kitchen reply and reload', async ({ page }) => {
        test.setTimeout(120_000);
        const save = uiAuditSave();
        const meal = CAFETERIA_MEALS['small-ramen'];
        const recipe = COOK_RECIPES['fish-rations-common'];
        const stack = (itemId: string, count: number) => ({ itemId, count });
        save.character = {
            ...save.character, ryo: ration ? recipe.ryo : meal.cost, hp: 1000,
            itemStacks: ration ? [stack(recipe.materials[0], recipe.materialCount ?? 1),
                stack('gather-field-herb', recipe.herbs), stack('gather-heartwood-bark', recipe.fuel)] : [],
        };
        const runtime = await installUiAuditRuntime(page, save);
        const sent: { requestId: string; mealId?: string; recipeId?: string }[] = [];
        await page.route('**/api/player/cafeteria', async route => {
            const order = route.request().postDataJSON();
            sent.push(order);
            expect(order).toMatchObject(ration ? { recipeId: recipe.id } : { mealId: meal.id });
            if (sent.length === 1) {
                const player = runtime.serverSave().character;
                const settled = ration ? applyCookRecipe(player, recipe) : applyCafeteriaMeal(player, meal);
                if (!settled.ok) throw Error(settled.error);
                runtime.commitServerCharacter(settled.character, runtime.currentVersion() + 1);
                return route.fulfill({ status: 200, body: '{' });
            }
            expect(order).toEqual(sent[0]);
            return route.fulfill({ json: { ok: true, replayed: true, character: runtime.serverSave().character,
                _saveVersion: runtime.currentVersion(), ...(ration ? { recipe: recipe.id, cooked: recipe.rations } : { meal }) } });
        });
        await page.addInitScript(() => localStorage.setItem('lastScreen.v1', 'cafeteria'));
        await expectUiAuditBoot(page, runtime, 'cafeteria');
        const button = ration ? page.getByRole('button', { name: new RegExp(recipe.name) })
            : page.locator('.cafeteria-meal-card--small-ramen button');
        await button.click();
        const retry = ration ? 'Retry this batch' : 'Retry order';
        await expect(button).toContainText(retry);
        expect(sent[0].requestId).toBeTruthy();
        expect(runtime.serverSave().character.ryo).toBe(0);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(button).toContainText(retry, { timeout: 30_000 });
        await expect(button).toBeEnabled();
        await button.click();
        await expect.poll(() => sent.length).toBe(2);
        if (ration) {
            await expect(page.locator('.cafe-stock-packs strong')).toHaveText(String(recipe.rations));
            await expect(button).toHaveCount(0);
        } else {
            await expect(button).toBeDisabled();
            await expect(button).toContainText('Not enough ryo');
        }
        expect(sent[1]).toEqual(sent[0]);
        expect(runtime.serverSave().character.ryo).toBe(0);
    });
}
