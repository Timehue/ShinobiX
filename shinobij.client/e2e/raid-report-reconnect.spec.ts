import { expect, test } from "@playwright/test";
import { installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

test("reconnecting presents a raid once, after the matching mission can be restored", async ({ page }) => {
    const save = uiAuditSave();
    const owner = String(save.character?.name);
    const runtime = await installUiAuditRuntime(page, save);
    const battleId = "river-watch";
    const key = "pvpRaidReportOutbox.v1:" + owner.toLowerCase();
    const missionId = "river-road";
    const otherKey = "pvpRaidReportOutbox.v1:reedboat";
    await page.addInitScript(({ key, otherKey, battleId }) => {
        const parked = (id: string) => JSON.stringify([{ battleId: id, sector: 12, addedAt: Date.now() }]);
        localStorage.setItem(key, parked(battleId));
        localStorage.setItem(otherKey, parked("elsewhere"));
        window.addEventListener("profession-mission-complete", event => {
            const detail = (event as CustomEvent).detail;
            if (detail.name === "River watch") {
                const count = Number(sessionStorage.getItem("raidNotices") ?? 0);
                sessionStorage.setItem("raidNotices", String(count + 1));
            }
        });
    }, { key, otherKey, battleId });
    const reports: unknown[] = [];
    const reads: unknown[] = [];
    await page.route("**/api/missions/report-raid", route => {
        reports.push(route.request().postDataJSON());
        return route.fulfill({ json: {
            ok: true, battleId: reports.length === 1 ? "other" : battleId, alreadyReported: true, sector: 12,
            fetchMissionsCredited: [missionId, missionId],
            missionsCompleted: [{ id: "river", name: "River watch", xpReward: 14 }],
        } });
    });
    await page.route("**/api/missions/field-trail", route => {
        const request = route.request().postDataJSON();
        if (request.missionId !== missionId) return route.fallback();
        reads.push(request);
        if (reads.length === 1) return route.fulfill({ status: 503, json: { ok: false } });
        const state = { missionId, runId: "crossing-a", acceptedAt: Date.now() };
        const ledger = { acceptedMissionIds: [missionId], missionProgress: { [missionId]: 1 } };
        const character = { ...runtime.serverSave().character, serverFieldMissionRuns: { [missionId]: state } };
        runtime.commitServerSave({ ...ledger, character }, runtime.currentVersion() + 1);
        return route.fulfill({ json: { ok: true, character, state, ...ledger, _saveVersion: runtime.currentVersion() } });
    });
    const parked = (k: string) => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "[]"), k);
    const notices = () => page.evaluate(() => Number(sessionStorage.getItem("raidNotices") ?? 0));
    const reconnect = () => page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect.poll(() => reports.length).toBe(1);
    await reconnect();
    await expect.poll(() => reads.length).toBe(1);
    expect(reports).toHaveLength(2);
    expect(await parked(key)).toHaveLength(1);
    expect(await notices()).toBe(0);
    // Check the transient notification during reconnect, before the extra
    // storage round trips. It disappears automatically after 4.5 seconds.
    await Promise.all([
        expect(page.getByText("River watch", { exact: true }).first()).toBeVisible(),
        reconnect(),
    ]);
    await expect.poll(notices).toBe(1);
    await expect.poll(() => parked(key)).toEqual([]);
    expect(await parked(otherKey)).toMatchObject([{ battleId: "elsewhere" }]);
    expect(reports).toEqual(Array(3).fill({ playerName: owner, battleId }));
    expect(reads).toEqual(Array(2).fill({ playerName: owner, missionId, action: "state" }));
    expect(runtime.saveConflictCount()).toBe(0);
});
