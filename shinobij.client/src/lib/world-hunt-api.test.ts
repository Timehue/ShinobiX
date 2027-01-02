import { strict as assert } from "node:assert";
import test, { afterEach } from "node:test";
import { readFileSync } from "node:fs";
import { postWorldHunt } from "./world-hunt-api";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

test("hunt state migration response preserves authoritative accepted ids, progress and sector", async () => {
    let sent: Record<string, unknown> | null = null;
    globalThis.fetch = async (_url, init) => {
        sent = JSON.parse(String(init?.body ?? "{}"));
        return {
            ok: true,
            json: async () => ({
                ok: true,
                migrated: true,
                acceptedMissionIds: ["hunt-wolf"],
                missionProgress: { "hunt-wolf": 0 },
                state: { missionId: "hunt-wolf", progress: 0, requiredTracks: 4, quality: 0, ready: false, sector: 12 },
                character: { name: "Rill", serverHuntTrails: {} },
                _saveVersion: 14,
            }),
        } as Response;
    };
    const result = await postWorldHunt({ playerName: "Rill", action: "state", missionId: "hunt-wolf" });
    assert.deepEqual(sent, { playerName: "Rill", action: "state", missionId: "hunt-wolf" });
    assert.equal(result.migrated, true);
    assert.equal(result.state?.sector, 12);
    assert.deepEqual(result.acceptedMissionIds, ["hunt-wolf"]);
    assert.equal(result.missionProgress?.["hunt-wolf"], 0);
    assert.equal(result._saveVersion, 14);
});

test("hunt choose sends identity only and adopts the server decision", async () => {
    let sent: Record<string, unknown> | null = null;
    globalThis.fetch = async (_url, init) => {
        sent = JSON.parse(String(init?.body ?? "{}"));
        return {
            ok: true,
            json: async () => ({
                ok: true,
                decisionId: "hunt_run_0_push",
                _saveVersion: 15,
                acceptedMissionIds: ["hunt-wolf"],
                missionProgress: { "hunt-wolf": 1 },
                progress: 1,
                quality: 1,
                ambush: false,
                nextSector: 18,
                state: { missionId: "hunt-wolf", progress: 1, requiredTracks: 4, quality: 1, ready: false, sector: 18 },
            }),
        } as Response;
    };
    const result = await postWorldHunt({
        playerName: "Rill",
        action: "choose",
        missionId: "hunt-wolf",
        sector: 12,
        choiceId: "push",
    });
    assert.deepEqual(sent, {
        playerName: "Rill",
        action: "choose",
        missionId: "hunt-wolf",
        sector: 12,
        choiceId: "push",
    });
    assert.equal(result.nextSector, 18);
    assert.equal(result.quality, 1);
});

test("Hunter Board never presents a claimed-today cleanup as accepted", () => {
    const board = readFileSync(new URL("../screens/HunterBoard.tsx", import.meta.url), "utf8");
    const reason = board.indexOf('result.reason === "already-claimed-today"');
    const acceptedToast = board.indexOf("accepted. Your first lead", reason);
    assert.ok(reason >= 0 && acceptedToast > reason);
    assert.match(board.slice(reason, acceptedToast), /return alert/);
    const sync = readFileSync(new URL("./use-hunt-trails.ts", import.meta.url), "utf8");
    assert.match(board.slice(reason, acceptedToast), /adoptHuntTrail\(mission\.id, result\)/);
    assert.match(sync, /updateTrail\(missionId, state\)/);
    assert.match(sync, /delete next\[missionId\]/,
        "the stale authoritative trail card must be cleared with the server ledger");
});

const wolf = { playerName: "Rill", missionId: "hunt-wolf", action: "state" } as const;
const active = { missionId: wolf.missionId, runId: "trail-one", sector: 12, quality: 0, requiredTracks: 4, progress: 1, ready: false };
const snapshot = {
    ok: true, _saveVersion: 14, character: { name: wolf.playerName },
    state: active, acceptedMissionIds: [wolf.missionId], missionProgress: { [wolf.missionId]: 1 },
};
function reply(body: unknown, status = 200) {
    globalThis.fetch = async () => Response.json(body, { status });
}

