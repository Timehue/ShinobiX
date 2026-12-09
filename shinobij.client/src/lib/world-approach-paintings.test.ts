import assert from 'node:assert/strict';
import test from 'node:test';
import { coastWalkSpace } from '../../../api/_coast-walk-space';
import coastBorders from '../../../shared/coast-border-bands.json';
import { CONTINUOUS_WORLD_SPACE } from '../../../shared/continuous-world-layout';
import { buildWorldNavigation } from '../../../shared/continuous-world-navigation';
import { approachPaintings } from './world-approach-paintings';
import { worldRoadCrossings } from '../../../shared/world-road-crossings';

test('Hollow Temple timber deck covers the crossing on the lower approach', () => {
    const roads = CONTINUOUS_WORLD_SPACE.roads;
    const painting = approachPaintings(roads).find(p => p.name === 'hollow-temple-crossing');
    assert.deepEqual(painting, { name: 'hollow-temple-crossing', x: 265.5, y: 250.5 });
    assert.ok(worldRoadCrossings(roads).some(c => c.horizontal && c.x === painting.x + 1 && c.y === painting.y));
});

test('obsidian-drill-approach lines up with both walking lanes and keeps the eastern bank closed', () => {
    const name = 'obsidian-drill-approach';
    assert.deepEqual(approachPaintings(CONTINUOUS_WORLD_SPACE.roads).find(p => p.name === name),
        { name, x: 263.5, y: 38.5 });
    const { terrain } = buildWorldNavigation(CONTINUOUS_WORLD_SPACE);
    for (const [x, y] of [[263, 38], [259, 38], [263, 42]]) {
        assert.ok(terrain.kind(x, y), 'painted lane must be traversable');
    }
    assert.equal(terrain.kind(266, 38), 0);
});

test('the painted 112–116 crossing opens both lanes and the meadow up to the eastern rock', () => {
    // A registered border painting replaces the original Low-Water Quay approach.
    assert.ok(coastBorders.exits.includes('112:south:116'));
    const { terrain } = buildWorldNavigation(coastWalkSpace);
    for (const [x, y] of [[274, 323], [270, 324], [274, 319]]) {
        assert.ok(terrain.kind(x, y), 'painted lane must be traversable');
    }
    assert.equal(terrain.kind(277, 323), 1, 'grass and wildflowers are open ground');
    assert.equal(terrain.kind(279, 323), 0, 'the rock at the eastern edge blocks movement');
});
