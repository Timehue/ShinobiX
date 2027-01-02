import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RANKED_MIN_LEVEL } from '../../shared/ranked-eligibility.js';
import {
    canPlayerClaimMission,
    canPlayerReceiveMission,
    missionEligibilityFailureBody,
    normalizeMissionEligibility,
    validateCreatorMissionEligibility,
} from './_eligibility.js';

test('clan boss objectives require current membership both on assignment and collection', () => {
    const mission = { name: 'Defeat the clan boss' };
    for (const check of [canPlayerReceiveMission, canPlayerClaimMission]) {
        for (const clan of [undefined, '', '   ', false]) {
            assert.equal(check({ level: 100, clan }, mission, { systems: { clanBoss: true } }).reason, 'missing-clan');
        }
        const member = { level: 100, clan: 'Reed' };
        assert.equal(check(member, mission, { systems: { clanBoss: false } }).reason, 'system-locked');
        assert.equal(check(member, mission, { systems: { clanBoss: true } }).ok, true);
    }
});

test('Hollow Gate Warden missions normalize to level 100 plus Hollow Gate access', () => {
    const eligibility = normalizeMissionEligibility({
        id: 'custom-warden',
        name: 'Kill Hollow Gate Warden',
        levelReq: 1,
    });
    assert.equal(eligibility.minLevel, 100);
    assert.equal(eligibility.requiresHollowGateUnlocked, true);
});

test('level 20 players cannot receive level 100 endgame objectives', () => {
    const result = canPlayerReceiveMission(
        { level: 20, village: 'Leaf' },
        { id: 'custom-warden', name: 'Kill Hollow Gate Warden', levelReq: 1 },
        { systems: { hollowGate: false } },
    );
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'level-too-low');
    assert.equal(result.requiredLevel, 100);
});

test('level 100 players still need Hollow Gate access for Warden objectives', () => {
    const result = canPlayerReceiveMission(
        { level: 100, village: 'Leaf' },
        { id: 'custom-warden', name: 'Kill Hollow Gate Warden' },
        { systems: { hollowGate: false } },
    );
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'system-locked');
    assert.equal(result.requiredSystem, 'hollowGate');
});

test('level 100 players can receive Warden objectives only with Hollow Gate unlocked', () => {
    const result = canPlayerReceiveMission(
        { level: 100, village: 'Leaf' },
        { id: 'custom-warden', name: 'Kill Hollow Gate Warden' },
        { systems: { hollowGate: true } },
    );
    assert.equal(result.ok, true);
});

test('profession, pet, and ranked gates return machine-readable reasons', () => {
    assert.equal(canPlayerReceiveMission(
        { level: 20, profession: 'vanguard', professionRank: 4 },
        { name: 'Triage Run', eligibility: { minLevel: 13, requiredProfession: 'healer' } },
    ).reason, 'profession-mismatch');

    assert.equal(canPlayerReceiveMission(
        { level: 20, profession: 'petTamer', professionRank: 4, pets: [] },
        { name: 'Coach', eligibility: { minLevel: 13, requiredProfession: 'petTamer', requiresPet: true } },
    ).reason, 'missing-pet');

    assert.equal(canPlayerReceiveMission(
        { level: 20, profession: 'vanguard', professionRank: 4 },
        { name: 'Ranked Grinder', eligibility: { minLevel: 10, requiresRankedUnlocked: true } },
        { systems: { ranked: false } },
    ).reason, 'system-locked');
});

test('ranked mission access matches the actual ranked queue floor', () => {
    const mission = { name: 'Ranked Grinder', counter: 'rankedWins' };
    assert.equal(normalizeMissionEligibility(mission).minLevel, RANKED_MIN_LEVEL);
    assert.equal(canPlayerReceiveMission({ level: RANKED_MIN_LEVEL - 1 }, mission).ok, false);
    assert.equal(canPlayerReceiveMission({ level: RANKED_MIN_LEVEL }, mission).ok, true);
    assert.equal(canPlayerReceiveMission({ level: RANKED_MIN_LEVEL }, mission, { systems: { ranked: false } }).ok, false);
});

