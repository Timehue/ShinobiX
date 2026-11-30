import assert from 'node:assert/strict';
import { test } from 'node:test';
process.env.NODE_ENV = 'test'; process.env.SHINOBIX_QA_MEMORY_KV = '1';

import { kv } from '../_storage.js';
import { commitPlayerSave, saveVersionNonIncreasingCommits } from './_commit-player-save.js';

// Phase 1 of comparing saves by version (audit P5): commits that do not raise
// _saveVersion are counted, and nothing about the write changes.
test('a commit that does not raise the save version is counted and still lands as before', async () => {
    const key = 'save:versionstepper';
    const v1 = { _saveVersion: 1, character: { name: 'versionstepper', level: 1 } };
    await kv.set(key, v1);
    const before = saveVersionNonIncreasingCommits();

    const v2 = { _saveVersion: 2, character: { name: 'versionstepper', level: 2 } };
    assert.equal(await commitPlayerSave(kv, key, v1, v2), true);
    assert.equal(saveVersionNonIncreasingCommits(), before, 'a raised version is not counted');

    const sameVersion = { _saveVersion: 2, character: { name: 'versionstepper', level: 3 } };
    assert.equal(await commitPlayerSave(kv, key, v2, sameVersion), true, 'behaviour is unchanged');
    assert.equal(saveVersionNonIncreasingCommits(), before + 1);
    assert.deepEqual(await kv.get(key), sameVersion);
});
