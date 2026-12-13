import assert from 'node:assert/strict';
import test from 'node:test';
import { footfall, contactSurface, lightAt, type Stride } from './ground-contact';

test('footfalls alternate at a distance, never on camera movement or a change of district', () => {
    const s: Stride = { at: 0, distance: 0, side: -1 };
    const step = (col: number, now: number) => footfall(s, { col, row: 3 }, now);
    assert.equal(step(3, 1), undefined);
    assert.equal(step(3, 95), undefined);
    assert.equal(step(3.18, 190), undefined);
    const a = step(3.36, 285)!;
    assert.ok(a.col < 3.36 && a.col > 3 && a.row > 3);
    assert.equal(step(3.54, 380), undefined);
    const b = step(3.72, 475)!;
    assert.ok(b.row < 3 && b.side === -a.side);
    assert.equal(step(9, 570), undefined);
    assert.equal(step(9.6, 1570), undefined);
    assert.equal(footfall(s, undefined, 1665), undefined);
    assert.equal(step(.1, 1760), undefined);
});

test('steps respect a wet road, snow, and proximity to water on the same coast', () => {
    const mask = ['...~', '.=..', '....'];
    const shore = { col: 2, row: 0 }, road = { col: 1, row: 1 };
    assert.equal(contactSurface('central', 'clear', shore, mask), 'sand');
    assert.equal(contactSurface('central', 'clear', road, mask), 'dust');
    assert.equal(contactSurface('forest', 'clear', road, mask), 'dust');
    assert.equal(contactSurface('forest', 'clear', road), 'leaves');
    assert.equal(contactSurface('central', 'rain', shore, mask), 'wet');
    assert.equal(contactSurface('snow', 'clear', shore, mask), 'snow');
});

test('sun crosses the figure, softening in a storm and leaving only contact shade at night', () => {
    assert.ok(lightAt(7, 'clear').x > 0 && lightAt(17, 'clear').x < 0);
    assert.ok(lightAt(12, 'thunderstorm').darkness < lightAt(12, 'clear').darkness);
    assert.ok(lightAt(23, 'clear').darkness < .0001);
});
