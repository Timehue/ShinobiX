import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { _makeMemoryKv } from '../_storage.js';
import type { TowerKv, TowerLock } from '../towers/_tower-store.js';
import {
    activeTowerPartyForPlayer,
    createTowerParty,
    inviteTowerPartyMember,
    joinTowerParty,
    prepareTowerPartyLaunch,
    activateTowerPartyLaunch,
    setTowerPartyReady,
    towerPartyKey,
    type StoredTowerParty,
} from '../towers/_party.js';
import {
    CATACOMBS_FLOOR_DEPTH,
    CATACOMBS_RUN_MS,
    CATACOMBS_RUNS_PER_DAY,
    CATACOMBS_CHESTS_PER_FLOOR,
    catacombsBoard,
    catacombsFloor,
    catacombsFloors,
    catacombsStairArrival,
    CATACOMBS_STAIRS_PER_FLOOR,
} from '../../shared/catacombs.js';
import { CATACOMBS_BOSSES_PER_FLOOR, catacombsBossTiles } from '../../shared/catacombs-boss.js';
import { CATACOMBS_PARTY_BINDING, catacombsPartyDeps, catacombsPartyKeyFor, catacombsPartyView } from './_party.js';
import {
    catacombsActiveKey,
    catacombsMemberKey,
    catacombsRunView,
    catacombsRunsToday,
    createCatacombsRun,
    leaveCatacombsRun,
    listOpenCatacombsRuns,
    loadCatacombsMember,
    loadCatacombsRun,
    releaseCatacombsDay,
    reserveCatacombsDay,
    stepCatacombsMember,
    takeCatacombsStairs,
    type CatacombsDeps,
    type CatacombsMemberRow,
    type CatacombsRun,
} from './_run.js';

// Party rooms use their own memory store below; player blocks are read from the global one.
process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
import { loadLiveCatacombsRun, settleCatacombsRun, sweepCatacombsRuns } from './_settle.js';

const RUN_ID = `tower-${'a'.repeat(32)}`;
const SEED = 'catacombs-test-seed';

function world(start = Date.UTC(2026, 11, 3, 12)) {
    const kv = _makeMemoryKv() as unknown as TowerKv;
    const locked: string[] = [];
    const lock: TowerLock = async (key, fn) => { locked.push(key); return fn(); };
    const clock = { now: start };
    const deps: CatacombsDeps = { kv, lock, now: () => clock.now };
    return { kv, lock, locked, clock, deps };
}

const members = [{ slug: 'aya', displayName: 'Aya' }, { slug: 'ben', displayName: 'Ben' }, { slug: 'cho', displayName: 'Cho' }];

/** Walk a member along a breadth-first path to a tile of their current floor. */
async function walkTo(run: CatacombsRun, slug: string, target: number, deps: CatacombsDeps): Promise<void> {
    const member = (await loadCatacombsMember(run.id, slug, deps))!;
    const floor = run.floors[String(member.floor)];
    const start = member.y * floor.width + member.x;
    const from = new Map<number, number>([[start, -1]]);
    const queue = [start];
    while (queue.length && !from.has(target)) {
        const current = queue.shift()!;
        const x = current % floor.width, y = Math.floor(current / floor.width);
        for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= floor.width || ny >= floor.height) continue;
            const next = ny * floor.width + nx;
            if (floor.walkable[next] !== '1' || from.has(next)) continue;
            from.set(next, current);
            queue.push(next);
        }
    }
    assert.ok(from.has(target), 'the target is reachable');
    const path: number[] = [];
    for (let at = target; at !== start; at = from.get(at)!) path.unshift(at);
    let here = start;
    for (const [index, next] of path.entries()) {
        const result = await stepCatacombsMember(run, slug, {
            requestId: `walk-${slug}-${member.floor}-${index}-${next}`,
            floor: member.floor,
            from: { x: here % floor.width, y: Math.floor(here / floor.width) },
            to: { x: next % floor.width, y: Math.floor(next / floor.width) },
        }, deps);
        assert.equal(result.ok, true);
        here = next;
    }
}

