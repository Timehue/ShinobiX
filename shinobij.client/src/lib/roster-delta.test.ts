import assert from "node:assert/strict";
import { test } from "node:test";
import { createRosterDelta } from "./roster-delta";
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
