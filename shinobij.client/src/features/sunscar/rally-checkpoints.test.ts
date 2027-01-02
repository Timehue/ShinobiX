import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rallyProfile } from '../../../../shared/sunscar/rally-profiles';
import { createRallyRace, replayRallyCheckpoint, stepRally } from '../../../../shared/sunscar/rally-simulation';
import type { RallyAction, RallyPet } from '../../../../shared/sunscar/rally-types';
import { queueRallyInput, rallyInputBatch, reconcileRallyBurst, replayPendingRallyInputs } from './rally-checkpoints';

function race() {
    const pet: RallyPet = { id: 'starter-fire', templateId: 'starter-fire', name: 'Ember Hound', element: 'Fire',
        profile: rallyProfile({ id: 'starter-fire', name: 'Ember Hound' }) };
    return createRallyRace(4, 'grand-circuit', ['player', 'rival-1', 'rival-2', 'rival-3']
        .map(id => ({ id, pet, rivalId: null })));
}

test('rapid Burst changes replay the final button position without duplicating a control', () => {
    for (const final of ['burst-on', 'burst-off'] as const) {
        const queue: RallyAction['kind'][] = [];
        for (const kind of ['burst-on', 'jump', 'left', 'burst-off', 'jump', 'burst-on', 'left', final] as const) {
            queueRallyInput(queue, kind);
        }
        assert.deepEqual(queue, ['jump', 'left', final]);
        const saved = replayRallyCheckpoint(race(), 1, queue.map(kind => ({ tick: 0, kind })));
        assert.equal(saved.racers[0].burst, final === 'burst-on');
        assert.ok(saved.racers[0].jump > 0);
    }
});

test('a checkpoint can carry a peer Burst, but a real local hold or release takes priority', () => {
    const peer = replayRallyCheckpoint(race(), 400, [{ tick: 399, kind: 'burst-on' }]);
    assert.equal(peer.racers[0].burst, true);
    const queue: RallyAction['kind'][] = ['right'];
    reconcileRallyBurst(queue, false, peer.racers[0].burst);
    reconcileRallyBurst(queue, false, peer.racers[0].burst);
    assert.deepEqual(queue, ['right', 'burst-off']);
    const next = replayRallyCheckpoint(peer, 401, queue.map(kind => ({ tick: 400, kind })));
    assert.equal(next.racers[0].burst, false);
    queueRallyInput(queue, 'burst-on');
    reconcileRallyBurst(queue, false, true);
    assert.deepEqual(queue, ['right', 'burst-on']);
    queue.length = 0;
    reconcileRallyBurst(queue, true, true);
    reconcileRallyBurst(queue, false, false);
    assert.deepEqual(queue, []);
});

test('replaying two pending checkpoint windows preserves all same-tick actions and the exact race state', () => {
    const saved = race();
    const live = race();
    const actions: RallyAction[] = [];
    while (live.tick < 600) {
        const tick = live.tick;
        const frame: RallyAction[] = [{ tick, kind: tick % 2 ? 'left' : 'right' }];
        if (tick % 59 === 0) frame.push({ tick, kind: 'jump' });
        actions.push(...frame);
        stepRally(live, frame, 0);
    }
    const batch = rallyInputBatch(0, 600, actions);
    assert.ok(batch.to < 300 && batch.actions.length <= 180);
    assert.deepEqual(batch.actions, actions.filter(action => action.tick < batch.to));
    assert.deepEqual(replayPendingRallyInputs(saved, 600, actions, 0), live);
    assert.equal(saved.tick, 0);
});
