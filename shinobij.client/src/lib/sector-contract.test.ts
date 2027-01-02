import assert from "node:assert/strict";
import test from "node:test";
import { contractSectorsForDay, utcDayOf } from "../../../shared/sector-contracts";
import {
    __resetSectorContractFeatureState, claimSectorContract, fetchSectorContract, localSectorContract, sectorHasContract,
} from "./sector-contract";

const POSTED = contractSectorsForDay(utcDayOf(Date.now()))[0];

type FetchFn = typeof globalThis.fetch;
function withFetch(status: number, body: unknown, run: () => Promise<void>): Promise<void> {
    const original = globalThis.fetch;
    globalThis.fetch = (async () => ({
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
    })) as unknown as FetchFn;
    return run().finally(() => { globalThis.fetch = original; });
}

test("a posted sector is known locally, with no request at all", () => {
    __resetSectorContractFeatureState();
    assert.ok(sectorHasContract(POSTED), "today's board should be readable locally");
    assert.equal(localSectorContract(POSTED)?.sector, POSTED);
});

// DISABLE_SECTOR_CONTRACTS makes the route 404. Without latching that, the map
// would keep marking a board the server will not honour, because the board is
// computed locally and nothing local knows the switch was thrown.
test("a 404 latches the feature off so the map stops marking a dead board", async () => {
    __resetSectorContractFeatureState();
    assert.ok(sectorHasContract(POSTED), "precondition: the board is live");

    await withFetch(404, {}, async () => {
        const status = await fetchSectorContract("Kaze", POSTED);
        assert.equal(status?.contract, null, "a disabled server reports no contract");
    });

    assert.equal(sectorHasContract(POSTED), false, "markers must go quiet after the 404");
    assert.equal(localSectorContract(POSTED), null);

    __resetSectorContractFeatureState();
    assert.ok(sectorHasContract(POSTED), "the reset hook restores the live board");
});

test("a transient failure does NOT latch the feature off", async () => {
    __resetSectorContractFeatureState();
    await withFetch(503, {}, async () => {
        assert.equal(await fetchSectorContract("Kaze", POSTED), null, "a 503 means ask again, not 'off'");
    });
    assert.ok(sectorHasContract(POSTED), "a server blip must not silence the board");
});

test("a malformed payload degrades to no contract rather than a half-rendered card", async () => {
    __resetSectorContractFeatureState();
    await withFetch(200, { ok: true, contract: null, progress: 99, claimable: true }, async () => {
        const status = await fetchSectorContract("Kaze", POSTED);
        assert.equal(status?.contract, null);
        assert.equal(status?.claimable, false, "no contract can never be claimable");
    });
});

// The card multiplies by `target` and calls `.toLocaleString()` on `ryo`, so a
// half-formed contract would throw during render rather than look wrong.
test("a half-formed contract is refused instead of reaching the card", async () => {
    __resetSectorContractFeatureState();
    const broken = [
        { sector: 5 },                                        // no target, no ryo, no day
        { sector: 5, target: 10, day: "2026-08-26" },          // no ryo
        { sector: 5, ryo: 100, day: "2026-08-26" },            // no target
        { sector: 5, target: 10, ryo: 100 },                  // no day
        { sector: 5, target: 0, ryo: 100, day: "2026-08-26" }, // an unreachable target
        { sector: 0, target: 10, ryo: 100, day: "2026-08-26" },
        { sector: 5, target: 10, ryo: -1, day: "2026-08-26" },
        { sector: 5, target: 10, ryo: 100, day: "nonsense" },
    ];
    for (const contract of broken) {
        await withFetch(200, { ok: true, contract, progress: 3, claimable: true }, async () => {
            const status = await fetchSectorContract("Kaze", POSTED);
            assert.equal(status?.contract, null, JSON.stringify(contract));
            assert.equal(status?.claimable, false);
        });
    }
});

test("a well-formed contract survives the boundary intact", async () => {
    __resetSectorContractFeatureState();
    const contract = { sector: POSTED, target: 10, ryo: 260, day: utcDayOf(Date.now()), nightOnly: true };
    await withFetch(200, { ok: true, contract, progress: 10, claimable: true }, async () => {
        const status = await fetchSectorContract("Kaze", POSTED);
        assert.deepEqual(status?.contract, contract);
        assert.equal(status?.claimable, true);
    });
});

