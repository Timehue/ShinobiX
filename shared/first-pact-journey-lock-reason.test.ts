import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JOURNEY_ENCOUNTERS, JOURNEY_ROADS, JOURNEY_ROUNDS, journeyFightLockReason, journeyMayFight, newJourney, type JourneyProgress } from './first-pact-journey.js';

/** Clear every road stop up to (not including) `upTo` in the order a player meets them. */
function progressThrough(upTo: number): JourneyProgress {
    return { ...newJourney(), scene: null, party: ['loan:one'], cleared: ORDER.slice(0, upTo) };
}
/** Fen's bout is a required stop on the third and fifth roads. */
const ORDER = JOURNEY_ROADS.flatMap(road => ['handler', ...(['reedglass', 'saltwake'].includes(road.id) ? ['spur-b'] : []), 'acolyte-a', 'acolyte-b', 'keeper']
    .map(stop => road.id + '-' + stop));

test('a locked fight always has a reason, and an open one never does', () => {
    assert.equal(ORDER.length, 26);
    for (let upTo = 0; upTo <= ORDER.length; upTo++) {
        const j = progressThrough(upTo);
        const next = JOURNEY_ENCOUNTERS.find(e => e.id === ORDER[upTo]);
        if (next) assert.ok(journeyMayFight(j, next), next.id + ' is the next stop and must be open');
        for (const e of JOURNEY_ENCOUNTERS) {
            const reason = journeyFightLockReason(j, e);
            if (journeyMayFight(j, e)) assert.equal(reason, '', e.id + ' is open but explained as locked');
            else assert.ok(reason.length > 0, e.id + ' is locked with no reason at step ' + upTo);
        }
    }
});

test('the reason names the right next step', () => {
    const road = JOURNEY_ROADS[0];
    const keeper = JOURNEY_ENCOUNTERS.find(e => e.id === road.id + '-keeper')!;
    assert.match(journeyFightLockReason({ ...newJourney(), scene: null }, keeper), /bowls/);
    assert.match(journeyFightLockReason(progressThrough(0), keeper), /^Win against /);
    const sitting = JOURNEY_ENCOUNTERS.find(e => e.id === JOURNEY_ROUNDS[1].id)!;
    assert.match(journeyFightLockReason(progressThrough(4), sitting), /all six shrines/);
    assert.match(journeyFightLockReason(progressThrough(ORDER.length), sitting), new RegExp(JOURNEY_ROUNDS[0].name));
});

test('an open battle or conversation is explained elsewhere, so no reason is given', () => {
    const j = { ...progressThrough(0), scene: { id: 'wake', page: 0 } };
    for (const e of JOURNEY_ENCOUNTERS) assert.equal(journeyFightLockReason(j, e), '');
});
