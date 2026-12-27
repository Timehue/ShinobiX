import { expect, test } from "@playwright/test";
import { STARTER_PETS } from "../src/data/starter-pets";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

for (const screen of ["petLadder", "petShowdown", "petColiseum"]) {
    test(`${screen} shows the roster before downloading the battle renderer`, async ({ page }) => {
        const save = uiAuditSave();
        const pet = { ...STARTER_PETS[0].pet, id: "starter-fire", name: "Cinder", level: 25 };
        save.character = { ...save.character, pets: [pet], activePetId: pet.id };
        const runtime = await installUiAuditRuntime(page, save);
        // The two fight lobbies restore from a saved screen. Only the ladder
        // accepts an incoming link on a fresh page.
        if (screen !== "petLadder") {
            await page.addInitScript(last => localStorage.setItem("lastScreen.v1", last), screen);
        }
        const renderer: string[] = [];
        page.on("request", request => {
            const path = new URL(request.url()).pathname;
            if (/\/assets\/three-vendor-[^/]+\.js$/.test(path)) renderer.push(path);
        });
        await expectUiAuditBoot(page, runtime, screen);
        if (screen === "petLadder") {
            await expect(page.locator(".pta-admission")).toBeVisible();
            expect(renderer).toEqual([]);
            return;
        }
        const card = page.locator(".showdown-roster-card").first();
        await expect(card).toBeEnabled();
        expect(renderer).toEqual([]);
        await card.click();
        await expect(card).toHaveClass(/picked/);
        await expect.poll(() => renderer.length).toBeGreaterThan(0);
        expect(new Set(renderer).size).toBe(1);
    });
}
