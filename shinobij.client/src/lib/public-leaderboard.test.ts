import { strict as assert } from "node:assert";
import test from "node:test";
import { readPublicBoards, readPublicGateWeek, readPublicTournament } from "./public-leaderboard";

test("an empty Hall board is confirmed separately from a damaged or missing board", () => {
    const row = { name: "Beryl", value: 1300, rank: 1, label: "1300 Elo" };
    const pressed = { id: "ranked", rows: [row] };
    const list = readPublicBoards({ boards: [null, pressed, { id: "xp", rows: [] }, { id: "level", rows: [{ ...row, name: {} }] }] });
    assert.deepEqual(list.get("ranked")?.rows, [row]);
    assert.deepEqual(list.get("xp")?.rows, []);
    assert.equal(list.has("level"), false);
    assert.equal(list.has("pets"), false);
    for (const bad of [{ ...row, rank: 3 }, { ...row, label: {} }, { ...row, value: Infinity }, { ...row, village: [] }, null]) {
        assert.equal(readPublicBoards({ boards: [{ ...pressed, rows: [bad] }] }).size, 0);
    }
    for (const bad of [null, {}, { boards: "loading" }]) assert.throws(() => readPublicBoards(bad));
});

test("weekly Gate rows require a ranked player and a valid floor", () => {
    const row = { name: "Bay", floor: 3, rank: 1 };
    assert.equal(readPublicGateWeek({ leaderboard: [row] }).leaderboard[0], row);
    assert.deepEqual(readPublicGateWeek({ leaderboard: [] }).leaderboard, []);
    for (const data of [{}, { leaderboard: [null] }, { leaderboard: [{ ...row, floor: -1 }] },
        { leaderboard: [row, row] }, { leaderboard: [], affix: { name: "Night" } }]) {
        assert.throws(() => readPublicGateWeek(data));
    }
});

test("a public tournament schedule stands alone, and no event requires a confirmed empty result", () => {
    const schedule = { status: "signup", signupEndsAt: 100, endsAt: 200 };
    assert.deepEqual(readPublicTournament({ tournamentSchedule: schedule }), { schedule, tournament: null });
    assert.deepEqual(readPublicTournament({ arenaTournament: null }), { schedule: null, tournament: null });
    const prior = { name: "Cup", participants: ["Beryl", "Bay"], winnerName: "Beryl" };
    assert.deepEqual(readPublicTournament({ arenaTournament: prior }).tournament, prior);
    for (const data of [{}, { arenaTournament: {} }, { arenaTournament: { ...prior, participants: {} } },
        { tournamentSchedule: { ...schedule, endsAt: 50 }, arenaTournament: null }]) {
        assert.throws(() => readPublicTournament(data));
    }
});
