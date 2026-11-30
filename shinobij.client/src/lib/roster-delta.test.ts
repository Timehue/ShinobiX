import assert from "node:assert/strict";
import { test } from "node:test";
import { __resetRosterDeltaForTests, createRosterDelta, requestFullRoster } from "./roster-delta";
import type { ServerPlayerSummary } from "../types/character";

const row = (name: string, online: boolean, level = 1): ServerPlayerSummary => ({ name, online, level, village: "V" });

test("the first poll asks for the full roster, later polls send the held revision", () => {
    const roster = createRosterDelta();
    assert.equal(roster.url(), "/api/player/roster");
    roster.apply({ rev: "ab.1", players: [row("Aki", true)] });
    assert.equal(roster.url(), "/api/player/roster?since=ab.1");
});

test("a delta updates changed rows, drops the names that left, and keeps server order", () => {
    const roster = createRosterDelta();
    roster.apply({ rev: "r1", players: [row("Aki", true), row("Bo", false), row("Cyd", false)] });
    const next = roster.apply({ rev: "r2", delta: true, players: [row("Bo", true, 7), row("Dee", false)], removed: ["cyd"] });
    assert.ok(next);
    assert.deepEqual(next.changed.map(p => p.name), ["Bo", "Dee"]);
    assert.deepEqual(next.all.map(p => `${p.name}:${p.online}`), ["Aki:true", "Bo:true", "Dee:false"]);
    assert.equal(roster.url(), "/api/player/roster?since=r2");
});

test("an empty delta changes nothing but moves the revision; a full reply replaces every row", () => {
    const roster = createRosterDelta();
    roster.apply({ rev: "r1", players: [row("Aki", true), row("Bo", false)] });
    assert.equal(roster.apply({ rev: "r2", delta: true, players: [], removed: [] }), null);
    assert.equal(roster.url(), "/api/player/roster?since=r2");
    const full = roster.apply({ rev: "x.1", players: [row("Cyd", true)] });
    assert.deepEqual(full?.all.map(p => p.name), ["Cyd"]);
});

test("an empty full roster is ignored and keeps the old revision", () => {
    const roster = createRosterDelta();
    roster.apply({ rev: "r1", players: [row("Aki", true)] });
    assert.equal(roster.apply({ rev: "r9", players: [] }), null);
    assert.equal(roster.url(), "/api/player/roster?since=r1");
});

test("a hinted poll names the new revision so the edge cache cannot answer from before it", () => {
    const roster = createRosterDelta();
    assert.equal(roster.url("r2"), "/api/player/roster");
    roster.apply({ rev: "r1", players: [row("Aki", true)] });
    assert.equal(roster.held(), "r1");
    assert.equal(roster.url("r2"), "/api/player/roster?since=r1&to=r2");
});

test("a stubbed reply (no revision, not partial) keeps its plain URL and gets no extra poll", () => {
    __resetRosterDeltaForTests();
    let kicks = 0;
    const stub = createRosterDelta(() => { kicks++; });
    stub.apply({ players: [row("Rival", true)] });
    requestFullRoster();
    assert.equal(kicks, 0);
    assert.equal(stub.url(), "/api/player/roster");
});

test("a screen asking for every account turns a partial list into a full one, once", () => {
    __resetRosterDeltaForTests();
    let kicks = 0;
    const roster = createRosterDelta(() => { kicks++; });
    roster.apply({ rev: "r1", partial: true, players: [row("Aki", true)] });
    assert.equal(roster.url(), "/api/player/roster?since=r1");
    requestFullRoster(); requestFullRoster();
    assert.equal(kicks, 1);
    // The partial list cannot grow by deltas, so the next poll starts over.
    assert.equal(roster.url(), "/api/player/roster?all=1");
    roster.apply({ rev: "r1", players: [row("Aki", true), row("Old", false)] });
    // From then on deltas, still marked all=1 so a server restart answers in full.
    assert.equal(roster.url(), "/api/player/roster?since=r1&all=1");
});
