import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { __resetGameMetricsForTests, countGameMetric, observeGameMetric, readGameMetrics } from './_game-metrics.js';

beforeEach(__resetGameMetricsForTests);
const T0 = Date.UTC(2026, 10, 29, 12);

test('counts become per-minute rates over the 15-minute window, and the derived ratios answer the capacity questions', () => {
    countGameMetric('world.move', 30, T0);
    countGameMetric('world.frame', 45, T0);
    countGameMetric('lock.acquired', 9, T0);
    countGameMetric('lock.contended', 1, T0);
    countGameMetric('roster.full', 1, T0);
    countGameMetric('roster.delta', 3, T0);
    countGameMetric('save.commit', 19, T0);
    countGameMetric('save.conflict', 1, T0);
    const snap = readGameMetrics(T0 + 1_000);
    assert.equal(snap.perMinute['world.move'], 2);
    assert.deepEqual(snap.derived, { framesPerMove: 1.5, lockContentionRate: 0.1, rosterDeltaShare: 0.75, saveConflictRate: 0.05 });
});

test('observed quantities report average and max', () => {
    observeGameMetric('lock.waitMs', 10, T0);
    observeGameMetric('lock.waitMs', 30, T0 + 61_000);
    assert.deepEqual(readGameMetrics(T0 + 62_000).observed['lock.waitMs'], { average: 20, max: 30 });
});

test('data older than the window falls away, and bad samples are ignored', () => {
    countGameMetric('save.commit', 5, T0);
    observeGameMetric('lock.waitMs', Number.NaN, T0);
    countGameMetric('save.commit', -3, T0);
    assert.equal(readGameMetrics(T0 + 16 * 60_000).perMinute['save.commit'], undefined);
    assert.equal(readGameMetrics(T0).observed['lock.waitMs'], undefined);
});

test('the counters are wired into the hot paths and read through /health/runtime', () => {
    const read = (path: string) => readFileSync(path, 'utf8');
    assert.match(read('api/_lock.ts'), /countGameMetric\('lock\.acquired'\)/);
    assert.match(read('api/save/_commit-player-save.ts'), /countGameMetric\(committed \? 'save\.commit' : 'save\.conflict'\)/);
    assert.match(read('api/_realtime/notify.ts'), /countGameMetric\('world\.move'\)/);
    assert.match(read('api/_realtime/world-move-batch.ts'), /countGameMetric\('world\.frame', batch\.length\)/);
    assert.match(read('api/player/_roster-delta.ts'), /countGameMetric\(base \? 'roster\.delta' : opts\.all \? 'roster\.full' : 'roster\.active'\)/);
    assert.match(read('api/_storage.ts'), /countGameMetric\('kv\.fenced'\)/);
    assert.match(read('server.ts'), /gameMetrics: readGameMetrics\(\)/);
});
