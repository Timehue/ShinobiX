import { test } from 'node:test';
import assert from 'node:assert/strict';
import { relayAnswer, relayClue, SEAL_RING } from './seal-relay.js';

test('every written relay clue identifies one outgoing sign, including across the ends of the ring', () => {
    const size = SEAL_RING.length;
    const right = (i: number) => (i + 1) % size;
    const left = (i: number) => (i + size - 1) % size;
    for (const [mark, sign] of SEAL_RING.entries()) {
        const one = relayClue(mark, 1).match(/^Send the sign one place right of (\w+)\.$/);
        const two = relayClue(mark, 2).match(/^Send the sign that touches both (\w+) and (\w+)\.$/);
        const three = relayClue(mark, 3).match(/^Start at (\w+) and send the sign two places left\.$/);
        assert.ok(one && two && three);
        assert.deepEqual(SEAL_RING.filter((_, i) => SEAL_RING[left(i)] === one[1]), [sign]);
        assert.deepEqual(SEAL_RING.filter((_, i) => {
            const sides = [SEAL_RING[left(i)], SEAL_RING[right(i)]];
            return sides.some(s => s === two[1]) && sides.some(s => s === two[2]);
        }), [sign]);
        assert.deepEqual(SEAL_RING.filter((_, i) => SEAL_RING[right(right(i))] === three[1]), [sign]);
        for (const shift of [-3, -2, -1, 0, 1, 2]) {
            let answer = mark;
            for (let step = 0; step < Math.abs(shift); step++) answer = shift < 0 ? left(answer) : right(answer);
            assert.equal(relayAnswer(mark, shift), answer);
        }
    }
});
