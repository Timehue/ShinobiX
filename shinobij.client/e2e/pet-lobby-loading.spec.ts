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

test("Battle Arena confirms a named four-companion spar in the live picker", async ({ page }) => {
    const save = uiAuditSave();
    const pets = STARTER_PETS.slice(0, 4).map(({ pet }) => ({ ...pet, level: 25 }));
    save.character = { ...save.character, pets, activePetId: pets[0].id };
    const runtime = await installUiAuditRuntime(page, save);
    const oldRequests: string[] = [];
    const invites: { target: string; petIds: string[] }[] = [];
    await page.route("**/api/player/challenge", route => {
        if (route.request().method() === "POST") oldRequests.push(route.request().postData() ?? "");
        return route.fallback();
    });
    await page.route("**/api/pet/warfront-start", route => route.fulfill({ status: 204, body: "" }));
    await page.route("**/api/pet/tactics", route => {
        const body = route.request().postDataJSON();
        if (body.action === "create") {
            invites.push({ target: body.target, petIds: body.petIds });
            return route.fulfill({ status: 409, json: { error: "This opponent has entered another battle." } });
        }
        return route.fulfill({ json: { idle: true, invitations: [] } });
    });
    await expectUiAuditBoot(page, runtime, "village");
    await page.getByRole("button", { name: "Enter Battle Arena", exact: true }).click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "battleArena");
    const search = page.getByLabel("Search Player Name", { exact: true });
    await search.fill(" auditNINJA ");
    await expect(page.getByText("Choose another player to spar.")).toBeVisible();
    await search.fill("RivalNinja");
    await page.getByRole("button", { name: "Invite to pet spar" }).click();
    await expect(page.getByLabel("Invite a player", { exact: true })).toHaveValue("RivalNinja");
    await expect(page.locator('.pta-roster-pet[aria-pressed="true"]')).toHaveCount(4);
    expect(invites).toHaveLength(0);
    await page.getByRole("button", { name: "Send invite" }).click();
    await expect(page.getByText("This opponent has entered another battle.")).toBeVisible();
    expect(invites).toEqual([{ target: "RivalNinja", petIds: pets.map(pet => pet.id) }]);
    expect(oldRequests).toHaveLength(0);
});

test("Battle Arena and tournament signup agree about away and committed pets", async ({ page }) => {
    const now = Date.now();
    const save = uiAuditSave();
    const pets = STARTER_PETS.slice(0, 5).map(({ pet }, i) => ({ ...pet, name: "Pet " + i, level: 25,
        ...(i === 1 ? { expedition: { startedAt: now - 200_000, endsAt: now - 1000, durationHours: 1 } } : {}) }));
    save.character = { ...save.character, pets, activePetId: pets[0].id,
        petBreeding: { state: "breeding", parentIds: [pets[2].id, pets[3].id], readyAt: now + 600_000 } };
    const runtime = await installUiAuditRuntime(page, save);
    await expectUiAuditBoot(page, runtime, "village");
    await page.getByRole("button", { name: "Enter Battle Arena", exact: true }).click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "battleArena");
    await page.getByLabel("Search Player Name", { exact: true }).fill("RivalNinja");
    await expect(page.getByRole("button", { name: "Invite to pet spar" })).toBeDisabled();
    await expect(page.getByText(/2\/4 carried companions ready/)).toBeVisible();
    await page.route("**/api/tournaments/event", route => route.fulfill({ json: {
        playerId: "auditninja", serverNow: Date.now(), event: {
            id: "pet-cup", name: "Pet Cup", mode: "pet", status: "signup", notes: "",
            createdAt: now, signupEndsAt: now + 600_000, endsAt: now + 4_200_000, maxEntries: 8, readySeconds: 120,
            petFormat: "2v2", entries: [], matches: [], round: 0, rounds: 0, champion: null,
        },
    } }));
    // Start a fresh visit with the same roster. A hash-only change leaves
    // the current lobby mounted, and the district itself requires entry via Central.
    await page.goto("about:blank");
    await expectUiAuditBoot(page, runtime, "centralHub");
    await page.locator(".central-card").filter({ hasText: "Arena District" }).click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "arenaDistrict");
    await page.getByRole("button", { name: "Tournaments", exact: true }).click();
    const checkboxes = page.locator(".tournament-pets").getByRole("checkbox");
    await expect(checkboxes).toHaveCount(5);
    await expect(checkboxes.nth(1)).toBeDisabled();
    await expect(checkboxes.nth(2)).toBeDisabled();
    await expect(checkboxes.nth(3)).toBeDisabled();
    await expect(page.getByText(/Expedition results unclaimed/)).toBeVisible();
    const signup = page.getByRole("button", { name: "Sign up", exact: true });
    await checkboxes.nth(0).check();
    await expect(signup).toBeDisabled();
    await checkboxes.nth(4).check();
    await expect(signup).toBeEnabled();
});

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
