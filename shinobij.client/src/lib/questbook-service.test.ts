import assert from "node:assert/strict";
import test from "node:test";
import type { Character } from "../types/character";
import { postQuestbook } from "./questbook-service";
import { timeLeftLabel } from "./questbook";

const pet = { id: "qb-gauntlet", stage: 0, baseline: 8, target: 3, choices: {}, deadline: null };
const final = { ...pet, stage: 1, baseline: 11, target: 1 };
const player = { name: "Miri", totalPetWins: 15, ryo: 410, fateShards: 22, activeQuestbook: pet } as Character;
const ready = { ...player, activeQuestbook: final };
const paid = {
    ok: true, activeQuestbook: null, _saveVersion: 12, totalRyo: 723, totalFateShards: 7,
    ryo: 400, fateShards: 1, questTitles: ["Beast-Crowned"], questStandings: ["bell-raw"],
};
const json = (data: unknown, status = 200) => Response.json(data, { status });

function account(start: Character = player, allow = true, current: Character | null = start) {
    const accepted: number[] = [];
    const view = { current };
    const run = (action: Parameters<typeof postQuestbook>[3], key?: string) => postQuestbook(start, change => {
        view.current = typeof change === "function" ? change(view.current) : change;
    }, v => { accepted.push(v); return allow; }, action, key);
    return { run, accepted, view };
}

test("a journal stage uses the server baseline even when the local activity count is ahead", async (t) => {
    const req = t.mock.method(globalThis, "fetch", async () => json({ ok: true, advanced: true, activeQuestbook: final, _saveVersion: 9 }));
    const { run, accepted, view } = account();
    await run("advance");
    assert.deepEqual(JSON.parse(String(req.mock.calls[0].arguments[1]?.body)), { playerName: "Miri", action: "advance", expectedQuest: pet });
    assert.deepEqual(view.current?.activeQuestbook, final);
    assert.equal(view.current?.totalPetWins, 15);
    assert.deepEqual(accepted, [9]);
});

test("a lost or invalid abandonment leaves the quest available to retry", async (t) => {
    const cases = [
        () => { throw new Error("offline"); },
        () => json({ ok: true, activeQuestbook: null, _saveVersion: 55 }, 503),
        () => json({ ok: true }), () => json({ ok: true, _saveVersion: 20, activeQuestbook: pet }),
        () => new Response("{"),
    ];
    t.mock.method(globalThis, "fetch", async () => cases.shift()!());
    const { run, accepted, view } = account();
    while (cases.length) {
        await assert.rejects(run("abandon"));
        assert.equal(view.current, player);
    }
    assert.deepEqual(accepted, []);
});

test("a stale request adopts the current quest but cannot delete the newer stage", async (t) => {
    t.mock.method(globalThis, "fetch", async () => json({ ok: false, reason: "changed", _saveVersion: 9, activeQuestbook: final }));
    const { run, view } = account();
    assert.equal((await run("abandon")).ok, false);
    assert.deepEqual(view.current?.activeQuestbook, final);
});

test("a replay restores committed totals and standing once without using local balances", async (t) => {
    t.mock.method(globalThis, "fetch", async () => json({ ...paid, replayed: true }));
    const { run, view } = account(ready);
    await run("claim");
    await run("claim");
    assert.deepEqual(view.current, { ...player, ryo: 723, fateShards: 7, activeQuestbook: null,
        questTitles: paid.questTitles, questStandings: paid.questStandings });
});

test("late and partial payout replies never replace a different character or consume a version", async (t) => {
    let reply: unknown = paid;
    t.mock.method(globalThis, "fetch", async () => json(reply));
    const late = account(ready, false);
    assert.equal((await late.run("claim")).ok, false);
    assert.equal(late.view.current, ready);
    const other = { ...player, name: "Rin" };
    const switched = account(ready, true, other);
    await switched.run("claim");
    assert.equal(switched.view.current, other);
    const { run, accepted, view } = account(ready);
    for (reply of [{ ...paid, totalFateShards: undefined }, { ...paid, totalRyo: -1 }, { ...paid, questTitles: [false] }]) {
        await assert.rejects(run("claim"));
    }
    assert.deepEqual(accepted, []);
    assert.equal(view.current, ready);
});

test("choices and expired timers both restore the confirmed branch and timer", async (t) => {
    const timed = { id: "qb-bell", stage: 2, baseline: 33, target: 4, choices: { curse: "raw" }, deadline: 1_801_000 };
    const choice = { ...timed, stage: 1, choices: {}, target: 0, deadline: null };
    const req = t.mock.method(globalThis, "fetch", async () => json({ ok: true, activeQuestbook: timed, _saveVersion: 13 }));
    const { run, view } = account({ ...player, activeQuestbook: choice });
    await run("choose", "raw");
    assert.deepEqual(view.current?.activeQuestbook, timed);
    const reset = { ...timed, baseline: 36, deadline: 3_601_005 };
    req.mock.mockImplementation(async () => json({ ok: false, reason: "expired", activeQuestbook: reset, _saveVersion: 14 }));
    const next = account(view.current!);
    await next.run("advance");
    assert.deepEqual(next.view.current?.activeQuestbook, reset);
    for (const incomplete of [{ ...timed, stage: 40 }, { ...timed, deadline: undefined }]) {
        req.mock.mockImplementation(async () => json({ ok: true, activeQuestbook: incomplete, _saveVersion: 15 }));
        await assert.rejects(run("choose", "raw"));
        assert.deepEqual(view.current?.activeQuestbook, timed);
    }
    assert.equal(timeLeftLabel(1_001, 1_000), "0:01");
    assert.equal(timeLeftLabel(1_001, 1_002), "0:00");
});
