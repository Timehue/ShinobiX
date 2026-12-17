import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    RANKED_DODGE_COOLDOWNS_MS,
    RANKED_DODGE_WINDOW_MS,
    rankedDodgeCooldownMessage,
    rankedDodgeCooldownUntil,
    rankedQueuePopulation,
    recordRankedDodge,
    selectRankedOpponent,
    type QueueEntry,
} from './ranked-queue.js';

describe('ranked dodge cooldown', () => {
    const T = 10 * RANKED_DODGE_WINDOW_MS;
    it('escalates 1, 5, then 15 minutes inside a rolling day', () => {
        assert.equal(rankedDodgeCooldownUntil(null, T), 0);
        let record = recordRankedDodge(null, T);
        assert.equal(rankedDodgeCooldownUntil(record, T), T + RANKED_DODGE_COOLDOWNS_MS[0]);
        assert.equal(RANKED_DODGE_COOLDOWNS_MS[0], 60_000);
        record = recordRankedDodge(record, T + 120_000);
        assert.equal(rankedDodgeCooldownUntil(record, T + 120_000), T + 120_000 + 5 * 60_000);
        record = recordRankedDodge(record, T + 600_000);
        assert.equal(rankedDodgeCooldownUntil(record, T + 600_000), T + 600_000 + 15 * 60_000);
        record = recordRankedDodge(record, T + 2_000_000);
        assert.equal(rankedDodgeCooldownUntil(record, T + 2_000_000), T + 2_000_000 + 15 * 60_000, 'caps at 15 minutes');
    });
    it('forgets leaves older than the window and ends once served', () => {
        const record = recordRankedDodge(recordRankedDodge(null, T), T + 1_000);
        assert.equal(rankedDodgeCooldownUntil(record, T + 1_000 + 5 * 60_000), 0);
        const dayLater = T + RANKED_DODGE_WINDOW_MS + 2_000;
        assert.deepEqual(recordRankedDodge(record, dayLater).leaves, [dayLater], 'the next day starts at one minute again');
        assert.match(rankedDodgeCooldownMessage(T + 90_000, T), /2 min/);
        assert.match(rankedDodgeCooldownMessage(T + 30_000, T), /30s/);
    });
});

const NOW = 1_000_000;

function queued(name: string, level: number, elo: number, waitedMs: number): QueueEntry {
    return { name, level, elo, joinedAt: NOW - waitedMs, lastPolledAt: NOW };
}

describe('ranked queue equalized matchmaking', () => {
    it('pairs level 15 and level 100 immediately when their ratings are closest', () => {
        const me = queued('alice', 15, 1000, 0);
        assert.equal(selectRankedOpponent(me, [queued('bob', 100, 1000, 0)], NOW)?.name, 'bob');
    });

    it('chooses the closest Elo regardless of character level', () => {
        const me = queued('alice', 20, 1200, 0);
        const result = selectRankedOpponent(me, [
            queued('bob', 20, 1000, 0),
            queued('cara', 100, 1180, 0),
        ], NOW);
        assert.equal(result?.name, 'cara');
    });
});

describe('ranked queue population', () => {
    it('counts players in the handoff admission along with those still waiting', () => {
        const gate = {
            playerAdmissions: [{
                phase: 'queued',
                createdAt: Date.now(),
                a: 'alice',
                b: 'bravo',
            }],
        } as never;
        const stillWaiting = [queued('cara', 30, 1100, 0), queued('dana', 34, 1200, 0)];
        assert.equal(rankedQueuePopulation(stillWaiting, gate), 4);
    });
});
