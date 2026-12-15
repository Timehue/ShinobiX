import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTINUOUS_WORLD_SPACE } from '../../../shared/continuous-world-layout';
import { buildWorldNavigation } from '../../../shared/continuous-world-navigation';
import { coastWalkSpace } from '../../../api/_coast-walk-space';
import { crossingAt } from './world-crossing';

for (const [name, space, expected] of [['home', CONTINUOUS_WORLD_SPACE, 105], ['coast', coastWalkSpace, 69]] as const) {
    test(`${name} work stays inert on every connecting road, including stops between taps`, () => {
        const { nodes } = buildWorldNavigation(space);
        const roads = new Set<string>();
        for (const node of nodes) {
            if (!node.road) continue;
            roads.add(node.road);
            const chunk = space.chunks.find(c => c.sector === node.sector)!;
            const col = node.x - chunk.x - .5, row = node.y - chunk.y - .5;
            assert(crossingAt(col, row, node.road, false, false), node.id + ' restored between taps');
            assert(crossingAt(col, row, node.road, true, true), node.id + ' walking');
        }
        assert.equal(roads.size, expected);
        for (const {a, b} of space.roads) for (const end of [a,b]) {
            const col = end.tile % 12, row = Math.floor(end.tile / 12);
            assert(crossingAt(col, row, undefined, true, true), end.id + ' last stride');
            assert(!crossingAt(col, row, undefined, false, true), end.id + ' arrived');
            assert(!crossingAt(col, row, undefined, true, false), end.id + ' local walk');
        }
    });
}

test('a player stepping off either edge is protected before the next road node', () => {
    for (const outside of [-.5, 11.5]) {
        assert(crossingAt(outside, 5, undefined, false, false));
        assert(crossingAt(5, outside, undefined, false, false));
    }
});
