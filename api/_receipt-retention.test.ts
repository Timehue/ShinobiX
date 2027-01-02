import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { feedAuraSphere } from './aura/_feed.js';
import { rollAwakening } from './awakening/_roll.js';
import { freeDungeonProbeReceipt, mutateDungeonRun } from './dungeon/_run.js';
import { AURA_SPHERE_EVENT_ID, claimBuiltinEvent } from './events/_claim.js';
import { rankUpHunter } from './hunter/_rank-up.js';

const history = (size: number) => Array.from({ length: size }, (_, n) => `action-retained-${n}`);

describe('receipt checks at the history limit', () => {
    it('keeps all prior receipts when feeding from a full older Aura history', () => {
        const ids = history(128);
        const character = { inventory: ['aura-sphere'], auraSphereLevel: 129, auraDust: 1_000, redeemedAuraFeeds: ids };
        const next = feedAuraSphere(character, 'action-retained-new');
        assert.ok(next.ok && !next.alreadyApplied);
        assert.equal(next.character.auraSphereLevel, 130);
        assert.deepEqual(next.character.redeemedAuraFeeds, [...ids, 'action-retained-new']);
        const retry = feedAuraSphere(next.character, ids[0]);
        assert.ok(retry.ok && retry.alreadyApplied);
        assert.equal(retry.cost, 0);
        assert.deepEqual(retry.character, next.character);
    });

    it('still bounds a full Aura history if the sphere level was reset', () => {
        const ids = history(299);
        const character = { inventory: ['aura-sphere'], auraDust: 1_000, redeemedAuraFeeds: ids };
        const replay = feedAuraSphere(character, ids[0]);
        assert.ok(replay.ok && replay.alreadyApplied);
        assert.equal(replay.cost, 0);
        assert.deepEqual(replay.character, character);
        const next = feedAuraSphere(character, 'action-retained-new');
        assert.ok(next.ok && !next.alreadyApplied);
        assert.deepEqual(next.character.redeemedAuraFeeds, [...ids.slice(1), 'action-retained-new']);
    });

    it('never charges a second paid awakening or draws another element', () => {
        const ids = history(64);
        const character = { level: 100, elements: ['Fire'], fateShards: 1_000, redeemedAwakeningActions: ids };
        const replay = rollAwakening(character, 'paid', ids[0], () => assert.fail('unexpected draw'));
        assert.ok(replay.ok && replay.alreadyApplied);
        assert.deepEqual(replay.character, character);
    });

    it('keeps the oldest recorded Hunter rank action from consuming materials', () => {
        const ids = history(32);
        const character = { hunterRank: 0, itemStacks: [{ itemId: 'hunt-beast-meat', count: 5 }], redeemedHunterRanks: ids };
        const replay = rankUpHunter(character, ids[0]);
        assert.ok(replay.ok && replay.alreadyApplied);
        assert.deepEqual(replay.character, character);
    });

    it('does not reissue a claimed event reward when it has left the inventory', () => {
        const character = { level: 10, inventory: [], claimedCreatorEvents: [AURA_SPHERE_EVENT_ID, ...history(127)] };
        const replay = claimBuiltinEvent(character, AURA_SPHERE_EVENT_ID);
        assert.ok(replay.ok && replay.alreadyClaimed);
        assert.deepEqual(replay.character, character);
    });

    it('recognizes the oldest settled run and free dungeon search', () => {
        const ids = history(180);
        const searches = ids.map((requestId, at) => ({ requestId, day: '2026-12-20', sector: 12, found: true, token: requestId, at }));
        assert.deepEqual(freeDungeonProbeReceipt({ serverFreeDungeonProbeReceipts: searches }, ids[0]), searches[0]);
        const character = { redeemedDungeonRuns: ids.slice(0, 64) };
        const replay = mutateDungeonRun(character, 'settle', ids[0], 'unused-token');
        assert.ok(replay.ok && replay.alreadyApplied);
        assert.deepEqual(replay.character, character);
    });
});