describe('Catacombs floors', () => {
    it('draws the same floors for the same seed, with a stair up and a stair down', () => {
        for (let floor = 1; floor <= CATACOMBS_FLOOR_DEPTH; floor += 1) {
            const a = catacombsFloor(SEED, floor), b = catacombsFloor(SEED, floor);
            assert.deepEqual(a, b);
            assert.equal(a.walkable.length, a.width * a.height);
            assert.equal(a.walkable[a.spawn.y * a.width + a.spawn.x], '1');
            for (const stair of [...a.ups, ...a.downs]) assert.equal(a.walkable[stair], '1');
        }
        assert.notEqual(catacombsFloor(SEED, 1).walkable, catacombsFloor('another-seed', 1).walkable);
    });

    it('gives every floor several ways down, each with its own way back', () => {
        for (const seed of [SEED, 'another-seed', 'seed-3', 'seed-4', 'seed-5', 'seed-6', 'seed-7', 'seed-8']) {
            const floors = catacombsFloors(seed);
            for (let floor = 1; floor <= CATACOMBS_FLOOR_DEPTH; floor += 1) {
                const here = floors[String(floor)];
                const all = [...here.downs, ...here.ups];
                assert.equal(new Set(all).size, all.length, 'no tile is two stairs');
                assert.equal(here.ups.length, floor === 1 ? 1 : CATACOMBS_STAIRS_PER_FLOOR, `${seed} floor ${floor} ups`);
                if (floor === CATACOMBS_FLOOR_DEPTH) { assert.deepEqual(here.downs, [], 'the deepest floor has no stair down'); continue; }
                assert.equal(here.downs.length, CATACOMBS_STAIRS_PER_FLOOR, `${seed} floor ${floor} downs`);
                const below = floors[String(floor + 1)];
                const landings = here.downs.map((stair) => catacombsStairArrival(here, below, stair, 'down'));
                assert.deepEqual(landings, below.ups, 'each stair down has its own landing');
                assert.deepEqual(below.ups.map((stair) => catacombsStairArrival(below, here, stair, 'up')), here.downs, 'and leads back');
            }
        }
    });

    it('keeps up to two chests and one Keeper a floor, never on a boss, a stair or the way in', () => {
        let chests = 0, keepers = 0;
        for (const seed of [SEED, 'another-seed', 'seed-3', 'seed-4', 'seed-5', 'seed-6', 'seed-7', 'seed-8']) {
            for (let floor = 1; floor <= CATACOMBS_FLOOR_DEPTH; floor += 1) {
                const board = catacombsBoard(seed, floor);
                const here = catacombsFloor(seed, floor);
                const kept = [...here.chests!, ...here.keepers!];
                const taken = [here.spawn.y * here.width + here.spawn.x, ...here.ups, ...here.downs, ...catacombsBossTiles(board, CATACOMBS_BOSSES_PER_FLOOR)];
                assert.ok(here.chests!.length <= CATACOMBS_CHESTS_PER_FLOOR && here.keepers!.length <= 1, `${seed} floor ${floor} counts`);
                assert.deepEqual(here.chests, [...here.chests!].sort((a, b) => a - b), 'lowest tile first');
                assert.equal(new Set(kept).size, kept.length, 'no tile is two things');
                for (const tile of kept) {
                    assert.equal(here.walkable[tile], '1', `${seed} floor ${floor} tile ${tile} is open floor`);
                    assert.equal(taken.includes(tile), false, `${seed} floor ${floor} tile ${tile} is free`);
                }
                const gap = (a: number, b: number) => Math.abs(a % here.width - b % here.width) + Math.abs(Math.floor(a / here.width) - Math.floor(b / here.width));
                kept.forEach((tile, at) => {
                    // Open room floor on every side and two tiles up, so the painted wall never covers a prop.
                    for (const near of [tile - 1, tile + 1, tile + here.width, tile - here.width, tile - 2 * here.width]) {
                        assert.equal(board.tiles[near]!.terrain, 'room_floor', `${seed} floor ${floor} tile ${tile} is clear of the wall`);
                    }
                    for (const other of [...taken, ...kept.slice(at + 1)]) assert.ok(gap(tile, other) >= 2, `${seed} floor ${floor} tile ${tile} stands apart`);
                });
                chests += here.chests!.length;
                keepers += here.keepers!.length;
            }
        }
        // The Catacombs places its own, so a floor is short only when it has no open room tile left.
        assert.ok(chests >= 8 * CATACOMBS_FLOOR_DEPTH * CATACOMBS_CHESTS_PER_FLOOR - 4, `only ${chests} chests`);
        assert.ok(keepers >= 8 * CATACOMBS_FLOOR_DEPTH - 4, `only ${keepers} Keepers`);
    });
});