test('claim rejects ineligible weekly Warden mission even if posted manually', () => {
    const result = canPlayerClaimMission(
        { level: 37, village: 'Leaf' },
        { id: 'wk-hollow-warden', name: 'Hollow Gate Warden', eligibility: { minLevel: 100, requiresHollowGateUnlocked: true } },
        { systems: { hollowGate: false } },
    );
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'level-too-low');
    assert.equal(result.requiredLevel, 100);
});

test('creator mission validation blocks Warden publishing below level 100', () => {
    const result = validateCreatorMissionEligibility({
        id: 'admin-warden',
        name: 'Kill Hollow Gate Warden',
        description: 'Defeat the endgame shrine keeper.',
        levelReq: 1,
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'missing-hollow-gate-requirement');
    assert.equal(result.requiredLevel, 100);
    assert.equal(result.requiredSystem, 'hollowGate');
});

test('ranked mission drafts require queue access even at the ordinary duel floor', () => {
    for (const name of ['Ranked duel', 'rankedWins']) {
        const rejected = validateCreatorMissionEligibility({ name, levelReq: RANKED_MIN_LEVEL - 1 });
        assert.equal(rejected.ok, false);
        assert.equal(rejected.reason, 'missing-ranked-requirement');
        assert.equal(rejected.requiredLevel, RANKED_MIN_LEVEL);
        assert.equal(validateCreatorMissionEligibility({ name, levelReq: RANKED_MIN_LEVEL }).ok, true);
    }
    assert.equal(validateCreatorMissionEligibility({ name: 'Player duel', levelReq: 10 }).ok, true);
});

test('mission rank follows earned progression even when a story title is displayed', () => {
    for (const [minRank, level] of [['Genin', 15], ['Chunin', 30], ['Jonin', 50], ['Special Jonin', 80]] as const) {
        const mission = { eligibility: { minRank } };
        for (const check of [canPlayerReceiveMission, canPlayerClaimMission]) {
            const tooSoon = check({ level: level - 1, rankTitle: minRank }, mission);
            assert.equal(tooSoon.reason, 'rank-too-low', minRank);
            assert.equal(missionEligibilityFailureBody(tooSoon).requiredRank, minRank);
            assert.ok(check({ level, rankTitle: 'Stormbreaker' }, mission).ok, minRank);
            assert.ok(check({ level }, mission).ok, minRank);
        }
    }
});

test('invalid rank requirements cannot be published, offered or claimed', () => {
    for (const minRank of ['Jonni', 'Former Kage', ' ', 5, null]) {
        const mission = { levelReq: 1, eligibility: { minRank: minRank as string } };
        assert.equal(validateCreatorMissionEligibility(mission).reason, 'invalid-rank-requirement');
        for (const check of [canPlayerReceiveMission, canPlayerClaimMission]) {
            assert.equal(check({ level: 100, rankTitle: 'Clan Leader' }, mission).ok, false);
        }
    }
});

test('title fragments do not grant a high office and the established office names still work', () => {
    const kage = { eligibility: { minRank: ' Kage ' } };
    const leader = { eligibility: { minRank: 'Clan Leader' } };
    assert.equal(canPlayerReceiveMission({ level: 100, rankTitle: 'Friend of the Kage' }, kage).ok, false);
    assert.ok(canPlayerClaimMission({ level: 100, rankTitle: 'Kage' }, kage).ok);
    assert.ok(canPlayerReceiveMission({ level: 100, rankTitle: 'Clan Leader' }, leader).ok);
    assert.equal(canPlayerReceiveMission({ level: 100, rankTitle: 'Kage' }, leader).ok, false);
    assert.ok(canPlayerReceiveMission({ level: 1 }, { eligibility: { minRank: 'academy student' } }).ok);
});
