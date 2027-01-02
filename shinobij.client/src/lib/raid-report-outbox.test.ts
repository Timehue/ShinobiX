import { strict as assert } from "node:assert";
import test from "node:test";
import {
    enqueueRaidReport,
    flushRaidReportOutbox,
    readRaidReportOutbox,
    requireRaidReportAcknowledgement,
    RAID_REPORT_OUTBOX_MAX_AGE_MS,
    type RaidReportOutboxStorage,
} from "./raid-report-outbox";

function fakeStorage(): RaidReportOutboxStorage & { map: Map<string, string> } {
    const map = new Map<string, string>();
    return {
        map,
        getItem: (key) => map.get(key) ?? null,
        setItem: (key, value) => void map.set(key, value),
        removeItem: (key) => void map.delete(key),
    };
}

test("PvP raid reports park by canonical account and exact battle id", () => {
    const storage = fakeStorage();
    enqueueRaidReport("Rill O'Neil!", "pvp-world-001", 44, storage);
    enqueueRaidReport("rilloneil", "pvp-world-001", 44, storage);
    assert.deepEqual(readRaidReportOutbox("RILL O NEIL", storage), [
        { battleId: "pvp-world-001", sector: 44, addedAt: readRaidReportOutbox("Rill O'Neil!", storage)[0].addedAt },
    ]);
});

test("only an exact credited-id ACK drains a parked raid", async () => {
    const storage = fakeStorage();
    enqueueRaidReport("Rill", "pvp-world-retry", 12, storage);
    const retry = await flushRaidReportOutbox("Rill", storage, async () => null);
    assert.deepEqual(retry?.acknowledgements, []);
    assert.equal(readRaidReportOutbox("Rill", storage).length, 1);

    const accepted = await flushRaidReportOutbox("Rill", storage, async (_player, entry) => ({
        entry,
        fetchMissionsCredited: ["fetch-c-1"],
        missionsCompleted: [],
        saveVersion: 41,
        territoryDamage: 250,
        sector: 12,
    }));
    assert.throws(() => requireRaidReportAcknowledgement(retry, "pvp-world-retry"), /not recorded/);
    assert.throws(() => requireRaidReportAcknowledgement(accepted, "another-raid"), /not recorded/);
    assert.equal(requireRaidReportAcknowledgement(accepted, "pvp-world-retry").saveVersion, 41);
    assert.deepEqual(accepted?.acknowledgements[0].fetchMissionsCredited, ["fetch-c-1"]);
    assert.deepEqual(readRaidReportOutbox("Rill", storage), []);
});

test("raid reports survive the server replay window and then prune", () => {
    const storage = fakeStorage();
    const key = "pvpRaidReportOutbox.v1:rill";
    storage.setItem(key, JSON.stringify([
        { battleId: "still-authoritative", sector: 4, addedAt: Date.now() - 24 * 60 * 60 * 1000 },
        { battleId: "expired", sector: 5, addedAt: Date.now() - RAID_REPORT_OUTBOX_MAX_AGE_MS - 1_000 },
    ]));
    assert.deepEqual(readRaidReportOutbox("Rill", storage).map((entry) => entry.battleId), ["still-authoritative"]);
});

test("a damaged on-disk collection does not interrupt live raids or future additions", () => {
    const storage = fakeStorage();
    enqueueRaidReport("Sedge", "first", 8, storage);
    const key = [...storage.map.keys()][0];
    for (const raw of ["{", "{}", "42", "null", '"old"']) {
        storage.setItem(key, raw);
        assert.deepEqual(readRaidReportOutbox("Sedge", storage).map(row => row.battleId), ["first"]);
    }
    enqueueRaidReport("Sedge", "next", 9, storage);
    assert.deepEqual(readRaidReportOutbox("Sedge", storage).map(row => row.battleId), ["first", "next"]);
});

test("an interrupted drain leaves both reported and unreported battles available to the next session", async () => {
    const storage = fakeStorage();
    const ids = () => readRaidReportOutbox("Reed", storage).map(row => row.battleId);
    enqueueRaidReport("Reed", "first", 5, storage);
    enqueueRaidReport("Reed", "second", 6, storage);
    const controller = new AbortController();
    await assert.rejects(flushRaidReportOutbox("Reed", storage, async (_player, entry) => {
        if (entry.battleId === "second") controller.abort();
        return { entry, fetchMissionsCredited: [], missionsCompleted: [], territoryDamage: 0, sector: entry.sector };
    }, controller.signal), { name: "AbortError" });
    assert.deepEqual(ids(), ["first", "second"]);
    const recovered = await flushRaidReportOutbox("Reed", storage, async (_player, entry) => {
        enqueueRaidReport("Reed", "third", 7, storage);
        return { entry, fetchMissionsCredited: [], missionsCompleted: [], territoryDamage: 0, sector: entry.sector };
    });
    assert.deepEqual(recovered?.acknowledgements.map(ack => ack.entry.battleId), ["first", "second"]);
    assert.deepEqual(ids(), ["third"]);
});

