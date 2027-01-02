import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    INFIL_BOX_PAY, INFIL_DIRS, INFIL_FIGHT_MS, INFIL_HEAT, INFIL_RATINGS, INFIL_STONES, INFIL_TIME_MS,
    infilAbandon, infilEnter, infilExtract, infilFightSettled, infilFightSource, infilLayout, infilOpen, infilRyo, infilSector, infilStep, infilThrow,
    infilTimedOut, infilWatched, infiltrationView, newInfiltration, parseInfilFightSource, type Infiltration,
} from './infiltration.js';
import { infilGhostRoute } from './infiltration-solver.js';
import { merchantNeighbours } from './merchant-run.js';
import { VILLAGE_OUTSKIRTS } from './sector-geo.js';

const W = 31;
const VILLAGE = 'Stormveil Village';
const named = Array.from({ length: 24 }, (_, n) => `job${String(n).padStart(4, '0')}abcdef01`);
// The first one is a cellar whose key-room sentry walks west to east, which the sight tests stand people along.
const level = named.find((id) => new Set(infilLayout(id).lanes[0]!.map((at) => Math.floor(at / 31))).size === 1)!;
const ids = [level, ...named.filter((id) => id !== level)];
const cell = (x: number, y: number) => y * W + x;
const fresh = (id = ids[0]!): Infiltration => {
    const made = newInfiltration({ id, village: VILLAGE, now: 1_000 });
    assert.ok(made);
    const entered = infilEnter(made, 1_000);
    assert.ok(entered.ok);
    return entered.run;
};
const must = (result: ReturnType<typeof infilStep>): Infiltration => { assert.equal(result.ok, true, JSON.stringify(result)); return (result as { run: Infiltration }).run; };
/** Every sentry but one out of the way, and that one put where the test wants him. */
/** The key-room sentry's round, west to east, each tile once. */
const roundOf = (id = ids[0]!) => [...new Set(infilLayout(id).lanes[0]!)].sort((a, b) => a - b);
const alone = (run: Infiltration, id: number, pos: number, facing: 0 | 1 | 2 | 3): Infiltration => ({
    ...run, guards: run.guards.map((guard) => guard.id === id ? { ...guard, pos, facing } : { ...guard, down: true }),
});

describe('the cellars', () => {
    it('always put the key and strongbox in reach, and the ledger behind the locked strongroom', () => {
        for (const id of ids) {
            const layout = infilLayout(id);
            const reach = (key: boolean) => {
                const seen = new Set([layout.exit]);
                let edge = [layout.exit];
                while (edge.length) {
                    const next: number[] = [];
                    for (const at of edge) for (const [dx, dy] of INFIL_DIRS) {
                        const x = at % W + dx, y = Math.floor(at / W) + dy;
                        if (x < 0 || x >= W || y < 0) continue;
                        const to = cell(x, y);
                        if (!seen.has(to) && infilOpen(layout, to, key)) { seen.add(to); next.push(to); }
                    }
                    edge = next;
                }
                return seen;
            };
            const locked = reach(false), opened = reach(true);
            assert.ok(locked.has(layout.key) && locked.has(layout.box), id);
            assert.equal(locked.has(layout.ledger), false, id);
            assert.ok(opened.has(layout.ledger), id);
            assert.equal(layout.lanes.length, 4);
            for (const lane of layout.lanes) {
                assert.ok(lane.length >= 2, id);
                for (const at of lane) assert.ok(infilOpen(layout, at, true) && at !== layout.key && at !== layout.ledger && at !== layout.exit && at !== layout.box, id);
            }
        }
    });

    it('can each be done without ever being seen, and without a stone', () => {
        for (const id of ids.slice(0, 10)) {
            const route = infilGhostRoute(fresh(id));
            assert.ok(route, `no unseen route through ${id}`);
            let run = fresh(id);
            for (const [dx, dy] of route) run = must(infilStep(run, dx, dy, 2_000));
            const out = infilExtract(run, 3_000);
            assert.ok(out.ok);
            assert.equal(out.run.rating, 'ghost');
            assert.equal(out.run.stones, INFIL_STONES);
            // It is a real walk, not a few steps: in, to the key, to the strongroom and back out.
            assert.ok(route.length >= 30, `${id} took only ${route.length} steps`);
        }
    });

    it('stand two roads out from the village gate', () => {
        for (const [village, gate] of Object.entries(VILLAGE_OUTSKIRTS)) {
            for (let seed = 0; seed < 6; seed += 1) {
                const sector = infilSector(village, seed);
                assert.ok(sector !== null, village);
                assert.equal(merchantNeighbours(gate).includes(sector), false);
                assert.ok(merchantNeighbours(gate).some((near) => merchantNeighbours(near).includes(sector)));
            }
        }
        assert.equal(infilSector('Nowhere', 1), null);
    });
});

