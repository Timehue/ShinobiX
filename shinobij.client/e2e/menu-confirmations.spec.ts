import { LATEST_PATCH_NOTE } from "../src/data/patch-notes";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createFirstPactProgress, type FirstPactProgress } from "../../shared/first-pact-contract";
import { newJourney } from "../../shared/first-pact-journey";
import { installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";
import { openLandingLogin } from "./helpers/landing-navigation";

async function openChoice(page: Page, trigger: Locator, title: string, action: string, safe = "Cancel") {
    await trigger.focus();
    await trigger.press("Enter");
    const card = page.getByRole("alertdialog", { name: title });
    const cancel = card.getByRole("button", { name: safe, exact: true });
    const accept = card.getByRole("button", { name: action, exact: true });
    await expect(cancel).toBeFocused();
    for (const button of [cancel, accept]) {
        await expect(button).toBeInViewport({ ratio: 1 });
        await expect.poll(() => button.evaluate(el => {
            const r = el.getBoundingClientRect();
            return r.height >= 48 && [r.left + 5, r.right - 5].every(x =>
                [r.top + 5, r.bottom - 5].every(y => el.contains(document.elementFromPoint(x, y))));
        })).toBe(true);
    }
    await page.keyboard.press("Shift+Tab");
    await expect(accept).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(cancel).toBeFocused();
    return { card, accept };
}

test("the registrar keeps the Unbroken run on Enter and Escape and submits only a confirmed exit", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await installUiAuditRuntime(page, uiAuditSave());
    await page.addInitScript(() => localStorage.setItem("lastScreen.v1", "firstPact"));
    const base = createFirstPactProgress(1_700_000_000_000);
    const progress: FirstPactProgress = {
        ...base, replays: { ...base.replays, run: { hard: true, round: 2 } }, chapter: 4, mainStep: "complete", courtStanding: 1_600,
        flags: ["crossed-celestial-threshold", "first-pact-complete"],
        journey:{...newJourney(),veteran:true,veteranEntryChosen:true,scene:null,position:{area:'tournament-lobby',x:6,y:4},
            lobbyReturn:{position:newJourney().position,scene:null}},
        lastPosition: { x: 44, y: 43, district: base.lastPosition.district },
        stableQuest: { status: "complete", tournamentWins: 3, battleProofs: [] },
        finalTrial: { wins: 4, battleProofs: [] },
    };
    let submissions = 0;
    await page.route("**/api/first-pact/state", route => {
        if (route.request().postDataJSON().action === "replay-unbroken-abandon") {
            submissions++;
            progress.replays.run = null;
        }
        return route.fulfill({ json: { ok: true, progress } });
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: /Interact E/ }).click();
    const desk = page.getByRole("dialog", { name: "Desk" });
    const resume = desk.getByRole("button", { name: "Unfinished Court run" });
    await resume.click();
    const trigger = desk.getByRole("button", { name: "Give up this run" });
    const open = () => openChoice(page, trigger, "Give up this run?", "Give up run", "Keep run");
    for (const key of ["Enter", "Escape"]) {
        const { card } = await open();
        await expect(card).toContainText("lose its progress");
        await page.keyboard.press(key);
        await expect(card).toBeHidden();
        await expect(trigger).toBeFocused();
        await expect(resume).toHaveAttribute("aria-pressed", "true");
        expect(submissions).toBe(0);
    }
    await page.setViewportSize({ width: 568, height: 320 });
    const { accept } = await open();
    await accept.click();
    await expect.poll(() => submissions).toBe(1);
    await expect(resume).toBeHidden();
    expect(submissions).toBe(1);
});

