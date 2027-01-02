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
            // The leaderboard follows the arena even before the squad headings load.
            await expect(page.getByRole("heading", {
                name: "Pet Colosseum Elo leaderboard", level: 2, exact: true,
            })).toBeVisible();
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

test("Live PvP puts an incoming invitation before the roster without moving the first pick", async ({ page }) => {
    test.setTimeout(90_000);
    const save = uiAuditSave();
    const pets = STARTER_PETS.slice(0, 4).map(({ pet }, i) => ({ ...pet, id: "starter-" + i, level: 25 }));
    save.character = { ...save.character, pets, activePetId: pets[0].id };
    const runtime = await installUiAuditRuntime(page, save);
    await page.addInitScript(() => localStorage.setItem("lastScreen.v1", "petArena"));
    let incoming = false;
    const invitation = { id: "test-invite", room: "training", host: "AutumnHeron" };
    await page.route("**/api/pet/tactics", route => {
        const { action } = route.request().postDataJSON();
        if (action === "recover") return route.fulfill({ json: { idle: true } });
        if (action === "decline") incoming = false;
        return route.fulfill({ json: { invitations: incoming ? [invitation] : [] } });
    });
    await expectUiAuditBoot(page, runtime, "petArena");
    await page.locator(".pet-arena-destination.is-live").click();
    const arena = page.locator(".pet-tactics");
    const pick = arena.locator(".pta-roster-pet").first();
    const back = arena.getByRole("button", { name: "Back to Pet Arena" });
    const accept = arena.getByRole("button", { name: "Accept", exact: true });
    await expect(pick).toBeVisible({ timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready);
    await back.focus();
    const position = () => pick.evaluate(el => el.getBoundingClientRect().top - el.closest(".pet-tactics")!.getBoundingClientRect().top);
    const before = await position();
    incoming = true;
    await expect(accept).toBeEnabled({ timeout: 20_000 });
    await expect(back).toBeFocused();
    expect(Math.abs(await position() - before)).toBeLessThanOrEqual(1);
    await expect(accept).toBeInViewport({ ratio: 0.95 });
    const button = await accept.boundingBox();
    expect(button!.height).toBeGreaterThanOrEqual(44);
    expect(button!.y + button!.height).toBeLessThanOrEqual((await pick.boundingBox())!.y);
    await pick.click();
    await expect(accept).toBeDisabled();
    await expect(arena.getByText("Choose four to accept")).toBeVisible();
    expect(Math.abs(await position() - before)).toBeLessThanOrEqual(1);
    await pick.click();
    await expect(accept).toBeEnabled();
    await arena.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(accept).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
