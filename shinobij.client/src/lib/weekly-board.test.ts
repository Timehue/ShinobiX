import assert from "node:assert/strict";
import { test } from "node:test";
import { noteServerTime, resetServerClock } from "./server-clock";
import { weeklyRefreshDelay, claimWeeklyMission, fetchWeeklyBoard, isWeeklyBoard, mergeWeeklyBoard, rewardText, weeklyClaimErrorText } from "./weekly-board";
import { commitAuthoritativeMissionClaim } from "./versioned-mission-claim";

const goal = {
    id: "ore", name: "Ore Seeker", desc: "Earn mining XP.", target: 500,
    progress: 500, complete: true, claimed: false, reward: { ryo: 50 },
};
const board = { weekKey: "w1", endsAt: Date.UTC(2027, 0, 4), missions: [goal] };
const balances = { ryo: 150, boneCharms: 1, fateShards: 2 };
const receipt = {
    ok: true, weekKey: board.weekKey, missionId: goal.id, reward: goal.reward, balances,
    character: { name: "River Stone", ...balances }, _saveVersion: 2,
};

test("a late board read cannot undo a paid goal, but the next week starts fresh", async t => {
    let payload: unknown = board;
    t.mock.method(globalThis, "fetch", () => Response.json(payload));
    const fresh = await fetchWeeklyBoard("River Stone");
    assert.deepEqual(fresh, board);
    const paid = { ...board, missions: [{ ...goal, claimed: true }] };
    assert.deepEqual(mergeWeeklyBoard(paid, board), paid);
    const next = { ...board, weekKey: "w2" };
    assert.deepEqual(mergeWeeklyBoard(paid, next), next);
    for (const bad of [null, {}, { ...board, missions: [null] }, { ...board, missions: [{ ...goal, reward: {} }] }]) {
        assert.equal(isWeeklyBoard(bad), false);
        payload = bad;
        assert.equal(await fetchWeeklyBoard("River Stone"), null);
    }
});

test("the claim carries its week and a delayed version cannot restore an older wallet", async t => {
    let answer!: (reply: Response) => void;
    let sent: unknown;
    t.mock.method(globalThis, "fetch", (_url: string, init: RequestInit) => {
        sent = JSON.parse(String(init.body));
        return new Promise<Response>(resolve => { answer = resolve; });
    });
    const claim = claimWeeklyMission("River Stone", goal.id, board.weekKey);
    assert.deepEqual(sent, { playerName: "River Stone", missionId: goal.id, weekKey: board.weekKey });
    let wallet = { ryo: 125, version: 3 };
    answer(Response.json(receipt));
    const result = await claim;
    assert.equal(result.ok, true);
    assert.equal(commitAuthoritativeMissionClaim(result, (character, version) => {
        if (Number(version) < wallet.version) return false;
        wallet = { ryo: character.ryo, version: Number(version) };
        return true;
    }), false);
    assert.deepEqual(wallet, { ryo: 125, version: 3 });
    assert.equal(rewardText(result.reward!), "+50 ryo");
});

test("a different player, mission, week, partial payout or ambiguous receipt stays retryable", async t => {
    let payload: unknown;
    t.mock.method(globalThis, "fetch", () => Response.json(payload));
    const claim = () => claimWeeklyMission("River Stone", goal.id, board.weekKey);
    for (const bad of [
        { weekKey: "w2" }, { missionId: "fish" }, { _saveVersion: 0 }, { _saveVersion: "2" },
        { character: { name: "Other", ...balances } }, { balances: { ...balances, ryo: 99 } },
        { balances: { ...balances, fateShards: 3 } }, { balances: { ...balances, boneCharms: 4 } },
        { reward: null }, { reward: { ryo: -1 } }, { character: null },
    ]) {
        payload = { ...receipt, ...bad };
        const result = await claim();
        assert.equal(result.ok, false);
        assert.match(weeklyClaimErrorText(result), /confirm/i);
    }
    payload = { ...receipt, reward: undefined, alreadyClaimed: true };
    const replay = await claim();
    assert.equal(replay.ok, true);
    assert.equal(replay.alreadyClaimed, true);
    assert.equal(replay.reward, undefined);
    assert.equal(commitAuthoritativeMissionClaim(replay, (c, v) => c.ryo === 150 && v === 2), true);
});

test("weekly rotation uses server time and a delayed board gets another check", t => {
    const local = board.endsAt - 180_000;
    t.mock.method(Date, "now", () => local);
    t.after(resetServerClock);
    noteServerTime(board.endsAt - 1_000, local, local);
    assert.equal(weeklyRefreshDelay(board.endsAt), 1_250);
    noteServerTime(board.endsAt + 5000, local, local);
    assert.equal(weeklyRefreshDelay(board.endsAt), 30_000);
    assert.equal(weeklyRefreshDelay(board.endsAt + 7 * 86_400_000), 7 * 86_400_000 - 4_750);
    assert.equal(weeklyRefreshDelay(Number.MAX_SAFE_INTEGER), 7 * 86_400_000 + 250);
});

test("a weekly mission explains the rank required by the server", async t => {
    t.mock.method(globalThis, "fetch", async () => Response.json({ error: "mission_not_eligible", reason: "rank-too-low", requiredRank: "Chunin" }, { status: 403 }));
    const refusal = await claimWeeklyMission("River Stone", goal.id, board.weekKey);
    assert.equal(refusal.ok, false);
    assert.match(weeklyClaimErrorText(refusal), /Chunin/);
});
