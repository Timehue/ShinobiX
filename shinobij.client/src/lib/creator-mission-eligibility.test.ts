import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RANKED_MIN_LEVEL } from '../../../shared/ranked-eligibility';
import { creatorMissionEligibility, validateCreatorMissionEligibility } from './creator-mission-eligibility';

const draft = (name: string, levelReq: number) => ({ id: 'draft-a', name, description: '', levelReq });

test('the editor reserves the ranked floor for ranked objectives', () => {
    for (const name of ['Ranked PvP', 'rankedWins']) {
        const mission = draft(name, RANKED_MIN_LEVEL - 1);
        const rule = creatorMissionEligibility(mission);
        assert.equal(rule.minLevel, RANKED_MIN_LEVEL);
        assert.equal(rule.requiresRankedUnlocked, true);
        assert.deepEqual(validateCreatorMissionEligibility(mission), {
            ok: false, message: 'This mission must require Level ' + RANKED_MIN_LEVEL + ' or higher.',
        });
        assert.deepEqual(validateCreatorMissionEligibility(draft(name, RANKED_MIN_LEVEL)), { ok: true });
    }
    assert.equal(validateCreatorMissionEligibility(draft('Player duel', 10)).ok, true);
    assert.equal(validateCreatorMissionEligibility(draft('Player duel', 9)).ok, false);
    assert.equal(creatorMissionEligibility(draft('Ranked clan boss', 11)).minLevel, 30);
    assert.equal(creatorMissionEligibility(draft('Ranked matches', 42)).minLevel, 42);
});

test('an invalid level cannot bypass a draft requirement', () => {
    for (const n of [NaN, Infinity, 0, -1, 11.5]) {
        assert.equal(validateCreatorMissionEligibility(draft('Ranked battles', n)).ok, false);
    }
});