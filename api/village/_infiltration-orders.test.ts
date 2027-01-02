import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANBU_WINDOW_MS, newInfiltration, creditOrder, infiltrationAt, orderOffers, orderClue, orderObjective, ORDERS, siegePassages } from '../../shared/stronghold-siege.js';
import { advanceStronghold, buildStrongholdTiles, orderTrail, silentEntryWindow, strongholdIndex,
    STRONGHOLD_ROOMS, STRONGHOLD_SPAWN, STRONGHOLD_THREAT_PER_STEP, type StrongholdVisit } from '../../shared/sector-stronghold.js';
import { advanceOrder, siegeView } from './_infiltration-orders.js';
import { normalizeSectorWarSession, newSectorWarSession, isGarrisonAssaultable, contestGarrisonReady, projectSectorWarForClient } from '../_sector-war.js';

const now = 1_800_000_000_000;
const war = { ...newSectorWarSession({ sector: 12, attackerVillage: 'Reed', defenderVillage: 'Lake', winCondition: 'combat', now }), infiltration: newInfiltration(4) };

test('population boundaries, unique receipts, expiry and stale cycle protection', () => {
    assert.deepEqual([0, 5, 6, 15, 16, 30, 31, 50, 51, 100, 101].map(n => newInfiltration(n).target), [3,3,5,5,8,8,12,12,18,18,25]);
    const order = { id: 'a', cycle: 1, kind: 0, route: 1, steps: 10, stage: 2 };
    let state = war.infiltration;
    for (const id of ['a','a','b','c','d']) state = creditOrder(state, { ...order, id }, now, war.endsAt);
    assert.deepEqual(state.completed, ['a','b','c']);
    assert.equal(state.until, now + ANBU_WINDOW_MS);
    const unlocked = normalizeSectorWarSession({ ...war, infiltration: state })!;
    assert.ok(isGarrisonAssaultable(unlocked, now + 1));
    assert.ok(contestGarrisonReady(unlocked, now + 1));
    assert.ok(!isGarrisonAssaultable(unlocked, state.until));
    assert.ok(!contestGarrisonReady(unlocked, state.until));
    assert.ok(!isGarrisonAssaultable(war, now + 3 * 3600000));
    assert.equal('infiltration' in projectSectorWarForClient(unlocked), false);
    assert.deepEqual(creditOrder(state, order, state.until, war.endsAt), { ...newInfiltration(4), cycle: 2 });
    assert.equal(infiltrationAt(state, state.until - 1), state);
    assert.equal(siegeView(unlocked, war.endsAt), undefined);
});

test('each order requires a current version, correct room, deduced seal and extraction', () => {
    const siege = siegeView(war, now)!;
    const covered = new Set<number>();
    for (let serial = 0; serial < 40; serial++) for (const kind of orderOffers(siege.instance, 1, serial)) {
        const first: StrongholdVisit = { siege, orderSerial: serial, id: 'visit', sector: 12, version: 1, layoutVersion: 1, tile: 0, threat: 0, steps: 0, visited: [] };
        const accepted = advanceOrder(first, { version: 1, kind, route: serial % 2 });
        assert.ok(typeof accepted !== 'string' && accepted.order);
        let v: StrongholdVisit = accepted;
        for (let stage = 0; stage < 3; stage++) {
            const order = v.order!;
            assert.equal(order.stage, stage);
            const obj = orderObjective(order, siege.instance);
            const room = STRONGHOLD_ROOMS[obj.room]!;
            const input = { id: order.id, version: v.version, mark: obj.original };
            assert.equal(typeof advanceOrder({ ...v, tile: 0 }, input), 'string');
            v.tile = (room.y + 2) * 37 + room.x + 3;
            assert.equal(typeof advanceOrder(v, { ...input, version: -1 }), 'string');
            if (stage === 1) {
                const wrong = advanceOrder(v, { ...input, mark: obj.copy });
                assert.ok(typeof wrong !== 'string' && wrong.order?.alarm && wrong.order.stage === 0);
            }
            if (stage === 2 && kind === 3) {
                assert.equal(typeof advanceOrder(v, input), 'string');
                v.order = { ...order, patrolWon: true };
            }
            const next = advanceOrder(v, input);
            assert.ok(typeof next !== 'string');
            v = next;
        }
        assert.equal(v.order, undefined);
        covered.add(kind);
    }
    assert.equal(covered.size, 7);
});