test("staff decisions keep Cancel first and retain the selected target and reason", async ({ page }) => {
    test.setTimeout(120_000);
    const account = "Admin 1";
    const save = uiAuditSave();
    await installUiAuditRuntime(page, save);
    await page.addInitScript((version) => {
        localStorage.clear();
        localStorage.setItem("patchNotes.lastSeenVersion.v1", version);
        localStorage.setItem("shinobix:storage-notice-ack", "1");
    }, LATEST_PATCH_NOTE?.version ?? "");
    await page.route("**/api/admin-auth", route => route.fulfill({ json: { success: true, account, role: "full", token: null } }));
    let version = 1;
    await page.route(/\/api\/save\/admin[^/]*$/i, route => route.fulfill({ json: route.request().method() === "GET"
        ? { ...save, character: { ...save.character, name: account, level: 1 }, _saveVersion: version }
        : { ok: true, _saveVersion: ++version } }));

    const posts: Array<Record<string, unknown>> = [];
    // The panels check each reply, so these carry the fields the server sends.
    const objective = { clan: "Copper Flowers", level: 3, hallTier: { stored: 0, allowedByLevel: 1 },
        run: { runId: "summer-watch-1", name: "Summer Watch", status: "filling", startedAt: 100 }, rival: null, blade: null, beastSeal: null };
    const party = { partyId: "garden-12", version: 4, status: "forming", readyCount: 1, memberCount: 2 };
    let sendRefresh!: () => void;
    const refresh = new Promise<void>(resolve => { sendRefresh = resolve; });
    let refreshing = false;
    await page.route("**/api/admin/clan-boss-operations*", async route => {
        const request = route.request();
        if (request.method() === "POST") posts.push(request.postDataJSON());
        else if (refreshing) await refresh;
        return route.fulfill({ json: { ok: true, recovered: true, clan: objective.clan, objective, feature: {},
            totals: { parties: 1, byStatus: { forming: 1 } }, parties: [party] } });
    });
    let closed = false;
    await page.route("**/api/admin/catacombs-operations", route => {
        if (route.request().method() === "POST") {
            const body = route.request().postDataJSON();
            closed = body.closed;
            posts.push(body);
        }
        return route.fulfill({ json: { ok: true, generatedAt: 100, closed, overdue: 0, runs: [] } });
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await openLandingLogin(page);
    await page.getByRole("button", { name: "Use a name and password" }).click();
    // The staff entrance opens a second form. Its local reply selects the role.
    await page.getByLabel("Name", { exact: true }).fill("Admin 2");
    await page.getByPlaceholder("Enter your password").fill("fixture-entry");
    await page.getByRole("button", { name: /Enter village/ }).click();
    await expect(page.getByRole("heading", { name: "Admin Login" })).toBeVisible();
    await page.getByLabel("Password", { exact: true }).fill("fixture-entry");
    await page.getByRole("button", { name: "Login", exact: true }).click();
    await page.getByRole("dialog", { name: /A Timed Issue Seal/ }).getByRole("button", { name: "Skip", exact: true }).click();
    await page.locator(".admin-panel-switcher").getByRole("button", { name: /Diagnostics/ }).click();
    const section = (name: string) => page.getByRole("tab", { name, exact: true });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const check = async (target: Locator, title: string, action: string, message: string, body: Record<string, unknown>) => {
        const count = posts.length;
        const { card } = await openChoice(page, target, title, action);
        await expect(card).toContainText(message);
        await page.keyboard.press("Enter");
        await expect(target).toBeFocused();
        expect(posts).toHaveLength(count);
        const { accept } = await openChoice(page, target, title, action);
        await accept.click();
        await expect.poll(() => posts.length).toBe(count + 1);
        expect(posts.at(-1)).toMatchObject({ ...body, confirm: true });
    };
    await section("Clan Boss").click();
    const disband = button("Confirm recovery disband");
    await expect(disband).toBeVisible();
    // A refresh can return a new record while the operator is reading the prompt.
    refreshing = true;
    try {
        await button("Refresh").click();
        await expect(page.getByText("Loading...", { exact: true })).toBeVisible();
        const { card } = await openChoice(page, disband, "Clan Boss", "Disband party");
        await expect(card).toContainText("garden-12 at version 4");
        party.version = 5;
    } finally {
        sendRefresh();
    }
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(disband).toBeFocused();
    expect(posts).toHaveLength(0);
    await check(disband, "Clan Boss", "Disband party", "garden-12 at version 5", {
        action: "recover-disband", partyId: party.partyId, expectedVersion: 5, reason: "session-missing",
    });
    await page.getByLabel("Clan name", { exact: true }).fill(objective.clan);
    await button("Load").click();
    await check(button("Reset objective"), "Clan objective", "Apply change", objective.clan, {
        action: "reset-clan-objective", clan: objective.clan, reason: "session-missing",
    });
    await section("Catacombs").click();
    await check(button("Close the Catacombs"), "Catacombs", "Close mode", "Open runs play to their end.", {
        action: "set-closed", closed: true,
    });
    await check(button("Reopen the Catacombs"), "Catacombs", "Reopen", "Reopen the Catacombs?", {
        action: "set-closed", closed: false,
    });
    await expect(button("Close the Catacombs")).toBeVisible();
    expect(posts).toHaveLength(4);
});
