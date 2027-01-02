import assert from 'node:assert/strict';
import test from 'node:test';
import { readBlockList } from './use-player-blocks';

test('an unreadable block list cannot stand in for a clean inbox', () => {
    assert.deepEqual(readBlockList({ blocked: [] }), []);
    assert.deepEqual(readBlockList({ blocked: [' West-Wind ', 'Rill'] }), ['west-wind', 'rill']);
    for (const bad of [null, {}, { blocked: 5 }, { blocked: [' '] }, { blocked: [null] }]) {
        assert.throws(() => readBlockList(bad), /confirm/);
    }
});

test('confirm the requested edit, including a resolved account name', () => {
    const change = { target: 'Silver Finch', blocked: true };
    const reply = { ok: true, requested: 'silverfinch', target: 'willow', blocked: ['willow'] };
    assert.deepEqual(readBlockList(reply, change), ['willow']);
    assert.deepEqual(readBlockList({ ok: true, blocked: [] }, { target: 'Willow', blocked: false }), []);
    for (const patch of [{ ok: false }, { target: 'other' }, { requested: 'rill' }, { blocked: [] }]) {
        assert.throws(() => readBlockList({ ...reply, ...patch }, change), /confirm/);
    }
    assert.throws(() => readBlockList(reply, { ...change, blocked: false }), /confirm/);
});
