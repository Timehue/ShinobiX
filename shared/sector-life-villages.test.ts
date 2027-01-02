import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LifeActor } from './sector-life.js';
import { LIFE_LOCAL_REACTIONS, localVillageReaction } from './sector-life-villages.js';

test('local greetings follow repeat visits, work phases and approaches without changing the original actor', () => {
    const phase = { at: 1, activity: 'Watching', line: 'Clear.', returnGreeting: 'Back again?',
        approach: { activity: 'Walking', line: 'Coming.' } };
    const guard: LifeActor = { id: 'shipment:guard', name: 'Rei', art: 'guard', tile: 1, workTile: 1, restTile: 2,
        ...phase, phases: [phase], cyclePhases: [phase] };
    const local = localVillageReaction(2, guard, ' Stormveil Village ');
    const home = LIFE_LOCAL_REACTIONS.home;
    assert.equal(local.line, home + ' Clear.');
    assert.equal(local.returnGreeting, home + ' Back again?');
    assert.equal(local.phases?.[0]?.returnGreeting, local.returnGreeting);
    assert.equal(local.cyclePhases?.[0]?.approach?.line, home + ' Coming.');
    assert.equal(localVillageReaction(2, guard, 'Frostfang Village').bark, LIFE_LOCAL_REACTIONS.stormveilGuard);
    assert.equal(localVillageReaction(2, guard, ''), guard);
    assert.equal(guard.returnGreeting, 'Back again?');
});
