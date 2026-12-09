import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTINUOUS_WORLD_SPACE } from './continuous-world-layout';
import { buildWorldNavigation, buildWorldNavigationInSlices, worldRoute } from './continuous-world-navigation';
import { sectorExits } from './sector-links';
import { walkableTiles } from './sector-walk-mask';
import { worldRoadCrossings } from './world-road-crossings';

const navigation = buildWorldNavigation(CONTINUOUS_WORLD_SPACE);
const nodes = new Map(navigation.nodes.map(n => [n.id, n]));
const at = (x: number, y: number) => navigation.nodes.filter(n => Math.abs(n.x - x) < .01 && Math.abs(n.y - y) < .01);

test('painted obstacles outside a sector block both generated land and through roads', () => {
    for (const chunk of CONTINUOUS_WORLD_SPACE.chunks) for (const cell of chunk.blockedMargin ?? []) {
        const x = chunk.x + cell.x + .5, y = chunk.y + cell.y + .5;
        assert(Number.isInteger(cell.x) && Number.isInteger(cell.y));
        assert(!CONTINUOUS_WORLD_SPACE.chunks.some(c => x >= c.x && x < c.x + c.size && y >= c.y && y < c.y + c.size));
        assert.equal(at(x, y).length, 0, `solid margin ${chunk.sector} at ${cell.x},${cell.y}`);
    }
});

test('the glacier channel blocks crossing above and below the map, while the bridge deck stays open', () => {
    const glacier = CONTINUOUS_WORLD_SPACE.chunks.find(chunk => chunk.sector === 35)!;
    for (let row = -8; row <= 14; row++) {
        const here = at(glacier.x + 2.5, glacier.y + row + .5);
        if (row === 5) assert(here.some(cell => cell.id === '35:62'));
        else assert.equal(here.length, 0, `walkable ice channel at row ${row}`);
    }
});

test('the road north of the Grand Esplanade crosses the wall through its opening', () => {
    const court = CONTINUOUS_WORLD_SPACE.chunks.find(chunk => chunk.sector === 50)!;
    const roadAt = (col: number, row: number) => at(court.x + col + .5, court.y + row + .5).find(n => n.road === '48-50');
    assert(nodes.get('50:5')!.neighbors.includes(roadAt(5, -1)!.id));
    assert(roadAt(5, -1)!.neighbors.includes(roadAt(5, -2)!.id));
    for (const col of [0, 1, 2, 3, 7, 8, 9, 10, 11]) {
        assert.equal(at(court.x + col + .5, court.y - .5).length, 0, `walks through the court wall at column ${col}`);
    }
});

test('Slagwater travelers follow the ash road around the channel on either side of the map edge', () => {
    const chunk = CONTINUOUS_WORLD_SPACE.chunks.find(c => c.sector === 74)!;
    const local = (x: number, y: number) => at(chunk.x + x + .5, chunk.y + y + .5);
    for (const y of [-3, -2, -1, 0, 1, 12, 13]) assert.equal(local(9, y).length, 0, `slag channel at row ${y}`);
    const northTrack = [[5,-1], [5,-2], [6,-2], [6,-3], [7,-3], [8,-3], [8,-4], [9,-4]];
    const eastTrack = [[12,5], [12,4], [13,4], [13,3], [14,3]];
    const checkTrack = (mouth: number, cells: number[][], roadId: string) => {
        let last = nodes.get(`74:${mouth}`)!;
        for (const [x,y] of cells) {
            const next = local(x!, y!).find(n => n.road === roadId);
            assert(next && last.neighbors.includes(next.id) && next.neighbors.includes(last.id), `lost ${roadId} at ${x},${y}`);
            last = next;
        }
    };
    checkTrack(5, northTrack, '71-74');
    checkTrack(71, eastTrack, '66-74');
});

