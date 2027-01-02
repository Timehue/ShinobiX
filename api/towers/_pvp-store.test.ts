import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { _makeMemoryKv } from '../_storage.js';
import type { TowerKv, TowerLock } from './_tower-store.js';
import { battleLockKey, TOWER_BATTLE_PUBLICATION_GRACE_MS } from './_battle-lease.js';
import {
    TOWER_PVP_QUEUE_TTL,
    TOWER_PVP_QUEUE_KEY,
    joinTowerPvpQueue,
    leaveTowerPvp,
    readTowerPvpMatch,
    readTowerPvpQueue,
    setTowerPvpReady,
    towerPvpMatchKey,
    towerPvpPlayerKey,
    towerPvpPresence,
    type TowerPvpStoreDeps,
} from './_pvp-store.js';
import { towerPvpState } from './_pvp-lifecycle.js';
import { TOWER_PVP_READY_MS, type TowerPvpFighterSeed } from './_pvp-session.js';

const NOW = 1_800_000_000_000;
const MATCH_ID = `tpvp-${'b'.repeat(32)}`;

/**
 * What a Postgres jsonb read hands back: the JSON form, with every object's keys
 * in jsonb order (shorter keys first, then bytewise) rather than insertion order.
 */
function postgresRead(value: unknown): unknown {
    const order = (entry: unknown): unknown => {
        if (Array.isArray(entry)) return entry.map(order);
        if (!entry || typeof entry !== 'object') return entry;
        return Object.fromEntries(Object.entries(entry)
            .sort(([a], [b]) => Buffer.byteLength(a) - Buffer.byteLength(b) || Buffer.compare(Buffer.from(a), Buffer.from(b)))
            .map(([key, child]) => [key, order(child)]));
    };
    return value === null ? null : order(JSON.parse(JSON.stringify(value)));
}

/** A store whose reads come back in jsonb key order and whose `lose` write commits, then throws once. */
function lossyPostgresKv(lose: (key: string) => boolean): { kv: TowerKv; dropped: () => boolean } {
    const base = _makeMemoryKv() as unknown as TowerKv;
    let dropped = false;
    const kv: TowerKv = {
        ...base,
        get: (async (key: string) => postgresRead(await base.get(key))) as TowerKv['get'],
        set: async (key, value, options) => {
            const result = await base.set(key, value, options);
            if (!dropped && lose(key)) {
                dropped = true;
                throw new Error('lost acknowledgement');
            }
            return result;
        },
    };
    return { kv, dropped: () => dropped };
}

function keyedLock(): TowerLock {
    const tails = new Map<string, Promise<void>>();
    return async <T>(key: string, fn: () => Promise<T>): Promise<T> => {
        const prior = tails.get(key) ?? Promise.resolve();
        let release = () => {};
        const hold = new Promise<void>(resolve => { release = resolve; });
        const tail = prior.then(() => hold);
        tails.set(key, tail);
        await prior;
        try { return await fn(); }
        finally {
            release();
            if (tails.get(key) === tail) tails.delete(key);
        }
    };
}

function fighter(slug: string, skill: number): TowerPvpFighterSeed {
    return {
        slug,
        displayName: slug.toUpperCase(),
        skill,
        character: {
            name: slug,
            level: 30,
            specialty: 'Taijutsu',
            maxHp: 1_000,
            maxChakra: 100,
            maxStamina: 100,
            stats: { strength: 200, speed: 160, defense: 140 },
            jutsu: [],
            pvpItems: [],
        },
    };
}

const roster = [fighter('alpha', 400), fighter('bravo', 300), fighter('charlie', 200), fighter('delta', 100)];
const request = (slug: string, suffix = '') => `queue-request-${slug}-${suffix || '0001'}`;

function setup(kvInput?: TowerKv): TowerPvpStoreDeps & { kv: TowerKv; clock: { now: number } } {
    const kv = kvInput ?? _makeMemoryKv() as unknown as TowerKv;
    const clock = { now: NOW };
    return {
        kv,
        clock,
        lock: keyedLock(),
        now: () => clock.now,
        id: () => MATCH_ID,
        seed: () => 12345,
        loadFighter: async slug => roster.find(entry => entry.slug === slug) ?? null,
    };
}

