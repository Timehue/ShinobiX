import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { ROSTER_DELTA_HISTORY, __resetRosterDeltaForTests, rosterReply } from './_roster-delta.js';

type P = { name: string; level: number; online: boolean };
beforeEach(__resetRosterDeltaForTests);

test('no revision, or an unknown one, gets the full roster', () => {
    const players: P[] = [{ name: 'Aki', level: 3, online: true }];
    const first = rosterReply(players, undefined);
    assert.ok(!('delta' in first));
    assert.deepEqual(first.players, players);
    assert.ok(!('delta' in rosterReply(players, 'not-a-rev')));
});

test('a known revision gets only changed or new rows, plus the names that left', () => {
    const a: P[] = [{ name: 'Aki', level: 3, online: true }, { name: 'Bo Ren', level: 5, online: false }, { name: 'Cyd', level: 9, online: false }];
    const { rev } = rosterReply(a, undefined);
    const b: P[] = [{ name: 'Aki', level: 4, online: true }, { name: 'Bo Ren', level: 5, online: false }, { name: 'Dee', level: 1, online: true }];
    const reply = rosterReply(b, rev);
    assert.ok('delta' in reply);
    assert.deepEqual(reply.players.map(p => p.name), ['Aki', 'Dee']);
    assert.deepEqual(reply.removed, ['cyd']);
    assert.notEqual(reply.rev, rev);
});

test('the same built array keeps its revision, and an up-to-date client gets an empty delta', () => {
    const a: P[] = [{ name: 'Aki', level: 3, online: true }];
    const { rev } = rosterReply(a, undefined);
    const again = rosterReply(a, rev);
    assert.equal(again.rev, rev);
    assert.ok('delta' in again && again.players.length === 0 && again.removed.length === 0);
});

test('a row that changed and changed back is not resent', () => {
    const a: P[] = [{ name: 'Aki', level: 3, online: true }];
    const { rev } = rosterReply(a, undefined);
    rosterReply([{ name: 'Aki', level: 3, online: false }], undefined);
    const back = rosterReply([{ name: 'Aki', level: 3, online: true }], rev);
    assert.ok('delta' in back && back.players.length === 0);
});

test('a revision older than the kept history falls back to the full roster', () => {
    const { rev } = rosterReply([{ name: 'Aki', level: 1, online: true }], undefined);
    for (let i = 2; i <= ROSTER_DELTA_HISTORY + 1; i++) rosterReply([{ name: 'Aki', level: i, online: true }], undefined);
    assert.ok(!('delta' in rosterReply([{ name: 'Aki', level: 99, online: true }], rev)));
});
