import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    RIFT_CONDITIONS, RIFT_CONDITION_BONUS, isRiftConditionId, riftConditionBonusRyo, riftConditionMet, riftConditionOfDay, riftConditionRule, riftSwiftSteps,
} from './rift-conditions.js';
import { parseRiftQuestBossReceipt } from '../api/sector/_rift-quest.js';

const DAY = 86_400_000;
const facts = { steps: 10, floors: 1, relicsUsed: 0, withdrawals: 0 };

describe('rift breach conditions', () => {
    it('offer one condition per rift per day, and a different one as the days pass', () => {
        const day = 20_000 * DAY;
        assert.equal(riftConditionOfDay('rift-legacy-echo', day), riftConditionOfDay('rift-legacy-echo', day + DAY - 1));
        const week = new Set(Array.from({ length: 7 }, (_, n) => riftConditionOfDay('rift-legacy-echo', day + n * DAY)));
        assert.equal(week.size, RIFT_CONDITIONS.length);
        for (const id of week) assert.ok(isRiftConditionId(id));
        assert.equal(isRiftConditionId('free-money'), false);
    });

    it('are judged from what the run recorded', () => {
        assert.equal(riftConditionMet('swift', { ...facts, steps: riftSwiftSteps(1) }), true);
        assert.equal(riftConditionMet('swift', { ...facts, steps: riftSwiftSteps(1) + 1 }), false);
        assert.ok(riftSwiftSteps(3) > riftSwiftSteps(1));
        assert.equal(riftConditionMet('swift', { ...facts, floors: 3, steps: riftSwiftSteps(3) }), true);
        assert.equal(riftConditionMet('bare', facts), true);
        assert.equal(riftConditionMet('bare', { ...facts, relicsUsed: 1 }), false);
        assert.equal(riftConditionMet('unbroken', facts), true);
        assert.equal(riftConditionMet('unbroken', { ...facts, withdrawals: 1 }), false);
        assert.match(riftConditionRule('swift', 2), new RegExp(`within ${riftSwiftSteps(2)} steps`));
    });

    it('add a share of the report\'s own Ryō and nothing else', () => {
        assert.equal(riftConditionBonusRyo(1000), Math.round(1000 * RIFT_CONDITION_BONUS));
        assert.equal(riftConditionBonusRyo(0), 0);
    });

    it('ride on the boss receipt, and an old receipt without one still reads', () => {
        const base = { riftId: 'rift-legacy-echo', runToken: 'run-token-0001', combatRunId: 'combat-run-0001', acceptedAt: 10, clearedAt: 20 };
        assert.deepEqual(parseRiftQuestBossReceipt(base), base);
        assert.deepEqual(parseRiftQuestBossReceipt({ ...base, conditionId: 'bare', conditionMet: true }), { ...base, conditionId: 'bare', conditionMet: true });
        assert.deepEqual(parseRiftQuestBossReceipt({ ...base, conditionId: 'bare' }), { ...base, conditionId: 'bare', conditionMet: false });
        // A made-up condition is dropped, so it can never pay.
        assert.deepEqual(parseRiftQuestBossReceipt({ ...base, conditionId: 'free-money', conditionMet: true }), base);
    });
});
