import { test } from "node:test";
import assert from "node:assert/strict";
import type { Character, HollowGateShrineRun } from "../types/character";
import { hollowGateDeathRetention, reconcileLedgerAmount } from "../../../api/hollow-gate/_ledger";
import {
    HOLLOW_GATE_CLAWBACK_KEYS,
    snapshotHollowGateCurrencies,
    clawBackHollowGateLoot,
    hollowGateClawBackPreview,
    hollowShardDrop,
} from "./hollow-gate-run";

// Minimal fixtures — the helpers only read the clawback currency keys + the
// run's entryCurrencies, so we cast partials rather than build full types.
function char(overrides: Record<string, number>): Character {
    return { ryo: 0, auraDust: 0, auraStones: 0, boneCharms: 0, fateShards: 0, honorSeals: 0, hollowShards: 0, ...overrides } as unknown as Character;
}
function runWith(entry: Record<string, number> | undefined): HollowGateShrineRun {
    return { entryCurrencies: entry } as unknown as HollowGateShrineRun;
}

test("snapshot captures all clawback currencies, defaulting missing to 0", () => {
    const snap = snapshotHollowGateCurrencies(char({ ryo: 500, fateShards: 3 }));
    assert.equal(snap.ryo, 500);
    assert.equal(snap.fateShards, 3);
    assert.equal(snap.boneCharms, 0);
    assert.equal(snap.hollowShards, 0);
});

test("claw-back floors the kept half of each unspent gain", () => {
    const entry = { ryo: 1000, boneCharms: 10, hollowShards: 0 };
    // earned this run: +400 ryo, +5 bone charms, +7 shards
    const after = char({ ryo: 1400, boneCharms: 15, hollowShards: 7 });
    const clawed = clawBackHollowGateLoot(after, runWith(entry));
    assert.equal(clawed.ryo, 1400 - 200);          // lose floor(400*0.5)=200
    assert.equal(clawed.boneCharms, 10 + 2);       // keep floor(5*0.5)=2
    assert.equal((clawed as Record<string, number>).hollowShards, 3); // keep floor(7*0.5)=3
});

test("claw-back never drops a balance below its entry value", () => {
    const entry = { ryo: 1000 };
    const clawed = clawBackHollowGateLoot(char({ ryo: 1001 }), runWith(entry));
    assert.equal(clawed.ryo, 1000); // one earned ryo leaves the entry amount intact
});

test("claw-back ignores currency spent below entry (no negative)", () => {
    // Player spent shards mid-run: balance is below entry → earned clamps to 0.
    const entry = { hollowShards: 20 };
    const clawed = clawBackHollowGateLoot(char({ hollowShards: 5 }), runWith(entry));
    assert.equal((clawed as Record<string, number>).hollowShards, 5); // nothing clawed
});

test("legacy run with no snapshot claws back nothing", () => {
    const before = char({ ryo: 9999, fateShards: 5 });
    const clawed = clawBackHollowGateLoot(before, runWith(undefined));
    assert.deepEqual(clawed, before);
});

test("preview matches what claw-back would remove", () => {
    const entry = { ryo: 1000, auraStones: 4 };
    const after = char({ ryo: 1500, auraStones: 10 });
    const preview = hollowGateClawBackPreview(after, runWith(entry));
    assert.equal(preview.ryo, 250);        // floor(500*0.5)
    assert.equal(preview.auraStones, 3);   // floor(6*0.5)
});

test("shard drops scale with depth and source", () => {
    // 2026-10 rebalance: every faucet is 0.6x the launch curve.
    assert.equal(hollowShardDrop(1, "chest"), 2);
    assert.equal(hollowShardDrop(5, "chest"), 4);
    assert.equal(hollowShardDrop(1, "lockedChest"), 4);
    assert.equal(hollowShardDrop(5, "lockedChest"), 9);
    assert.equal(hollowShardDrop(5, "boss"), 24);
    assert.equal(hollowShardDrop(1, "shardVein"), 3);
    assert.equal(hollowShardDrop(5, "shardVein"), 8);
    // deeper sources always pay at least as much
    assert.ok(hollowShardDrop(3, "lockedChest") > hollowShardDrop(3, "chest"));
});

test("risk follows server retention and rounding across all seven currencies and all ranks", () => {
    for (const rank of [0, 1, 2, 3]) {
        for (const amount of [1, 2, 5, 10, 11, 113]) {
            const entry = Object.fromEntries(HOLLOW_GATE_CLAWBACK_KEYS.map(key => [key, 17]));
            const earned = Object.fromEntries(HOLLOW_GATE_CLAWBACK_KEYS.map(key => [key, 17 + amount]));
            const player = { ...char(earned), hollowGateAttunement: { 'greedy-hands': rank } };
            const retention = hollowGateDeathRetention(player);
            const preview = hollowGateClawBackPreview(player, runWith(entry));
            for (const key of HOLLOW_GATE_CLAWBACK_KEYS) {
                const retained = reconcileLedgerAmount(earned[key], entry[key], amount, retention);
                assert.equal(preview[key] ?? 0, earned[key] - retained, `rank ${rank} · ${amount} ${key}`);
            }
        }
    }
});

test("external credits from this run remain safe across reloads and are ignored on a new dive", () => {
    const run = { ...runWith({ ryo: 100, fateShards: 4, hollowShards: 5 }), runToken: 'first' };
    const player = { ...char({ ryo: 320, fateShards: 14, hollowShards: 157 }),
        hollowGateExternalCredits: { runToken: 'first', currencies: { ryo: 200, fateShards: 10, hollowShards: 150 } } };
    assert.deepEqual(hollowGateClawBackPreview(player, run), { ryo: 10, hollowShards: 1 });
    assert.deepEqual(hollowGateClawBackPreview(player, { ...run, runToken: 'second' }), { ryo: 110, fateShards: 5, hollowShards: 76 });
    assert.deepEqual(hollowGateClawBackPreview(player, runWith(undefined)), {});
});
