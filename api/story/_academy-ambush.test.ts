import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createShowdownSession, resolveShowdownRound } from '../_pet-showdown/engine.js';
import { chooseShowdownAiCommands } from '../_pet-showdown/ai.js';
import type { Pet } from '../_pet-sim/pet-types.js';
import {
    ACADEMY_AMBUSH_NAME,
    academyAmbushCommands,
    academyAmbushEligibility,
    createAcademyAmbushSession,
} from './_academy-ambush.js';

function pet(id: string, stats: Partial<Record<'hp' | 'attack' | 'defense' | 'speed', number>> = {}): Pet {
    return {
        id, name: `Pet ${id}`, element: 'Fire', role: 'assassin', rarity: 'standard', level: 1,
        hp: 400, attack: 50, defense: 30, speed: 35, ...stats,
        jutsus: [{ name: 'Ember Jab', power: 90, kind: 'damage' }],
    } as unknown as Pet;
}

const firstTrip = (extra: Record<string, unknown> = {}) => ({
    onboardingStep: 'sectorReturn', pets: [pet('buddy')], activePetId: 'buddy', ...extra,
});

describe('academy ambush eligibility', () => {
    it('lets the bear in on the first trip out with a companion', () => {
        const result = academyAmbushEligibility(firstTrip());
        assert.equal(result.ok, true);
        if (result.ok) assert.equal(result.companion.id, 'buddy');
    });
    it('refuses outside the first trip, after a clear, and without a companion', () => {
        assert.equal(academyAmbushEligibility(firstTrip({ onboardingStep: 'done' })).ok, false);
        assert.equal(academyAmbushEligibility(firstTrip({ academySectorVisited: true })).ok, false);
        assert.equal(academyAmbushEligibility(firstTrip({ academyAmbushCleared: true })).ok, false);
        assert.equal(academyAmbushEligibility(firstTrip({ pets: [], activePetId: undefined })).ok, false);
    });
});

describe('academy ambush fight', () => {
    it('builds a Crystal Bear weaker than the companion that pays nothing', () => {
        const session = createAcademyAmbushSession({ sessionId: 's1', playerName: 'p', companion: pet('buddy'), seed: 7 });
        assert.equal(session.playerCannotFall, true);
        assert.equal(session.rewardEligible, false);
        assert.equal(session.enemy[0].name, ACADEMY_AMBUSH_NAME);
        assert.ok(session.enemy[0].maxHp < session.player[0].maxHp);
        assert.ok(session.enemy[0].attack < session.player[0].attack);
    });

    it('cannot be lost even when the player only guards', () => {
        for (const seed of [1, 2, 3, 99, 12345]) {
            const session = createAcademyAmbushSession({ sessionId: `g${seed}`, playerName: 'p', companion: pet('buddy'), seed });
            while (!session.finished) {
                resolveShowdownRound(session, academyAmbushCommands(session, [{ kind: 'guard', petId: 'buddy' }]), chooseShowdownAiCommands(session));
                assert.ok(session.player[0].hp >= 1, 'the companion never drops to 0 HP');
            }
            assert.equal(session.outcome, 'win', 'stalling to the turn cap is still a win');
        }
    });

    it('is won by attacking', () => {
        for (const seed of [1, 2, 3, 99, 12345]) {
            const session = createAcademyAmbushSession({ sessionId: `a${seed}`, playerName: 'p', companion: pet('buddy'), seed });
            while (!session.finished) {
                resolveShowdownRound(session, academyAmbushCommands(session, [{ kind: 'move', petId: 'buddy', moveIndex: 0 }]), chooseShowdownAiCommands(session));
            }
            assert.equal(session.outcome, 'win');
        }
    });

    it('keeps the engine unchanged for every other fight', () => {
        const session = createShowdownSession({
            sessionId: 'plain', playerName: 'p', format: '1v1', tier: 'scrapper', seed: 4,
            playerPets: [pet('weak', { hp: 40, attack: 5, defense: 5 })],
            enemyPets: [pet('strong', { hp: 900, attack: 300, defense: 90, speed: 90 })], enemyTeamName: 'Strong',
            rewardEligible: false, rulesetVersion: 'progression-v3',
        });
        while (!session.finished) {
            resolveShowdownRound(session, [{ kind: 'guard', petId: 'weak' }], chooseShowdownAiCommands(session));
        }
        assert.equal(session.outcome, 'loss');
    });

    it('rebuilds orders from trusted ids only', () => {
        const session = createAcademyAmbushSession({ sessionId: 'c', playerName: 'p', companion: pet('buddy'), seed: 1 });
        const bearId = session.enemy[0].id;
        assert.deepEqual(academyAmbushCommands(session, [{ kind: 'move', petId: 'buddy', moveIndex: 42, targetId: 'buddy' }]),
            [{ kind: 'move', petId: 'buddy', moveIndex: 7, targetId: bearId }]);
        assert.deepEqual(academyAmbushCommands(session, [{ kind: 'move', petId: bearId, moveIndex: 0 }]), []);
        assert.deepEqual(academyAmbushCommands(session, 'nonsense'), []);
        assert.deepEqual(academyAmbushCommands(session, [null]), []);
        assert.equal(academyAmbushCommands(session, [{ kind: 'guard', petId: 'buddy' }, { kind: 'super', petId: 'buddy' }]).length, 1);
    });
});
