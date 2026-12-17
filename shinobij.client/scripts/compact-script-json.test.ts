import test from 'node:test';
import assert from 'node:assert/strict';
import { compactScriptModule, compactScriptPayload } from './compact-script-json.ts';
import * as script from '../../shared/compact-script.ts';

test('the shipped JSON carries every scene word for word', () => {
    const payload = JSON.parse(JSON.stringify(compactScriptPayload()));
    assert.deepEqual(payload.story, JSON.parse(JSON.stringify(script.COMPACT_STORY)));
    assert.deepEqual(payload.dispatch, script.COMPACT_DISPATCH);
    assert.deepEqual(payload.gate, script.COMPACT_GATE_SCENE);
    assert.deepEqual(payload.final, script.COMPACT_FINAL_CONFRONTATION);
    assert.deepEqual(payload.intent, script.COMPACT_INTENT_SCENE);
});

test('the built module fills its exports once ready and retries a failed load', async () => {
    const payload = JSON.parse(JSON.stringify(compactScriptPayload()));
    let calls = 0;
    (globalThis as Record<string, unknown>).__compactRead = () => ++calls === 1
        ? Promise.reject(new Error('offline')) : Promise.resolve(payload);
    const source = compactScriptModule('globalThis.__compactRead()');
    const mod = await import('data:text/javascript,' + encodeURIComponent(source));
    assert.equal(mod.COMPACT_STORY, undefined);
    await assert.rejects(mod.compactScriptReady(), /offline/);
    await mod.compactScriptReady();
    await mod.compactScriptReady();
    assert.equal(calls, 2);
    assert.deepEqual(mod.COMPACT_STORY, payload.story);
    assert.deepEqual(mod.COMPACT_INTENT_SCENE, payload.intent);
});
