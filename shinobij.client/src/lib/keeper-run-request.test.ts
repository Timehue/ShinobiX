import test from "node:test";
import assert from "node:assert/strict";
import { keeperRunRequest } from "./keeper-run-request";
import { emptyKeeperPath } from "../../../shared/keeper-path-contract";

const keeperPath = emptyKeeperPath();
const saved = { ok: true, keeperPath, character: { name: "Bay" }, _saveVersion: 4 };

test("run state can load without a mutation, while each command needs its owner's save", async t => {
    let response: unknown = { ok: true, keeperPath };
    const calls: RequestInit[] = [];
    t.mock.method(globalThis, "fetch", async (_path: string, init: RequestInit) => {
        calls.push(init);
        return Response.json(response);
    });
    assert.deepEqual((await keeperRunRequest("Bay", "state")).keeperPath, keeperPath);
    for (const command of ["start", "choose-node", "choose-boon", "abandon"]) {
        for (const invalid of [
            { ok: true, keeperPath },
            { ...saved, character: { name: "Elm" } },
            { ...saved, _saveVersion: 1.5 },
            { ...saved, _saveVersion: 0 },
            { ...saved, _saveVersion: "7" },
            { ...saved, ok: false, error: "Refresh this run." },
        ]) {
            response = invalid;
            const result = await keeperRunRequest("Bay", command);
            assert.ok(result.error);
            assert.equal(result.character, undefined);
            assert.equal(result.keeperPath, undefined);
        }
        response = saved;
        assert.deepEqual(await keeperRunRequest("Bay", command, { playerName: "Elm", action: "other" }), saved);
        assert.deepEqual(JSON.parse(String(calls.at(-1)?.body)), { action: command, playerName: "Bay" });
    }
    assert.ok(calls.every(c => c.signal));
    assert.equal(new Set(calls.map(c => c.signal)).size, calls.length);
});

test("truncated routes and unsupported blessings stay off the path screen", async t => {
    const node = { id: "fork", kind: "shrine", row: 1, index: 0, act: 0, links: [] };
    const valid = { status: "active", runId: "route-1", nodes: [node], boons: {}, resolve: 2, position: node.id };
    let run: unknown = valid;
    t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true, keeperPath: { ...keeperPath, run } }));
    assert.deepEqual((await keeperRunRequest("Bay", "state")).keeperPath?.run, valid);
    for (const invalid of [
        {}, { ...valid, current: "missing" }, { ...valid, position: "missing" }, { ...valid, boons: null },
        { ...valid, nodes: [] }, { ...valid, nodes: [null] }, { ...valid, nodes: [{ ...node, links: null }] },
        { ...valid, boonOffer: ["other"] }, { ...valid, nodes: [{ ...node, kind: "boss" }] },
    ]) {
        run = invalid;
        assert.ok((await keeperRunRequest("Bay", "state")).error);
    }
});
