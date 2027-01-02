import { strict as assert } from "node:assert";
import test from "node:test";
import {
    GARRISON_IDLE_LAPSE_MINUTES,
    GARRISON_STASH_KEY,
    clearGarrisonStash,
    garrisonMountPlan,
    garrisonReportCopy,
    readGarrisonStash,
    startGarrisonAssault,
    resolveGarrisonAssault,
    writeGarrisonStash,
    type GarrisonResolveResponse,
} from "./sector-war-garrison-api";

/*
 * The garrison assault screen's hand-off (sessionStorage) and its words.
 *
 * Every mount used to call garrison-start, and the server, finding the last run
 * settled, minted a brand-new assault: a refresh on the RESULT screen walked
 * the player straight into another fight. The result text also said "ended
 * without a decision — no points changed hands" for an assault that simply
 * finished after its war had.
 */

function memoryStore() {
    const map = new Map<string, string>();
    return {
        map,
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => { map.set(key, value); },
        removeItem: (key: string) => { map.delete(key); },
    };
}

const character = {} as GarrisonResolveResponse["character"];

test("a broken hand-off cannot open a new assault", () => {
    const store = memoryStore();
    for (const entry of [{ sector: -1 }, { sector: 0 }, { sector: 1.5 }, { sector: 12, done: true },
        { sector: 12, runId: "" }, { sector: 12, runId: 1 }, { sector: 12, done: "true" }]) {
        store.setItem(GARRISON_STASH_KEY, JSON.stringify(entry));
        assert.equal(readGarrisonStash(store), null, JSON.stringify(entry));
    }
    assert.deepEqual(garrisonMountPlan({ sector: 12, done: true }), { kind: "lost" });
});

test("a finished assault is shown again on a remount, never started over", () => {
    assert.deepEqual(garrisonMountPlan(null), { kind: "lost" });
    // What VillageWarMap writes to launch one.
    assert.deepEqual(garrisonMountPlan({ sector: 12 }), { kind: "start", sector: 12 });
    // Opened, not finished: garrison-start resumes it.
    assert.deepEqual(garrisonMountPlan({ sector: 12, runId: "garrison-a", hushName: "Frostfang Anbu #1" }), { kind: "start", sector: 12, resumeRunId: "garrison-a" });
    // Finished: its result comes back, and no new assault is minted behind it.
    assert.deepEqual(
        garrisonMountPlan({ sector: 12, runId: "garrison-a", hushName: "Frostfang Anbu #1", done: true }),
        { kind: "show-result", runId: "garrison-a", hushName: "Frostfang Anbu #1" },
    );
});

test("the stash round-trips through storage and keeps the War Map's own shape readable", () => {
    const store = memoryStore();
    store.setItem(GARRISON_STASH_KEY, JSON.stringify({ sector: 7 }));
    assert.deepEqual(readGarrisonStash(store), { sector: 7 });
    writeGarrisonStash({ sector: 7, runId: "garrison-b", hushName: "The Frostfang Kage", done: true }, store);
    assert.deepEqual(readGarrisonStash(store), { sector: 7, runId: "garrison-b", hushName: "The Frostfang Kage", done: true });
    clearGarrisonStash(store);
    assert.equal(readGarrisonStash(store), null);
    store.setItem(GARRISON_STASH_KEY, "{not json");
    assert.equal(readGarrisonStash(store), null, "a corrupt hand-off is lost, not thrown");
    assert.equal(readGarrisonStash(null), null, "storage disabled");
});

