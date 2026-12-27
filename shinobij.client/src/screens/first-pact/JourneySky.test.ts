import test from 'node:test';
import assert from 'node:assert/strict';
import { journeyArea } from '../../../../shared/first-pact-journey-world';
import { skyStrength, underOpenSky } from './JourneySky';

test('weather and the evening color stay out of every place underground', () => {
    for (const id of ['deep-wet-cut', 'underlode', 'lampblack-den', 'undercourt-stores', 'wheel-pit-sump']) {
        assert.equal(underOpenSky(journeyArea(id)!), false, id);
        assert.equal(skyStrength(journeyArea(id)!), 0, id);
    }
    assert.equal(underOpenSky(journeyArea('reed-maze')!), true);
});

test('places painted at dusk take only a little of the evening color', () => {
    const road = skyStrength(journeyArea('lanternwood-road')!);
    assert.ok(road > 0 && road < skyStrength(journeyArea('reedglass-road')!) / 2);
});
