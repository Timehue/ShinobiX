import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTowerEncounter } from "../../../api/towers/_encounter.js";
import { getFloor } from "../../../api/towers/_floor-catalog.js";
import type { Character } from "../types/character";
import { confirmTowerEntry, isTowerBoard } from "./tower-board";
import { settleTowerRun, submitTowerAction, submitTowerActionWithLostResponseRetry, fetchSpireLeaderboard, fetchMyRun, fetchTowerState, joinTowerRun, type TowerSession } from "./towers-api";

const player = "Stone-Owl";
const runId = "tower-test";
const loadout = { pvpItems: [], bloodlineMult: 1, armorFactor: 1, armorRawDR: 0, itemDamagePct: 0,
    itemAbsorbPct: 0, itemReflectPct: 0, itemLifeStealPct: 0, itemShield: 0 };
const character = { name: player, level: 60, stats: { strength: 500 }, ryo: 7_500 };
const session = buildTowerEncounter({
    floor: getFloor(1)!, runId, seed: 39, partySize: 1, now: 5,
    squad: [{ id: "one", name: player, ownerSlug: "stone-owl", ai: false, character }],
}) as unknown as TowerSession;
const entry = { runId, session, character: character as Character, _saveVersion: 10 };

test("published Tower encounters match the account, run and selected floor", () => {
    assert.ok(isTowerBoard(session, runId, player));
    assert.ok(isTowerBoard({ ...session, status: "done" }, runId, player));
    assert.equal(isTowerBoard(session, runId, "StoneOwl"), false);
    assert.equal(isTowerBoard(session, "another-run", player), false);
    for (const patch of [{ actors: [] }, { map: {} }, { status: "preparing" }, { objectiveState: null }, { turnQueue: null }, { actionVersion: "1" }, { actionVersion: -1 }]) {
        assert.equal(isTowerBoard({ ...session, ...patch }, runId), false);
    }
    let calls = 0;
    const commit = () => { calls++; return true; };
    assert.throws(() => confirmTowerEntry(entry, player, commit, 2));
    assert.throws(() => confirmTowerEntry({ ...entry, runId: "another" }, player, commit));
    assert.throws(() => confirmTowerEntry(entry, "Stone_Owl", commit));
    assert.equal(calls, 0);
});

test("the save owner decides whether a valid entry receipt is current, independently of recovery", () => {
    const versions: unknown[] = [];
    const commit = (next: Character, version: unknown) => {
        assert.equal(next.name, player);
        versions.push(version);
        return false;
    };
    confirmTowerEntry(entry, player, commit, 1);
    for (const patch of [{ _saveVersion: undefined }, { _saveVersion: -1 }, { character: undefined },
        { character: { ...entry.character, name: "StoneOwl" } }, { character: { name: player } as Character }]) {
        confirmTowerEntry({ ...entry, ...patch }, player, commit);
    }
    assert.deepEqual(versions, [10]);
    const saved = { runId, character: entry.character, _saveVersion: 11 };
    assert.throws(() => confirmTowerEntry(saved as typeof entry, player, commit), /saved run/);
    assert.deepEqual(versions, [10, 11]);
});

test("a broken or unrelated state reply cannot replace a board on refresh or join", async t => {
    const fetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = fetch; });
    for (const invalid of [null, {}, { session: { ...session, runId: "other" } }, { session: { ...session, actors: [null] } }]) {
        globalThis.fetch = async () => Response.json(invalid);
        await assert.rejects(fetchTowerState(runId, player), /could not be confirmed/);
        assert.equal(await joinTowerRun(runId, player, loadout), null);
    }
    globalThis.fetch = async () => Response.json({ session });
    assert.equal((await fetchTowerState(runId, player)).runId, runId);
    assert.equal((await joinTowerRun(runId, player, loadout))?.runId, runId);
});

test("a damaged Spire standing does not hide the other players or render an invalid blessing", async t => {
    const fetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = fetch; });
    const row = { name: player, tier: 4, rank: 2 };
    globalThis.fetch = async () => Response.json({ leaderboard: [null, { name: {} }, row, { ...row, rank: 0 }], affix: { name: {} } });
    const result = await fetchSpireLeaderboard();
    assert.deepEqual(result.leaderboard, [row]);
    assert.equal(result.affix, undefined);
});

