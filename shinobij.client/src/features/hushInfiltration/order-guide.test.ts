import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStrongholdTiles, canStepStronghold, orderTrail, STRONGHOLD_DIMS, STRONGHOLD_INTEL_TILE, STRONGHOLD_ROOMS,
    STRONGHOLD_SPAWN, strongholdIndex, type StrongholdVisit } from '../../../../shared/sector-stronghold';
import { ORDERS, orderObjective, siegePassages } from '../../../../shared/stronghold-siege';
import { courierPosition, orderGuide, propLabel } from './order-guide';

function visit(instance: string, kind: number, route: number, stage: number): StrongholdVisit {
    return {
        id: 'visit', sector: 12, version: 1, layoutVersion: 1, tile: STRONGHOLD_SPAWN, threat: 0, steps: 0, visited: [],
        siege: { instance, cycle: 1, target: 3, count: 1, until: 0, endsAt: 99, attacker: 'Reed' },
        order: { id: 'field', stage, kind, route, steps: 0, cycle: 1, patrolWon: true },
    };
}

test('all nine markers sit on free ground away from doors, the patrol ledger and spawn in each garrison', () => {
    const props = new Set<string>();
    const layouts = new Set<string>();
    for (let seed = 0; seed < 3000 && layouts.size < 36; seed++) {
        const instance = 'map/' + seed;
        const signature = String(siegePassages(instance));
        if (layouts.has(signature)) continue;
        layouts.add(signature);
        const floor = buildStrongholdTiles(12, instance);
        for (const kind of ORDERS.keys()) for (const route of [0, 1]) for (const stage of [0, 1, 2]) {
            const state = visit(instance, kind, route, stage);
            const room = STRONGHOLD_ROOMS[orderObjective(state.order!, instance).room]!;
            const goal = orderGuide({ ...state, tile: strongholdIndex(room.x + 3, room.y + 2) });
            assert.ok(goal?.site != null);
            const tile = floor[goal.site]!;
            assert.equal(tile.terrain, 'room_floor');
            assert.equal(tile.kind, 'empty');
            assert.ok(!tile.solid && tile.roomId === room.id);
            assert.ok(goal.site !== STRONGHOLD_INTEL_TILE && goal.site !== STRONGHOLD_SPAWN);
            props.add(propLabel(goal.prop));
        }
    }
    assert.equal(layouts.size, 36);
    assert.equal(props.size, 9);
});

test('taking the indicated turn always leads down a real path that avoids Armory doors', () => {
    const { width } = STRONGHOLD_DIMS;
    for (const route of [0, 1]) for (let seed = 0; seed < 40; seed++) {
        const instance = 'trail/' + seed;
        const state = visit(instance, 4, route, 2);
        const floor = buildStrongholdTiles(state.sector, instance);
        state.tile = route ? strongholdIndex(14, 11) : strongholdIndex(5, 18);
        const { room } = orderObjective(state.order!, instance);
        const path = orderTrail(state, room)!;
        for (const next of path) {
            const guide = orderGuide(state)!;
            const delta = next - state.tile;
            assert.ok(guide.hint.startsWith(delta === width ? '↙ down' : delta === -width ? '↗ up' : delta < 0 ? '↖ left' : '↘ right'));
            assert.equal(guide.site, undefined);
            assert.notEqual(floor[next]!.roomId, 2);
            state.tile = next;
        }
        assert.equal(orderGuide(state)!.name, STRONGHOLD_ROOMS[room]!.name);
    }
});

test('a courier waits for accepted steps, reappears after a patrol and leaves on an alarm, reset or unlock', () => {
    const state = { ...visit('test', 4, 0, 2), tile: strongholdIndex(5, 18) };
    const initial = courierPosition(state)!;
    assert.ok(canStepStronghold(state.tile, initial, state.sector, state.siege!.instance));
    const next = { ...state, tile: state.tile + 1 };
    assert.equal(courierPosition(next, state, initial), state.tile);
    assert.equal(courierPosition(next, { ...next }, state.tile), state.tile);
    const restored = { ...next, tile: strongholdIndex(14, 11) };
    const spot = courierPosition(restored, next, state.tile)!;
    assert.ok(canStepStronghold(restored.tile, spot, state.sector, state.siege!.instance));
    for (const end of [
        { ...state, order: undefined }, { ...state, siege: undefined },
        { ...state, order: { ...state.order!, alarm: true } },
        { ...state, siege: { ...state.siege!, cycle: 2 } },
        { ...state, siege: { ...state.siege!, until: 100 } },
    ]) {
        assert.equal(courierPosition(end, state, initial), undefined);
        assert.equal(orderGuide(end), undefined);
    }
});
