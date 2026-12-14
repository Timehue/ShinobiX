import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTINUOUS_WORLD_SPACE } from '../../../shared/continuous-world-layout';
import { buildWorldNavigation } from '../../../shared/continuous-world-navigation';
import { worldRoadCrossings } from '../../../shared/world-road-crossings';
import { createTapIndex, tapCandidates, throughArch } from './world-tap';

const nodes = buildWorldNavigation(CONTINUOUS_WORLD_SPACE).nodes;
const crossings = worldRoadCrossings(CONTINUOUS_WORLD_SPACE.roads);

test('a narrow touch view can continue straight through an arch without jumping to its deck', () => {
    const index = createTapIndex(nodes);
    for (const bridge of crossings) {
        const axis = bridge.horizontal ? 'y' : 'x', side = bridge.horizontal ? 'x' : 'y';
        for (const sign of [-1,1]) {
            const player = {...bridge, [axis]: bridge[axis] - sign * 3};
            const beyond = throughArch(player, bridge.under, bridge, crossings, index)!.node;
            assert.equal(beyond[axis], bridge[axis] + sign);
            assert.equal(beyond[side], bridge[side]);
            const center = nodes.find(n => n.x === bridge.x && n.y === bridge.y && n.road === bridge.under)!;
            assert(center.neighbors.includes(beyond.id));
            assert.equal(throughArch(player, bridge.over, bridge, crossings, index), undefined);
            assert.equal(throughArch(player, bridge.under, {...bridge, [side]: bridge[side]+1}, crossings, index), undefined);
        }
    }
});

test('a tap on any bridge deck chooses the upper road, never the road beneath', () => {
    assert.equal(crossings.length, 16); // + three raised crossings on the Cinderhold ring (2026-11-11)
    for (const crossing of crossings) for (const offset of [-1.2, 0, 1.2]) {
        const point = crossing.horizontal ? { x: crossing.x + offset, y: crossing.y + .2 } : { x: crossing.x + .2, y: crossing.y + offset };
        const candidates = tapCandidates(nodes, point, crossings);
        // Some decks start at a painting's edge, where the painted tile is the nearer meaning.
        if (offset === 0) assert.equal(candidates[0]?.node.road, crossing.over, `${crossing.over} over ${crossing.under}`);
        assert(!candidates.some(c => c.node.road === crossing.under), `${crossing.under} under ${crossing.over} at ${offset}`);
    }
});

test('away from a deck the nearest ground still wins', () => {
    const tile = nodes.find(n => n.id === '14:66')!;
    assert.equal(tapCandidates(nodes, { x: tile.x + .1, y: tile.y }, crossings)[0]!.node.id, '14:66');
});

test('the tap index answers exactly as the full scan, in the same order, everywhere on the map', () => {
    const index = createTapIndex(nodes);
    const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y);
    const [minX, maxX, minY, maxY] = [Math.min(...xs) - 3, Math.max(...xs) + 3, Math.min(...ys) - 3, Math.max(...ys) + 3];
    let seed = 7, compared = 0, nonEmpty = 0;
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const points = [
        ...crossings.flatMap(c => [{ x: c.x, y: c.y }, { x: c.x + .4, y: c.y - .3 }]),
        ...nodes.filter((_, i) => i % 97 === 0).map(n => ({ x: n.x + .5, y: n.y })),
        ...Array.from({ length: 400 }, () => ({ x: minX + random() * (maxX - minX), y: minY + random() * (maxY - minY) })),
    ];
    for (const point of points) {
        const expected = tapCandidates(nodes, point, crossings).map(c => [c.node.id, c.distance]);
        assert.deepEqual(index(point, crossings).map(c => [c.node.id, c.distance]), expected, `tap at ${point.x},${point.y}`);
        compared++; if (expected.length) nonEmpty++;
    }
    assert(compared > 700 && nonEmpty > 200, `${compared} taps compared, ${nonEmpty} near ground`);
});
