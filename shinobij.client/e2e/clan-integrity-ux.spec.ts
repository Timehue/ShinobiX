import { expect, test, type Route } from "@playwright/test";
import { installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

function json(route: Route, body: unknown, status = 200) {
    return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

function treasury(scrolls: number) {
    return {
        ryo: 25_000,
        fateShards: 0,
        boneCharms: 0,
        auraStones: 0,
        mythicSeals: 0,
        warSupply: 300,
        items: scrolls > 0 ? [{ itemId: "territory-control-scroll", count: scrolls }] : [],
    };
}

test("Clan Hall territory and dissolution controls preserve authoritative player feedback", async ({ page }, testInfo) => {
    test.skip(
        !["chromium-desktop", "chromium-mobile"].includes(testInfo.project.name),
        "desktop and mobile Chromium cover this stateful integration without duplicating it in every engine",
    );

    const runtimeErrors: string[] = [];
    page.on("console", (message) => { if (message.type() === "error") runtimeErrors.push(message.text()); });
    page.on("pageerror", (error) => runtimeErrors.push(error.message));

    const save = uiAuditSave();
    save.character = {
        ...save.character,
        clan: "Shadow Cell",
        clanFounder: true,
        guardQueued: false,
    };
    const runtime = await installUiAuditRuntime(page, save);

    const clan = {
        name: "Shadow Cell",
        village: "Stormveil Village",
        founderName: "AuditNinja",
        createdAt: Date.now() - 86_400_000,
        level: 8,
        xp: 300,
        treasury: treasury(75),
        members: [
            { name: "AuditNinja", village: "Stormveil Village", level: 85, specialty: "Ninjutsu", battleContrib: 20, eventContrib: 10, missionContrib: 5, isFounder: true, month: "2026-08" },
            { name: "CellTwo", village: "Stormveil Village", level: 45, specialty: "Taijutsu", battleContrib: 4, eventContrib: 2, missionContrib: 1, isFounder: false, month: "2026-08" },
            { name: "CellThree", village: "Stormveil Village", level: 42, specialty: "Genjutsu", battleContrib: 3, eventContrib: 2, missionContrib: 1, isFounder: false, month: "2026-08" },
            ...Array.from({ length: 7 }, (_, index) => ({ name: `Cell${index + 4}`, village: "Stormveil Village", level: 40, specialty: "Ninjutsu", battleContrib: 1, eventContrib: 1, missionContrib: 1, isFounder: false, month: "2026-08" })),
        ],
        roleOverrides: {},
        joinRequests: [],
        notices: [],
        warHistory: [],
    };

    // What the coast's own routes answer. `held` flips once the clan has taken the ground.
    let held = false;
    let contest: Record<string, unknown> | null = null;
    let school: string | undefined;
    let fixedSky: string | undefined;
    let declareMode: "refused" | "success" = "refused";
    const landBodies: Array<Record<string, unknown>> = [];
    let supplyRequests = 0;
    let deleteRequests = 0;
    let releaseDelete!: () => void;
    const deleteHeld = new Promise<void>(resolve => { releaseDelete = resolve; });
    // Deferred gate for the in-flight declaration; released by the test once it
    // has seen the button go busy. A fixed sleep here loses that race on a
    // loaded machine. Awaiting an already-resolved gate is a no-op.
    let releaseDeclare: () => void = () => {};
    const declareHeld = new Promise<void>((resolve) => { releaseDeclare = resolve; });

    await page.route("**/api/save/clan-shadowcell", async (route) => {
        if (route.request().method() === "DELETE") {
            deleteRequests += 1;
            await deleteHeld;
            return json(route, {
                ok: true,
                dissolution: { members: 3, membersCleared: 3, territoriesReleased: 1, warsForfeited: 1, replayed: false },
            });
        }
        return json(route, route.request().method() === "POST" ? { ok: true } : clan);
    });
    await page.route("**/api/world-state**", (route) => json(route, { territories: [], wars: [], standings: [] }));
    await page.route("**/api/coast/land", async (route) => {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        if (body.action !== "status") landBodies.push(body);
        if (body.action === "declare") {
            if (declareMode === "refused") return json(route, { error: "The clan hall needs 75 Territory Control Scrolls to declare for land." }, 409);
            await declareHeld;
            const now = Date.now();
            contest = { id: "contest-1", clan: "Shadow Cell", phase: "posted", opensAt: now + 86_400_000, closesAt: now + 3 * 86_400_000, score: 0, target: 15, roster: 5 };
            return json(route, { ok: true, contest });
        }
        if (body.action === "terrain") {
            school = String(body.terrainBuffStat);
            return json(route, { ok: true, claim: { sector: 102, terrainBuffStat: school } });
        }
        if (body.action === "weather") {
            fixedSky = body.weather === "scheduled" ? undefined : String(body.weather);
            return json(route, { ok: true, claim: { sector: 102, weather: fixedSky } });
        }
        return json(route, {
            ok: true,
            rules: { noticeMs: 86_400_000, windowMs: 2 * 86_400_000, minMembers: 5, target: 15, perPlayerCap: 5, declareScrolls: 75 },
            sectors: [{
                sector: 102, name: "Wrack Strand", region: 1,
                sky: { weather: held && fixedSky ? fixedSky : "tornado", fixed: held && !!fixedSky },
                holder: held ? { clan: "Shadow Cell", since: Date.now() - 3 * 86_400_000, immuneUntil: 0, ...(school ? { terrainBuffStat: school } : {}), ...(fixedSky ? { weather: fixedSky } : {}) } : null,
                contest: held ? null : contest,
            }],
            paused: false,
        });
    });
    await page.route("**/api/coast/landing", (route) => json(route, {
        ok: true,
        rules: { tiers: [], materials: [], materialNames: {}, memberWeeklyCap: 0, perContribution: 0 },
        clan: "Shadow Cell", officer: true, canFound: false,
        holds: held ? { sector: 102, name: "Wrack Strand", supply: 200 } : null,
        landing: null, fallen: null, inTown: false,
    }));
    await page.route("**/api/clan/territory/collect-supply", (route) => {
        supplyRequests += 1;
        return json(route, { ok: true, collected: 200, treasury: { ...treasury(75), warSupply: 500 } });
    });

    await page.goto("/#/clan", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".app-shell")).toHaveAttribute("data-screen", "clan");
    await expect(page.getByRole("complementary", { name: "Device and server saves diverged" })).toHaveCount(0);
    expect(runtime.currentVersion()).toBeGreaterThanOrEqual(1);
    await expect(page.getByRole("heading", { name: "Shadow Cell" })).toBeVisible();
    const contextualTipDismiss = page.locator(".screen-hint-dismiss");
    if (await contextualTipDismiss.isVisible()) await contextualTipDismiss.click();
    await page.getByRole("button", { name: "Territory", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Clan Territory Control" })).toBeVisible();
    await expect(page.getByText(/Clan Hall Scrolls:\s*75/)).toBeVisible();
    // Clans hold land on the coast only: nothing on the home map is offered for capture.
    await expect(page.getByRole("button", { name: /Capture sector/ })).toHaveCount(0);
    const coast = page.getByRole("region", { name: "Coast land and Landing" });
    await expect(coast.getByText("Held by the Unmoored.")).toBeVisible();
    await expect(coast.getByText("Declaring takes 75 Territory Control Scrolls from the clan hall.", { exact: false })).toBeVisible();

    // A refusal is shown in the server's own words, and nothing changes.
    const declare = coast.getByRole("button", { name: "Declare contest", exact: true });
    await declare.click();
    await expect(coast.getByText("The clan hall needs 75 Territory Control Scrolls to declare for land.")).toBeVisible();
    expect(landBodies.filter((body) => body.action === "declare")).toHaveLength(1);
    await expect(coast.getByText("Held by the Unmoored.")).toBeVisible();

    // A double click posts one declaration, so the scrolls cannot be spent twice.
    declareMode = "success";
    await declare.evaluate((button) => {
        (button as HTMLButtonElement).click();
        (button as HTMLButtonElement).click();
    });
    // The declaration is held open by `declareHeld`, so this window cannot close
    // before the assertion runs no matter how loaded the machine is.
    await expect(declare).toBeDisabled();
    releaseDeclare();
    await expect(coast.getByText("Contest posted.")).toBeVisible();
    const declares = landBodies.filter((body) => body.action === "declare");
    expect(declares).toHaveLength(2);
    expect(declares[1]).toMatchObject({ action: "declare", sector: 102 });
    await expect(coast.getByText("Shadow Cell · posted · 0/15 points · 5 on roster.")).toBeVisible();
    await expect(coast.getByRole("button", { name: "Withdraw contest", exact: true })).toBeVisible();

    // The clan takes the ground. Its officers choose the school it favours there.
    held = true;
    await coast.getByRole("button", { name: "Refresh coast status", exact: true }).click();
    await expect(coast.getByText("Held by Shadow Cell.")).toBeVisible();
    await expect(coast.getByText("Shadow Cell holds Wrack Strand. 200 War Supply is ready to collect in the Clan Hall.")).toBeVisible();
    await coast.getByLabel("Favoured school").selectOption("Ninjutsu");
    await expect(coast.getByText("Favoured school saved.")).toBeVisible();
    expect(landBodies.filter((body) => body.action === "terrain")).toEqual([{ action: "terrain", sector: 102, terrainBuffStat: "ninjutsuOffense" }]);
    await expect(coast.getByText("Shadow Cell favours Ninjutsu here.", { exact: false })).toBeVisible();

    // The sky over the sector is the coast's own until the clan's officers fix it.
    await expect(coast.getByText("Weather: Tornado. Wind damage +5%. Earth damage -2%.")).toBeVisible();
    await coast.getByLabel("Sector weather").selectOption("Rainstorm");
    await expect(coast.getByText("Sector weather saved.")).toBeVisible();
    expect(landBodies.filter((body) => body.action === "weather")).toEqual([{ action: "weather", sector: 102, weather: "rain" }]);
    await expect(coast.getByText("Weather: Rainstorm. Water damage +5%. Fire damage -2%. Shadow Cell keeps it so.")).toBeVisible();

    // War Supply comes from the coast sector, through the same collection as before.
    await page.getByRole("button", { name: "Collect Sector War Supply", exact: true }).click();
    await expect(page.getByText(/Clan War Supply:\s*500/)).toBeVisible();
    expect(supplyRequests).toBe(1);
    if (await contextualTipDismiss.isVisible()) await contextualTipDismiss.click();

    const deleteButton = page.getByRole("button", { name: "Delete clan", exact: true });
    await deleteButton.evaluate((button) => button.scrollIntoView({ block: "center" }));
    await expect(deleteButton).toBeInViewport();
    await deleteButton.click();
    const confirmation = page.getByRole("alertdialog", { name: "Confirm" });
    await expect(confirmation).toContainText("removes every member");
    await expect(confirmation).toContainText("releases its territory");
    await expect(confirmation).toContainText("forfeits active clan wars");
    // A destructive confirmation opens on Cancel, so a stray Enter cannot
    // delete the clan, and it exposes its explanation to screen readers.
    await expect(confirmation.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await expect(confirmation).toHaveAccessibleDescription(/removes every member/);
    await confirmation.getByRole("button", { name: "Cancel" }).click();
    expect(deleteRequests).toBe(0);
    await expect(deleteButton).toBeEnabled();

    await deleteButton.evaluate((button) => {
        (button as HTMLButtonElement).click();
        (button as HTMLButtonElement).click();
    });
    await page.getByRole("alertdialog", { name: "Confirm" }).getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("button", { name: "Deleting clan…" })).toBeDisabled();
    await expect.poll(() => deleteRequests).toBe(1);
    releaseDelete();
    await expect(page.getByRole("heading", { name: "Create Clan" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete clan", exact: true })).toHaveCount(0);
    // The one refused declaration above is the only failed request this journey makes.
    expect(runtimeErrors.filter((message) => !/Failed to load resource:.*409 \(Conflict\)/.test(message))).toEqual([]);
});

// A notice edit should preserve recent donations, requests and other leaders’ notices.
test("a Clan Hall change lands on the clan as it stands now, not the copy the hall opened with", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "one engine covers the save contract; the change is not layout");

    const save = uiAuditSave();
    save.character = { ...save.character, clan: "Shadow Cell", clanFounder: true, guardQueued: false };
    await installUiAuditRuntime(page, save);

    const founder = { name: "AuditNinja", village: "Stormveil Village", level: 85, specialty: "Ninjutsu", battleContrib: 20, eventContrib: 10, missionContrib: 5, isFounder: true, month: "2026-08" };
    const opened = {
        name: "Shadow Cell",
        village: "Stormveil Village",
        founderName: "AuditNinja",
        createdAt: Date.now() - 86_400_000,
        level: 8,
        xp: 300,
        treasury: treasury(0),
        members: [founder],
        roleOverrides: {},
        joinRequests: [] as Array<Record<string, unknown>>,
        notices: [] as Array<Record<string, unknown>>,
        warHistory: [],
    };
    // What other players did while this Founder had the hall open.
    const lateRequest = { name: "LateRecruit", village: "Stormveil Village", level: 30, specialty: "Ninjutsu", battleContrib: 0, eventContrib: 0, missionContrib: 0, isFounder: false, requestedAt: Date.now() };
    const otherLeaderNotice = { id: "other-leader-order", type: "clan", title: "Hold Sector 40", body: "Guard rotation at dusk.", author: "CellTwo", authorRole: "Leader", createdAt: Date.now(), pinned: false };
    const latest = { ...opened, treasury: { ...treasury(0), ryo: 90_000 }, joinRequests: [lateRequest], notices: [otherLeaderNotice] };

    let served: typeof opened = opened;
    const writes: Array<Record<string, unknown>> = [];
    await page.route("**/api/save/clan-shadowcell", async (route) => {
        if (route.request().method() === "POST") {
            writes.push(route.request().postDataJSON() as Record<string, unknown>);
            return json(route, { ok: true });
        }
        return json(route, served);
    });
    await page.route("**/api/world-state**", (route) => json(route, { territories: [], wars: [], standings: [] }));

    await page.goto("/#/clan", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Shadow Cell" })).toBeVisible();
    // The load-time member sync is an update too: it must not carry the treasury.
    await expect.poll(() => writes.length).toBeGreaterThanOrEqual(1);
    expect(writes[0]).toEqual({ _syncMember: { name: founder.name, specialty: expect.any(String) } });
    const writesBeforeNotice = writes.length;

    served = latest;
    const contextualTipDismiss = page.locator(".screen-hint-dismiss");
    if (await contextualTipDismiss.isVisible()) await contextualTipDismiss.click();
    await page.getByRole("button", { name: "Notices", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Clan Notice Board" })).toBeVisible();
    await page.getByPlaceholder("Example: Prepare Sector 33 raid team").fill("Rally at the gate");
    await page.getByPlaceholder("Post clan plans, resource needs, guard rotations, or war instructions.").fill("Everyone to the east gate at dusk.");
    await page.getByRole("button", { name: "Post clan notice", exact: true }).click();

    await expect.poll(() => writes.length).toBe(writesBeforeNotice + 1);
    const posted = writes[writes.length - 1] as { notices: Array<{ id: string; title: string }> };
    expect(Object.keys(posted).sort()).toEqual(["_clanBase", "notices"]);
    expect(posted).toMatchObject({ _clanBase: { createdAt: opened.createdAt, notices: [otherLeaderNotice] } });
    const stored = { ...latest, ...posted };
    expect(stored.joinRequests).toEqual([lateRequest]);
    expect(stored.treasury.ryo).toBe(90_000);
    expect(posted.notices.map((notice) => notice.id), "another leader's notice posted since survives").toContain("other-leader-order");
    expect(posted.notices.some((notice) => notice.title === "Rally at the gate")).toBe(true);
    // And the board now shows the clan as it stands, not the opening copy.
    await expect(page.getByText("Hold Sector 40")).toBeVisible();
});

test("Clan mentorship retries unavailable rosters and keeps confirmed students after a refused release", async ({ page }, testInfo) => {
    test.skip(!["chromium-desktop", "chromium-mobile"].includes(testInfo.project.name), "Check both sizes of the clan panel.");
    const save = uiAuditSave();
    save.character = { ...save.character, clan: "Stone Pine", clanFounder: true };
    await installUiAuditRuntime(page, save);
    const founder = { name: save.character.name, village: save.character.village, level: 85, isFounder: true };
    const clan = { name: "Stone Pine", village: founder.village, founderName: founder.name, level: 5, xp: 200,
        createdAt: Date.now() - 86_400_000, treasury: treasury(0), roleOverrides: {}, notices: [], warHistory: [], joinRequests: [],
        members: [founder, { ...founder, name: "Wren", level: 10, isFounder: false }] };
    await page.route("**/api/save/clan-stonepine", route => json(route, route.request().method() === "POST" ? { ok: true } : clan));
    await page.route("**/api/world-state**", route => json(route, { territories: [], wars: [], standings: [] }));

    let available = false;
    let assigned = false;
    const actions: string[] = [];
    await page.route("**/api/clan/mentor**", async route => {
        if (route.request().method() === "POST") {
            const { action, studentName } = route.request().postDataJSON();
            actions.push(`${action} ${studentName}`);
            if (action === "release" && actions.length === 2) return json(route, { error: "Mentorship changed while releasing. Please retry." }, 503);
            assigned = action === "assign";
            return json(route, { ok: true });
        }
        if (!available) return json(route, { error: "Unavailable" }, 503);
        const students = assigned ? [{ student: "Wren", claimed: [], claimable: ["academy"], startedAt: 1 }] : [];
        return json(route, { asSensei: { students }, asStudent: { sensei: null } });
    });

    await page.goto("/#/clan", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: clan.name })).toBeVisible();
    const tip = page.locator(".screen-hint-dismiss");
    if (await tip.isVisible()) await tip.click();
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Mentor").click();
    const empty = page.getByText("You're not mentoring anyone yet.");
    await expect(button("Retry students")).toBeVisible();
    await expect(empty).toHaveCount(0);
    available = true;
    await button("Retry students").click();
    await expect(empty).toBeVisible();
    await page.getByPlaceholder("New clan member name").fill("Wren");
    await button("Take on student").click();
    const ready = page.getByText("Ready to claim: Academy graduate");
    await expect(ready).toBeVisible();

    async function release() {
        await button("Release").click();
        const dialog = page.getByRole("alertdialog", { name: "Confirm" });
        await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
        await dialog.getByRole("button", { name: "Release" }).click();
    }
    await release();
    await expect(page.getByText("Mentorship changed while releasing. Please retry.")).toBeVisible();
    await page.locator(".game-alert-ok").click();
    await expect(ready).toBeVisible();
    await release();
    await expect(empty).toBeVisible();
    expect(actions).toEqual(["assign Wren", "release Wren", "release Wren"]);
});

test("the roster protects peer officers and leaves only on a matching save", async ({ page }) => {
    const save = uiAuditSave();
    save.character = { ...save.character, clan: "Summer Pine", clanFounder: true };
    const runtime = await installUiAuditRuntime(page, save);
    const self = { name: save.character.name, village: save.character.village, level: 85, specialty: "Ninjutsu",
        battleContrib: 0, eventContrib: 0, missionContrib: 0, isFounder: true, month: "2026-08" };
    const clan = { name: "Summer Pine", village: self.village, founderName: "Wren", createdAt: 500,
        roleOverrides: { [String(self.name).toLowerCase()]: "Officer", northwind: "Leader" },
        members: [self, { ...self, name: "Wren" }, { ...self, name: "North Wind", isFounder: false }, { ...self, name: "Rook", isFounder: false }],
        treasury: treasury(0), joinRequests: [], notices: [], warHistory: [] };
    const writes: unknown[] = [];
    await page.route("**/api/save/clan-summerpine", route => {
        if (route.request().method() !== "POST") return json(route, clan);
        writes.push(route.request().postDataJSON());
        return json(route, { ok: true });
    });
    await page.route("**/api/clans/list", route => json(route, []));
    await page.route("**/api/world-state**", route => json(route, { territories: [], wars: [], standings: [] }));
    const confirm = page.getByRole("alertdialog", { name: "Confirm" });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    let kicks = 0;
    await page.route("**/api/clan/kick", route => {
        ++kicks;
        expect(route.request().postDataJSON()).toMatchObject({ playerName: self.name, clan: clan.name, targetName: "Rook" });
        clan.members = clan.members.filter(m => m.name !== "Rook");
        return json(route, { ok: true, members: clan.members });
    });
    let leaves = 0;
    await page.route("**/api/clan/leave", route => {
        const version = runtime.currentVersion() + 1;
        const character = { ...runtime.serverSave().character, clan: null, clanFounder: false };
        const result = { ok: true, _saveVersion: version, succession: "not-founder", newFounder: null,
            members: clan.members.filter(m => m.name !== self.name), character };
        if (++leaves === 1) return json(route, { ...result, character: { ...character, name: "Rook" } });
        runtime.commitServerCharacter(character, version);
        return json(route, result);
    });
    await page.goto("/#/clan", { waitUntil: "domcontentloaded" });
    await expect(button("Roster")).toBeVisible();
    const dismiss = page.locator(".screen-hint-dismiss");
    if (await dismiss.isVisible()) await dismiss.click();
    await button("Roster").click();
    await expect(page.locator(".clan-member-me .clan-rank-badge")).toHaveText("Officer");
    await expect(button("Delete clan")).toHaveCount(0);
    await expect(page.locator(".clan-role-select")).toHaveCount(0);
    await expect(button("Kick")).toHaveCount(1);
    await button("Kick").click();
    await expect(confirm).toContainText("Rook");
    await confirm.getByRole("button", { name: "Cancel" }).click();
    expect(kicks).toBe(0);
    await button("Kick").click();
    await confirm.getByRole("button", { name: "Remove" }).click();
    await expect(page.locator(".clan-member-row-v2")).toHaveCount(3);
    expect(kicks).toBe(1);
    expect(writes.length).toBeGreaterThan(0);
    for (const write of writes) expect(write).toEqual({ _syncMember: { name: self.name, specialty: expect.any(String) } });
    const leave = async () => {
        await button("Leave clan").click();
        await expect(confirm).not.toContainText("You're the founder");
        await confirm.getByRole("button", { name: "Leave" }).click();
    };
    await leave();
    await expect(page.getByText(/Could not confirm the saved membership/)).toBeVisible();
    await page.locator(".game-alert-ok").click();
    await expect(button("Leave clan")).toBeEnabled();
    await leave();
    await expect(page.getByRole("heading", { name: "Create Clan" })).toBeVisible();
    expect(leaves).toBe(2);
    expect(runtime.saveConflictCount()).toBe(0);
    expect(runtime.serverSave().character?.clan).toBeFalsy();
});

test("separately confirmed identical gifts show both clan debits and the net credit", async ({ page }) => {
    const save = uiAuditSave();
    save.character = { ...save.character, clan: "Stone Pine", clanFounder: true };
    await installUiAuditRuntime(page, save);
    const founder = { name: save.character.name, village: save.character.village, level: 85, isFounder: true };
    const clan = { name: "Stone Pine", village: founder.village, founderName: founder.name, level: 5, xp: 200,
        createdAt: Date.now() - 86_400_000, treasury: { ...treasury(0), ryo: 100 }, roleOverrides: {}, notices: [], warHistory: [], joinRequests: [],
        members: [founder, { ...founder, name: "Wren", level: 10, isFounder: false }] };
    await page.route("**/api/save/clan-stonepine", route => json(route, route.request().method() === "POST" ? { ok: true } : clan));
    await page.route("**/api/world-state**", route => json(route, { territories: [], wars: [], standings: [] }));
    let unavailable = true;
    await page.route("**/api/clan/seal-pool/get**", route => json(route, unavailable ? {} : {
        clanName: clan.name, balance: 70, log: [{ kind: "war-refund", amount: 40, by: "office", at: Date.now() }],
    }));
    const ids: string[] = [];
    await page.route("**/api/clan/treasury/transfer", async route => {
        const body = route.request().postDataJSON();
        const replayed = ids.includes(body.requestId);
        ids.push(body.requestId);
        if (!replayed) clan.treasury.ryo -= body.amount;
        return json(route, { ok: true, requestId: body.requestId, recipientName: "wren", currency: "ryo", amount: 22, burned: 3, replayed });
    });
    await page.goto("/#/clan", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: clan.name })).toBeVisible();
    const tip = page.locator(".screen-hint-dismiss");
    if (await tip.isVisible()) await tip.click();
    await page.getByRole("button", { name: "Treasury", exact: true }).click();
    const warning = page.getByRole("status").filter({ hasText: "Seal Pool balance unavailable." });
    await expect(warning).toBeVisible();
    unavailable = false;
    await warning.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByText("70 Seals", { exact: true })).toBeVisible();
    await page.getByText("Recent activity (1)", { exact: true }).click();
    await expect(page.getByText("40 Seals returned to the pool")).toBeVisible();
    await page.locator("#clan-gift-recipient").selectOption("Wren");
    await page.getByRole("spinbutton", { name: "Gift amount" }).fill("25");
    for (const balance of [75, 50]) {
        await page.getByRole("button", { name: "Send resource", exact: true }).click();
        const prompt = page.getByRole("alertdialog", { name: "Confirm" });
        await expect(prompt).toContainText("They receive 22");
        await prompt.getByRole("button", { name: "Send", exact: true }).click();
        await expect(page.locator(".treasury-grid").first()).toContainText("Ryo: " + balance);
    }
    expect(ids).toHaveLength(2);
    expect(ids.every(Boolean)).toBeTruthy();
    expect(ids[0]).not.toBe(ids[1]);
});

test("Hall assignments and contracts survive a mismatched contribution receipt and a tab switch", async ({ page }, info) => {
    test.skip(!["chromium-desktop", "chromium-mobile"].includes(info.project.name), "Check both sizes of the Hall");
    const save = uiAuditSave();
    const itemId = "gather-field-herb";
    save.character = { ...save.character, clan: "Stone Pine", clanFounder: true, itemStacks: [{ itemId, count: 6 }] };
    const runtime = await installUiAuditRuntime(page, save);
    const founder = { name: save.character.name, village: save.character.village, level: 85, isFounder: true };
    const clan = { name: "Stone Pine", village: founder.village, founderName: founder.name, level: 5, xp: 200,
        createdAt: Date.now() - 86_400_000, treasury: treasury(0), roleOverrides: {}, notices: [], warHistory: [], joinRequests: [],
        members: [founder, { ...founder, name: "Wren", level: 10, isFounder: false }] };
    await page.route("**/api/save/clan-stonepine", route => json(route, route.request().method() === "POST" ? { ok: true } : clan));
    await page.route("**/api/world-state**", route => json(route, { territories: [], wars: [], standings: [] }));
    await page.route("**/api/clan/mentor**", route => json(route, { asSensei: { students: [] }, asStudent: { sensei: null } }));
    const weekKey = "2026-W52";
    const contract = { id: "campaign", progress: 8, contributors: ["wren"], claimed: false, available: true };
    const project = { progress: 7, memberUsed: 0, completed: false, completedProjects: 0, hallRestored: false };
    const view = { weekKey, serverNow: Date.now(), resetsAt: Date.now() + 3600000, clan: clan.name,
        assignments: {} as Record<string, string>, contracts: [contract], project };
    const orders: Array<Record<string, unknown>> = [];
    const actions: string[] = [];
    await page.route("**/api/clan/program", route => {
        if (route.request().method() === "GET") return json(route, { view });
        const body = route.request().postDataJSON();
        actions.push(body.action);
        expect(body).toMatchObject({ clan: clan.name, weekKey });
        if (body.action === "assign") {
            expect(body).toMatchObject({ member: "Wren", assignment: "scout" });
            view.assignments.wren = body.assignment;
        } else if (body.action === "claim") {
            expect(body.contractId).toBe("campaign");
            contract.claimed = true;
        } else if (body.action === "fund") {
            orders.push(body);
            expect(body).toMatchObject({ count: 2, itemId });
            if (orders.length === 1) return json(route, { view, contribution: { ...body, requestId: "another-order" },
                character: { ...save.character, itemStacks: [] }, _saveVersion: runtime.currentVersion() + 1 });
            project.progress += body.count;
            project.memberUsed += body.count;
            const character = { ...runtime.serverSave().character, itemStacks: [{ itemId, count: 4 }] };
            runtime.commitServerSave({ character }, runtime.currentVersion() + 1);
            return json(route, { view, contribution: body, character, _saveVersion: runtime.currentVersion() });
        }
        return json(route, { view });
    });
    await page.goto("/#/clan", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: clan.name })).toBeVisible();
    const tip = page.locator(".screen-hint-dismiss");
    if (await tip.isVisible()) await tip.click();
    const hall = page.getByRole("region", { name: "Clan overview" });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await hall.getByRole("combobox", { name: "Member", exact: true }).selectOption("Wren");
    await hall.getByRole("combobox", { name: "Assignment", exact: true }).selectOption("scout");
    await expect(hall.locator(".clan-assignment-list")).toContainText("Shrine scout");
    await button("Collect clan reward").click();
    await expect(button("Reward collected")).toBeDisabled();
    await hall.getByRole("spinbutton", { name: "Quantity" }).fill("2");
    await button("Contribute materials").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(hall.getByRole("alert")).toContainText("contribution is unconfirmed");
    await button("Mentor").click();
    await expect(hall).toHaveCount(0);
    await button("Overview").click();
    await button("Retry recorded contribution").click();
    await expect(hall).toContainText("Your share 2 / 10");
    await expect(hall).toContainText("4 held");
    await expect(button("Retry recorded contribution")).toHaveCount(0);
    await expect(button("Reward collected")).toBeDisabled();
    await expect(hall.locator(".clan-assignment-list")).toContainText("Shrine scout");
    expect(actions).toEqual(["assign", "claim", "fund", "fund"]);
    expect(orders[0]?.requestId).toBeTruthy();
    expect(orders[1]).toEqual(orders[0]);
    expect(runtime.saveConflictCount()).toBe(0);
});
