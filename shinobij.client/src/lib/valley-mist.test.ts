import test from 'node:test';
import assert from 'node:assert/strict';
import { valleyMist } from './valley-mist';

for (const view of ['ridge', 'panorama', 'portrait', 'moonshadow'] as const) {
    test(`${view} mist moves continuously with clear air and denser folds`, () => {
        const width = view === 'panorama' ? 300 : view === 'ridge' ? 180 : 82;
        const height = 100;
        const draw = valleyMist(view, width, height);
        function frame(at: number) {
            const pixels = new Uint8ClampedArray(width * height * 4);
            draw(pixels, at);
            return pixels.filter((_, i) => i % 4 === 3);
        }
        const first = frame(0);
        const difference = (next: Uint8ClampedArray) =>
            first.reduce((sum, a, i) => sum + Math.abs(a - next[i]), 0) / first.length;
        assert.deepEqual(first, frame(0));
        assert.ok(first.some(a => a > 100));
        assert.ok(first.some(a => a === 0));
        assert.ok(difference(frame(2)) > 6);
        assert.ok(difference(frame(.05)) < difference(frame(2)) * .35);
        // No accumulated shear after a long visit. Density should remain
        // correlated across adjacent rows, even many wind cycles later.
        const later = frame(18_000);
        let verticalChange = 0;
        for (let i = width; i < later.length; i++) verticalChange += Math.abs(later[i] - later[i - width]);
        assert.ok(verticalChange / later.length < 25);
    });
}
