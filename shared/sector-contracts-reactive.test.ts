import assert from "node:assert/strict";
import test from "node:test";
import { PLAYABLE_WILD_SECTOR_IDS, sectorRewardTier } from "./sector-geo.js";
import {
    CONTRACT_RYO_BASE, CONTRACT_RYO_PER_SECTOR, REACTIVE_CONTRACT_RYO_PERCENT, REACTIVE_CONTRACT_SLOTS, SECTOR_CONTRACT_SLOTS,
    cleanReactiveContracts, contractSectorsForDay, parseSectorContract, sectorContractFor,
} from "./sector-contracts.js";

// Sectors that react (owner ruling 2026-11-29): up to two of the six postings
// follow the world, pay 25% more, and the rest of the board stays hashed.
const DAY = "2026-11-29";
const plain = contractSectorsForDay(DAY);
const offBoard = PLAYABLE_WILD_SECTOR_IDS.filter((s) => !plain.includes(s));

test("reacting sectors take their slots and the hash fills the rest: always six", () => {
    const reactive = [{ sector: offBoard[0], reason: "war" as const }, { sector: offBoard[1], reason: "clan-boss" as const }];
    const board = contractSectorsForDay(DAY, undefined, reactive);
    assert.equal(board.length, SECTOR_CONTRACT_SLOTS);
    assert.ok(board.includes(offBoard[0]) && board.includes(offBoard[1]));
    assert.deepEqual(board, [...board].sort((a, b) => a - b));
    // The four hashed picks are the plain board's top four by rank, never a duplicate.
    assert.equal(new Set(board).size, board.length);
    assert.equal(board.filter((s) => plain.includes(s)).length, SECTOR_CONTRACT_SLOTS - 2);
});

test("a reacting sector already on the hashed board keeps one slot, not two", () => {
    const board = contractSectorsForDay(DAY, undefined, [{ sector: plain[0], reason: "world-boss" }]);
    assert.equal(board.length, SECTOR_CONTRACT_SLOTS);
    assert.equal(board.filter((s) => s === plain[0]).length, 1);
});

test("a reacting contract pays 25% more for the same work, and says why", () => {
    const sector = offBoard[0];
    const contract = sectorContractFor(sector, DAY, undefined, [{ sector, reason: "spent-ground" }])!;
    const base = CONTRACT_RYO_BASE + sectorRewardTier(sector) * CONTRACT_RYO_PER_SECTOR;
    assert.equal(contract.ryo, Math.round(base * (100 + REACTIVE_CONTRACT_RYO_PERCENT) / 100));
    assert.equal(contract.reason, "spent-ground");
    // An ordinary posting is unchanged and carries no reason.
    const ordinary = sectorContractFor(plain[0], DAY)!;
    assert.equal(ordinary.reason, undefined);
    assert.equal(ordinary.ryo, CONTRACT_RYO_BASE + sectorRewardTier(plain[0]) * CONTRACT_RYO_PER_SECTOR);
    // The reason survives the wire; an unknown one is dropped.
    assert.equal(parseSectorContract(JSON.parse(JSON.stringify(contract)))?.reason, "spent-ground");
    assert.equal(parseSectorContract({ ...contract, reason: "made-up" })?.reason, undefined);
});

test("at most two reacting slots, distinct, playable, known reasons only", () => {
    const cleaned = cleanReactiveContracts([
        { sector: offBoard[0], reason: "war" }, { sector: offBoard[0], reason: "clan-boss" },
        { sector: 0, reason: "war" }, { sector: offBoard[1], reason: "nonsense" },
        { sector: offBoard[2], reason: "world-boss" }, { sector: offBoard[3], reason: "war" },
    ]);
    assert.deepEqual(cleaned, [{ sector: offBoard[0], reason: "war" }, { sector: offBoard[2], reason: "world-boss" }]);
    assert.equal(cleaned.length, REACTIVE_CONTRACT_SLOTS);
    assert.deepEqual(cleanReactiveContracts("not a list"), []);
});
