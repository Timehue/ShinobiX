import test from 'node:test';
import assert from 'node:assert/strict';
import { catacombsHealAmount, catacombsHealChoices } from './catacombs-professions.js';

test('half of an odd maximum rounds up to a whole hit point, never a multiple of the price', () => {
    assert.deepEqual(catacombsHealAmount(1, 9_003, 5_000, 50), { percent: 50, restored: 4_502, cost: 901 });
    assert.deepEqual(catacombsHealAmount(1, 9_003, 5_000, 100), { percent: 100, restored: 9_002, cost: 1_801 });
});

test('equivalent choices collapse to one heal and a full or exhausted patient cannot spend chakra', () => {
    assert.deepEqual(catacombsHealChoices(5_701, 9_000, 4_000), [{ percent: 100, restored: 3_299, cost: 660 }]);
    assert.deepEqual(catacombsHealChoices(1, 9_000, 77), [{ percent: 100, restored: 385, cost: 77 }]);
    assert.deepEqual(catacombsHealChoices(1, 9_000, 0), []);
    assert.deepEqual(catacombsHealChoices(9_000, 9_000, 2_000), []);
});

test('every offer stays within the wound, selection and budget, and rounds the cost only once', () => {
    for (const max of [1, 2, 3, 5, 10, 399, 901, 75_013]) {
        for (const current of [0, 1, Math.floor(max / 2), max - 1, max, max + 1]) {
            for (const chakra of [0, 1, 10, 500, 10_011, 100_000]) {
                for (const pick of catacombsHealChoices(current, max, chakra)) {
                    assert.ok(pick.cost > 0 && pick.cost <= chakra);
                    assert.ok(pick.restored > 0 && pick.restored <= max - current);
                    assert.ok(pick.restored <= Math.ceil(max * pick.percent / 100));
                    assert.equal(pick.cost, Math.ceil(pick.restored / 5));
                }
            }
        }
    }
});
