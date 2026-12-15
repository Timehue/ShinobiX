import test from 'node:test';
import assert from 'node:assert/strict';
import { hollowGateRunLootKept } from './_ledger.js';

test('loot kept equals the ledger credit when nothing is clawed back', () => {
    assert.equal(hollowGateRunLootKept(500, 500, 120), 120);
});

test('loot kept subtracts the clawback at settle', () => {
    assert.equal(hollowGateRunLootKept(500, 460, 120), 80);
});

test('a mid-run spend does not lower loot kept', () => {
    // Earned 120 in the run, spent 50 on a consumable: current already reflects the spend.
    assert.equal(hollowGateRunLootKept(570, 570, 120), 120);
});

test('loot kept can be negative when more is clawed back than was credited', () => {
    assert.equal(hollowGateRunLootKept(500, 300, 100), -100);
});

test('bad inputs read as zero', () => {
    assert.equal(hollowGateRunLootKept(undefined, null, 'x'), 0);
});
