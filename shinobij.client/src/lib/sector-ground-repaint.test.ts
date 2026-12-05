import assert from 'node:assert/strict';
import test from 'node:test';
import { landscapeMask } from './sector-ground-repaint';

test('phase props and their shadow margins survive a terrain repaint', () => {
    const size = 7;
    const source = new Uint8ClampedArray(size * size * 4);
    const index = (x: number, y: number) => (y * size + x) * 4;
    source[index(3, 3) + 2] = 74;
    source[index(0, 0)] = 3;
    source[index(6, 6)] = 11;
    const mask = landscapeMask(source, size);
    assert.equal(mask[index(3, 3) + 3], 0);
    assert.equal(mask[index(4, 4) + 3], 0);
    assert.equal(mask[index(0, 0) + 3], 255);
    assert.equal(mask[index(1, 3) + 3], 255);
    assert.ok(mask[index(6, 6) + 3] > 0 && mask[index(6, 6) + 3] < 255);
});
