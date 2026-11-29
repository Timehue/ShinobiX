import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seamlessTile } from './journey-floodbell';

test('the water tile repeats without an edge and keeps its overall colour', () => {
    // A ramp with noise: maximally discontinuous where it wraps, like the painted water quarters.
    const width = 64, height = 48, data = new Uint8ClampedArray(width * height * 4);
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const k = (y * width + x) * 4;
        data[k] = 40 + x * 2 + random() * 6; data[k + 1] = 60 + y * 3 + random() * 6; data[k + 2] = 100 + random() * 6; data[k + 3] = 255;
    }
    const mean = (c: number) => { let s = 0; for (let k = c; k < data.length; k += 4) s += data[k]; return s / (width * height); };
    const before = [mean(0), mean(1), mean(2)];
    const step = (ax: number, ay: number, bx: number, by: number) => {
        let s = 0; for (let c = 0; c < 3; c++) s += Math.abs(data[(ay * width + ax) * 4 + c] - data[(by * width + bx) * 4 + c]); return s;
    };
    const wrap = () => {
        let s = 0;
        for (let y = 0; y < height; y++) s += step(0, y, width - 1, y);
        for (let x = 0; x < width; x++) s += step(x, 0, x, height - 1);
        return s / (width + height);
    };
    const inner = () => {
        let s = 0;
        for (let y = 0; y < height; y++) s += step(width / 4, y, width / 4 - 1, y);
        for (let x = 0; x < width; x++) s += step(x, height / 4, x, height / 4 - 1);
        return s / (width + height);
    };
    assert.ok(wrap() > 10 * inner(), 'the fixture starts with a hard wrap seam');
    seamlessTile({ width, height, data });
    assert.ok(wrap() <= 1.5 * inner() + 1, `wrap ${wrap()} vs interior ${inner()}`);
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(mean(c) - before[c]) < 3, 'channel ' + c + ' keeps its mean');
    for (let k = 3; k < data.length; k += 4) assert.equal(data[k], 255);
});