test("the result says what happened to the war — and only that", () => {
    const base = { ok: true as const, attackerPoints: 4, defenderPoints: 1, character, _saveVersion: 9 };
    const superseded = garrisonReportCopy({ ...base, outcome: "superseded" }, "Frostfang Anbu #1");
    assert.equal(superseded.title, "Assault Over");
    assert.doesNotMatch(superseded.detail, /without a decision|changed hands/, "the war was over; it was not a draw");
    assert.match(superseded.detail, /already over/);

    const stall = garrisonReportCopy({ ...base, outcome: "stall" }, "Frostfang Anbu #1");
    assert.match(stall.detail, /without a decision/, "a genuine draw keeps its own words");

    const fell = garrisonReportCopy({ ...base, outcome: "attacker", attackerWon: true, points: 2, endsAt: 0 }, "Frostfang Anbu #1");
    assert.equal(fell.title, "Garrison Fallen");
    assert.match(fell.detail, /\+2/);
    const capped = garrisonReportCopy({ ...base, outcome: "attacker", attackerWon: true, points: 0, endsAt: 0 }, "Frostfang Anbu #1");
    assert.match(capped.detail, /cap/, "a capped win does not claim a score");

    const held = garrisonReportCopy({ ...base, outcome: "garrison", attackerWon: false, points: 1, endsAt: 0 }, "Frostfang Anbu #1");
    assert.equal(held.title, "The Garrison Held");
    const lapsed = garrisonReportCopy({ ...base, outcome: "garrison", attackerWon: false, points: 1, endsAt: 0, lapsed: true }, "Frostfang Anbu #1");
    assert.match(lapsed.detail, new RegExp(`${GARRISON_IDLE_LAPSE_MINUTES} minutes`), "an idle lapse is named as one");
});

test("an earlier assault, settled on this visit, is labelled as such", () => {
    const base = { ok: true as const, attackerPoints: 2, defenderPoints: 0, character, _saveVersion: 3 };
    const copy = garrisonReportCopy({ ...base, outcome: "attacker", attackerWon: true, points: 2, endsAt: 0 }, "Frostfang Anbu #1", true);
    assert.match(copy.note ?? "", /earlier assault/);
    assert.equal(garrisonReportCopy({ ...base, outcome: "stall" }, "x").note, undefined);
});

test("the opened battle and the result both have to belong to the requested assault", async (t) => {
    const runId = "garrison-a", sector = 12, player = "Pine Leaf";
    const contestId = "west", defenderVillage = "Crest";
    const encounter = { kind: "sector-war-garrison", id: "12", bindingId: runId, metadata: { sector, contestId, defenderVillage } };
    const session = { sessionId: runId, runtime: "solo-pve", status: "active", player: {}, enemy: {}, ownerSlug: "pineleaf", encounter };
    const base = { ok: true, runId, sector, contestId, defenderVillage, hush: { name: "Guard" } };
    const opening = { ...base, session, replayed: true };
    const result = { ok: true, character: { name: player }, _saveVersion: 9, outcome: "attacker", points: 2, attackerWon: true,
        attackerPoints: 11, defenderPoints: 15, endsAt: 500 };
    const requests: Record<string, unknown>[] = [];
    let response: unknown = opening;
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        requests.push(JSON.parse(String(init.body)));
        return Response.json(response);
    });
    const resume = () => startGarrisonAssault(player, sector, runId);
    assert.deepEqual(await resume(), opening);
    assert.deepEqual(requests[0], { action: "garrison-start", playerName: player, sector, resumeRunId: runId });
    response = { ...base, settledPrevious: true, result };
    assert.deepEqual(await resume(), response);
    for (response of [null, {}, { ok: false }, { ...opening, sector: 5 }, { ...opening, runId: "garrison-b" },
        { ...opening, replayed: false }, { ...opening, session: null }, { ...opening, contestId: "east" },
        { ...opening, session: { ...session, ownerSlug: "cedar" } },
        { ...opening, session: { ...session, encounter: { ...encounter, bindingId: "garrison-b" } } },
        { ...opening, session: { ...session, status: "done" } }, { ...base, settledPrevious: true, result: {} }]) {
        await assert.rejects(resume, /could not be confirmed/);
    }
    const report = () => resolveGarrisonAssault(runId, player);
    for (response of [result, { ...result, outcome: "superseded" }, { ...result, outcome: "stall" },
        { ...result, outcome: "garrison", attackerWon: false, points: 0, lapsed: true }]) {
        assert.deepEqual(await report(), response);
    }
    for (response of [null, {}, { ...result, ok: false }, { ...result, character: { name: "Other" } }, { ...result, _saveVersion: null },
        { ...result, points: -1 }, { ...result, defenderPoints: "1" }, { ...result, outcome: "garrison" }, { ...result, outcome: "unknown" }]) {
        await assert.rejects(report, /could not be confirmed/);
    }
});
