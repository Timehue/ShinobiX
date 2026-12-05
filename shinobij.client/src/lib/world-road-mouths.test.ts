import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTINUOUS_WORLD_SPACE } from '../../../shared/continuous-world-layout';
import { buildWorldNavigation } from '../../../shared/continuous-world-navigation';
import { sectorExits } from '../../../shared/sector-links';
import { sectorWalkMask } from '../../../shared/sector-walk-mask';
import { roadMouths, mouthDepth, pavedDepth, sharedApproaches } from './world-road-mouths';

test('painted road extensions use the whole connected stone lane and stop sampling at a bend', () => {
    const east = sectorExits(70).find(e => e.destinationSector === 71)!;
    const west = sectorExits(60).find(e => e.direction === 'west')!;
    const north = sectorExits(22).find(e => e.direction === 'north')!;
    assert.equal(pavedDepth(sectorWalkMask(70)!, east), 12);
    assert.equal(pavedDepth(sectorWalkMask(60)!, west), 12);
    assert.equal(pavedDepth(sectorWalkMask(22)!, north), 2);
});

test('three southern Hollow Temple exits share one painted threshold', () => {
    const mask = sectorWalkMask(57)!;
    const south = roadMouths(sectorExits(57), mask).filter(mouth => mouth.direction === 'south');
    assert.deepEqual(south.map(m => [m.first, m.last, m.exits.length]), [[4, 7, 3]]);
    assert.equal(mouthDepth(mask, south[0]), 2.6);
    const blocked = [...mask];
    blocked[11] = blocked[11].slice(0, 6) + '#' + blocked[11].slice(7);
    assert.deepEqual(roadMouths(sectorExits(57), blocked).filter(m => m.direction === 'south')
        .map(m => [m.first, m.last]), [[4, 5], [7, 7]]);
    const inside = [...mask];
    inside[10] = inside[10].slice(0, 6) + '~' + inside[10].slice(7);
    assert.equal(mouthDepth(inside, south[0]), .9);
});

test('shared exterior roadbeds stay on open terrain and stop at the Basalt Steps fork', () => {
    const space = CONTINUOUS_WORLD_SPACE;
    const { terrain } = buildWorldNavigation(space);
    const { strips } = sharedApproaches(space, terrain, false);
    const c = space.chunks.find(chunk => chunk.sector === 68)!;
    const ascent = strips.filter(s => s.sector === 68 && s.y < c.y);
    assert.ok(ascent.length);
    assert.ok(ascent.every(s => s.y >= c.y - 18 && s.x >= c.x + 5 && s.x + s.width <= c.x + 8));
    for (const strip of strips) {
        for (let y = Math.floor(strip.y); y < Math.ceil(strip.y + strip.height); y++)
            for (let x = Math.floor(strip.x); x < Math.ceil(strip.x + strip.width); x++)
                assert.ok(terrain.kind(x, y), 'closed bank in a roadbed at ' + [x, y]);
    }
});