describe('Catacombs daily limit', () => {
    it('allows two runs a UTC day and counts a retried start once', async () => {
        const { deps, clock } = world();
        assert.equal(await reserveCatacombsDay('aya', 'run-1', deps), true);
        assert.equal(await reserveCatacombsDay('aya', 'run-1', deps), true);
        assert.equal(await catacombsRunsToday('aya', deps), 1);
        assert.equal(await reserveCatacombsDay('aya', 'run-2', deps), true);
        assert.equal(await reserveCatacombsDay('aya', 'run-3', deps), false);
        assert.equal(await catacombsRunsToday('aya', deps), CATACOMBS_RUNS_PER_DAY);
        // A failed start gives the run back.
        await releaseCatacombsDay('aya', 'run-2', clock.now, deps);
        assert.equal(await reserveCatacombsDay('aya', 'run-3', deps), true);
        // The next UTC day starts again from nothing.
        clock.now += 24 * 60 * 60_000;
        assert.equal(await catacombsRunsToday('aya', deps), 0);
        assert.equal(await reserveCatacombsDay('aya', 'run-4', deps), true);
    });
});

describe('Catacombs run', () => {
    it('seals endsAt at start and puts every member on floor 1', async () => {
        const { deps, clock, kv } = world();
        const run = await createCatacombsRun({ runId: RUN_ID, partyId: 'p', members, seed: SEED }, deps);
        assert.equal(run.endsAt, clock.now + CATACOMBS_RUN_MS);
        assert.equal(Object.keys(run.floors).length, CATACOMBS_FLOOR_DEPTH);
        for (const member of members) {
            assert.equal(await kv.get(catacombsActiveKey(member.slug)), RUN_ID);
            const row = (await loadCatacombsMember(RUN_ID, member.slug, deps))!;
            assert.deepEqual([row.floor, row.x, row.y], [1, run.floors['1'].spawn.x, run.floors['1'].spawn.y]);
        }
        assert.deepEqual(await listOpenCatacombsRuns(deps), [{ id: RUN_ID, endsAt: run.endsAt }]);
        // A retried start returns the same run and does not move the timer.
        clock.now += 60_000;
        const again = await createCatacombsRun({ runId: RUN_ID, partyId: 'p', members }, deps);
        assert.equal(again.endsAt, run.endsAt);
        assert.equal(again.seed, SEED);
    });

    it('accepts one-tile steps onto open floor and refuses everything else', async () => {
        const { deps } = world();
        const run = await createCatacombsRun({ runId: RUN_ID, partyId: 'p', members, seed: SEED }, deps);
        const floor = run.floors['1'];
        const { x, y } = floor.spawn;
        const open = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
            .map(([dx, dy]) => ({ x: x + dx, y: y + dy }))
            .find((to) => floor.walkable[to.y * floor.width + to.x] === '1')!;
        const wall = [...floor.walkable].findIndex((cell) => cell === '0');

        const farAway = await stepCatacombsMember(run, 'aya', { requestId: 'req-far-0001', floor: 1, from: { x, y }, to: { x: x + 2, y } }, deps);
        assert.equal(farAway.ok, false);
        const intoWall = await stepCatacombsMember(run, 'aya', {
            requestId: 'req-wall-001', floor: 1,
            from: { x: (wall % floor.width) - 1, y: Math.floor(wall / floor.width) }, to: { x: wall % floor.width, y: Math.floor(wall / floor.width) },
        }, deps);
        assert.equal(intoWall.ok, false, 'a forged origin beside a wall is refused');
        const wrongFloor = await stepCatacombsMember(run, 'aya', { requestId: 'req-floor-01', floor: 2, from: { x, y }, to: open }, deps);
        assert.ok(!wrongFloor.ok && wrongFloor.code === 'wrong-floor');

        const ok = await stepCatacombsMember(run, 'aya', { requestId: 'req-step-001', floor: 1, from: { x, y }, to: open }, deps);
        assert.ok(ok.ok && !ok.replayed);
        assert.deepEqual([ok.member.x, ok.member.y, ok.member.stepVersion], [open.x, open.y, 1]);
        // The same request again is a replay, not a second step.
        const replay = await stepCatacombsMember(run, 'aya', { requestId: 'req-step-001', floor: 1, from: { x, y }, to: open }, deps);
        assert.ok(replay.ok && replay.replayed && replay.member.stepVersion === 1);
        // A stale origin reports where the member really is.
        const stale = await stepCatacombsMember(run, 'aya', { requestId: 'req-stale-01', floor: 1, from: { x, y }, to: open }, deps);
        assert.ok(!stale.ok && stale.code === 'stale-origin' && stale.member?.x === open.x);
    });

    it('locks only the stepping member, never the party row or a teammate', async () => {
        const { deps, locked } = world();
        const run = await createCatacombsRun({ runId: RUN_ID, partyId: 'p', members, seed: SEED }, deps);
        const floor = run.floors['1'];
        locked.length = 0;
        await walkTo(run, 'aya', floor.downs[0], deps);
        assert.ok(locked.length > 0);
        assert.ok(locked.every((key) => key === catacombsMemberKey(RUN_ID, 'aya')), `unexpected locks: ${[...new Set(locked)].join(', ')}`);
    });

    it('takes the stairs down and back up, and keeps each floor as the party left it', async () => {
        const { deps } = world();
        const run = await createCatacombsRun({ runId: RUN_ID, partyId: 'p', members, seed: SEED }, deps);
        const first = run.floors['1'], second = run.floors['2'];

        const early = await takeCatacombsStairs(run, 'aya', { requestId: 'req-early-01', direction: 'down' }, deps);
        assert.ok(!early.ok && early.code === 'no-stairs', 'the stairs work only from the stair tile');

        // Aya takes the last stair down and lands on the last stair up of floor 2.
        const last = first.downs.length - 1;
        await walkTo(run, 'aya', first.downs[last], deps);
        const down = await takeCatacombsStairs(run, 'aya', { requestId: 'req-down-001', direction: 'down' }, deps);
        assert.ok(down.ok);
        assert.deepEqual([down.member.floor, down.member.y * second.width + down.member.x], [2, second.ups[last]]);

        // She crosses floor 2 and comes back up by another stair, onto its own stair down.
        await walkTo(run, 'aya', second.ups[0], deps);
        const up = await takeCatacombsStairs(run, 'aya', { requestId: 'req-up-00001', direction: 'up' }, deps);
        assert.ok(up.ok);
        assert.equal(up.member.floor, 1);
        assert.equal(up.member.y * first.width + up.member.x, first.downs[0], 'going up arrives on the matching stair down');

        // Ben stayed on floor 1: the party is split across floors, and floor 1
        // still shows everything Aya walked before she left it.
        const view = await catacombsRunView(run, 'ben', deps);
        assert.equal(view.you?.floor, 1);
        assert.equal(view.visited['1'][first.downs[last]], '1');
        assert.equal(view.visited['2'][second.ups[0]], '1');
        assert.equal(view.members.find((member) => member.slug === 'aya')?.floor, 1);

        // Floor 1's stair up is the way out, and the deepest floor has no way down.
        await walkTo(run, 'ben', first.ups[0], deps);
        const out = await takeCatacombsStairs(run, 'ben', { requestId: 'req-out-0001', direction: 'up' }, deps);
        assert.ok(!out.ok && out.code === 'no-floor');
    });

    it('ends at endsAt: a late step finds no live run, and the run is settled', async () => {
        const { deps, clock, kv } = world();
        const run = await createCatacombsRun({ runId: RUN_ID, partyId: 'p', members, seed: SEED }, deps);
        clock.now = run.endsAt - 1;
        assert.ok(await loadLiveCatacombsRun(RUN_ID, deps));
        clock.now = run.endsAt;
        assert.equal(await loadLiveCatacombsRun(RUN_ID, deps), null);
        const settled = (await loadCatacombsRun(RUN_ID, deps))!;
        assert.deepEqual([settled.status, settled.settleReason], ['settled', 'time']);
        assert.equal(settled.endsAt, run.endsAt);
        for (const member of members) assert.equal(await kv.get(catacombsActiveKey(member.slug)), null);
        assert.deepEqual(await listOpenCatacombsRuns(deps), []);
    });

    it('is swept when nobody comes back to close it', async () => {
        const { deps, clock } = world();
        const run = await createCatacombsRun({ runId: RUN_ID, partyId: 'p', members, seed: SEED }, deps);
        assert.deepEqual((await sweepCatacombsRuns(deps)).settled, [], 'a live run is left alone');
        clock.now = run.endsAt + 1;
        assert.deepEqual((await sweepCatacombsRuns(deps)).settled, [RUN_ID]);
        assert.equal((await loadCatacombsRun(RUN_ID, deps))!.status, 'settled');
        assert.deepEqual(await sweepCatacombsRuns(deps), { open: 0, settled: [], failures: [] });
    });

    it('closes early once every member has left, and a member who left cannot move', async () => {
        const { deps } = world();
        const run = await createCatacombsRun({ runId: RUN_ID, partyId: 'p', members, seed: SEED }, deps);
        assert.equal(await leaveCatacombsRun(run, 'aya', deps), false);
        const floor = run.floors['1'];
        const gone = await stepCatacombsMember(run, 'aya', { requestId: 'req-gone-001', floor: 1, from: floor.spawn, to: { x: floor.spawn.x + 1, y: floor.spawn.y } }, deps);
        assert.ok(!gone.ok && gone.code === 'left-run');
        assert.equal(await leaveCatacombsRun(run, 'ben', deps), false);
        assert.equal(await leaveCatacombsRun(run, 'cho', deps), true);
        const settled = await settleCatacombsRun(RUN_ID, 'left', deps);
        assert.deepEqual([settled?.status, settled?.settleReason], ['settled', 'left']);
        // Settling twice changes nothing.
        assert.equal((await settleCatacombsRun(RUN_ID, 'time', deps))?.settleReason, 'left');
    });
});