describe('a sentry', () => {
    it('sees a band three wide ahead of him and nothing beside or behind', () => {
        const layout = infilLayout(ids[0]!);
        const lane = roundOf();
        const at = lane[2]!, x = at % W, y = Math.floor(at / W);
        const east = infilWatched(layout, { pos: at, facing: 0 }, false);
        assert.ok(east.includes(cell(x + 1, y)) && east.includes(cell(x + 2, y)));
        assert.ok(east.includes(cell(x + 1, y - 1)) && east.includes(cell(x + 1, y + 1)));
        assert.equal(east.includes(cell(x - 1, y)), false);
        assert.equal(east.includes(cell(x, y - 1)), false);
        assert.equal(east.includes(at), false);
        for (const seen of east) assert.ok(infilOpen(layout, seen, false));
    });

    it('comes to look when he sees the intruder, and the cellar hunts after three steps in his view', () => {
        const lane = roundOf();
        const mid = lane[2]!;
        // He stands at the west end facing east; the intruder stands still in the middle of his round.
        let run = alone({ ...fresh(), pos: mid }, 0, lane[0]!, 0);
        run = { ...run, guards: run.guards.map((guard) => guard.id === 0 ? { ...guard, step: 0 } : guard) };
        const blocked = alone({ ...run, pos: mid + 2 }, 0, lane[0]!, 1);
        assert.equal(must(infilStep({ ...blocked, guards: blocked.guards.map((guard) => guard.id === 0 ? { ...guard, mode: 'lured' as const, target: lane[0]!, left: 9 } : guard) }, 0, 0, 0)).alert, 'quiet', 'behind him he sees nothing');
        const held = { ...run, guards: run.guards.map((guard) => guard.id === 0 ? { ...guard, mode: 'lured' as const, target: lane[0]!, left: 9 } : guard) };
        let seen = must(infilStep(held, 0, 0, 0));
        assert.equal(seen.alert, 'suspicious');
        assert.equal(seen.spotted, 1);
        assert.equal(seen.guards[0]!.mode, 'investigate');
        for (let n = 1; n < INFIL_HEAT - 1; n += 1) {
            seen = must(infilStep({ ...seen, guards: seen.guards.map((guard) => guard.id === 0 ? { ...guard, pos: lane[0]!, facing: 0 as const, mode: 'lured' as const, target: lane[0]!, left: 9 } : guard) }, 0, 0, 0));
            assert.equal(seen.alert, 'suspicious');
        }
        const hunted = must(infilStep({ ...seen, guards: seen.guards.map((guard) => guard.id === 0 ? { ...guard, pos: lane[0]!, facing: 0 as const, mode: 'lured' as const, target: lane[0]!, left: 9 } : guard) }, 0, 0, 0));
        assert.equal(hunted.alert, 'hunted');
        assert.equal(hunted.guards[0]!.mode, 'hunt');
    });

    it('goes to where a stone lands and leaves his round', () => {
        const layout = infilLayout(ids[0]!);
        const lane = roundOf();
        const start = { ...fresh(), pos: layout.key };
        const y = Math.floor(layout.key / W);
        // Throw along the row above the key, away from his round.
        const thrown = infilThrow({ ...start, pos: cell(layout.key % W, y - 1) }, 1, 0, 0);
        assert.ok(thrown.ok, JSON.stringify(thrown));
        assert.equal(thrown.run.stones, INFIL_STONES - 1);
        const drawn = thrown.run.guards.filter((guard) => guard.mode === 'lured');
        assert.ok(drawn.some((guard) => guard.id === 0), 'the key-room sentry heard it');
        assert.equal(lane.includes(drawn[0]!.target!), false);
        assert.equal(infilThrow({ ...start, stones: 0 }, 1, 0, 0).ok, false);
        assert.equal(infilThrow(start, 1, 1, 0).ok, false);
    });

    it('fights whoever he touches: a win puts him down and rouses the cellar, a loss ends the job', () => {
        const lane = roundOf();
        const run = alone({ ...fresh(), pos: lane[2]! }, 0, lane[1]!, 0);
        const caught = must(infilStep({ ...run, guards: run.guards.map((guard) => guard.id === 0 ? { ...guard, mode: 'lured' as const, target: lane[2]!, left: 5 } : guard) }, 0, 0, 5_000));
        assert.equal(caught.status, 'fight');
        assert.equal(caught.fight?.guard, 0);
        assert.equal(caught.fight?.until, 5_000 + INFIL_FIGHT_MS);
        assert.equal(infilStep(caught, 0, 0, 0).ok, false);
        const source = infilFightSource(caught);
        assert.deepEqual(parseInfilFightSource(source), { id: caught.id, attempt: 0 });
        assert.equal(infilFightSettled(caught, 3, true, 0), caught, 'another fight\'s result changes nothing');
        const won = infilFightSettled(caught, 0, true, 6_000);
        assert.equal(won.status, 'inside');
        assert.equal(won.guards[0]!.down, true);
        assert.equal(won.alert, 'hunted');
        assert.equal(won.fights, 1);
        const lost = infilFightSettled(caught, 0, false, 6_000);
        assert.equal(lost.status, 'failed');
        assert.equal(infilTimedOut(caught, 5_000 + INFIL_FIGHT_MS).status, 'failed');
    });
});

