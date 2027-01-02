import { expect, test, type Page } from "@playwright/test";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

const player = String(uiAuditSave().character!.name);

// The phone runs five minutes ahead of the server. The second invitation arrives
// on the same heartbeat so an early removal would expose it during the first reply.
function invitation(id: string, fromName: string) {
    return {
        id, fromName, toName: player, mode: "standard",
        createdAt: Date.now() - 300_000,
        challenger: { name: fromName, level: 30, village: "Stormveil Village" },
    };
}

function deferred() {
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    return { release, waiting };
}

async function inbox(page: Page) {
    const runtime = await installUiAuditRuntime(page, { ...uiAuditSave(), currentSector: 12 });
    const first = invitation("duel-one", "Reed");
    const second = invitation("duel-two", "Willow");
    const state = { pending: [first, second], beats: 0 };
    await page.route("**/api/player/heartbeat", route => {
        state.beats++;
        return route.fulfill({ json: {
            serverNow: Date.now() - 300_000, sector: 12, traveling: false,
            allPlayers: [], sectorMates: [], pendingChallenges: state.pending,
        } });
    });
    const dialog = page.getByRole("alertdialog", { name: "Incoming challenge" });
    const accept = dialog.locator(".ic-accept");
    const decline = dialog.locator(".ic-decline");
    const boot = async () => {
        await expectUiAuditBoot(page, runtime, "worldMap");
        await expect(dialog).toContainText("Reed");
        await expect(dialog).toContainText("+1 more challenge");
    };
    return { runtime, first, second, state, dialog, accept, decline, boot };
}

test("an invitation waits for the previous reply and follows withdrawals on the next heartbeat", async ({ page }) => {
    test.setTimeout(120_000);
    const { first, second, state, dialog, accept, decline, boot } = await inbox(page);
    const reply = deferred(), posted: string[] = [];
    await page.route("**/api/player/challenge", async route => {
        const id = route.request().postDataJSON().challenge.id;
        posted.push(id);
        await reply.waiting;
        return route.fulfill({ json: { ok: true, challengeId: id } });
    });
    try {
        await boot();
        await accept.focus();
        await page.keyboard.press("Shift+Tab");
        await expect(decline).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(accept).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(dialog).toBeVisible();
        expect(posted).toEqual([]);
        await decline.click();
        await expect.poll(() => posted).toEqual([first.id]);
        state.pending = [second];
        await expect(dialog).toContainText("Willow", { timeout: 30_000 });
        await expect(accept).toBeDisabled();
        await expect(decline).toBeDisabled();
    } finally {
        reply.release();
    }
    await expect(accept).toBeEnabled();
    state.pending = [];
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    expect(posted).toEqual([first.id]);
});

function session(battleId: string, opponent: string) {
    const fighter = (name: string, pos: number) => ({
        name, hp: 500, maxHp: 500, chakra: 500, maxChakra: 500, stamina: 500, maxStamina: 500,
        shield: 0, pos, character: { name, level: 30, village: "Stormveil Village" }, statuses: [],
    });
    return {
        battleId, stateRevision: 1, p1: fighter(opponent, 10), p2: fighter(player, 30),
        round: 1, activePlayer: "p1", ap: { p1: 100, p2: 100 }, actionsThisTurn: 0,
        cooldowns: { p1: {}, p2: {} }, log: [], status: "active", winner: null,
        joined: { p1: true, p2: true }, createdAt: Date.now(), lastMoveAt: Date.now(), turnStartedAt: Date.now(),
    };
}

test("a rejected spar stays retryable and a published battle opens before notification finishes", async ({ page }) => {
    test.setTimeout(120_000);
    const { first, second, state, dialog, accept, decline, boot } = await inbox(page);
    const publishing = deferred(), notification = deferred();
    const creates: string[] = [], notices: string[] = [];
    let live: ReturnType<typeof session> | undefined;
    await page.route("**/api/pvp/**", async route => {
        const request = route.request(), url = new URL(request.url());
        if (url.pathname === "/api/pvp/session" && request.method() === "POST") {
            const { challengeId, battleId } = request.postDataJSON();
            creates.push(challengeId);
            if (creates.length === 1) return route.fulfill({ status: 400, json: { error: "Please try again." } });
            await publishing.waiting;
            live = session(battleId, first.fromName);
            state.pending = [second];
            return route.fulfill({ json: { battleId, session: live } });
        }
        if (live && !url.searchParams.has("pending")) return route.fulfill({ json: live });
        return route.fallback();
    });
    await page.route("**/api/player/challenge", async route => {
        const challenge = route.request().postDataJSON().challenge;
        notices.push(challenge.id);
        await notification.waiting;
        return route.fulfill({ json: { ok: true, challengeId: challenge.id } });
    });
    await boot();
    await accept.click();
    const notice = page.getByRole("alertdialog", { name: "Notice" });
    await expect(notice).toContainText("could not be accepted");
    await notice.getByRole("button", { name: "OK" }).click();
    await expect(dialog).toContainText("Reed");
    try {
        await accept.click();
        await expect.poll(() => creates).toEqual([first.id, first.id]);
        await expect(accept).toBeDisabled();
        await expect(decline).toBeDisabled();
        await expect(dialog).toContainText("Reed");
        publishing.release();
        await expect(page.locator('.app-shell[data-screen="pvpBattle"]')).toBeVisible();
        await expect.poll(() => notices).toEqual([first.id]);
        const beat = state.beats;
        await expect.poll(() => state.beats, { timeout: 30_000 }).toBeGreaterThan(beat);
        await expect(dialog).toHaveCount(0);
        expect(creates).toEqual([first.id, first.id]);
    } finally {
        publishing.release();
        notification.release();
    }
});

