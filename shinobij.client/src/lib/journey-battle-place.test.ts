import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { JOURNEY_ENCOUNTERS, JOURNEY_ROADS } from '../../../shared/first-pact-journey';
import { journeyBattlePlace } from './journey-battle-place';

test('every traveling opponent has the ground and horizon of the place where the battle begins', () => {
    const places = new Set<string>();
    for (const encounter of JOURNEY_ENCOUNTERS) {
        const expected = encounter.kind === 'round' ? 'tournament' :
            encounter.id === 'wick-hollow-guardian' ? 'wick-hollow' : JOURNEY_ROADS[encounter.district].id;
        const place = journeyBattlePlace(encounter.id);
        assert.equal(place?.id, expected, encounter.id);
        for (const url of [place!.floor, place!.bg]) {
            assert.ok(existsSync(new URL('../../public' + url, import.meta.url)), url);
        }
        places.add(expected);
    }
    assert.equal(places.size, 8);
    assert.equal(journeyBattlePlace(), undefined);
    assert.equal(journeyBattlePlace('court-menagerie'), undefined);
});