describe('the job', () => {
    it('needs the key for the strongroom and the ledger to leave', () => {
        const layout = infilLayout(ids[0]!);
        const run = fresh();
        assert.equal(infilExtract(run, 0).ok, false);
        const door = layout.floor.sanctumDoors[0]!;
        assert.equal(infilOpen(layout, door, false), false);
        assert.equal(infilOpen(layout, door, true), true);
        const withLedger = infilExtract({ ...run, hasLedger: true }, 9_000);
        assert.ok(withLedger.ok);
        assert.equal(withLedger.run.status, 'done');
        assert.equal(infilExtract({ ...run, hasLedger: true, pos: layout.key }, 0).ok, false);
    });

    it('pays most unseen, less once seen, least after a fight, and more with the strongbox', () => {
        assert.equal(infilRyo('ghost', false, 1000), Math.round(1000 * INFIL_RATINGS.ghost.pay));
        assert.ok(infilRyo('ghost', false, 1000) > infilRyo('quiet', false, 1000));
        assert.ok(infilRyo('quiet', false, 1000) > infilRyo('loud', false, 1000));
        assert.equal(infilRyo('quiet', true, 1000) - infilRyo('quiet', false, 1000), Math.round(1000 * INFIL_BOX_PAY));
        const run = fresh();
        assert.equal(infilExtract({ ...run, hasLedger: true, spotted: 2 }, 0).ok && (infilExtract({ ...run, hasLedger: true, spotted: 2 }, 0) as { run: Infiltration }).run.rating, 'quiet');
        assert.equal((infilExtract({ ...run, hasLedger: true, fights: 1 }, 0) as { run: Infiltration }).run.rating, 'loud');
    });

    it('is called off when its time runs out, and can be walked away from', () => {
        const run = fresh();
        assert.equal(infilTimedOut(run, 1_000 + INFIL_TIME_MS - 1), run);
        assert.equal(infilTimedOut(run, 1_000 + INFIL_TIME_MS).status, 'failed');
        const left = infilAbandon(run, 2_000);
        assert.ok(left.ok);
        assert.equal(left.run.status, 'abandoned');
        assert.equal(infilAbandon(left.run, 3_000).ok, false);
    });

    it('shows the player only the sentries in view, and forecasts each step from those alone', () => {
        const layout = infilLayout(ids[0]!);
        const run = fresh();
        const view = infiltrationView(run, 1000, 1_000);
        // From the way in, the other rooms' sentries are out of view.
        assert.equal(view.guards.length, 0);
        assert.equal(JSON.stringify(view).includes('"lanes"'), false);
        assert.deepEqual(view.sites.map((site) => site.kind), ['exit']);
        assert.equal(view.moves.wait, 'safe');
        assert.equal(view.canExtract, false);
        const lane = roundOf();
        const near = alone({ ...run, pos: lane[3]! }, 0, lane[1]!, 0);
        const watched = infiltrationView({ ...near, guards: near.guards.map((guard) => guard.id === 0 ? { ...guard, mode: 'lured' as const, target: lane[2]!, left: 5 } : guard) }, 1000, 1_000);
        assert.equal(watched.guards.length, 1);
        assert.equal(watched.moves.wait, 'seen');
        assert.equal(watched.moves.west, 'caught');
        assert.equal(watched.pay.ghost, infilRyo('ghost', false, 1000));
    });
});

