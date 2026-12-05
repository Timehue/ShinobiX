import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTINUOUS_WORLD_SPACE } from '../../../shared/continuous-world-layout';
import { buildWorldNavigation } from '../../../shared/continuous-world-navigation';
import { coastWalkSpace } from '../../../api/_coast-walk-space';
import { coastSectorName } from '../../../shared/coast-world';
import { sectorName } from '../../../shared/sector-geo';
import { rimFoot, terrainRim } from './world-terrain-rim';
import { visitForestRim } from './world-tree-rim';
import { trailSigns } from './world-trail-signs';

test('the rim marks only blocked ground with a walkable approach', () => {
    const rows = ['.....', '..T..', '.~#B.', '..P..', '.....'];
    const floor = { sector: 31, size: rows.length, x: 0, y: 0, mask: rows };
    const terrain = { kind: (x: number, y: number) => x === -1 && y === 1 ? 1 : rows[y]?.[x] ? 2 : 0 };
    const at = terrainRim(terrain, [floor], false);
    assert.deepEqual(at(2, 1), { material: 'trees', dx: 0, dy: -1 / 3 });
    assert.equal(at(2, 2), undefined, 'a buried cell has no visible collision edge');
    assert.equal(at(1, 2), undefined, 'water stays visible');
    assert.equal(at(3, 2), undefined, 'the building keeps its painted footprint');
    assert.equal(at(2, 3), undefined, 'the village keeps its painted gate');
    assert.equal(at(-1, 1), undefined, 'the off-floor path is open');
    assert.deepEqual(at(-2, 1), { material: 'frontier', dx: 1, dy: 0 });
});

for (const [name, world, nameFor, example] of [
    ['mainland', CONTINUOUS_WORLD_SPACE, sectorName, 'Glacier Bridge'],
    ['coast', coastWalkSpace, coastSectorName, 'Wrack Strand'],
] as const) test(`${name} keeps every rim foot and sign off walkable cells and exits`, () => {
    const { chunks, roads } = world;
    const { terrain, nodes } = buildWorldNavigation(world);
    const rim = terrainRim(terrain, chunks, name === 'coast');
    const cell = (x: number, y: number) => Math.floor(x) + ',' + Math.floor(y);
    const walkable = new Set(nodes.map(n => cell(n.x, n.y)));
    const exits = new Set(roads.flatMap(r => [r.points[0]!, r.points.at(-1)!]).map(p => cell(p.x, p.y)));
    const check = (x: number, y: number) => {
        const key = cell(x, y);
        assert(!walkable.has(key), 'prop on walkable cell ' + key);
        assert(!exits.has(key), 'prop on exit ' + key);
    };
    const signs = trailSigns(roads, (x, y) => !terrain.kind(x, y) || !!rim(Math.floor(x), Math.floor(y)), nameFor);
    assert.equal(signs.length, roads.length * 2);
    for (const sign of signs) {
        check(sign.x, sign.y);
    }
    for (const road of roads) for (const point of [road.points[0]!, road.points.at(-1)!]) {
        assert.equal(rim(Math.floor(point.x), Math.floor(point.y)), undefined);
    }
    assert(signs.some(sign => sign.name === example));
    const left = Math.min(...chunks.map(c => c.x)) - 10, right = Math.max(...chunks.map(c => c.x + c.size)) + 10;
    const top = Math.min(...chunks.map(c => c.y)) - 10, bottom = Math.max(...chunks.map(c => c.y + c.size)) + 10;
    let trees = 0;
    visitForestRim(terrain, () => 'forest', left, top, right, bottom, (x, y) => {
        check(x, y);
        assert.equal(terrain.kind(x, y), 0, 'extra pines belong outside painted sectors');
        trees++;
    });
    assert(trees > 0);
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
        const edge = rim(x, y);
        if (!edge) continue;
        for (const jx of [0, 1]) for (const jy of [0, 1]) {
            const foot = rimFoot(x, y, edge, jx, jy);
            check(foot.x, foot.y);
            assert.equal(cell(foot.x, foot.y), cell(x, y));
        }
    }
});
