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

test('a rebuild with identical rows keeps its revision', () => {
    const { rev } = rosterReply([{ name: 'Aki', level: 3, online: true }], undefined);
    assert.equal(rosterReply([{ name: 'Aki', level: 3, online: true }], undefined).rev, rev);
    assert.notEqual(rosterReply([{ name: 'Aki', level: 4, online: true }], undefined).rev, rev);
});

test('a row that changed and changed back is not resent', () => {
    const a: P[] = [{ name: 'Aki', level: 3, online: true }];
    const { rev } = rosterReply(a, undefined);
    rosterReply([{ name: 'Aki', level: 3, online: false }], undefined);
    const back = rosterReply([{ name: 'Aki', level: 3, online: true }], rev);
    assert.ok('delta' in back && back.players.length === 0);
});

test('a first load carries online and recently seen players; ?all=1 carries everyone', () => {
    const now = 1_000_000_000_000, day = 86_400_000;
    const players = [
        { name: 'Aki', online: true, lastSeenAt: now - 30 * day },
        { name: 'Bo', online: false, lastSeenAt: now - 6 * day },
        { name: 'Cyd', online: false, lastSeenAt: now - 8 * day },
        { name: 'Dee', online: false },
    ];
    const first = rosterReply(players, undefined, { now });
    assert.deepEqual(first.players.map(p => p.name), ['Aki', 'Bo']);
    assert.ok('partial' in first && first.partial);
    const all = rosterReply(players, 'unknown-rev', { all: true, now });
    assert.equal(all.players.length, 4);
    assert.ok(!('partial' in all) && !('delta' in all));
    // Same build, same revision: the partial and full clients share deltas.
    assert.equal(first.rev, all.rev);
    // An old account that logs in arrives in the next delta.
    const later = players.map(p => p.name === 'Cyd' ? { ...p, online: true, lastSeenAt: now } : p);
    const delta = rosterReply(later, first.rev, { now });
    assert.ok('delta' in delta);
    assert.deepEqual(delta.players.map(p => p.name), ['Cyd']);
});

test('a first load with nobody inactive is not marked partial', () => {
    const reply = rosterReply([{ name: 'Aki', online: true }], undefined);
    assert.ok(!('partial' in reply));
});

test('a revision older than the kept history falls back to the full roster', () => {
    const { rev } = rosterReply([{ name: 'Aki', level: 1, online: true }], undefined);
    for (let i = 2; i <= ROSTER_DELTA_HISTORY + 1; i++) rosterReply([{ name: 'Aki', level: i, online: true }], undefined);
    assert.ok(!('delta' in rosterReply([{ name: 'Aki', level: 99, online: true }], rev)));
});
