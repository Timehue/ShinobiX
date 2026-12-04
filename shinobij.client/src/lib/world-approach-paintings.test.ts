import assert from 'node:assert/strict';
import test from 'node:test';
import { coastWalkSpace } from '../../../api/_coast-walk-space';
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

for (const [space, name, x, y, exits] of [
    [CONTINUOUS_WORLD_SPACE, 'obsidian-drill-approach', 263.5, 38.5, [[-4, 0], [0, 4]]],
    [coastWalkSpace, 'low-water-quay', 274.5, 323.5, [[-4, 1], [0, -4]]],
] as const) {
    test(name + ' lines up with both walking lanes and keeps the eastern bank closed', () => {
        assert.deepEqual(approachPaintings(space.roads).find(p => p.name === name), { name, x, y });
        const { terrain } = buildWorldNavigation(space);
        for (const [dx, dy] of [[0, 0], ...exits]) {
            assert.ok(terrain.kind(Math.floor(x + dx), Math.floor(y + dy)), 'painted lane must be traversable');
        }
        assert.equal(terrain.kind(Math.floor(x + 3), Math.floor(y)), 0);
    });
}
