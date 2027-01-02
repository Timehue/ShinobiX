import assert from "node:assert/strict";
import { test } from "node:test";
import { showdownFixture } from "../../../scripts/test-fixtures/showdown";
import { WORLD_CRISIS_80_ID, WORLD_CRISIS_80_TOWER_ID, WORLD_CRISIS_80_VILLAGES, worldCrisis80EncounterForVillage } from "../../../shared/world-crisis-80";
import { buildTowerEncounter } from "../../../api/towers/_encounter";
import { buildWorldCrisis80EnemyTemplates, buildWorldCrisis80Floor } from "../../../api/world-crisis-80/_encounter";
import { recoverShowdownSession } from "./pet-showdown-api";
import {
    confirmedPursuitTurn, fetchWorldCrisis80, isPursuitPack, isReckoningDefense, isReckoningProjection,
    settleWorldCrisis80Combat, startWorldCrisis80Combat, startWorldCrisis80PetBattle,
} from "./world-crisis-80";

process.env.NODE_ENV = "test";
process.env.SHINOBIX_QA_MEMORY_KV = "1";

test("the witness ledgers accept all campaign states and reject incomplete boards", async t => {
    const { newWorldCrisis80State, projectWorldCrisis80State } = await import("../../../api/world-crisis-80/_state");
    let data: unknown;
    t.mock.method(globalThis, "fetch", async () => Response.json(data));
    for (const status of ["armed", "active", "resolved", "dormant"] as const) {
        const crisis = projectWorldCrisis80State(newWorldCrisis80State(123, status));
        data = { crisis };
        assert.ok(isReckoningProjection(crisis));
        assert.equal((await fetchWorldCrisis80())?.status, status);
        for (const change of [{ crisisId: "unrelated" }, { villages: {} }, { status: "waiting" }, { revision: -0.5 }]) {
            data = { crisis: { ...crisis, ...change } };
            assert.equal(await fetchWorldCrisis80({ fresh: true }), null);
        }
    }
});

for (const village of WORLD_CRISIS_80_VILLAGES) test(`${village} accepts only its own deployment and complete pursuit pack`, async t => {
    const { newWorldCrisis80State, projectWorldCrisis80State } = await import("../../../api/world-crisis-80/_state");
    const crisis = projectWorldCrisis80State(newWorldCrisis80State(123, "active"));
    const encounter = worldCrisis80EncounterForVillage(village);
    const { sourceId, petSourceId, petPackName } = encounter;
    const playerName = "dancer";
    const character = { name: playerName, level: 80, stats: { strength: 500 } };
    const runId = "wcr80-" + "a".repeat(32);
    const session = buildTowerEncounter({
        runId, seed: 1, partySize: 1, now: 500, towerId: WORLD_CRISIS_80_TOWER_ID,
        floor: buildWorldCrisis80Floor(encounter), embedFloor: true,
        enemyTemplates: buildWorldCrisis80EnemyTemplates(encounter, 80, null),
        squad: [{ id: "one", name: playerName, ownerSlug: playerName, ai: false, character }],
    });
    session.worldCrisis80 = { crisisId: WORLD_CRISIS_80_ID, village, sourceId };
    const input = { sourceId, playerName, requestId: "first" };
    let data: unknown = { ok: true, runId, session };
    t.mock.method(globalThis, "fetch", async () => Response.json(data));
    assert.equal((await startWorldCrisis80Combat(input)).session.runId, runId);
    assert.equal(isReckoningDefense(session, runId, "different"), false);
    assert.equal(isReckoningDefense(session, runId, playerName, petSourceId), false);
    for (const patch of [{ actors: [] }, { worldCrisis80: null }, { runId: "later" }]) {
        data = { ok: true, runId, session: { ...session, ...patch } };
        await assert.rejects(startWorldCrisis80Combat(input));
    }
    const result = { ok: true, settled: true, path: "shinobi", character, _saveVersion: 8 };
    data = result;
    assert.deepEqual(await settleWorldCrisis80Combat(runId, playerName), result);
    for (const patch of [{ settled: false }, { character: { name: "another" } }, { _saveVersion: null }, { path: "companion" }]) {
        data = { ...result, ...patch };
        await assert.rejects(settleWorldCrisis80Combat(runId, playerName));
    }
    // The standard arena has two reserve slots. This event sends only the three fielded pets.
    const full = showdownFixture({ format: "3v3", enemyTeamName: petPackName });
    assert.equal(isPursuitPack(full), false);
    const state = { ...full, player: full.player.slice(0, 3), enemy: full.enemy.slice(0, 3) };
    const petIds = state.player.map(pet => pet.id);
    const order = { playerName, petIds, sourceId: petSourceId };
    data = { ok: true, state, worldCrisis80: { village } };
    assert.ok(isPursuitPack((await startWorldCrisis80PetBattle(order)).state, petIds));
    await assert.rejects(startWorldCrisis80PetBattle({ ...order, petIds: ["other", ...petIds.slice(1)] }));
    await assert.rejects(startWorldCrisis80PetBattle({ ...order, sourceId }));
    for (const outcome of ["win", "loss"] as const) {
        const response = {
            ok: true, state: { ...state, finished: true, outcome }, events: [],
            worldCrisis80: { village, contributed: outcome === "win", crisis },
        };
        assert.ok(confirmedPursuitTurn(response, petIds));
        const late = { ...response, worldCrisis80: { ...response.worldCrisis80, contributed: false, reason: "front-closed" } };
        assert.equal(confirmedPursuitTurn(late, petIds), outcome === "win");
        const incorrect = { ...response, worldCrisis80: { ...response.worldCrisis80, contributed: outcome !== "win" } };
        assert.equal(confirmedPursuitTurn(incorrect, petIds), false);
        const missing = { ...response, worldCrisis80: null };
        assert.ok(!confirmedPursuitTurn(missing, petIds));
        assert.ok(!confirmedPursuitTurn({ ...response, state: { ...response.state, enemyTeamName: "Elsewhere" } }, petIds));
    }
});

test("recovering an unrelated saved fight never sends an empty turn to it", async t => {
    const full = showdownFixture({ format: "3v3", finished: true, outcome: "win" });
    const state = { ...full, player: full.player.slice(0, 3), enemy: full.enemy.slice(0, 3) };
    const actions: string[] = [];
    t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
        actions.push(JSON.parse(String(init.body)).action);
        return Response.json({ ok: true, state });
    });
    const recovery = await recoverShowdownSession("dancer", state.sessionId, current => isPursuitPack(current));
    assert.ok("error" in recovery);
    assert.deepEqual(actions, ["state"]);
});
