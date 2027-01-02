import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmedClanFund, retainedClanFund, validClanGoals } from './clan-project';

const order = { clan: 'Azure', requestId: 'clan-project-12345678', weekKey: '2026-W42', itemId: 'gather-field-herb', count: 3 };

test('a Hall retry keeps the exact material order and cannot inherit an action from browser storage', () => {
    assert.deepEqual(retainedClanFund(JSON.stringify({ ...order, action: 'claim', member: 'visitor' })), order);
    const { weekKey: _week, ...old } = order;
    assert.deepEqual(retainedClanFund(JSON.stringify(old)), old);
    for (const bad of [null, '{}', '{', 'null', ...[{ count: 0 }, { count: -2 }, { count: 11 }, { count: 1.5 },
        { clan: ' ' }, { itemId: 'unavailable' }, { requestId: 'partial' }, { weekKey: 'unknown' }].map(p => JSON.stringify({ ...order, ...p }))]) {
        assert.equal(retainedClanFund(bad), null);
    }
});

test('a Hall contribution needs a matching order and the payer’s versioned character', () => {
    const receipt = { contribution: order, character: { name: 'Brook' }, _saveVersion: 7 };
    assert.equal(confirmedClanFund(receipt, 'brook', order), true);
    assert.equal(confirmedClanFund(receipt, 'mist', order), false);
    for (const bad of [null, {}, { ...receipt, _saveVersion: 0 }, { ...receipt, _saveVersion: 3.1 },
        ...[{ clan: 'River' }, { itemId: 'gather-iron-sand' }, { count: 2 }, { weekKey: '2026-W43' }, { requestId: 'clan-project-23456789' }]
            .map(p => ({ ...receipt, contribution: { ...order, ...p } }))]) {
        assert.equal(confirmedClanFund(bad, 'Brook', order), false);
    }
});

test('damaged project counters, unknown contracts and unrelated rosters cannot replace the Hall', () => {
    const contract = { id: 'campaign', progress: 1, contributors: ['brook'], claimed: false, available: true };
    const project = { progress: 8, memberUsed: 3, completed: false, completedProjects: 0, hallRestored: false };
    const view = { clan: 'Azure', weekKey: order.weekKey, resetsAt: 200, serverNow: 100, contracts: [contract], assignments: { brook: 'scout' }, project };
    assert.equal(validClanGoals(view, 'Azure'), true);
    assert.equal(validClanGoals(view, 'River'), false);
    assert.equal(validClanGoals(null, 'Azure'), false);
    for (const patch of [{ contracts: [contract, contract] }, { contracts: [{ ...contract, id: 'constructor' }] },
        { contracts: [{ ...contract, contributors: null }] }, { assignments: { brook: 'toString' } }, { project: null },
        { project: { ...project, memberUsed: 9 } }, { project: { ...project, progress: 44 } }]) {
        assert.equal(validClanGoals({ ...view, ...patch }, 'Azure'), false);
    }
});
