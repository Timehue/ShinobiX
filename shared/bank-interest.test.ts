import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { BANK_INTEREST_PAYOUT_CAP, BANK_INTEREST_PRINCIPAL_CAP, BANK_INTEREST_WINDOW_MS, projectedBankInterest } from './bank-interest.js';

describe('public bank interest projection', () => {
    it('caps daily interest at one million ryo and rounds down to whole ryo', () => {
        assert.equal(BANK_INTEREST_PRINCIPAL_CAP, 20_000_000);
        assert.equal(BANK_INTEREST_PAYOUT_CAP, 1_000_000);
        assert.equal(BANK_INTEREST_WINDOW_MS, 86_400_000);
        const cases = [
            [-1, 0.5, 0], [0, 0.5, 0], [199, 0.5, 0], [200, 0.5, 1], [201, 0.5, 1],
            [1_000, 0.2, 2], [19_999, 0.01, 1], [20_000, 0.01, 2],
            [100_000, 5, 5_000], [500_000, 5, 25_000],
            [999_999, 5, 49_999], [1_000_000, 5, 50_000], [1_000_001, 5, 50_000],
            [5_000_000, 5, 250_000], [500_000, 2, 10_000],
            [19_999_999, 5, 999_999], [20_000_000, 5, 1_000_000], [30_000_000, 5, 1_000_000],
            [30_000_000, 2, 400_000],
            [1_000_000, 0, 0], [200, -0.5, 0],
        ];
        for (const [balance, rate, expected] of cases) {
            assert.equal(projectedBankInterest(balance, rate), expected, `balance=${balance}, rate=${rate}`);
        }
    });

    it('an explicit principal cap (the server dial) replaces the default only where it binds', () => {
        assert.equal(projectedBankInterest(50_000_000, 5, 10_000_000), 500_000);
        assert.equal(projectedBankInterest(800_000, 5, 10_000_000), 40_000);
        assert.equal(projectedBankInterest(800_000, 5), 40_000);
        assert.equal(projectedBankInterest(30_000_000, 5, 30_000_000), 1_000_000);
    });

    it('leaves non-finite input handling with the existing callers', () => {
        assert.equal(projectedBankInterest(Infinity, 5), 1_000_000);
        assert.equal(projectedBankInterest(-Infinity, 0.5), 0);
        assert.ok(Number.isNaN(projectedBankInterest(NaN, 0.5)));
        assert.ok(Number.isNaN(projectedBankInterest(200, NaN)));
        assert.ok(Number.isNaN(projectedBankInterest(0, Infinity)));
    });
});