describe('what only the server knows', () => {
    const KEY = 'c0ffee00c0ffee00c0ffee00c0ffee00';
    const keyed = (id: string, key: string) => {
        const entered = infilEnter(newInfiltration({ id, village: VILLAGE, now: 1_000, key })!, 1_000);
        assert.ok(entered.ok);
        return entered.run;
    };

    it('leaves the key out of what the player is sent', () => {
        assert.equal(JSON.stringify(infiltrationView(keyed(ids[0]!, KEY), 1_000, 1_000)).includes(KEY), false);
    });

    it('deals the key room and the sentries from the key, not from the id', () => {
        const keys = Array.from({ length: 24 }, (_, n) => `${KEY}${n}`);
        assert.equal(new Set(keys.map((key) => infilLayout(ids[0]!, key).key)).size, 2);
        assert.ok(new Set(keys.map((key) => keyed(ids[0]!, key).guards.map((guard) => guard.pos).join())).size > 6);
    });

    it('has two dozen floor plans, so one job is not the last one over again', () => {
        const plans = new Set(Array.from({ length: 300 }, (_, n) => { const { floor, exit } = infilLayout(`plan${n}`); return `${exit}:${floor.tiles.map((tile) => tile.kind === 'wall' ? 1 : 0).join('')}`; }));
        assert.equal(plans.size, 24);
    });

    it('draws the same walls and clutter for the browser, which has only the id', () => {
        for (const id of ids) for (const key of [KEY, `${KEY}1`, `${KEY}2`]) {
            const server = infilLayout(id, key), browser = infilLayout(id);
            assert.deepEqual(browser.features, server.features);
            assert.deepEqual(browser.floor.tiles, server.floor.tiles);
        }
    });

    it('still has an unseen way through, without a stone, wherever the sentries start', () => {
        for (const [n, id] of ids.slice(0, 12).entries()) for (const key of [`${KEY}${n}a`, `${KEY}${n}b`]) {
            assert.ok(infilGhostRoute(keyed(id, key)), `no unseen route through ${id} with ${key}`);
        }
    });
});