test('open land surrounds sectors and roads, and every step is one cardinal or grid-diagonal move', () => {
    const land = navigation.nodes.filter(n => n.land);
    assert(land.length > 15_000, `${land.length} land cells`);
    for (const node of navigation.nodes) for (const id of node.neighbors) {
        const next = nodes.get(id)!, dx = Math.abs(next.x - node.x), dy = Math.abs(next.y - node.y);
        assert(next.neighbors.includes(node.id), `${node.id} -> ${id} is one-way`);
        // A diagonal joins two grid cells only (never a road node); the navigation
        // test proves each one closes a square of four existing steps.
        const diagonal = !node.road && !next.road && Math.abs(dx - 1) < 1e-9 && Math.abs(dy - 1) < 1e-9;
        assert(diagonal || Math.abs(dx + dy - 1) < 1e-9, `${node.id} -> ${id} is not one step`);
    }
    for (const node of land) {
        assert.equal(node.tile !== undefined && walkableTiles(node.sector).includes(node.tile), true, `${node.id} has no legacy tile`);
    }
});

test('a step into another sector only exists where a road already links the two', () => {
    let crossings = 0;
    for (const node of navigation.nodes) for (const id of node.neighbors) {
        const next = nodes.get(id)!;
        if (next.sector === node.sector) continue;
        assert(sectorExits(node.sector).some(e => e.destinationSector === next.sector), `${node.id} (${node.sector}) -> ${id} (${next.sector})`);
        // A diagonal crossing passes the corner of seams its square's straight steps
        // already draw, so only straight (and road) crossings carry a seam of their own.
        if (!node.road && !next.road && Math.abs(next.x - node.x) > .5 && Math.abs(next.y - node.y) > .5) continue;
        crossings++;
    }
    assert(crossings > 186);
    assert.equal(navigation.boundaries.length * 2, crossings, 'one dotted seam per straight sector-changing step');
});

test('painting edges open onto land instead of invisible walls', () => {
    const solidGround = new Set(CONTINUOUS_WORLD_SPACE.chunks.flatMap(chunk =>
        (chunk.blockedMargin ?? []).map(cell => `${chunk.x + cell.x}:${chunk.y + cell.y}`)));
    let outward = 0, open = 0;
    for (const chunk of CONTINUOUS_WORLD_SPACE.chunks) for (const tile of walkableTiles(chunk.sector)) {
        const col = tile % 12, row = Math.floor(tile / 12), node = nodes.get(`${chunk.sector}:${tile}`)!;
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            if (col + dc >= 0 && col + dc < 12 && row + dr >= 0 && row + dr < 12) continue;
            const x = chunk.x + col + dc + .5, y = chunk.y + row + dr + .5;
            const canStep = node.neighbors.some(id => { const next = nodes.get(id)!; return Math.abs(next.x - x) < .01 && Math.abs(next.y - y) < .01; });
            if (solidGround.has(`${Math.floor(x)}:${Math.floor(y)}`)) {
                assert(!canStep, `walks into painted obstacle from ${node.id}`);
                continue;
            }
            outward++;
            if (canStep) open++;
        }
    }
    assert(open / outward > .97, `${open}/${outward} outward steps open`);
    // Sector 1's south edge (row 12, column 7) and sector 14's west grass, from the audit.
    assert(nodes.get('1:138')!.neighbors.some(id => nodes.get(id)!.land));
    for (const tile of [12, 24, 36, 48, 72, 84, 96, 108]) {
        assert(nodes.get(`14:${tile}`)!.neighbors.some(id => !id.startsWith('14:')), `sector 14 tile ${tile} is walled in`);
    }
});

test('the road beside a painting can be stepped onto from that painting', () => {
    const road = nodes.get('road:14-15:2')!;
    assert(road.neighbors.includes('14:36'));
    assert(worldRoute(nodes, '14:72', '14:12'));
});

test('overpasses stay grade-separated: no land near a deck and no side step on it', () => {
    for (const crossing of worldRoadCrossings(CONTINUOUS_WORLD_SPACE.roads)) {
        for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
            assert(!at(crossing.x + dx, crossing.y + dy).some(n => n.land), `land beside deck ${crossing.over}`);
        }
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const node of at(crossing.x + dx, crossing.y + dy)) {
            if (!node.road) continue;
            const road = CONTINUOUS_WORLD_SPACE.roads.find(r => `${r.a.sector}-${r.b.sector}` === node.road)!;
            const mouths = [`${road.a.sector}:${road.a.tile}`, `${road.b.sector}:${road.b.tile}`];
            for (const id of node.neighbors) assert(nodes.get(id)!.road === node.road || mouths.includes(id), `${node.id} side-steps to ${id}`);
        }
    }
});