test("only confirmed raid credits drain through HTTP, including an explicit empty list", async t => {
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    const storage = fakeStorage();
    const owner = "Oriel";
    const paid = {
        ok: true, alreadyReported: true, character: { name: owner }, _saveVersion: 6, sector: 21,
        fetchMissionsCredited: ["road", " road "], territoryDamage: 5,
        missionsCompleted: [{ id: "one", name: "Outpost", xpReward: 40 }],
    };
    enqueueRaidReport(owner, "north", 21, storage);
    for (const body of [
        { ...paid, battleId: "south" }, { ...paid, sector: 22 },
        { ...paid, raidProgression: { ...paid, battleId: "south" } },
        { ...paid, raidProgression: { ...paid, sector: 22 } },
        { ok: true, alreadyReported: true }, { ...paid, fetchMissionsCredited: ["road", null] },
        { ...paid, fetchMissionsCredited: [" "] }, { ...paid, missionsCompleted: [{}] },
        { ...paid, territoryDamage: "broken" }, { ...paid, character: { name: "Someone" } },
        { ...paid, _saveVersion: undefined }, { ...paid, raidProgression: { fetchMissionsCredited: 2 } },
    ]) {
        globalThis.fetch = async () => Response.json(body);
        const result = await flushRaidReportOutbox(owner, storage);
        assert.deepEqual(result?.acknowledgements, [], JSON.stringify(body));
        assert.equal(readRaidReportOutbox(owner, storage).length, 1);
    }
    const sent: unknown[] = [];
    globalThis.fetch = async (_input, init) => {
        sent.push(JSON.parse(String(init?.body)));
        return Response.json({ ok: true, raidProgression: paid, character: paid.character, _saveVersion: 6 });
    };
    const result = await flushRaidReportOutbox(owner, storage);
    assert.deepEqual(sent, [{ playerName: owner, battleId: "north" }]);
    const ack = result?.acknowledgements[0];
    assert.deepEqual(ack?.fetchMissionsCredited, ["road"]);
    assert.deepEqual(ack?.missionsCompleted, paid.missionsCompleted);
    assert.equal(ack?.saveVersion, 6);
    assert.equal(ack?.territoryDamage, 5);
    assert.deepEqual(readRaidReportOutbox(owner, storage), []);
    enqueueRaidReport(owner, "gate", 99, storage);
    globalThis.fetch = async () => Response.json({ ok: true, fetchMissionsCredited: [], sector: 99, territoryDamage: 0 });
    assert.deepEqual((await flushRaidReportOutbox(owner, storage))?.acknowledgements[0].fetchMissionsCredited, []);
    assert.deepEqual(readRaidReportOutbox(owner, storage), []);
});


test("a battle completion cannot consume a different pending raid", async () => {
    const storage = fakeStorage();
    const owner = "Rillboat";
    enqueueRaidReport(owner, "offline", 15, storage);
    enqueueRaidReport(owner, "current", 16, storage);
    const sent: string[] = [];
    const drain = await flushRaidReportOutbox(owner, storage, async (_player, entry) => {
        sent.push(entry.battleId);
        return { entry, fetchMissionsCredited: [], missionsCompleted: [], sector: entry.sector, territoryDamage: 0 };
    }, new AbortController().signal, { battleId: "current" });
    assert.equal(requireRaidReportAcknowledgement(drain, "current").sector, 16);
    assert.deepEqual(sent, ["current"]);
    assert.deepEqual(readRaidReportOutbox(owner, storage).map(row => row.battleId), ["offline"]);
});

test("a reconnect report gets a deadline and can retry after the request expires", async t => {
    const storage = fakeStorage();
    const owner = "Norwood";
    enqueueRaidReport(owner, "gone", 18, storage);
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    let bounded = false;
    globalThis.fetch = async (_input, init) => {
        bounded = !!init?.signal;
        throw new DOMException("Network timed out", "TimeoutError");
    };
    assert.deepEqual((await flushRaidReportOutbox(owner, storage))?.acknowledgements, []);
    assert.equal(bounded, true);
    assert.equal(readRaidReportOutbox(owner, storage).length, 1);
    globalThis.fetch = async () => Response.json({ ok: true, battleId: "gone", sector: 18, fetchMissionsCredited: [] });
    assert.equal((await flushRaidReportOutbox(owner, storage))?.acknowledgements.length, 1);
});

test("a confirmed report survives interrupted field mission presentation", async () => {
    const owner = "Aspen";
    const storage = fakeStorage();
    enqueueRaidReport(owner, "ferry", 7, storage);
    const report = async (_owner: string, entry: ReturnType<typeof readRaidReportOutbox>[number]) => ({
        entry, fetchMissionsCredited: ["ferry-road"], missionsCompleted: [], territoryDamage: 0, sector: entry.sector,
    });
    await assert.rejects(flushRaidReportOutbox(owner, storage, report, undefined, {
        deliver: async () => { throw new Error("field mission offline"); },
    }), /field mission offline/);
    assert.equal(readRaidReportOutbox(owner, storage).length, 1);
    const seen: string[] = [];
    await flushRaidReportOutbox(owner, storage, report, undefined, {
        deliver: async result => { seen.push(...result.acknowledgements[0].fetchMissionsCredited); },
    });
    assert.deepEqual(seen, ["ferry-road"]);
    assert.deepEqual(readRaidReportOutbox(owner, storage), []);
});
