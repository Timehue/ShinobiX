import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { __resetSaveFieldMetricsForTests, readSaveFieldMetrics, sampleSaveFieldMetrics } from './_save-field-metrics.js';

beforeEach(__resetSaveFieldMetricsForTests);

const save = (hp: number) => ({ _saveVersion: hp, missionProgress: { a: 1 }, character: { name: 'aki', hp, redeemedDungeonRuns: Array.from({ length: 50 }, (_, i) => `run-${i}`) } });

test('one commit in 20 is measured: field sizes, and which writer changed which fields', () => {
    for (let i = 1; i <= 40; i++) sampleSaveFieldMetrics(save(i - 1), save(i), 'api/training/start.ts:120');
    const snap = readSaveFieldMetrics();
    assert.equal(snap.commitsSeen, 40);
    assert.equal(snap.samples, 2);
    assert.equal(snap.largestFields[0]?.field, 'character.redeemedDungeonRuns', 'the receipt list is the biggest field');
    const writer = snap.writers[0]!;
    assert.equal(writer.site, 'api/training/start.ts:120');
    assert.equal(writer.commits, 2);
    const touched = Object.fromEntries(writer.topFields.map(f => [f.field, f.times]));
    assert.equal(touched['character.hp'], 2);
    assert.equal(touched['_saveVersion'], 2);
    assert.equal(touched['character.redeemedDungeonRuns'], undefined, 'an unchanged field is not a touch');
});

test('a first save (no stored record) counts every field as touched', () => {
    for (let i = 0; i < 20; i++) sampleSaveFieldMetrics(null, save(1), 'api/save/[name].ts:1431');
    assert.ok(readSaveFieldMetrics().writers[0]!.topFields.some(f => f.field === 'character.name'));
});

test('it is wired after a committed write and read through /health/runtime', () => {
    assert.match(readFileSync('api/save/_commit-player-save.ts', 'utf8'), /if \(committed\) sampleSaveFieldMetrics\(/);
    assert.match(readFileSync('server.ts', 'utf8'), /saveFields: readSaveFieldMetrics\(\)/);
});
