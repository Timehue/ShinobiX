import { test } from 'node:test';
import assert from 'node:assert/strict';
import { starterSavedBloodlines } from './jutsu';

test('every built-in bloodline technique has authored battle flavor naming the affected fighter', () => {
    for (const bloodline of starterSavedBloodlines) {
        for (const jutsu of bloodline.jutsus) {
            // A self-cast guard names the user; everything else names the target.
            const casterOnly = jutsu.target === 'SELF';
            assert.ok(jutsu.battleDescription?.includes(casterOnly ? '%user' : '%target'), `${jutsu.id} names the affected fighter`);
            assert.notEqual(jutsu.battleDescription, `${jutsu.name} strikes %target`);
            assert.notEqual(jutsu.battleDescription, `${jutsu.name} strikes %target.`);
        }
    }
});