test("a sector claim only adopts an intact server balance and revision", async () => {
    const paid = { ok: true, ryo: 260, totalRyo: 340, _saveVersion: 4 };
    for (const extra of [
        { ok: 1 }, { _saveVersion: undefined }, { _saveVersion: 0 }, { _saveVersion: 1.5 },
        { totalRyo: 13 }, { totalRyo: -5 }, { totalRyo: Number.MAX_SAFE_INTEGER + 1 },
        { ryo: -260 }, { ryo: 0 }, { ryo: 0.5 }, { contract: { sector: POSTED + 1 } },
    ]) {
        await withFetch(200, { ...paid, ...extra }, async () => {
            assert.equal((await claimSectorContract("Kaze", POSTED)).ok, false, JSON.stringify(extra));
        });
    }
    await withFetch(503, paid, async () => assert.equal((await claimSectorContract("Kaze", POSTED)).ok, false));
    await withFetch(200, paid, async () => assert.deepEqual(await claimSectorContract("Kaze", POSTED), {
        ok: true, ryo: 260, totalRyo: 340, saveVersion: 4,
    }));
});

test("contract refusals are safe messages even for unknown reason codes", async () => {
    for (const reason of ["no-contract", "already-claimed", "incomplete", "constructor", "__proto__"]) {
        await withFetch(200, { ok: false, reason, error: { detail: "not a message" } }, async () => {
            const result = await claimSectorContract("Kaze", POSTED);
            assert.equal(result.ok, false);
            if (!result.ok) assert.equal(typeof result.message, "string");
        });
    }
});

test("a status for a different sector or a refused request cannot offer a claim", async () => {
    const contract = { sector: POSTED, target: 8, ryo: 300, day: utcDayOf(Date.now()), nightOnly: false };
    const ready = { ok: true, contract, claimable: true, progress: 8 };
    for (const reply of [
        { ...ready, contract: { ...contract, sector: POSTED + 1 } }, { ...ready, ok: false },
        { ...ready, claimed: true }, { ...ready, progress: 1 }, { ...ready, progress: "Infinity" },
    ]) {
        await withFetch(200, reply, async () => {
            const status = await fetchSectorContract("Kaze", POSTED);
            assert.equal(status?.claimable, false);
            assert.equal(Number.isFinite(status?.progress), true);
        });
    }
});

test("confirmed replays carry the current wallet, even after some of the reward was spent", async () => {
    const contract = { sector: POSTED, target: 8, ryo: 300, day: utcDayOf(Date.now()), nightOnly: false };
    const paid = { ok: false, reason: "already-claimed", claimed: true, claimable: false, contract, totalRyo: 12, _saveVersion: 15 };
    await withFetch(200, paid, async () => {
        const reply = await claimSectorContract("Kaze", POSTED);
        assert.equal(reply.ok, false);
        if (!reply.ok) assert.deepEqual(reply.paid, { totalRyo: 12, saveVersion: 15 });
    });
    for (const change of [{ contract: null }, { claimed: false }, { reason: "incomplete" },
        { claimable: true }, { totalRyo: -1 }, { _saveVersion: null }, { contract: { ...contract, sector: POSTED + 1 } }]) {
        await withFetch(200, { ...paid, ...change }, async () => {
            const reply = await claimSectorContract("Kaze", POSTED);
            assert.equal(reply.ok, false);
            if (!reply.ok) assert.equal(reply.paid, undefined);
        });
    }
});

test("an unavailable reacting board retries once after a delay, including a cached prior-day reply", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const original = globalThis.fetch;
    try {
        for (const status of [500, 200]) {
            __resetSectorContractFeatureState();
            let reads = 0;
            const stamp = Date.now();
            const day = utcDayOf(stamp);
            const candidate = Array.from({ length: 40 }, (_, i) => i + 1).find(n => !contractSectorsForDay(day).includes(n))!;
            globalThis.fetch = async () => {
                reads++;
                return reads === 1 ? Response.json({ ok: true, day: "2001-01-01", reactive: [] }, { status })
                    : Response.json({ ok: true, day, reactive: [{ sector: candidate, reason: "war" }] });
            };
            localSectorContract(candidate, stamp);
            await new Promise(resolve => setImmediate(resolve));
            for (let i = 0; i < 75; i++) localSectorContract(candidate, stamp);
            assert.equal(reads, 1);
            t.mock.timers.tick(30_000);
            localSectorContract(candidate, stamp);
            await new Promise(resolve => setImmediate(resolve));
            assert.equal(reads, 2);
            assert.equal(localSectorContract(candidate, stamp)?.reason, "war");
        }
    } finally {
        globalThis.fetch = original;
        __resetSectorContractFeatureState();
    }
});

test("the public board's feature-off response quiets every marker", async () => {
    __resetSectorContractFeatureState();
    try {
        await withFetch(404, {}, async () => {
            localSectorContract(POSTED);
            await new Promise(resolve => setImmediate(resolve));
            assert.equal(sectorHasContract(POSTED), false);
        });
    } finally {
        __resetSectorContractFeatureState();
    }
});