test("unconfirmed trail responses cannot overwrite the player, markers or progress", async () => {
    for (const body of [
        null, [], { ok: true }, { ...snapshot, character: { name: "Brook" } },
        { ...snapshot, _saveVersion: 0 }, { ...snapshot, _saveVersion: 1.5 },
        { ...snapshot, acceptedMissionIds: [] }, { ...snapshot, acceptedMissionIds: [wolf.missionId, 1] },
        { ...snapshot, missionProgress: [] }, { ...snapshot, missionProgress: { [wolf.missionId]: 3 } },
        { ...snapshot, state: null }, { ...snapshot, state: { ...active, sector: 54 } },
        ...[
            { missionId: "other" }, { progress: -1 }, { progress: 4 }, { requiredTracks: 1.5 },
            { sector: 0 }, { quality: 4 }, { ready: true }, { claimable: true }, { packPending: true },
            { sign: { id: "lair", choices: [] } }, { sign: { id: "trail", kicker: "Tracks", prose: "Two paths.", choices: [null] } },
        ].map(change => ({ ...snapshot, state: { ...active, ...change } })),
    ]) {
        reply(body);
        const result = await postWorldHunt(wolf);
        assert.equal(result.ok, false, JSON.stringify(body));
        assert.ok(result.error);
        assert.equal(result.character, undefined);
        assert.equal(result.acceptedMissionIds, undefined);
        assert.equal(result.missionProgress, undefined);
        assert.equal(result.state, undefined);
    }
    reply(null, 409);
    assert.equal((await postWorldHunt(wolf)).ok, false);
    reply({ ...snapshot, ok: false, error: "Trail has moved" }, 409);
    assert.deepEqual(await postWorldHunt(wolf), { ok: false, error: "Trail has moved" });
});

test("a verified cleanup or finished target can reconcile a stale contract", async () => {
    const cleanup = { ...snapshot, acceptedMissionIds: [], missionProgress: {}, state: null };
    reply(cleanup);
    assert.equal((await postWorldHunt(wolf)).ok, true);
    assert.equal((await postWorldHunt({ ...wolf, action: "abandon" })).ok, true);
    assert.equal((await postWorldHunt({ ...wolf, action: "accept" })).ok, false);
    reply({ ...cleanup, ok: false, reason: "already-claimed-today" }, 409);
    const cleared = await postWorldHunt({ ...wolf, action: "accept" });
    assert.equal(cleared.ok, false);
    assert.equal(cleared.reason, "already-claimed-today");
    assert.deepEqual(cleared.acceptedMissionIds, []);
    reply({ ...snapshot, missionProgress: { [wolf.missionId]: 4 },
        state: { ...active, progress: 3, ready: true, targetDefeated: true, claimable: true } });
    assert.equal((await postWorldHunt(wolf)).state?.claimable, true);
});

test("choosing a sign verifies its pack identity and distinguishes the next lead from the ambush sector", async () => {
    const choose = { ...wolf, action: "choose", sector: 6, choiceId: "push" } as const;
    const decision = { ...snapshot, choiceId: "push", sector: 6, progress: 1, nextSector: 12, ambush: true,
        decisionId: "hunt_1", state: { ...active, sector: 6, decisionId: "hunt_1", packPending: true } };
    reply(decision);
    assert.equal((await postWorldHunt(choose)).ok, true);
    for (const change of [
        { choiceId: "wait" }, { sector: 7 }, { decisionId: "other" }, { progress: 0 },
        { state: active }, { ambush: false }, { nextSector: 0 }, { state: { ...decision.state, packSettled: true } },
    ]) {
        reply({ ...decision, ...change });
        assert.equal((await postWorldHunt(choose)).ok, false, JSON.stringify(change));
    }
    reply({ ...decision, ambush: false, id: "hunt_1", decisionId: undefined, replayed: true,
        state: { ...active, quality: -1, packPending: false, packSettled: true, decisionId: "hunt_1" } });
    assert.equal((await postWorldHunt(choose)).ok, true);
});

test("a stalled response body releases the Guild action without resubmitting the choice", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let requests = 0;
    let aborted = false;
    globalThis.fetch = async (_, init) => {
        requests++;
        return { ok: true, json: () => new Promise((_, reject) => {
            init?.signal?.addEventListener("abort", () => { aborted = true; reject(new Error("deadline")); });
        }) } as Response;
    };
    const pending = postWorldHunt({ ...wolf, action: "choose", choiceId: "push", sector: 6 });
    await Promise.resolve();
    t.mock.timers.tick(30_000);
    assert.equal(aborted, true);
    assert.equal((await pending).ok, false);
    assert.equal(requests, 1);
});