test('no invisible walls: walkable ground either steps across or shows a rock line', () => {
    const decks = worldRoadCrossings(CONTINUOUS_WORLD_SPACE.roads);
    const onDeck = (x: number, y: number) => decks.some(c => Math.abs(Math.floor(c.x) - x) <= 1 && Math.abs(Math.floor(c.y) - y) <= 1);
    const cells = new Map<string, typeof navigation.nodes>();
    for (const n of navigation.nodes) { const key = `${Math.floor(n.x)}:${Math.floor(n.y)}`; (cells.get(key) ?? cells.set(key, []).get(key)!).push(n); }
    const drawn = new Set(navigation.walls.map(w => `${w.x}:${w.y}`));
    let seams = 0;
    for (const [key, here] of cells) {
        const [x, y] = key.split(':').map(Number) as [number, number];
        for (const [dx, dy] of [[1, 0], [0, 1]] as const) {
            const there = cells.get(`${x + dx}:${y + dy}`);
            if (!there || onDeck(x, y) || onDeck(x + dx, y + dy) || here.some(a => there.some(b => a.neighbors.includes(b.id)))) continue;
            seams++;
            assert(drawn.has(`${x + .5 + dx / 2}:${y + .5 + dy / 2}`), `invisible wall between ${here[0]!.id} and ${there[0]!.id}`);
            for (const a of here) for (const b of there) {
                const separateSectors = a.sector !== b.sector && !sectorExits(a.sector).some(e => e.destinationSector === b.sector);
                const bridgeApproach = a.road && b.road && a.road !== b.road && decks.some(c =>
                    Math.abs(c.x - (a.x + b.x) / 2) <= 3 && Math.abs(c.y - (a.y + b.y) / 2) <= 3);
                assert(separateSectors || bridgeApproach, `unexplained barrier between ${a.id} and ${b.id}`);
            }
        }
    }
    assert.equal(navigation.walls.length, seams);
    assert(seams < 20, `${seams} walled seams`);
});

test('the browser build pauses often and still returns the identical graph', async () => {
    let pauses = 0;
    const sliced = await buildWorldNavigationInSlices(CONTINUOUS_WORLD_SPACE, async () => { pauses++; }, 0);
    // Each step does at most a couple of thousand cells of work, so a phone gets
    // frequent chances to paint instead of one long freeze.
    assert(pauses > 150, `${pauses} slices`);
    assert.deepEqual(sliced.nodes.map(n => [n.id, n.sector, n.tile, n.neighbors]), navigation.nodes.map(n => [n.id, n.sector, n.tile, n.neighbors]));
    assert.deepEqual(sliced.boundaries, navigation.boundaries);
    assert.deepEqual(sliced.walls, navigation.walls);
    assert.equal(sliced.byId.size, sliced.nodes.length);
    for (const node of sliced.nodes) assert.equal(sliced.byId.get(node.id), node);
});

test('the frontier is derived identically on every build', () => {
    const again = buildWorldNavigation(CONTINUOUS_WORLD_SPACE);
    assert.deepEqual(again.nodes.map(n => [n.id, n.sector, n.tile, n.neighbors]), navigation.nodes.map(n => [n.id, n.sector, n.tile, n.neighbors]));
    assert.deepEqual(again.boundaries, navigation.boundaries);
});

test('walkable land is never drawn as cliff, and closed ground is', () => {
    for (const node of navigation.nodes) if (node.land || node.road) assert.equal(navigation.terrain.kind(node.x, node.y), 1, node.id);
    const chunk = CONTINUOUS_WORLD_SPACE.chunks[0]!;
    assert.equal(navigation.terrain.kind(chunk.x + 6, chunk.y + 6), 2);
    assert.equal(navigation.terrain.kind(-10_000, -10_000), 0);
});