test("Tower actions retry an unreadable or unrelated board with the original move", async t => {
    const bodies: string[] = [];
    const valid = { applied: true, currentVersion: 9, session: { ...session, actionVersion: 9 } };
    let bad: unknown;
    t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
        bodies.push(String(init?.body));
        if (bodies.length !== 1) return Response.json(valid);
        return bad === null ? new Response('{"applied":', { headers: { "Content-Type": "application/json" } }) : Response.json(bad);
    });
    for (bad of [null, {}, { ...valid, applied: "no" }, { ...valid, currentVersion: 10 },
        { ...valid, session: { ...valid.session, actors: [] } },
        { ...valid, session: { ...valid.session, runId: "another-run" } }]) {
        bodies.length = 0;
        const result = await submitTowerActionWithLostResponseRetry(runId, player, { type: "wait" }, 8);
        assert.equal(result.session.runId, runId);
        assert.equal(bodies.length, 2);
        assert.equal(bodies[1], bodies[0]);
    }
});

test("only an authorized reply about this Tower may advance a stale turn", async t => {
    let status = 409;
    const board = { ...session, actionVersion: 9 };
    t.mock.method(globalThis, "fetch", async () => Response.json({
        error: "Turn unavailable", session: board, currentVersion: 9, applied: false,
    }, { status }));
    assert.equal((await submitTowerAction(runId, player, { type: "wait" })).session.actionVersion, 9);
    await assert.rejects(submitTowerAction("another-run", player, { type: "wait" }));
    await assert.rejects(submitTowerAction(runId, "Another", { type: "wait" }));
    status = 403;
    await assert.rejects(submitTowerAction(runId, player, { type: "wait" }), /Turn unavailable/);
});

test("a published run must match this player and run before replacing a recovery link", async t => {
    let body: unknown;
    t.mock.method(globalThis, "fetch", async () => Response.json(body));
    for (body of [{ runId: null }, { runId, recoveryPending: true }, { runId: null, pvpMatchId: "duel" }]) {
        assert.equal(await fetchMyRun(player), null);
    }
    for (body of [{ runId: "another", session }, { runId, session: {} }, { runId, session: { ...session, actors: [] } }]) {
        await assert.rejects(fetchMyRun(player), /could not be confirmed/);
    }
    body = { runId, session };
    await assert.rejects(fetchMyRun("Another"), /could not be confirmed/);
    for (const status of ["active", "done"]) {
        body = { runId, session: { ...session, status } };
        assert.deepEqual(await fetchMyRun(player), JSON.parse(JSON.stringify(body)));
    }
});

test("only the current run and player's confirmed Tower result can settle a fight", async t => {
    const fetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = fetch; });
    const result = {
        runId, settled: true, winner: "squad", results: { "stone-owl": { paid: true, score: 43 } },
        consumables: { "stone-owl": { consumed: false } },
        character: entry.character, _saveVersion: 21,
    };
    for (const patch of [
        { runId: "older" }, { settled: "yes" }, { winner: "unresolved" },
        { results: {} }, { results: { "stone-owl": { paid: 1 } } },
        { results: { ...result.results, teammate: null } }, { consumables: { ally: null } },
        { _saveVersion: -1 }, { character: { ...entry.character, name: "Moonfin" } },
    ]) {
        globalThis.fetch = async () => Response.json({ ...result, ...patch });
        await assert.rejects(settleTowerRun(runId, player), /confirm/i, JSON.stringify(patch));
    }
    for (const valid of [
        result,
        { ...result, settled: false, results: { "stone-owl": { paid: false, reason: "save-failed" } } },
        { ...result, character: null, results: { "stone-owl": { paid: false, reason: "already-paid" } } },
    ]) {
        globalThis.fetch = async () => Response.json(valid);
        assert.deepEqual(await settleTowerRun(runId, player), valid);
    }
});
