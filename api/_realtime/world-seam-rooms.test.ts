import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { CONTINUOUS_WORLD_SPACE, WORLD_LAYOUT_VERSION, worldPositionModel } from '../../shared/continuous-world-layout.js';
import { buildWorldNavigation } from '../../shared/continuous-world-navigation.js';
import { worldDistance } from '../../shared/continuous-world-space.js';
import { resetSeamRoomsForTests, seamRoomsForMove, seamSectorsNear, WORLD_NEARBY_RADIUS, WORLD_SEAM_RADIUS } from './world-seam-rooms.js';
import { pushWorldMovement, setRealtimeEmitter } from './notify.js';

afterEach(() => { resetSeamRoomsForTests(); setRealtimeEmitter(null); });

const model = worldPositionModel();
const chunks = CONTINUOUS_WORLD_SPACE.chunks;
const positionOf = (sector: number, tile: number) => model.fallback(sector, tile);

/** Every painted tile of every chunk that resolves to a world position. */
function* allPositions() {
    for (const chunk of chunks) for (let tile = 0; tile < 144; tile++) {
        const position = positionOf(chunk.sector, tile);
        if (position) yield { sector: chunk.sector, tile, position, point: model.point(model.read(position)!) };
    }
}

test('the seam radius covers the nearby radius the poll uses', () => {
    assert.ok(WORLD_SEAM_RADIUS >= WORLD_NEARBY_RADIUS);
});

test('a mover is announced to every other sector that has a viewer within the nearby radius', () => {
    // Exhaustive over every walkable node, chunk and road alike: whenever two
    // players in different sectors are within the poll's nearby radius, the
    // mover's push must reach the viewer's sector room. This is the property
    // the slower reconcile poll relies on. A player's sector is the one the
    // movement gate gives them: their nearest node's (model.location).
    const players: { sector: number; id: string; position: NonNullable<ReturnType<typeof model.read>>; point: { x: number; y: number } }[] = [];
    for (const node of buildWorldNavigation(CONTINUOUS_WORLD_SPACE).byId.values()) {
        const position = { layoutVersion: WORLD_LAYOUT_VERSION, from: node.id, to: node.id, progress: 0 };
        if (!model.read(position)) continue;
        assert.equal(model.location(position).sector, node.sector);
        players.push({ sector: node.sector, id: node.id, position, point: node });
    }
    // Bucket by a grid of the nearby radius so only neighbouring cells are paired.
    const cell = (v: number) => Math.floor(v / WORLD_NEARBY_RADIUS), grid = new Map<string, typeof players>();
    for (const p of players) { const k = `${cell(p.point.x)}:${cell(p.point.y)}`; (grid.get(k) ?? grid.set(k, []).get(k)!).push(p); }
    const rooms = new Map<string, Set<number>>();
    let pairs = 0;
    for (const mover of players) {
        const key = `${mover.sector}@${mover.id}`;
        const reach = rooms.get(key) ?? rooms.set(key, new Set(seamSectorsNear(mover.sector, mover.position))).get(key)!;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
            for (const viewer of grid.get(`${cell(mover.point.x) + dx}:${cell(mover.point.y) + dy}`) ?? []) {
                if (viewer.sector === mover.sector || worldDistance(mover.point, viewer.point) > WORLD_NEARBY_RADIUS) continue;
                pairs++;
                if (!reach.has(viewer.sector)) assert.fail(`sector ${mover.sector} at ${mover.id} must reach sector ${viewer.sector} (viewer at ${viewer.id})`);
            }
        }
    }
    assert.ok(pairs > 0, 'the layout has players within view across a border');
});

test('a mover deep inside a sector reaches no neighbour, and never their own room', () => {
    const counts = [...allPositions()].map(p => {
        const rooms = seamSectorsNear(p.sector, p.position);
        assert.ok(!rooms.includes(p.sector));
        return rooms.length;
    });
    assert.ok(counts.some(n => n === 0), 'some tiles are out of view of every border');
});

test('walking out of reach sends one farewell frame to the sector left behind', () => {
    const positions = [...allPositions()];
    const edge = positions.find(p => seamSectorsNear(p.sector, p.position).length > 0)!;
    const inner = positions.find(p => p.sector === edge.sector && seamSectorsNear(p.sector, p.position).length === 0)!;
    assert.ok(edge && inner);
    const near = seamSectorsNear(edge.sector, edge.position);
    assert.deepEqual(seamRoomsForMove('Kaya', edge.sector, edge.position), near);
    assert.deepEqual(seamRoomsForMove('KAYA', inner.sector, inner.position), near, 'the move away still reaches them once');
    assert.deepEqual(seamRoomsForMove('kaya', inner.sector, inner.position), [], 'then nothing more');
});

test('pushWorldMovement emits to the own sector and each neighbour in reach, with the mover\'s sector in the payload', () => {
    const edge = [...allPositions()].find(p => seamSectorsNear(p.sector, p.position).length > 0)!;
    const emits: { room: string; event: string; payload: { sector: number } }[] = [];
    setRealtimeEmitter((room, event, payload) => emits.push({ room, event, payload: payload as { sector: number } }));
    pushWorldMovement(edge.sector, 'Kaya', edge.tile, 3, edge.position);
    const expected = [edge.sector, ...seamSectorsNear(edge.sector, edge.position)].map(s => `sector:${s}`);
    assert.deepEqual(emits.map(e => e.room), expected);
    assert.ok(emits.every(e => e.event === 'presence:world' && e.payload.sector === edge.sector));
});
