import assert from 'node:assert/strict';
import test from 'node:test';
import { JOURNEY_ROADS, newJourney, type JourneyProgress } from './first-pact-journey';
import { courierRide, courierStops, journeyArea, walkableJourneyTile } from './first-pact-journey-world';

const at = (j: JourneyProgress, area: string): JourneyProgress => ({ ...j, position: { area, x: 4, y: 5 } });
const sealed = (j: JourneyProgress, roads: number): JourneyProgress =>
    ({ ...j, cleared: [...j.cleared, ...JOURNEY_ROADS.slice(0, roads).map(r => r.id + '-keeper')] });

test('a courier only leaves from a healer house', () => {
    const j = sealed(newJourney(), 2);
    assert.equal(typeof courierRide(at(j, 'floodbell-town'), 'lanternwood-rest'), 'string');
    assert.equal(typeof courierRide(at(j, 'floodbell-rest'), 'floodbell-rest'), 'string');
});

test('a courier reaches only the towns whose roads the traveler has finished', () => {
    const fresh = at(newJourney(), 'floodbell-rest');
    assert.deepEqual(courierStops(fresh).map(a => a.id), ['floodbell-rest']);
    assert.equal(typeof courierRide(fresh, 'lanternwood-rest'), 'string');
    assert.equal(typeof courierRide(fresh, 'tournament'), 'string');

    const j = at(sealed(newJourney(), 2), 'floodbell-rest');
    assert.deepEqual(courierStops(j).map(a => a.district).sort(), [0, 1, 2]);
    assert.equal(typeof courierRide(j, 'embervault-rest'), 'string');
    const ride = courierRide(j, 'reedglass-rest');
    assert.notEqual(typeof ride, 'string');
    const next = ride as JourneyProgress;
    assert.deepEqual(next.position, { area: 'reedglass-rest', x: 4, y: 5 });
    assert.deepEqual(next.refuge, next.position);
    assert.ok(walkableJourneyTile(journeyArea('reedglass-rest')!, next, [4, 5]));
});
