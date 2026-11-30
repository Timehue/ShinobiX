import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { MAX_AI_FIGHT_RYO, MAX_AI_FIGHT_XP } from './_ai-fight-reward.js';
import {
    aiFightTokenKey,
    cleanAiFightToken,
    computeAiFightBaseReward,
    createAiFightTokenRecord,
    validateAiFightRewardClaim,
} from './_ai-fight-token.js';

describe('_ai-fight-token', () => {
    it('creates a bounded token record', () => {
        const token = createAiFightTokenRecord('Player', 'abc123', 12345, {
            opponentId: 'forest-ai:1',
            opponentLevel: 42.9,
            baseXp: 125,
            baseRyo: 90,
            battleKind: 'defense',
        });
        assert.equal(token.playerName, 'Player');
        assert.equal(token.tokenId, 'abc123');
        assert.equal(token.mintedAt, 12345);
        assert.equal(token.maxXp, MAX_AI_FIGHT_XP);
        assert.equal(token.maxRyo, MAX_AI_FIGHT_RYO);
        assert.equal(token.baseXp, 125);
        assert.equal(token.baseRyo, 90);
        assert.equal(token.rewardSource, 'server-save');
        assert.equal(token.opponentId, 'forest-ai:1');
        assert.equal(token.opponentLevel, 42);
        assert.equal(token.battleKind, 'defense');
    });

    it('normalizes unknown battle kinds to non-paying practice', () => {
        assert.equal(createAiFightTokenRecord('Player', 'abc123', 123, { battleKind: 'forged' }).battleKind, 'practice');
    });

    it('seals reconstructed World context separately from client reward fields', () => {
        const worldContext = { kind: 'hunt-target' as const, sourceId: 'hunt-wild-boar', missionId: 'hunt-wild-boar', sector: 25, stage: 0, displayName: 'Wild Boar', finalStage: true };
        const token = createAiFightTokenRecord('Player', 'abc123', 123, { battleKind: 'world', worldContext });
        assert.equal(token.battleKind, 'world');
        assert.deepEqual(token.worldContext, worldContext);
        assert.notEqual(token.worldContext, worldContext);
    });

    it('cleans token ids for key use', () => {
        assert.equal(cleanAiFightToken(' abcDEF123 '), 'abcDEF123');
        assert.equal(cleanAiFightToken('bad-token'), '');
        assert.equal(aiFightTokenKey('Player', 'abc123'), 'ai-fight-token:Player:abc123');
    });

    it('refuses a token with no server-sealed reward instead of paying the client\'s figure', () => {
        // Owner ruling 2026-11-29 (audit E9): the request body never sets the payout.
        const token = createAiFightTokenRecord('Player', 'abc123');
        assert.deepEqual(validateAiFightRewardClaim(token, 125, 90), { ok: false, reason: 'invalid-ai-fight-token' });
        assert.deepEqual(validateAiFightRewardClaim(token, 0, 0), { ok: false, reason: 'invalid-ai-fight-token' });
    });

    it('uses server-sealed rewards when present instead of client-submitted amounts', () => {
        const token = createAiFightTokenRecord('Player', 'abc123', 123, { baseXp: 100, baseRyo: 75 });
        assert.deepEqual(validateAiFightRewardClaim(token, 999, 999), { ok: true, xp: 100, ryo: 75 });
    });

    it('computes AI fight base rewards from the save level and the active pet trait', () => {
        const at = (level: unknown, trait?: string) =>
            computeAiFightBaseReward({ level, activePetId: 'p1', pets: trait ? [{ id: 'p1', trait }] : [] });
        assert.deepEqual(at(10, 'Swift'), { xp: 125, ryo: 70, trait: 'Swift' });
        assert.deepEqual(at(50, 'Lucky'), { xp: 100, ryo: 125, trait: 'Lucky' });
        assert.deepEqual(at(90), { xp: 100, ryo: 150, trait: null });
        assert.equal(at(76, 'Lucky').ryo, 150, 'Lucky saturates under the clamp');
        assert.equal(at(undefined).ryo, 61, 'a missing level reads as L1');
        // An owned Lucky pet that is not the active pet adds nothing.
        assert.deepEqual(computeAiFightBaseReward({ level: 30, activePetId: 'p2', pets: [{ id: 'p1', trait: 'Lucky' }] }), { xp: 100, ryo: 90, trait: null });
        assert.deepEqual(computeAiFightBaseReward({ level: 30, activePetId: 'p2', pets: [{ id: 'p1', trait: 'Swift' }] }), { xp: 100, ryo: 90, trait: null });
        assert.deepEqual(computeAiFightBaseReward(null), { xp: 100, ryo: 61, trait: null });
    });

    it('carries a separately discriminated solo-PvE session binding', () => {
        const token = createAiFightTokenRecord('Player', 'abc123', 1, {
            sessionRuntime: 'solo-pve',
            sessionId: 'solo-ai-deadbeef',
        });
        assert.equal(token.sessionRuntime, 'solo-pve');
        assert.equal(token.sessionId, 'solo-ai-deadbeef');
    });

    it('carries the server-authored field mission identity into the sealed fight token', () => {
        const token = createAiFightTokenRecord('Player', 'abc123', 1, {
            battleKind: 'raidAi',
            raidTokenId: 'raidproof0001',
            raidMissionId: 'fetch-d-supply-trail',
        });
        assert.equal(token.raidMissionId, 'fetch-d-supply-trail');
        const malformed = createAiFightTokenRecord('Player', 'abc123', 1, { raidMissionId: 'bad/mission' });
        assert.equal(malformed.raidMissionId, undefined);
    });

    it('never stamps a solo runtime without a valid solo session id', () => {
        for (const sessionId of [undefined, '', 'bad/slash', 42]) {
            const token = createAiFightTokenRecord('Player', 'abc123', 1, { sessionRuntime: 'solo-pve', sessionId });
            assert.equal(token.sessionRuntime, undefined);
            assert.equal(token.sessionId, undefined);
        }
        const wrongRuntime = createAiFightTokenRecord('Player', 'abc123', 1, { sessionRuntime: 'tower', sessionId: 'solo-ai-1' });
        assert.equal(wrongRuntime.sessionRuntime, undefined);
        assert.equal(wrongRuntime.sessionId, undefined);
    });

    it('a sealed reward is still capped by the token ceiling, whatever the client claims', () => {
        const token = createAiFightTokenRecord('Player', 'abc123', 123, { baseXp: MAX_AI_FIGHT_XP + 50, baseRyo: MAX_AI_FIGHT_RYO + 50 });
        const claim = validateAiFightRewardClaim(token, 0, 0);
        assert.equal(claim.ok, true);
        if (claim.ok) { assert.ok(claim.xp <= MAX_AI_FIGHT_XP); assert.ok(claim.ryo <= MAX_AI_FIGHT_RYO); }
    });
});
