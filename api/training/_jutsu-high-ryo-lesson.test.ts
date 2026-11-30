import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
    advanceQueuedJutsuRyoTraining,
    jutsuHighRyoTrainingCost,
    jutsuRyoTrainingCap,
    jutsuRyoTrainingDuration,
    queueJutsuHighRyoTraining,
    settleJutsuRyoTraining,
    startJutsuHighRyoTraining,
    startJutsuRyoTraining,
} from './_jutsu-ryo.js';

// Owner ruling 2026-11-29 (audit E7): jutsu levels 30-40 can also be bought with ryo.
const jonin = (level: number, extra: Record<string, unknown> = {}) => ({
    level: 50, ryo: 1_000_000, honorSeals: 0, jutsuMastery: [{ jutsuId: 'fireball', level, xp: 0 }], ...extra,
});
const levelOf = (character: Record<string, unknown>) =>
    (character.jutsuMastery as Array<{ jutsuId: string; level: number }>).find((row) => row.jutsuId === 'fireball')?.level;

describe('Ryo lessons past level 30', () => {
    test('cost 45,000 at 30 and 6,000 more a level, about 720k for 30 to 40', () => {
        assert.equal(jutsuHighRyoTrainingCost(30), 45_000);
        assert.equal(jutsuHighRyoTrainingCost(39), 99_000);
        let total = 0;
        for (let level = 30; level < 40; level++) total += jutsuHighRyoTrainingCost(level);
        assert.equal(total, 720_000);
    });

    test('debit ryo up front, use the 30-minute lesson, and land above the ordinary ryo cap', () => {
        const started = startJutsuHighRyoTraining(jonin(30), 'fireball', 'Fireball', 't', 1_000, 0);
        assert.equal(started.ok, true);
        if (!started.ok) return;
        assert.equal(started.character.ryo, 1_000_000 - 45_000);
        assert.equal((started.character as Record<string, unknown>).honorSeals, 0, 'no Seals are needed');
        assert.equal(started.active.currency, 'ryo');
        assert.equal(started.active.endsAt - started.active.startedAt, jutsuRyoTrainingDuration(30, 0));
        const done = settleJutsuRyoTraining(started.character, started.active, 'complete', started.active.endsAt);
        assert.ok(done.ok);
        if (done.ok) assert.equal(levelOf(done.character), 31);
    });

    test('a cancel refunds half in ryo', () => {
        const started = startJutsuHighRyoTraining(jonin(34), 'fireball', 'Fireball', 't', 0, 0);
        assert.ok(started.ok);
        if (!started.ok) return;
        const cancelled = settleJutsuRyoTraining(started.character, started.active, 'cancel', 1);
        assert.ok(cancelled.ok);
        if (cancelled.ok) assert.equal(cancelled.character.ryo, 1_000_000 - 69_000 + 34_500);
    });

    test('are refused below 30, at the lesson ceiling of 40 or the rank cap, and without the ryo', () => {
        assert.equal((startJutsuHighRyoTraining(jonin(29), 'fireball', 'F', 't', 0, 0) as { reason?: string }).reason, 'ryo-lesson-below-level-30');
        assert.equal((startJutsuHighRyoTraining(jonin(40), 'fireball', 'F', 't', 0, 0) as { reason?: string }).reason, 'jutsu-at-seal-training-cap');
        assert.equal((startJutsuHighRyoTraining(jonin(30, { ryo: 44_999 }), 'fireball', 'F', 't', 0, 0) as { reason?: string }).reason, 'not-enough-ryo');
    });

    test('a queued one keeps its 30-40 ceiling when it is promoted', () => {
        const started = startJutsuHighRyoTraining(jonin(30), 'fireball', 'Fireball', 'a', 0, 0);
        assert.ok(started.ok);
        if (!started.ok) return;
        const queued = queueJutsuHighRyoTraining(started.character, started.active, 'fireball', 'Fireball', 'b', 0);
        assert.ok(queued.ok);
        if (!queued.ok) return;
        assert.equal(queued.character.ryo, 1_000_000 - 45_000 - 51_000, '31 costs 51,000');
        const advanced = advanceQueuedJutsuRyoTraining(queued.character, queued.active, queued.active.endsAt);
        assert.equal(levelOf(advanced.character), 31, 'the first lesson landed');
        assert.equal(advanced.active?.currency, 'ryo', 'the promoted lesson is still a 30-40 ryo lesson');
        const last = settleJutsuRyoTraining(advanced.character, advanced.active!, 'complete', advanced.active!.endsAt);
        assert.ok(last.ok);
        if (last.ok) assert.equal(levelOf(last.character), 32);
    });

    test('leave the ordinary ryo lesson and its cap alone (PvE mastery reads that cap)', () => {
        assert.equal(jutsuRyoTrainingCap(50), 30);
        assert.equal((startJutsuRyoTraining(jonin(30), 'fireball', 'F', 't', 0, 0) as { reason?: string }).reason, 'jutsu-at-training-cap');
    });
});