async function joinFour(deps: TowerPvpStoreDeps) {
    const results = [];
    for (const seed of roster) results.push(await joinTowerPvpQueue({ fighter: seed, requestId: request(seed.slug) }, deps));
    return results;
}

describe('Tower MPvP queue and ready coordinator', () => {
    it('drops only the knocked-out and still-admitted seats at the exact recovery boundary', async () => {
        const deps = setup();
        const getFighter = deps.loadFighter!;
        deps.loadFighter = async slug => {
            const seed = (await getFighter(slug))!;
            const status = slug === 'alpha' ? { hp: 0 }
                : slug === 'bravo' ? { hp: 1, hospitalizedUntil: NOW + 1 }
                    : { hp: 1, hospitalizedUntil: NOW };
            return { ...seed, character: { ...seed.character, ...status } };
        };
        const joined = await joinFour(deps);
        assert.equal(joined[3]?.presence.state, 'queued');
        assert.deepEqual((await readTowerPvpQueue(deps)).map(row => row.slug), ['charlie', 'delta']);
        assert.equal(await readTowerPvpMatch(MATCH_ID, deps), null);
        for (const seed of roster) assert.equal(await deps.kv.get(battleLockKey(seed.slug)), null);
        deps.loadFighter = getFighter;
        for (const seed of roster.slice(0, 2)) {
            await joinTowerPvpQueue({ fighter: seed, requestId: request(seed.slug, 'recovered') }, deps);
        }
        assert.equal((await readTowerPvpMatch(MATCH_ID, deps))?.roster.length, 4);
    });

    it('publishes one exact 2v2 match and recoverable player pointers/leases', async () => {
        const deps = setup();
        const joined = await joinFour(deps);
        assert.deepEqual(joined.slice(0, 3).map(result => result.presence.state), ['queued', 'queued', 'queued']);
        assert.equal(joined[3]?.presence.state, 'matched');
        assert.deepEqual(await readTowerPvpQueue(deps), []);
        const match = await readTowerPvpMatch(MATCH_ID, deps);
        assert.ok(match);
        assert.equal(match.roster.length, 4);
        for (const seed of roster) {
            const pointer = await deps.kv.get<{ state: string; matchId: string }>(towerPvpPlayerKey(seed.slug));
            assert.deepEqual(pointer, { state: 'match', matchId: MATCH_ID });
            const lease = await deps.kv.get<{ battleId: string; meta: { mode?: string } }>(battleLockKey(seed.slug));
            assert.equal(lease?.battleId, MATCH_ID);
            assert.equal(lease?.meta.mode, 'mpvp');
            assert.equal((await towerPvpPresence(seed.slug, deps)).state, 'matched');
        }
    });

    it('recovers a lost player pointer from the exact MPvP battle lease', async () => {
        const deps = setup();
        await joinFour(deps);
        await deps.kv.del(towerPvpPlayerKey('charlie'));
        const recovered = await towerPvpPresence('charlie', deps);
        assert.equal(recovered.state, 'matched');
        assert.deepEqual(await deps.kv.get(towerPvpPlayerKey('charlie')), { state: 'match', matchId: MATCH_ID });
    });

    for (const rejoin of [false, true]) {
        it(`a delayed lost-pointer lookup cannot undo a ready cancellation${rejoin ? ' and requeue' : ''}`, async () => {
            const deps = setup();
            await joinFour(deps);
            const fighter = roster[0]!;
            const slug = fighter.slug;
            const key = towerPvpPlayerKey(slug);
            const store = deps.kv;
            await store.del(key);
            let delayed = false;
            const pollStore: TowerKv = {
                ...store,
                async get<T>(name: string) {
                    const value = await store.get<T>(name);
                    if (name === towerPvpMatchKey(MATCH_ID) && !delayed) {
                        delayed = true;
                        const left = await leaveTowerPvp({
                            slug, matchId: MATCH_ID, requestId: 'leave-ready-while-reconnecting',
                            expectedVersion: 0, requireBinding: 'public-queue',
                        }, deps);
                        assert.ok(left.ok && left.match?.status === 'cancelled');
                        if (rejoin) {
                            const next = await joinTowerPvpQueue({ fighter, requestId: request(slug, 'next') }, deps);
                            assert.equal(next.presence.state, 'queued');
                        }
                    }
                    return value;
                },
            };
            const recovered = await towerPvpPresence(slug, { ...deps, kv: pollStore });
            assert.ok(delayed);
            const expected = rejoin ? 'queued' : 'idle';
            assert.equal(recovered.state, expected);
            assert.equal((await towerPvpPresence(slug, deps)).state, expected);
            assert.deepEqual(await store.get(key), rejoin ? { state: 'queued', joinedAt: NOW } : null);
        });
    }

    it('replays any original queue command after its matched response is lost', async () => {
        const deps = setup();
        await joinFour(deps);
        const original = await readTowerPvpMatch(MATCH_ID, deps);
        const positions = original!.combat.actors.map(actor => actor.pos);
        await deps.kv.del(towerPvpPlayerKey('alpha'));
        const replay = await joinTowerPvpQueue({ fighter: roster[0]!, requestId: request('alpha') }, deps);
        assert.equal(replay.replayed, true);
        assert.equal(replay.presence.state, 'matched');
        const restored = await readTowerPvpMatch(MATCH_ID, deps);
        assert.deepEqual(restored!.combat.actors.map(actor => actor.pos), positions, 'recovery retains the stored random formation');
        await assert.rejects(
            joinTowerPvpQueue({ fighter: roster[0]!, requestId: request('bravo') }, deps),
            /already-matched/,
            'another fighter’s receipt cannot restore this seat',
        );
        await assert.rejects(
            joinTowerPvpQueue({ fighter: roster[0]!, requestId: request('alpha', 'different') }, deps),
            /already-matched/,
        );
    });

    it('recovers each matching join when different players use the same request ID', async () => {
        const deps = setup();
        const requestId = 'queue-local-selection-0001';
        for (const seed of roster) await joinTowerPvpQueue({ fighter: seed, requestId }, deps);
        const before = await readTowerPvpMatch(MATCH_ID, deps);
        assert.equal(before?.status, 'ready');
        for (const seed of roster) {
            await deps.kv.del(towerPvpPlayerKey(seed.slug));
            const result = await joinTowerPvpQueue({ fighter: seed, requestId }, deps);
            assert.equal(result.replayed, true, seed.slug);
            assert.equal(result.presence.match?.matchId, MATCH_ID);
            assert.equal((await towerPvpPresence(seed.slug, deps)).state, 'matched');
            await assert.rejects(joinTowerPvpQueue({ fighter: seed, requestId: request(seed.slug) }, deps), /already-matched/);
        }
        assert.deepEqual(await readTowerPvpMatch(MATCH_ID, deps), before);
    });

    it('releases a confirmed-missing MPvP publication lease after grace', async () => {
        const deps = setup();
        await deps.kv.set(battleLockKey('alpha'), {
            battleId: MATCH_ID,
            kind: 'battleTowers',
            screen: 'battleTowers',
            startedAt: NOW - TOWER_BATTLE_PUBLICATION_GRACE_MS - 1,
            meta: { runId: MATCH_ID, mode: 'mpvp' },
        });
        assert.equal((await towerPvpPresence('alpha', deps)).state, 'idle');
        assert.equal(await deps.kv.get(battleLockKey('alpha')), null);
    });

    it('makes same-request join a replay and rejects request-ID drift', async () => {
        const deps = setup();
        const first = await joinTowerPvpQueue({ fighter: roster[0]!, requestId: request('alpha') }, deps);
        assert.equal(first.replayed, false);
        const replay = await joinTowerPvpQueue({ fighter: roster[0]!, requestId: request('alpha') }, deps);
        assert.equal(replay.replayed, true);
        await assert.rejects(
            joinTowerPvpQueue({ fighter: roster[0]!, requestId: request('alpha', '0002') }, deps),
            /already-queued/,
        );
    });

    it('never matches an individually expired queue entry kept alive by later joins', async () => {
        const deps = setup();
        const joinedAt = NOW - TOWER_PVP_QUEUE_TTL * 1_000 - 1;
        await deps.kv.set(TOWER_PVP_QUEUE_KEY, [{
            slug: 'alpha', displayName: 'ALPHA', skill: 400, joinedAt, requestId: request('alpha'),
        }], { ex: TOWER_PVP_QUEUE_TTL });
        await deps.kv.set(towerPvpPlayerKey('alpha'), { state: 'queued', joinedAt }, { ex: TOWER_PVP_QUEUE_TTL });
        assert.deepEqual(await readTowerPvpQueue(deps), []);
        assert.equal((await towerPvpPresence('alpha', deps)).state, 'idle');
        assert.equal(await deps.kv.get(towerPvpPlayerKey('alpha')), null);
    });

    it('serializes concurrent joins for one account', async () => {
        const deps = setup();
        const outcomes = await Promise.allSettled([
            joinTowerPvpQueue({ fighter: roster[0]!, requestId: request('alpha', 'left') }, deps),
            joinTowerPvpQueue({ fighter: roster[0]!, requestId: request('alpha', 'right') }, deps),
        ]);
        assert.equal(outcomes.filter(outcome => outcome.status === 'fulfilled').length, 1);
        assert.equal(outcomes.filter(outcome => outcome.status === 'rejected').length, 1);
        assert.equal((await readTowerPvpQueue(deps)).filter(entry => entry.slug === 'alpha').length, 1);
    });

    it('evicts a foreign-battle participant instead of partially claiming a cohort', async () => {
        const deps = setup();
        await deps.kv.set(battleLockKey('bravo'), { kind: 'other-mode', battleId: 'foreign' });
        for (const seed of roster) await joinTowerPvpQueue({ fighter: seed, requestId: request(seed.slug) }, deps);
        assert.equal(await readTowerPvpMatch(MATCH_ID, deps), null);
        assert.deepEqual((await readTowerPvpQueue(deps)).map(entry => entry.slug), ['alpha', 'charlie', 'delta']);
        assert.equal(await deps.kv.get(towerPvpPlayerKey('bravo')), null);
        for (const slug of ['alpha', 'charlie', 'delta']) assert.equal(await deps.kv.get(battleLockKey(slug)), null);
    });

    it('recovers a match publication that committed before its acknowledgement was lost', async () => {
        const base = _makeMemoryKv() as unknown as TowerKv;
        let dropped = false;
        const kv: TowerKv = {
            ...base,
            set: async (key, value, options) => {
                const result = await base.set(key, value, options);
                if (!dropped && key === towerPvpMatchKey(MATCH_ID)) {
                    dropped = true;
                    throw new Error('lost acknowledgement');
                }
                return result;
            },
        };
        const deps = setup(kv);
        await joinFour(deps);
        assert.ok(await readTowerPvpMatch(MATCH_ID, deps));
        assert.deepEqual(await readTowerPvpQueue(deps), []);
        assert.equal(dropped, true);
    });

    it('retires the original queue even if one match pointer cannot be written', async () => {
        const store = _makeMemoryKv() as unknown as TowerKv;
        let rejected = false;
        const deps = setup({
            ...store,
            set: async (key, value, options) => {
                if (!rejected && key === towerPvpPlayerKey('alpha')
                    && (value as { state?: string })?.state === 'match') {
                    rejected = true;
                    return null;
                }
                return store.set(key, value, options);
            },
        });
        const joined = await joinFour(deps);
        assert.ok(rejected);
        assert.equal(joined.at(-1)!.presence.state, 'matched');
        assert.deepEqual(await readTowerPvpQueue(deps), []);
        for (const { slug } of roster) {
            const seat = await towerPvpPresence(slug, deps);
            assert.equal(seat.match?.matchId, MATCH_ID);
            assert.deepEqual(await store.get(towerPvpPlayerKey(slug)), { state: 'match', matchId: MATCH_ID });
        }
    });

    it('recovers a lost publication acknowledgement when Postgres reorders the match keys', async () => {
        // jsonb returns the match with its keys reordered (combat.map comes back
        // as biome, width, height, …), so comparing JSON text judged every landed
        // publication lost: the join failed and all four leases were released.
        const { kv, dropped } = lossyPostgresKv(key => key === towerPvpMatchKey(MATCH_ID));
        const deps = setup(kv);
        await joinFour(deps);
        assert.equal(dropped(), true, 'the publication landed and only its reply was lost');
        assert.ok(await readTowerPvpMatch(MATCH_ID, deps));
        assert.deepEqual(await readTowerPvpQueue(deps), []);
    });

    it('keeps a queue write whose reply was lost when Postgres reorders the entry keys', async () => {
        // A queue entry is written as slug, displayName, skill, joinedAt,
        // requestId; jsonb returns slug, skill, joinedAt, requestId, displayName.
        const { kv, dropped } = lossyPostgresKv(key => key === TOWER_PVP_QUEUE_KEY);
        const deps = setup(kv);
        await joinTowerPvpQueue({ fighter: roster[0]!, requestId: request('alpha') }, deps);
        assert.equal(dropped(), true, 'the queue write landed and only its reply was lost');
        assert.deepEqual((await readTowerPvpQueue(deps)).map(entry => entry.slug), ['alpha']);
    });

    it('releases every lease when match publication definitely fails', async () => {
        const base = _makeMemoryKv() as unknown as TowerKv;
        const kv: TowerKv = {
            ...base,
            set: async (key, value, options) => key === towerPvpMatchKey(MATCH_ID)
                ? null
                : base.set(key, value, options),
        };
        const deps = setup(kv);
        for (const seed of roster.slice(0, 3)) await joinTowerPvpQueue({ fighter: seed, requestId: request(seed.slug) }, deps);
        await assert.rejects(joinTowerPvpQueue({ fighter: roster[3]!, requestId: request('delta') }, deps), /ID collision/);
        for (const seed of roster) assert.equal(await deps.kv.get(battleLockKey(seed.slug)), null);
        assert.equal(await readTowerPvpMatch(MATCH_ID, deps), null);
    });

    it('never overwrites an existing match on an injected ID collision', async () => {
        const deps = setup();
        const sentinel = { sentinel: 'older-match' };
        await deps.kv.set(towerPvpMatchKey(MATCH_ID), sentinel, { ex: 60 });
        for (const seed of roster.slice(0, 3)) await joinTowerPvpQueue({ fighter: seed, requestId: request(seed.slug) }, deps);
        await assert.rejects(joinTowerPvpQueue({ fighter: roster[3]!, requestId: request('delta') }, deps), /ID collision/);
        assert.deepEqual(await deps.kv.get(towerPvpMatchKey(MATCH_ID)), sentinel);
        for (const seed of roster) assert.equal(await deps.kv.get(battleLockKey(seed.slug)), null);
    });

    it('requires monotonic ready versions and activates on the fourth acknowledgement', async () => {
        const deps = setup();
        await joinFour(deps);
        let match = (await readTowerPvpMatch(MATCH_ID, deps))!;
        const stale = await setTowerPvpReady({
            matchId: MATCH_ID, slug: 'alpha', ready: true,
            requestId: 'ready-alpha-stale-0001', expectedVersion: 99,
        }, deps);
        assert.equal(stale.ok, false);
        if (!stale.ok) assert.equal(stale.code, 'stale-version');

        for (const slug of ['alpha', 'delta', 'bravo', 'charlie']) {
            const result = await setTowerPvpReady({
                matchId: MATCH_ID, slug, ready: true,
                requestId: `ready-${slug}-request-1`, expectedVersion: match.version,
            }, deps);
            assert.equal(result.ok, true);
            if (!result.ok || !result.match) assert.fail('ready failed');
            match = result.match;
        }
        assert.equal(match.status, 'active');
        assert.ok(match.roster.every(member => member.ready));
        assert.equal(match.combat.turnQueue.length, 4);
        assert.equal(match.version, 4);
    });

    it('acknowledges a lost ready response by request ID even with a stale version', async () => {
        const deps = setup();
        await joinFour(deps);
        const command = {
            matchId: MATCH_ID, slug: 'alpha', ready: true,
            requestId: 'ready-alpha-replay-001', expectedVersion: 0,
        };
        const first = await setTowerPvpReady(command, deps);
        assert.equal(first.ok, true);
        const replay = await setTowerPvpReady(command, deps);
        assert.equal(replay.ok, true);
        if (replay.ok) assert.equal(replay.replayed, true);
        assert.equal((await readTowerPvpMatch(MATCH_ID, deps))?.version, 1);
    });

    it('cancels an expired ready check and releases all four battle leases', async () => {
        const deps = setup();
        await joinFour(deps);
        deps.clock.now += TOWER_PVP_READY_MS + 1;
        const result = await setTowerPvpReady({
            matchId: MATCH_ID, slug: 'alpha', ready: true,
            requestId: 'ready-alpha-expired-01', expectedVersion: 0,
        }, deps);
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.code, 'ready-timeout');
        assert.equal((await readTowerPvpMatch(MATCH_ID, deps))?.status, 'cancelled');
        for (const seed of roster) assert.equal(await deps.kv.get(battleLockKey(seed.slug)), null);
    });

    for (const binding of [
        { kind: 'ranked-2v2', amberDuoId: 'left', violetDuoId: 'right', amberRating: 1000, violetRating: 1000 },
        { kind: 'clan-war', warId: 'war', challengeId: 'battle', fromClan: 'north', toClan: 'south' },
        { kind: 'tournament', eventId: 'season', bracketMatchId: 'final', endsAt: NOW + 90_000, tieWinner: 'amber' },
    ] as const) {
        it(`keeps a ${binding.kind} battle out of public presence even after refreshing an old lease`, async () => {
            const deps = setup();
            await joinFour(deps);
            const match = { ...(await readTowerPvpMatch(MATCH_ID, deps))!, binding };
            await deps.kv.set(towerPvpMatchKey(MATCH_ID), match);
            assert.ok((await towerPvpState(MATCH_ID, 'alpha', deps)).ok);
            const mode = binding.kind === 'clan-war' ? 'clan-war-mpvp' : binding.kind;
            for (const { slug } of roster) {
                const lease = await deps.kv.get<{ meta: { mode: string } }>(battleLockKey(slug));
                assert.equal(lease?.meta.mode, mode);
                assert.equal((await towerPvpPresence(slug, deps)).state, 'idle');
            }
        });
    }

    it('does not surface or release a private match behind a stale public lease', async () => {
        const deps = setup();
        await joinFour(deps);
        const match = (await readTowerPvpMatch(MATCH_ID, deps))!;
        await deps.kv.set(towerPvpMatchKey(MATCH_ID), { ...match, binding: {
            kind: 'clan-war', warId: 'raid', challengeId: 'bound', fromClan: 'moon', toClan: 'sun',
        } });
        await deps.kv.del(towerPvpPlayerKey('alpha'));
        deps.clock.now += TOWER_BATTLE_PUBLICATION_GRACE_MS + 1;
        assert.equal((await towerPvpPresence('alpha', deps)).state, 'idle');
        assert.ok(await deps.kv.get(battleLockKey('alpha')));
        assert.equal(await deps.kv.get(towerPvpPlayerKey('alpha')), null);
    });

    it('a queue poll during publication cannot erase a new seat', async () => {
        const store = _makeMemoryKv() as unknown as TowerKv;
        const seed = roster[0]!;
        let polled = false;
        const deps = setup({
            ...store,
            set: async (key, value, options) => {
                if (key === TOWER_PVP_QUEUE_KEY && !polled) {
                    polled = true;
                    await towerPvpPresence(seed.slug, deps);
                }
                return store.set(key, value, options);
            },
        });
        const joined = await joinTowerPvpQueue({ fighter: seed, requestId: request(seed.slug) }, deps);
        assert.ok(polled);
        assert.equal(joined.presence.state, 'queued');
        assert.equal((await towerPvpPresence(seed.slug, deps)).state, 'queued');
        assert.equal((await readTowerPvpQueue(deps)).length, 1);
    });

    it('a delayed queue cancel cannot remove a newer seat even within the same millisecond', async () => {
        const deps = setup();
        const seed = roster[0]!;
        const first = request(seed.slug);
        const second = request(seed.slug, 'again');
        await joinTowerPvpQueue({ fighter: seed, requestId: first }, deps);
        const cancel = { slug: seed.slug, requestId: 'leave-queue-before-battle', queueRequestId: first };
        assert.ok((await leaveTowerPvp(cancel, deps)).ok);
        const joined = await joinTowerPvpQueue({ fighter: seed, requestId: second }, deps);
        const stale = await leaveTowerPvp(cancel, deps);
        assert.ok(!stale.ok && stale.status === 409 && stale.code === 'queue-changed');
        assert.ok(joined.presence.state === 'queued');
        assert.equal(joined.presence.queueRequestId, second);
        assert.deepEqual(await towerPvpPresence(seed.slug, deps), joined.presence);
        assert.ok((await leaveTowerPvp({ ...cancel, requestId: 'leave-queue-after-return', queueRequestId: second }, deps)).ok);
        assert.deepEqual(await readTowerPvpQueue(deps), []);
    });

    it('a lost matchmaking pointer can be recovered before the next four-player match', async () => {
        const deps = setup();
        const seed = roster[0]!;
        const joined = await joinTowerPvpQueue({ fighter: seed, requestId: request(seed.slug) }, deps);
        await deps.kv.del(towerPvpPlayerKey(seed.slug));
        assert.deepEqual(await towerPvpPresence(seed.slug, deps), joined.presence);
        assert.equal((await readTowerPvpQueue(deps)).length, 1);
    });

    it('can unqueue and return without leaving a player pointer', async () => {
        const deps = setup();
        const fighter = roster[0]!;
        await joinTowerPvpQueue({ fighter, requestId: request(fighter.slug) }, deps);
        const input = { slug: fighter.slug, requestId: 'leave-queue-before-battle' };
        assert.ok((await leaveTowerPvp(input, deps)).ok);
        assert.ok((await leaveTowerPvp(input, deps)).ok);
        assert.equal((await towerPvpPresence(input.slug, deps)).state, 'idle');
        assert.deepEqual(await readTowerPvpQueue(deps), []);
        const back = await joinTowerPvpQueue({ fighter, requestId: request(fighter.slug, 'return') }, deps);
        assert.equal(back.presence.state, 'queued');
    });

    for (const command of ['leave', 'timeout', 'poll'] as const) {
        it(`can retry ${command} after a failed release without unlocking a newer fight`, async () => {
            const deps = setup();
            await joinFour(deps);
            const match = (await readTowerPvpMatch(MATCH_ID, deps))!;
            const input = { matchId: MATCH_ID, slug: 'alpha', requestId: 'end-ready-again-' + command,
                expectedVersion: match.version, ready: true, requireBinding: 'public-queue' as const };
            const interrupted = { ...deps, release: async () => { throw new Error('storage interrupted'); } };
            if (command !== 'leave') deps.clock.now += TOWER_PVP_READY_MS + 1;
            const send = (arg: TowerPvpStoreDeps) => command === 'leave' ? leaveTowerPvp(input, arg)
                : command === 'timeout' ? setTowerPvpReady(input, arg) : towerPvpState(MATCH_ID, 'alpha', arg);
            await send(interrupted);
            const cancelled = (await readTowerPvpMatch(MATCH_ID, deps))!;
            assert.equal(cancelled.status, 'cancelled');
            assert.ok(await deps.kv.get(battleLockKey('bravo')));
            const other = { battleId: 'fresh-battle', kind: 'mission' };
            await deps.kv.set(battleLockKey('alpha'), other);
            await send(deps);
            assert.deepEqual(await deps.kv.get(battleLockKey('alpha')), other);
            for (const { slug } of roster.slice(1)) assert.equal(await deps.kv.get(battleLockKey(slug)), null);
            assert.equal((await readTowerPvpMatch(MATCH_ID, deps))?.version, cancelled.version);
        });
    }

    it('keeps MPvP state outside the reward-bearing tower session namespace', async () => {
        const deps = setup();
        await joinFour(deps);
        assert.ok(await deps.kv.get(towerPvpMatchKey(MATCH_ID)));
        assert.equal(await deps.kv.get(`tower:${MATCH_ID}`), null);
        assert.equal(await deps.kv.get(TOWER_PVP_QUEUE_KEY), null);
    });
});
