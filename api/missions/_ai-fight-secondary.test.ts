import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { versionedPlayerRecord } from '../save/_mutate-player-save.js';
import { applyAiFightSecondaryRewards } from './_ai-fight-secondary.js';
import { createAiFightTokenRecord } from './_ai-fight-token.js';

const day = '2026-10-22';
const base = {
    lastDailyReset: day,
    profession: 'vanguard', masterySpec: {}, inventory: ['old'], stamina: 90, maxStamina: 100,
    honorSeals: 1, auraDust: 2, boneCharms: 3, fateShards: 4,
    totalAiKills: 5, dailyAiKills: 6, totalVillageRaids: 7,
    defeatedAiIds: [], aiKills: {},
};

describe('_ai-fight-secondary', () => {
    it('uses the reserved day to count the first eligible victory and roll the other shared counters', () => {
        const token = createAiFightTokenRecord('P', 't', 1, { battleKind: 'world', opponentId: 'wolf' });
        const before = {
            ...base, dailyMissionsCompleted: 20, dailyPetWins: 100, dailyFateSpins: 2, dailyHollowGateRuns: 1,
            lastHuntReset: day, dailyHuntsCompleted: 7, dailyTowerXp: 900,
        };
        const next = applyAiFightSecondaryRewards(before, token, true, false, null, '2026-10-23');
        assert.deepEqual([next.lastDailyReset, next.dailyAiKills, next.totalAiKills], ['2026-10-23', 1, 6]);
        assert.deepEqual([next.dailyMissionsCompleted, next.dailyPetWins, next.dailyFateSpins, next.dailyHollowGateRuns], [0, 0, 0, 0]);
        assert.deepEqual([next.lastHuntReset, next.dailyHuntsCompleted, next.dailyTowerXp], [day, 7, 900]);
        const again = applyAiFightSecondaryRewards(next, token, true, false, null, '2026-10-23');
        assert.deepEqual([again.dailyAiKills, again.totalAiKills, again.aiKills], [2, 7, { wolf: 2 }]);
    });

    it('a late raid updates lifetime history without taking credit on a newer day', () => {
        const token = createAiFightTokenRecord('P', 't', 1, { battleKind: 'raidAi', opponentId: 'wolf' });
        const next = applyAiFightSecondaryRewards({ ...base, dailyMissionsCompleted: 20 }, token, true, false, null, '2026-10-21');
        assert.deepEqual([next.lastDailyReset, next.dailyAiKills, next.dailyMissionsCompleted], [day, 6, 20]);
        assert.deepEqual([next.totalVillageRaids, next.totalAiKills, next.aiKills], [8, 6, { wolf: 1 }]);
    });

    it('atomically grants the sealed defense reward and counters', () => {
        const token = createAiFightTokenRecord('P', 't', 1, { battleKind: 'defense', opponentId: 'enemy' });
        const next = applyAiFightSecondaryRewards(base, token, true, false, null, day);
        assert.deepEqual(next.inventory, ['old'], 'ordinary AI wins do not drop Territory Scrolls');
        assert.equal(next.stamina, 100);
        assert.equal(next.honorSeals, 21);
        assert.equal(next.auraDust, 10);
        assert.equal(next.boneCharms, 5);
        assert.equal(next.fateShards, 4);
        assert.equal(next.totalAiKills, 6);
        assert.equal(next.dailyAiKills, 7);
        assert.deepEqual(next.defeatedAiIds, ['enemy']);
        assert.deepEqual(next.aiKills, { enemy: 1 });
    });

    it('grants raid counters and profession-neutral charm substitute', () => {
        const token = createAiFightTokenRecord('P', 't', 1, { battleKind: 'raidAi', opponentId: 'enemy' });
        const next = applyAiFightSecondaryRewards({ ...base, profession: 'healer' }, token, true);
        assert.equal(next.honorSeals, 1);
        assert.equal(next.auraDust, 6);
        assert.equal(next.boneCharms, 4);
        assert.equal(next.totalVillageRaids, 8);
    });

    it('pays nothing for practice or after the hard ceiling', () => {
        const practice = createAiFightTokenRecord('P', 't', 1, { battleKind: 'practice' });
        const mission = createAiFightTokenRecord('P', 't', 1, { battleKind: 'mission' });
        assert.equal(applyAiFightSecondaryRewards(base, practice, true), base);
        assert.equal(applyAiFightSecondaryRewards(base, mission, false), base);
    });

    it('pays ordinary World encounter rewards without impersonating a village raid', () => {
        const token = createAiFightTokenRecord('P', 't', 1, { battleKind: 'world', opponentId: 'world-foe' });
        const next = applyAiFightSecondaryRewards(base, token, true, false, null, day);
        assert.deepEqual(next.inventory, ['old'], 'world encounters do not drop Territory Scrolls');
        assert.equal(next.stamina, 100);
        assert.equal(next.totalAiKills, 6);
        assert.equal(next.dailyAiKills, 7);
        assert.equal(next.totalVillageRaids, 7);
        assert.equal(next.honorSeals, 1);
        assert.equal(next.auraDust, 2);
        assert.equal(next.boneCharms, 3);
        assert.deepEqual(next.aiKills, { 'world-foe': 1 });
    });

    it('only grants the Ironclad roll to a valid capstone owner', () => {
        const token = createAiFightTokenRecord('P', 't', 1, { battleKind: 'mission' });
        const next = applyAiFightSecondaryRewards({ ...base, masterySpec: { ironclad: 1 } }, token, true, true);
        assert.equal(next.boneCharms, 4);
    });
});


it('only eligible PvE victories credit the council win ledger in the authoritative save', () => {
    const character = { ...base, village: 'Frostfang Village' };
    for (const [battleKind, eligible, expected] of [['world', true, 1], ['raidAi', true, 1], ['dungeon', true, 1], ['practice', true, 0], ['mission', false, 0]] as const) {
        const token = createAiFightTokenRecord('P', 't', 1, { battleKind });
        const awarded = applyAiFightSecondaryRewards(character, token, eligible);
        const saved = versionedPlayerRecord({ character }, awarded).record.character as Record<string, any>;
        assert.equal(saved.elderWinDays?.[0]?.pve ?? 0, expected, battleKind);
    }
});