test("a failed acceptance cannot restore a withdrawn invitation or decline the next one", async ({ page }) => {
    test.setTimeout(120_000);
    const { second, state, dialog, accept, decline, boot } = await inbox(page);
    const response = deferred(), notices: string[] = [];
    let attempts = 0;
    await page.route("**/api/pvp/session", async route => {
        if (route.request().method() !== "POST") return route.fallback();
        attempts++;
        await response.waiting;
        return route.fulfill({ status: 400, json: { error: "Invitation withdrawn." } });
    });
    await page.route("**/api/player/challenge", route => {
        const id = route.request().postDataJSON().challenge.id;
        notices.push(id);
        return route.fulfill({ json: { ok: true, challengeId: "different" } });
    });
    try {
        await boot();
        await accept.click();
        await expect.poll(() => attempts).toBe(1);
        state.pending = [second];
        await expect(dialog).toContainText("Willow", { timeout: 30_000 });
        await expect(accept).toBeDisabled();
    } finally {
        response.release();
    }
    const notice = page.getByRole("alertdialog", { name: "Notice" });
    await expect(notice).toContainText("Reed");
    await notice.getByRole("button", { name: "OK" }).click();
    await expect(dialog).toContainText("Willow");
    await expect(dialog).not.toContainText("more challenge");
    await decline.click();
    const prompt = page.getByRole("alertdialog", { name: "Decline unconfirmed" });
    await expect(prompt.getByRole("button", { name: "Keep invitation" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(prompt).toHaveCount(0);
    await expect(dialog).toContainText("Willow");
    await expect(accept).toBeEnabled();
    expect(notices).toEqual([second.id]);
});

test("the next invitation leaves the result and exit button clear until returning to the field", async ({ page }) => {
    test.setTimeout(120_000);
    const { runtime, first, second, state, dialog, accept, boot } = await inbox(page);
    const claims: string[] = [], created: string[] = [], delivered: string[] = [];
    let result: (Omit<ReturnType<typeof session>, "winner"> & { winner: string }) | null = null;
    await page.route("**/api/pvp/**", route => {
        const req = route.request(), url = new URL(req.url());
        if (url.pathname === "/api/pvp/claim-rewards") {
            const body = req.postDataJSON();
            claims.push(body.outcome + (body.completionAck ? "-done" : ""));
            return route.fulfill({ json: {
                ok: true, completionPending: !body.completionAck,
                rewardAuthorized: false, progressionAuthorized: false,
                character: runtime.serverSave().character, _saveVersion: runtime.currentVersion(),
            } });
        }
        if (url.searchParams.has("pending")) return route.fallback();
        if (url.pathname === "/api/pvp/session" && req.method() === "POST") {
            const body = req.postDataJSON();
            created.push(body.challengeId);
            result = { ...session(body.battleId, first.fromName), round: 4, status: "done", winner: "p2" };
            result.p1.hp = 0;
            state.pending = [second];
            return route.fulfill({ json: { battleId: body.battleId, session: result } });
        }
        if (result) return route.fulfill({ json: result });
        return route.fallback();
    });
    await page.route("**/api/player/challenge", route => {
        const { challenge } = route.request().postDataJSON();
        delivered.push(challenge.id);
        return route.fulfill({ json: { ok: true, challengeId: challenge.id } });
    });
    await boot();
    await accept.click();
    await expect.poll(() => claims).toEqual(["win", "win-done"]);
    const back = page.getByRole("button", { name: /Return to Sector 12/ });
    await expect(back).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await back.click();
    await expect(page.locator('.app-shell[data-screen="worldMap"]')).toBeVisible();
    await expect(dialog).toContainText("Willow");
    expect(runtime.saveConflictCount()).toBe(0);
    expect(created).toEqual([first.id]);
    expect(delivered).toEqual([first.id]);
    expect(claims).toEqual(["win", "win-done"]);
});