describe('Catacombs party (the Tower ready room under its own keys)', () => {
    const request = (n: number) => `request-${String(n).padStart(4, '0')}`;

    async function formParty(deps: CatacombsDeps, names: string[]) {
        const party = catacombsPartyDeps(deps);
        const created = await createTowerParty({ hostSlug: names[0], binding: CATACOMBS_PARTY_BINDING }, party);
        assert.ok(created.ok);
        let current = created.party;
        let n = 0;
        for (const name of names.slice(1)) {
            const joined = await joinTowerParty({ actor: name, partyId: current.id, requestId: request(n += 1), expectedVersion: current.version, fingerprint: `join-${name}` }, party);
            assert.ok(joined.ok, joined.ok ? '' : joined.error);
            current = joined.party;
        }
        for (const name of names) {
            const ready = await setTowerPartyReady({ partyId: current.id, actor: name, ready: true, requestId: request(n += 1), expectedVersion: current.version, fingerprint: `ready-${name}` }, party);
            assert.ok(ready.ok);
            current = ready.party;
        }
        return { party, current };
    }

    it('keeps its rooms apart from Tower rooms', async () => {
        const { deps, kv } = world();
        const { party, current } = await formParty(deps, ['aya', 'ben']);
        assert.equal(await kv.get(towerPartyKey(current.id)), null, 'nothing is written under the Tower key');
        assert.ok(await kv.get<StoredTowerParty>(catacombsPartyKeyFor(towerPartyKey(current.id))));
        assert.equal(await activeTowerPartyForPlayer('aya', { kv, lock: deps.lock, now: deps.now }), null, 'the Tower does not see the room');
        assert.equal((await activeTowerPartyForPlayer('aya', party))?.id, current.id);
    });

    it('holds three members at most, and needs two who are all ready', async () => {
        const { deps } = world();
        const solo = await formParty(deps, ['aya']);
        assert.equal(catacombsPartyView(solo.current).canStart, false, 'one member cannot start');
        const lone = await prepareTowerPartyLaunch({ partyId: solo.current.id, hostSlug: 'aya', requestId: request(90), expectedVersion: solo.current.version, binding: CATACOMBS_PARTY_BINDING, enforceStartCap: false }, solo.party);
        assert.ok(!lone.ok && lone.code === 'invalid-size');

        const other = world();
        const { party, current } = await formParty(other.deps, ['aya', 'ben', 'cho']);
        assert.equal(catacombsPartyView(current).canStart, true);
        const fourth = await joinTowerParty({ actor: 'dan', partyId: current.id, requestId: request(91), expectedVersion: current.version, fingerprint: 'join-dan' }, party);
        assert.ok(!fourth.ok && fourth.code === 'party-full');
        const invite = await inviteTowerPartyMember({ partyId: current.id, actor: 'aya', target: 'dan', requestId: request(92), expectedVersion: current.version, fingerprint: 'invite-dan' }, party);
        assert.ok(!invite.ok && invite.code === 'party-full');
    });

    it('refuses to start while a member is not ready', async () => {
        const { deps } = world();
        const { party, current } = await formParty(deps, ['aya', 'ben']);
        const unready = await setTowerPartyReady({ partyId: current.id, actor: 'ben', ready: false, requestId: request(93), expectedVersion: current.version, fingerprint: 'unready-ben' }, party);
        assert.ok(unready.ok);
        const launch = await prepareTowerPartyLaunch({ partyId: current.id, hostSlug: 'aya', requestId: request(94), expectedVersion: unready.party.version, binding: CATACOMBS_PARTY_BINDING, enforceStartCap: false }, party);
        assert.ok(!launch.ok && launch.code === 'not-ready');
    });

    it('launches a run and is closed when the run settles', async () => {
        const { deps, clock } = world();
        const { party, current } = await formParty(deps, ['aya', 'ben']);
        const launch = await prepareTowerPartyLaunch({ partyId: current.id, hostSlug: 'aya', requestId: request(95), expectedVersion: current.version, binding: CATACOMBS_PARTY_BINDING, enforceStartCap: false }, party);
        assert.ok(launch.ok);
        const runId = launch.party.launch!.runId;
        const run = await createCatacombsRun({ runId, partyId: current.id, members: members.slice(0, 2), seed: SEED }, deps);
        await activateTowerPartyLaunch(current.id, request(95), runId, party);
        assert.equal(catacombsPartyView((await activeTowerPartyForPlayer('ben', party))!).runId, runId);

        clock.now = run.endsAt;
        await sweepCatacombsRuns(deps);
        assert.equal(await activeTowerPartyForPlayer('aya', party), null, 'the members are free to form the next party');
        const next = await createTowerParty({ hostSlug: 'ben', binding: CATACOMBS_PARTY_BINDING }, party);
        assert.ok(next.ok && !next.replayed);
    });

    it('is closed by its own repair when the run was settled without it', async () => {
        const { deps, kv } = world();
        const { party, current } = await formParty(deps, ['aya', 'ben']);
        const launch = await prepareTowerPartyLaunch({ partyId: current.id, hostSlug: 'aya', requestId: request(96), expectedVersion: current.version, binding: CATACOMBS_PARTY_BINDING, enforceStartCap: false }, party);
        assert.ok(launch.ok);
        const runId = launch.party.launch!.runId;
        const run = await createCatacombsRun({ runId, partyId: current.id, members: members.slice(0, 2), seed: SEED }, deps);
        await activateTowerPartyLaunch(current.id, request(96), runId, party);
        await kv.set(`catacombs-run:${runId}`, { ...run, status: 'settled' });
        assert.equal(await activeTowerPartyForPlayer('aya', party), null);
    });
});

describe('Catacombs member rows', () => {
    it('keep each member\'s position on their own row', async () => {
        const { deps, kv } = world();
        const run = await createCatacombsRun({ runId: RUN_ID, partyId: 'p', members, seed: SEED }, deps);
        await walkTo(run, 'aya', run.floors['1'].downs[0], deps);
        const ben = await kv.get<CatacombsMemberRow>(catacombsMemberKey(RUN_ID, 'ben'));
        assert.equal(ben?.stepVersion, 0);
        assert.deepEqual(await kv.get<CatacombsRun>(`catacombs-run:${RUN_ID}`), run, 'steps never write the party row');
    });
});