test('both approaches to every order can be walked in all 36 garrisons', () => {
    const layouts = new Set<string>();
    let routes = 0;
    for (let seed = 0; seed < 3000 && layouts.size < 36; seed++) {
        const instance = 'vault/' + seed;
        const signature = String(siegePassages(instance));
        if (layouts.has(signature)) continue;
        layouts.add(signature);
        const siege = { ...siegeView(war, now)!, instance };
        const floor = buildStrongholdTiles(12, instance);
        for (const kind of ORDERS.keys()) for (const route of [0, 1]) {
            let v: StrongholdVisit = { siege, id: 'visit', sector: 12, version: 1, layoutVersion: 1,
                tile: STRONGHOLD_SPAWN, threat: 0, steps: 0, visited: [],
                order: { id: signature, stage: 0, kind, route, steps: 0, cycle: 1 } };
            for (let stage = 0; stage < 3; stage++) {
                const order = v.order!;
                const { room, original } = orderObjective(order, instance);
                const path = orderTrail(v, room);
                assert.ok(path, signature + ' order ' + kind + ' stage ' + stage);
                for (const tile of path) {
                    const step = advanceStronghold(v, tile);
                    assert.ok(step && !step.order?.alarm);
                    v = step;
                    // A won patrol clears threat and permits the captain's report.
                    if (v.threat >= 100) {
                        assert.ok(kind !== 5 || stage !== 2);
                        v = { ...v, threat: 0, order: kind === 3 && stage === 2 ? { ...order, patrolWon: true } : order };
                    }
                }
                assert.equal(floor[v.tile]!.roomId, room);
                const input = { version: v.version, id: order.id, mark: original };
                if (stage === 1 && kind === 5) {
                    // Start from the bell room centre after defeating a patrol.
                    const r = STRONGHOLD_ROOMS[room]!;
                    v = { ...v, tile: strongholdIndex(r.x + 3, r.y + 2), threat: 0 };
                    const window = silentEntryWindow(v);
                    assert.ok(window.safe && window.distance);
                    // Use the last safe step. One more would spring the trap on arrival.
                    v.threat = (window.quiet - window.distance) * STRONGHOLD_THREAT_PER_STEP;
                    assert.match(String(advanceOrder({ ...v, threat: v.threat + STRONGHOLD_THREAT_PER_STEP }, input)), /patrol/);
                }
                if (kind === 3 && stage === 2) v.order = { ...order, patrolWon: true };
                const result = advanceOrder(v, input);
                assert.ok(typeof result !== 'string', String(result));
                v = result;
            }
            assert.equal(v.order, undefined);
            routes++;
        }
    }
    assert.equal(layouts.size, 36);
    assert.equal(routes, 504);
});

test('crossing the Armory or triggering a patrol on arrival still ruins the relevant mission', () => {
    const siege = siegeView(war, now)!;
    for (const [kind, roomId] of [[4, 2], [5, 6]] as const) {
        const room = STRONGHOLD_ROOMS[roomId]!;
        const visit: StrongholdVisit = { siege, id: 'visit', sector: 12, version: 1, layoutVersion: 1,
            tile: strongholdIndex(room.x - 1, room.y + 2), threat: kind === 5 ? 96 : 0, steps: 0, visited: [],
            order: { id: 'test', stage: 2, kind, route: 0, steps: 0, cycle: 1 } };
        const step = advanceStronghold(visit, visit.tile + 1);
        assert.ok(step?.order?.alarm);
        const goal = STRONGHOLD_ROOMS[orderObjective(step.order, siege.instance).room]!;
        const atGoal = { ...step, threat: 0, tile: strongholdIndex(goal.x + 3, goal.y + 2) };
        assert.match(String(advanceOrder(atGoal, { version: step.version, id: 'test' })), /alerted/);
    }
});

test('the evidence visible to the player solves all seven orders on both routes', () => {
    const siege = siegeView(war, now)!;
    for (let kind = 0; kind < ORDERS.length; kind++) for (const route of [0, 1]) {
        const answers = new Set<number>();
        for (let seed = 0; seed < 100 && answers.size < 4; seed++) {
            const order = { id: 'clue-' + seed, cycle: siege.cycle, stage: 1, kind, route, steps: 0 };
            const { options, clue, evidence } = orderClue(order);
            const names = (text: string): string[] => text.match(/Crane|Moon|Pine|Fox/g) ?? [];
            const wheel = names(evidence.split('· ').at(-1)!);
            const marks = names(evidence);
            let answer: string | undefined;
            switch (kind) {
                case 0:
                    answer = wheel[(wheel.indexOf(names(clue)[0]!) + (clue.includes('two places') ? 2 : 3)) % 4];
                    break;
                case 1:
                    answer = marks.at(-1);
                    break;
                case 2: {
                    const [empty, crates, weight] = evidence.match(/\d+/g)!.map(Number);
                    answer = empty! + crates! * weight! + ' stone';
                    break;
                }
                case 3:
                    assert.match(clue, /on duty/);
                    answer = options.find(name => !marks.includes(name));
                    break;
                case 4:
                    answer = wheel[(wheel.indexOf(names(clue)[0]!) + 2) % 4];
                    break;
                case 5:
                    answer = wheel[wheel.indexOf(marks[0]!) + 1];
                    break;
                case 6:
                    answer = marks.find((name, i) => marks.indexOf(name) !== i);
                    break;
            }
            assert.ok(answer, clue);
            const mark = options.indexOf(answer);
            assert.ok(mark >= 0);
            const room = STRONGHOLD_ROOMS[orderObjective(order, siege.instance).room]!;
            const visit: StrongholdVisit = { siege, order, id: 'visit', sector: 12, version: 1, layoutVersion: 1,
                tile: strongholdIndex(room.x + 3, room.y + 2), threat: 0, steps: 0, visited: [] };
            const next = advanceOrder(visit, { id: order.id, version: visit.version, mark });
            assert.ok(typeof next !== 'string' && next.order?.stage === 2, clue + ' ' + evidence);
            answers.add(mark);
        }
        assert.equal(answers.size, 4);
    }
});
