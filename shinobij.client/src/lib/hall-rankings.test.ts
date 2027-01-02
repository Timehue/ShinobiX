import test from "node:test";
import assert from "node:assert/strict";
import type { Character, PlayerRecord } from "../types/character";
import { villageWarRecords } from "./world-state";
import { hallPlayers, hallTop, seasonChampion, readRankedSeason, readWarfrontStandings, validAnnouncements, validEras, validHallEntries } from "./hall-rankings";

test("a partial Warfront response cannot displace the last confirmed standings", () => {
    const row = { name: "Gale", rank: 1, record: { wins: 3, losses: 0 } };
    const ladder = [row, { ...row, name: "Brook", rank: 2 }];
    assert.deepEqual(readWarfrontStandings({ ladder }), ladder);
    assert.deepEqual(readWarfrontStandings({ ladder: [] }), []);
    for (const bad of [undefined, null, {}, [null], [row, row], [{ ...row, record: {} }], [{ ...row, village: {} }],
        [{ ...row, name: "" }], [{ ...row, record: { wins: -1, losses: 0 } }]]) {
        assert.throws(() => readWarfrontStandings({ ladder: bad }), /standings/);
    }
});

test("season snapshots distinguish an empty archive from an incomplete champion list", () => {
    const current = { id: 2, startedAt: 50, endsAt: 100 };
    const lastSeason = { id: 1, endedAt: 49, player: [], pet: [{ name: "Tide", rank: 1, rating: 1500 }] };
    for (const data of [{ current, lastSeason }, { current, lastSeason: null }, { current: null, lastSeason: null }]) {
        assert.deepEqual(readRankedSeason(data), data);
    }
    for (const bad of [null, {}, { current }, { lastSeason }, { current: { ...current, endsAt: 1 }, lastSeason },
        { current, lastSeason: { ...lastSeason, player: null } }, { current, lastSeason: { ...lastSeason, pet: [{}] } }]) {
        assert.throws(() => readRankedSeason(bad), /Incomplete/);
    }
});

test("the Hall retains prior news, records and era milestones when a reply cannot be displayed", () => {
    const post = { id: 1, ts: 1234, title: "The river crossing", message: "The pass is open.", importance: "high" as const, type: "server_first" };
    const entry = { ...post, entryType: "first", status: "corrected" as const, description: post.message };
    const era = { id: "river", name: "River", number: 2, banner: "", description: "", lore: "",
        status: "milestone_active" as const, milestones: [{ label: "Passes", metric: "paths", required: 1, current: 0, done: false }],
        trigger: null, unlockedBy: null, unlockedVillage: null, unlockedAt: null };
    assert.ok(validAnnouncements([post]) && validHallEntries([entry]) && validEras([era]));
    assert.ok(validAnnouncements([]) && validHallEntries([]) && validEras([]));
    assert.equal(validHallEntries(undefined), false);
    assert.equal(validHallEntries([{ ...entry, ts: NaN }]), false);
    assert.equal(validAnnouncements([{ ...post, id: NaN }]), false);
    assert.equal(validEras([{ ...era, milestones: [{ ...era.milestones[0]!, current: NaN }] }]), false);
    assert.equal(validEras([{ ...era, chronicle: "wrong" as unknown as string[] }]), false);
});

test("Hall ranks saved peers and the viewer's current stat ledger once per account", () => {
    const me = { name: "Kite", accountName: "Bluejay", xp: 999999, unspentStats: 83, stats: {}, rankedRating: 1125 } as Character;
    const peer = (name: string, extras: Partial<Character> = {}) => ({
        name, character: { name, xp: 96, rankedRating: 1125, ...extras },
    } as PlayerRecord);
    const first = hallPlayers(me, [peer("Kite"), peer("Drift"), { ...peer("Quiet"), unrankedRoster: true }, peer("Azure"), peer("drift", { xp: 142 })]);
    assert.deepEqual(hallTop(first, c => c.rankedRating ?? 1000).map(c => c.name), ["Azure", "drift", "Kite"]);
    assert.deepEqual(hallTop(first, c => c.xp).map(c => c.xp), [142, 96, 83]);
    assert.equal(hallPlayers(me, [])[0]?.xp, 83);
    assert.equal(me.xp, 999999);
});

test("season champions must have won a place above the starting rating", () => {
    const first = { name: "Ash", rank: 1, rating: 1000 };
    assert.equal(seasonChampion([]), undefined);
    assert.equal(seasonChampion([first]), undefined);
    assert.equal(seasonChampion([{ ...first, rank: 2, rating: 1150 }]), undefined);
    const winner = { ...first, rating: 1001 };
    assert.equal(seasonChampion([winner]), winner);
});

test("village standings accept complete nonnegative records or a confirmed empty table", () => {
    const row = { village: "Cedar", wins: 2, losses: 0, lastResult: "win", updatedAt: 15 };
    assert.deepEqual(villageWarRecords([row]), [row]);
    assert.deepEqual(villageWarRecords([]), []);
    for (const invalid of [undefined, {}, [null], [row, { ...row, village: " cedar " }], [{ ...row, wins: -1 }],
        [{ ...row, losses: 0.5 }], [{ ...row, lastResult: "other" }], [{ ...row, village: " " }], [{ ...row, updatedAt: Infinity }]]) {
        assert.equal(villageWarRecords(invalid), null);
    }
});
