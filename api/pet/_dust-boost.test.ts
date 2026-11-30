import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PET_DUST_BOOST_COST, PET_DUST_BOOSTS_PER_DAY, petTrainingDustBoost } from './_dust-boost.js';

// Owner ruling 2026-11-29 (audit E4): 200 Aura Dust, 25% shorter, 3 a day.
const NOW = Date.UTC(2026, 10, 29, 9);

test('a haste costs 200 dust and counts toward the day', () => {
    const result = petTrainingDustBoost({ auraDust: 450 }, NOW);
    assert.deepEqual(result, { ok: true, fields: { auraDust: 250, petTrainingDustBoosts: { day: '2026-11-29', count: 1 } } });
});

test('not enough dust, or three hastes already today, is refused', () => {
    assert.equal(petTrainingDustBoost({ auraDust: PET_DUST_BOOST_COST - 1 }, NOW).ok, false);
    const used = { auraDust: 5_000, petTrainingDustBoosts: { day: '2026-11-29', count: PET_DUST_BOOSTS_PER_DAY } };
    assert.equal(petTrainingDustBoost(used, NOW).ok, false);
    // A new UTC day starts the count again.
    assert.equal(petTrainingDustBoost(used, NOW + 86_400_000).ok, true);
});

test('the training start applies it to the run time only, never the sealed XP', () => {
    const source = readFileSync('api/pet/progress.ts', 'utf8');
    assert.match(source, /if \(body\.dustBoost === true\) \{/);
    assert.match(source, /runMs = Math\.max\(60_000, Math\.floor\(effectiveMs \* \(1 - PET_DUST_BOOST_PCT \/ 100\)\)\);/);
    assert.match(source, /training: \{ type: focus, startedAt: now, endsAt: now \+ runMs, durationMs, sealedXp \}/);
});
