import { test } from "node:test";
import assert from "node:assert/strict";
import { buildInfiltrationEncounter } from "../../../api/_hush-infiltration-encounter";
import { strongholdRequest } from "../features/hushInfiltration/stronghold-api";
import { fetchInfiltrationState, recoverActiveInfiltration, reportInfiltration, startInfiltration } from "./hush-infiltration-api";

const player = "Reed";
const runId = "vault-visit-001";
const sector = 12;
const targetVillage = "Stormveil Village";
const session = buildInfiltrationEncounter({
    runId, sector, targetVillage, terrain: "central", now: 1_800_000_000_000,
    raider: { name: player, slug: "reed", character: { name: player, level: 85 } },
    hush: { name: "Watch", slug: "watch", character: { name: "Watch", level: 92 } },
});
const board = { ok: true, session, runId, sector, targetVillage, hush: { name: "Watch" } };
const saved = { character: { name: player }, _saveVersion: 7 };

function serve(t: import("node:test").TestContext, initial: unknown) {
    let reply = initial;
    t.mock.method(globalThis, "fetch", async () => Response.json(reply));
    return (next: unknown) => { reply = next; };
}

test("infiltration entry and recovery require the requested fight, player and stronghold", async t => {
    const send = serve(t, board);
    const start = () => startInfiltration(player, sector);
    const recover = () => recoverActiveInfiltration(player, sector);
    const state = () => fetchInfiltrationState(runId, player);
    for (const request of [start, recover, state]) assert.equal((await request()).runId, runId);
    await assert.rejects(startInfiltration(player, 15));
    await assert.rejects(recoverActiveInfiltration(player, 15));
    await assert.rejects(fetchInfiltrationState("other-visit", player));
    for (const patch of [
        { ok: false }, { session: null }, { hush: {} }, { runId: "another-run" }, { targetVillage: "Other" },
        { session: { ...session, ownerSlug: "other" } },
        { session: { ...session, player: {} } },
        { session: { ...session, encounter: { ...session.encounter, bindingId: "other" } } },
        { session: { ...session, encounter: { ...session.encounter, kind: "stronghold-patrol" } } },
    ]) {
        send({ ...board, ...patch });
        for (const request of [start, recover, state]) await assert.rejects(request());
    }
});

test("an incomplete raid report cannot become a defeat or dismiss a saved run", async t => {
    const loot = { ok: true, won: true, runId, alreadySettled: false, rolled: { supply: true, wr: false },
        supplySkim: 30, wrSkim: 0, supplyCaches: 2, wrCaches: 0, ryo: 55, overflowLost: 1, ...saved };
    const send = serve(t, loot);
    const report = () => reportInfiltration(runId, player);
    assert.deepEqual(await report(), loot);
    send({ ok: true, won: false, alreadySettled: false, runId, ...saved });
    assert.equal((await report()).won, false);
    for (const reply of [{}, { ok: false }, { ok: true }, { ok: true, won: false, runId }, { ok: true, won: true, runId },
        { ...loot, runId: "other" }, { ...loot, won: "false" }, { ...loot, _saveVersion: -1 },
        { ...loot, overflowLost: 3 }, { ...loot, wrSkim: -1 }, { ...loot, ryo: 2.5 },
        { ...loot, character: { name: "Other" } }, { ...loot, rolled: {} },
    ]) {
        send(reply);
        await assert.rejects(report());
    }
});

test("stronghold snapshots and patrol reports stay with the entered sector and visit", async t => {
    const visit = { sector, id: "courtyard", tile: 153, version: 2, steps: 1, threat: 4, visited: [152, 153] };
    const state = { ok: true, visit, peers: [] };
    const patrol = { ...session, encounter: { kind: "stronghold-patrol", id: String(sector),
        bindingId: visit.id, metadata: { sector } } };
    const admitted = { ...state, visit: { ...visit, patrolId: runId }, patrol };
    const send = serve(t, admitted);
    const step = () => strongholdRequest(player, sector, "step", { tile: 153 });
    assert.equal((await step()).patrol?.sessionId, runId);
    for (const reply of [
        { ok: true }, { ...state, peers: {} }, { ...state, visit: { ...visit, sector: 63 } },
        { ...state, visit: { ...visit, visited: null } }, { ...state, visit: { ...visit, tile: -1 } },
        { ...admitted, patrol: session }, { ...admitted, patrol: { ...patrol, ownerSlug: "other" } },
        { ...admitted, patrol: { ...patrol, sessionId: "wrong" } },
        { ...admitted, patrol: { ...patrol, encounter: { ...patrol.encounter, bindingId: "another-visit" } } },
    ]) {
        send(reply);
        await assert.rejects(step());
    }
    const report = () => strongholdRequest(player, sector, "patrol-report", { runId });
    send({ ...state, won: true, runId, ...saved });
    assert.equal((await report()).won, true);
    for (const patch of [{ won: undefined }, { won: "no" }, { runId: "another" },
        { character: { name: "Other" } }, { _saveVersion: null }]) {
        send({ ...state, won: true, runId, ...saved, ...patch });
        await assert.rejects(report());
    }
    send({ ok: true });
    assert.equal((await strongholdRequest(player, sector, "leave")).ok, true);
});
