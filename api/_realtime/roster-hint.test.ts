import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
    __resetRosterHintForTests, noteRosterBuilt, requestRosterRebuild,
    setRosterHintBroadcast, setRosterRebuild, MIN_REBUILD_GAP_MS, REBUILD_DEBOUNCE_MS,
} from './roster-hint.js';
import { ROSTER_REV_EVENT, readRosterRevHint } from '../../shared/roster-hint.js';

function capture() {
    const sent: unknown[] = [];
    setRosterHintBroadcast((event, payload) => { assert.equal(event, ROSTER_REV_EVENT); sent.push(payload); });
    return sent;
}

test('a new revision is broadcast once; the same one is not repeated', () => {
    __resetRosterHintForTests();
    const sent = capture();
    noteRosterBuilt('b.1'); // first build after boot: no hint
    noteRosterBuilt('b.2');
    noteRosterBuilt('b.2');
    noteRosterBuilt('b.3');
    assert.deepEqual(sent, [{ rev: 'b.2' }, { rev: 'b.3' }]);
});

test('without a socket layer nothing is sent and nothing throws', () => {
    __resetRosterHintForTests();
    noteRosterBuilt('b.1'); noteRosterBuilt('b.2');
});

test('a throwing broadcast is swallowed', () => {
    __resetRosterHintForTests();
    setRosterHintBroadcast(() => { throw new Error('io down'); });
    noteRosterBuilt('b.1'); noteRosterBuilt('b.2');
});

test('logins and logouts fold into one debounced rebuild, spaced from the last build', () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
        let t = 0;
        __resetRosterHintForTests(() => t);
        let builds = 0;
        setRosterRebuild(() => { builds++; });
        noteRosterBuilt('b.1'); // built at t=0
        requestRosterRebuild(); requestRosterRebuild(); requestRosterRebuild();
        mock.timers.tick(MIN_REBUILD_GAP_MS - 1); assert.equal(builds, 0);
        mock.timers.tick(1); assert.equal(builds, 1);
        t = 10 * MIN_REBUILD_GAP_MS; // long after the last build: debounce only
        requestRosterRebuild();
        mock.timers.tick(REBUILD_DEBOUNCE_MS); assert.equal(builds, 2);
    } finally { mock.timers.reset(); __resetRosterHintForTests(); }
});

test('the client reads only a sane revision', () => {
    assert.equal(readRosterRevHint({ rev: 'k3x.12' }), 'k3x.12');
    assert.equal(readRosterRevHint({ rev: 12 }), null);
    assert.equal(readRosterRevHint({ rev: '' }), null);
    assert.equal(readRosterRevHint({ rev: 'x'.repeat(41) }), null);
    assert.equal(readRosterRevHint(null), null);
});
