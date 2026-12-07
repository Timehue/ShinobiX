import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

test('a saved place the map no longer has goes back to the refuge, or to the start of the road', async () => {
    const { repairJourneyPlace } = await import('./_journey-world.js');
    const { newJourney } = await import('../../shared/first-pact-journey.js');
    const { journeyArea } = await import('../../shared/first-pact-journey-world.js');
    const fresh = newJourney();
    assert.equal(repairJourneyPlace(fresh), fresh, 'a known place is left alone');

    const refuge = { ...fresh.refuge };
    const lost = { ...fresh, revision: 4, position: { area: 'renamed-area', x: 3, y: 3 }, refuge };
    const back = repairJourneyPlace(lost);
    assert.deepEqual(back.position, refuge);
    assert.equal(back.revision, 5, 'the revision moves so an old tab cannot write over the repair');

    const both = repairJourneyPlace({ ...lost, refuge: { area: 'also-gone', x: 1, y: 1 } });
    assert.ok(journeyArea(both.position.area));
    assert.deepEqual(both.refuge, both.position);
});

test('loading a journey whose place was removed repairs it instead of loading forever', async () => {
    const { kv } = await import('../_storage.js');
    const { recoverJourney } = await import('./_journey-world.js');
    const { createFirstPactProgress } = await import('../../shared/first-pact-contract.js');
    const { newJourney } = await import('../../shared/first-pact-journey.js');
    const { journeyArea } = await import('../../shared/first-pact-journey-world.js');
    const { firstPactStateKey } = await import('./_state.js');
    const player = 'placerepair';
    const journey = { ...newJourney(), scene: null, position: { area: 'renamed-area', x: 2, y: 2 } };
    await kv.set(firstPactStateKey(player), { ...createFirstPactProgress(), journey });
    const progress = await recoverJourney(player);
    assert.ok(progress.journey && journeyArea(progress.journey.position.area));
    const stored = await kv.get<{ journey: { position: { area: string } } }>(firstPactStateKey(player));
    assert.ok(journeyArea(stored!.journey.position.area), 'the repair is saved');
});
