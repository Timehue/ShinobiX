import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardianMasks, summonGuardian } from '../../../shared/party-guardian';
import { ELEMENTAL_FLOOR_HEIGHT, ELEMENTAL_FLOOR_WIDTH } from '../../../shared/elemental-dungeon-floor';
import { confirmedRelay, floorSpot, readFloorReply } from './expedition-replies';
import { readRelayInvitations } from './relay-invitations';

const self = { name: 'Wave Reed', self: true, ready: false, away: false };
const ally = { ...self, name: 'Vale', self: false };
const code = 'ff01ee123456';
const room = { code, activity: 'dungeon', members: [self, ally], round: 0, expires: 90000 };
const accepts = (value: unknown) => confirmedRelay(value, 'dungeon', 'Wave Reed', code);

test('only the current player in the requested room can restore an expedition', () => {
    assert.ok(accepts(room));
    assert.ok(confirmedRelay(room, 'dungeon', 'wavereed'));
    assert.ok(accepts({ ...room, round: 4, claimed: true, members: [self] }));
    for (const reply of [null, undefined, {}, [], { ...room, code: '000000000001' }, { ...room, activity: 'hollow' },
        { ...room, members: [ally] }, { ...room, members: [{ ...self, name: 'Another' }, ally] },
        { ...room, members: [self, null] }, { ...room, members: [self, { ...ally, self: true }] },
        { ...room, members: [self, { ...ally, name: 'Wave Reed' }] }, { ...room, members: {} },
        { ...room, claimed: true }, { ...room, invited: [{}] }, { ...room, patrol: [null] }]) assert.equal(accepts(reply), false);
});

test('the ring can wrap each way and a guardian retains one move and chakra pool per seat', () => {
    for (const activity of ['dungeon', 'hollow'] as const) {
        for (let round = 1; round <= 3; round++) {
            const current = { ...room, activity, round, to: 'Vale', from: 'Vale', clue: 'Rain', sent: 0, message: 4,
                shift: activity === 'dungeon' ? round - 1 : -round };
            assert.ok(confirmedRelay(current, activity, self.name, code));
            for (const patch of [{ message: 5 }, { sent: -1 }, { clue: '' }, { shift: null }]) {
                assert.equal(confirmedRelay({ ...current, ...patch }, activity, self.name, code), false);
            }
        }
    }
    for (let mask = 0; mask < guardianMasks.length; mask++) {
        const battle = summonGuardian('one', mask, 2);
        const reply = { ...room, battle, round: 1 };
        assert.ok(accepts(reply));
        for (const patch of [{ mask: -1 }, { moves: [null] }, { turn: 0 }, { moves: [0, 4] }, { chakra: [3, -1] }]) {
            assert.equal(accepts({ ...reply, battle: { ...battle, ...patch } }), false);
        }
    }
});

test('a refused step may correct position but cannot count as success or undo an earned passage', () => {
    const old = floorSpot(readFloorReply({ position: 22, shortcut: true, ward: true }, true));
    const step = { position: 16, visited: '001', sanctumOpen: false, ward: false, shortcut: false };
    const refused = readFloorReply({ ...step, error: 'Stale step' }, false);
    assert.equal(refused.error, 'Stale step');
    const corrected = floorSpot(refused, old);
    assert.equal(corrected.position, 16);
    assert.ok(corrected.shortcut && corrected.ward);
    assert.equal(readFloorReply(step, true).error, undefined);
    assert.ok(readFloorReply({ ...step, ok: false }, true).error);
    assert.ok(readFloorReply(step, false).error);
    for (const bad of [null, {}, 'bad', { position: -1 }, { position: ELEMENTAL_FLOOR_WIDTH * ELEMENTAL_FLOOR_HEIGHT },
        { ...step, ward: 'true' }, { ...step, floorVersion: 3 }, { ...step, visited: [] }, { ...step, pattern: 24 }]) {
        const result = readFloorReply(bad, true);
        assert.ok(result.error);
        assert.equal(result.position, undefined);
    }
});

test('only named invitations for distinct relay rooms can select an elemental party', () => {
    const entry = { id: 'river', host: 'Vale', room: code, detail: 'Water door' };
    const invitations = readRelayInvitations([entry]);
    assert.deepEqual(invitations, [{ ...entry, element: 'Water' }]);
    assert.equal(readRelayInvitations([{ ...entry, detail: 'Standard shrine · Floor 1' }])?.[0]?.element, undefined);
    assert.deepEqual(readRelayInvitations([]), []);
    for (const list of [undefined, null, {}, [null], [entry, entry], [entry, { ...entry, id: 'another' }],
        [{ ...entry, room: '../hall' }], [{ ...entry, detail: {} }], [{ ...entry, host: '' }], [{ ...entry, id: 1 }]]) {
        assert.equal(readRelayInvitations(list), null);
    }
});

test('a delayed walk cannot forget an elemental challenge or invent its last round', () => {
    const solved = floorSpot(readFloorReply({ position: 20, shortcut: true, tidePhase: 2, sanctumOpen: true }, true));
    const earlier = readFloorReply({ position: 21, tidePhase: 1, sanctumOpen: false }, true);
    const next = floorSpot(earlier, solved);
    assert.equal(next.position, 21);
    assert.equal(next.tidePhase, 2);
    assert.equal(next.sanctumOpen, true);
    for (const patch of [{ tidePhase: 500 }, { vaultPhase: 50 }, { kilnPhase: -1 }, { stormPhase: 12 }, { galePhase: 300 }, { visited: 'maybe' }]) {
        assert.equal(readFloorReply({ position: 21, ...patch }, true).position, undefined);
    }
});
