import { expect, test } from "@playwright/test";
import { expectUiAuditBoot, installUiAuditRuntime } from "./helpers/ui-audit-runtime";

test("older battle history retries the same page and filters live actions for the second fighter", async ({ page }) => {
    const runtime = await installUiAuditRuntime(page);
    const recent = {
        battleId: "stored-a", opponent: "Rainfall", startedAt: 90, endedAt: 100, rounds: 3,
        mode: "PvP", ranked: false, outcome: "win", winner: "p1",
    };
    const older = { ...recent, battleId: "stored-b", opponent: "Sandbank", startedAt: 10, endedAt: 30 };
    const attempts: string[] = [];
    await page.route("**/api/pvp/combat-history*", route => {
        const cursor = new URL(route.request().url()).searchParams.get("cursor");
        if (cursor === null) return route.fulfill({ json: { entries: [recent], nextCursor: 1 } });
        attempts.push(cursor);
        if (attempts.length === 1) return route.fulfill({ status: 503, json: {} });
        // A new result landed between page requests, shifting one row down.
        return route.fulfill({ json: { entries: [recent, older] } });
    });
    const action = {
        battleId: older.battleId, round: 1, actionType: "jutsu", result: "applied",
        actorDelta: {}, targetDelta: { hp: -5 }, summaryLines: ["A strike lands."],
    };
    await page.route("**/api/pvp/combat-log?*", route => route.fulfill({
        json: {
            battleId: older.battleId, battle: null, source: "receipts",
            entries: [
                { ...action, seq: 1, createdAt: 10, actorRole: "p1", actorName: "Sandbank", targetRole: "p2",
                    targetName: "AuditNinja", actionId: "wave", actionName: "Wave" },
                { ...action, seq: 2, createdAt: 15, actorRole: "p2", actorName: "AuditNinja", targetRole: "p1",
                    targetName: "Sandbank", actionId: "spark", actionName: "Spark" },
            ],
        },
    }));
    await expectUiAuditBoot(page, runtime, "profile");
    await page.getByRole("navigation", { name: "Character sections" })
        .getByRole("button", { name: "Battles", exact: true }).click();
    const panel = page.locator(".battle-history-panel");
    const cards = panel.locator(".bh-card-server");
    const more = panel.getByRole("button", { name: "Load older battles" });
    await more.click();
    await expect(panel.getByRole("alert")).toBeVisible();
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText(recent.opponent);
    await panel.getByRole("button", { name: "Retry" }).click();
    await expect(cards).toHaveCount(2);
    expect(attempts).toEqual(["1", "1"]);
    await expect(more).toHaveCount(0);
    await expect(cards.last()).toContainText(older.opponent);
    await cards.last().click();

    const filters = page.getByRole("group", { name: "Filter actions by fighter" });
    const actions = page.locator(".bt-node-label");
    await expect(actions).toHaveText(["Wave", "Spark"]);
    await filters.getByRole("button", { name: "You", exact: true }).click();
    await expect(actions).toHaveText(["Spark"]);
    await filters.getByRole("button", { name: "Opponent", exact: true }).click();
    await expect(actions).toHaveText(["Wave"]);
    await filters.getByRole("button", { name: "All", exact: true }).click();
    await expect(actions).toHaveText(["Wave", "Spark"]);
});
