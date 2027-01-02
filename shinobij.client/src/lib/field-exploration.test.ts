import assert from "node:assert/strict";
import test from "node:test";
import { setActivePlayer } from "../authFetch";
import type { Character } from "../types/character";
import { createFieldExploreRecorder } from "./field-exploration";
import { invalidateFieldTrailStateReads } from "./field-trail-api";

const owner = "Rill";
const missionId = "fetch-d-supply-trail";
const raid = missionId + ":raids";
const run = { missionId, runId: "first_accepted_run_001", acceptedAt: 1 };
const requestId = "exploration_walk_001";
const snapshot = {
    ok: true, character: { name: owner, serverFieldMissionRuns: { [missionId]: run } },
    acceptedMissionIds: [missionId], missionProgress: { [missionId]: 1, [raid]: 0 },
    state: run, _saveVersion: 4,
};
const receipt = {
    ok: true, recorded: true, missionId, runId: run.runId, worldExploreRequestId: requestId,
    evidenceId: "worldexplore_" + requestId, progress: { exploreCount: 2, raidCount: 1 },
};

function tracker(accept = true) {
    const state = {
        accepted: ["another"], progress: { another: 7 } as Record<string, number>,
        versions: [] as unknown[], writes: 0,
    };
    const characterRef = { current: { name: owner } as Character };
    const record = createFieldExploreRecorder({
        characterRef,
        commitVersionedCharacter: (next, version) => {
            state.versions.push(version);
            if (accept) characterRef.current = next;
            return accept;
        },
        setAcceptedMissionIds: value => {
            state.accepted = typeof value === "function" ? value(state.accepted) : value;
            state.writes++;
        },
        setMissionProgress: value => {
            state.progress = typeof value === "function" ? value(state.progress) : value;
            state.writes++;
        },
    });
    return { state, record };
}

test("a replay on another device adds the active contract and keeps unrelated work", async t => {
    const api = t.mock.method(globalThis, "fetch", async () => Response.error());
    const { state, record } = tracker();
    const credit = [{ missionId, runId: run.runId, exploreCount: 2, replayed: true }];
    assert.equal(await record(18, requestId, credit), true);
    assert.equal(await record(18, requestId, credit), true);
    assert.deepEqual(state.accepted, ["another", missionId]);
    assert.deepEqual(state.progress, { another: 7, [missionId]: 2 });
    assert.equal(await record(18, requestId, []), true);
    assert.equal(await record(1, requestId), true);
    assert.equal(api.mock.callCount(), 0);
});

test("an older field ledger cannot replace the board when its save was refused", async t => {
    const api = t.mock.method(globalThis, "fetch", async () => Response.json(snapshot));
    const { state, record } = tracker(false);
    assert.equal(await record(18, requestId), false);
    assert.deepEqual(state.versions, [4]);
    assert.equal(state.writes, 0);
    assert.equal(api.mock.callCount(), 1);
});

test("invalidating a pending field read keeps the tile retryable", async t => {
    t.mock.method(globalThis, "fetch", async () => {
        queueMicrotask(() => invalidateFieldTrailStateReads(owner, missionId));
        return Response.json(snapshot);
    });
    const { record, state } = tracker();
    assert.equal(await record(18, requestId), false);
    assert.equal(state.writes, 0);
});

test("signing back into the same player retires the earlier session’s mission replies", async t => {
    setActivePlayer(owner);
    t.after(() => setActivePlayer(null));
    let target = "field-trail";
    t.mock.method(globalThis, "fetch", async (url: string) => {
        if (url.endsWith(target)) {
            setActivePlayer(null);
            setActivePlayer(owner);
        }
        return Response.json(url.endsWith("field-trail") ? snapshot : receipt);
    });
    for (target of ["field-trail", "record-progress"]) {
        const { record, state } = tracker();
        assert.equal(await record(18, requestId), false, target);
        assert.equal(state.writes, target === "field-trail" ? 0 : 2);
    }
});

test("older tiles require confirmation for this run and this exact exploration", async t => {
    let reply: unknown;
    const calls: RequestInit[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
        if (url.endsWith("field-trail")) return Response.json(snapshot);
        calls.push(init);
        return Response.json(reply);
    });
    for (const patch of [
        { ok: false }, { recorded: false }, { missionId: "other" }, { runId: "closed" },
        { worldExploreRequestId: "old" }, { evidenceId: "worldexplore_another" }, { evidenceId: undefined },
        { progress: { exploreCount: -2 } }, { progress: { exploreCount: 2.5 } },
        { progress: { exploreCount: 2, raidCount: -1 } },
    ]) {
        reply = { ...receipt, ...patch };
        const { record, state } = tracker();
        assert.equal(await record(18, requestId), false, JSON.stringify(patch));
        assert.deepEqual(state.progress, snapshot.missionProgress);
    }
    for (reply of [receipt, { ok: true, recorded: true, evidenceId: receipt.evidenceId, progress: receipt.progress }]) {
        const { record, state } = tracker();
        assert.equal(await record(18, requestId), true);
        assert.deepEqual(state.progress, { [missionId]: 2, [raid]: 1 });
        assert.deepEqual(state.accepted, [missionId]);
    }
    for (const call of calls) {
        assert.ok(call.signal instanceof AbortSignal);
        assert.deepEqual(JSON.parse(String(call.body)), {
            playerName: owner, missionId, kind: "field-explore", runId: run.runId, worldExploreRequestId: requestId,
        });
    }
});
