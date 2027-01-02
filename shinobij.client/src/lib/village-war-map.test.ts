import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { garrisonAssaultable, GARRISON_UNLOCK_IDLE_MS, WAR_MAP_MEMO_MS, clearWarMapCache, contestGarrisonFeed, contestUnfedToday, contestVillageUnfed, declareSectorWar, engageOpenSectorBattle, engageRefusedSectorAttack, fetchWarMap, storesUtcDay, type SectorWarContest } from './village-war-map';

// MUST mirror api/_sector-war.ts sectorWarVillageUnfed: the stores verdict is
// scoped to the UTC day it was stamped for. Without that, the "marches hungry"
// plate stuck permanently — the daily pass throwing once, or the Village Stores
// kill switch being flipped, froze the last `fed: false` with nothing able to
// clear it.

const MOON = 'Moonshadow Village';
const FROST = 'Frostfang Village';
const TODAY = '2026-08-22';
const YESTERDAY = '2026-08-21';

function contest(over: Partial<SectorWarContest> = {}): SectorWarContest {
    return {
        id: '26:moonshadowvillage-vs-frostfangvillage',
        sector: 26,
        attackerVillage: MOON,
        defenderVillage: FROST,
        winCondition: 'combat',
        attackerPoints: 0,
        defenderPoints: 0,
        endsAt: 0,
        flipped: false,
        ...over,
    };
}

// The Fed/Unfed chip read the raw `fed: false`, so yesterday's verdict stayed on
// screen through a day the daily pass never ran.
describe('contestUnfedToday — the Fed/Unfed chip expires with its day too', () => {
    it('reads Unfed only while the verdict names today', () => {
        assert.equal(contestUnfedToday(contest({ storesDate: TODAY, fed: false }), TODAY), true);
        assert.equal(contestUnfedToday(contest({ storesDate: YESTERDAY, fed: false }), TODAY), false, 'a stale verdict reads as fed');
        assert.equal(contestUnfedToday(contest({ fed: false }), TODAY), false, 'a war the pass never evaluated reads as fed');
        assert.equal(contestUnfedToday(contest({ storesDate: TODAY, fed: true }), TODAY), false);
    });
});

describe('contestVillageUnfed — the hungry plate expires with its day', () => {
    it('applies while the verdict names today', () => {
        const c = contest({ storesDate: TODAY, fed: false, unfedVillages: [FROST] });
        assert.equal(contestVillageUnfed(c, FROST, TODAY), true);
        assert.equal(contestVillageUnfed(c, MOON, TODAY), false, 'only the listed side marches hungry');
    });

    it('a STALE fed:false reads as fed', () => {
        const stale = contest({ storesDate: YESTERDAY, fed: false, unfedVillages: [FROST] });
        assert.equal(contestVillageUnfed(stale, FROST, TODAY), false);
    });

    it('a row the pass never evaluated reads as fed', () => {
        assert.equal(contestVillageUnfed(contest({ fed: false, unfedVillages: [FROST] }), FROST, TODAY), false);
    });

    it('an empty unfedVillages list on the stamped day means BOTH sides are hungry', () => {
        const c = contest({ storesDate: TODAY, fed: false });
        assert.equal(contestVillageUnfed(c, FROST, TODAY), true);
        assert.equal(contestVillageUnfed(c, MOON, TODAY), true);
    });

    it('fed:true and fed:undefined are never hungry', () => {
        assert.equal(contestVillageUnfed(contest({ storesDate: TODAY, fed: true }), FROST, TODAY), false);
        assert.equal(contestVillageUnfed(contest({ storesDate: TODAY }), FROST, TODAY), false);
    });

    it('defaults to the live UTC day when the caller passes none', () => {
        const now = Date.UTC(2026, 7, 22, 4, 0, 0);
        assert.equal(storesUtcDay(now), TODAY);
        const today = storesUtcDay();
        assert.equal(contestVillageUnfed(contest({ storesDate: today, fed: false, unfedVillages: [FROST] }), FROST), true);
        assert.equal(contestVillageUnfed(contest({ storesDate: YESTERDAY, fed: false, unfedVillages: [FROST] }), FROST), false);
    });

    it('the garrison-feed reader is unchanged (its own coverage gate lives server-side)', () => {
        const c = contest({ garrisonFeed: { [FROST]: { on: true, covered: true } } });
        assert.deepEqual(contestGarrisonFeed(c, FROST), { on: true, covered: true });
        assert.deepEqual(contestGarrisonFeed(c, MOON), { on: false, covered: false });
    });
});


/*
 * /api/village/war-map is an aggregator: eight KV reads plus loadHeldSectorCounts(),
 * which is a `world:territory:*` wildcard scan + mget, answered `private,
 * no-store`. The Town Hall calls it on entry to BOTH the default Command tab and
 * Treasury, so every tab flick used to fire that scan again. These guard the
 * in-flight dedupe + short TTL memo that collapses those repeats — and the two
 * places it must NOT elide a read.
 */
describe('fetchWarMap — the aggregator is not re-scanned per tab flick', () => {
    const realFetch = globalThis.fetch;

    function stubFetch(body: unknown = { villages: [], contests: [] }) {
        let calls = 0;
        globalThis.fetch = (async () => {
            calls += 1;
            return { ok: true, json: async () => body } as unknown as Response;
        }) as typeof globalThis.fetch;
        return () => calls;
    }
    function stubFailing() {
        let calls = 0;
        globalThis.fetch = (async () => {
            calls += 1;
            return { ok: false, status: 503, json: async () => ({ error: 'nope' }) } as unknown as Response;
        }) as typeof globalThis.fetch;
        return () => calls;
    }
    const restore = () => { globalThis.fetch = realFetch; clearWarMapCache(); };

    it('shares ONE request across concurrent callers', async () => {
        clearWarMapCache();
        const calls = stubFetch();
        try {
            const [a, b, c] = await Promise.all([fetchWarMap(), fetchWarMap(), fetchWarMap()]);
            assert.equal(calls(), 1, 'three concurrent tab entries must not be three scans');
            assert.equal(a, b);
            assert.equal(b, c);
        } finally { restore(); }
    });

    it('serves a repeat read inside the TTL from the memo', async () => {
        clearWarMapCache();
        const calls = stubFetch();
        try {
            const first = await fetchWarMap();
            const second = await fetchWarMap();
            assert.equal(calls(), 1, 'Command -> Treasury -> Command is one fetch, not three');
            assert.equal(second, first, 'the memo returns the same payload, not a refetch');
            assert.ok(WAR_MAP_MEMO_MS >= 5_000 && WAR_MAP_MEMO_MS <= 10_000, 'the window stays short');
        } finally { restore(); }
    });

    it('a change in village stores gets fresh counts even inside the tab cache window', async () => {
        clearWarMapCache();
        let calls = 0;
        globalThis.fetch = async () => Response.json({
            villages: [{ village: 'East Ridge', sectors: [], materialPoints: ++calls === 1 ? 20 : 35 }],
            contests: [],
        });
        try {
            assert.equal((await fetchWarMap()).villages[0].materialPoints, 20);
            const [updated, parallel, tab] = await Promise.all([
                fetchWarMap({ fresh: true }), fetchWarMap({ fresh: true }), fetchWarMap(),
            ]);
            assert.equal(updated.villages[0].materialPoints, 35);
            assert.equal(updated, parallel);
            assert.equal(updated, tab);
            assert.equal(await fetchWarMap(), updated);
            assert.equal(calls, 2, 'tab changes must reuse the new read');
        } finally { restore(); }
    });

    it('retains a village summary with an empty sector list for the shared map view', async () => {
        clearWarMapCache();
        try {
            const summary = { village: 'East Ridge', sectorsHeld: 1, warResources: 500 };
            const calls = stubFetch({ villages: [summary], contests: [] });
            assert.deepEqual((await fetchWarMap()).villages, [{ ...summary, sectors: [] }]);
            assert.deepEqual((await fetchWarMap()).villages[0].sectors, []);
            assert.equal(calls(), 1);
        } finally { clearWarMapCache(); restore(); }
    });

    it('shares the village stores and preparation summaries with Town Hall without inventing balances', async () => {
        const summaries = [
            { village: 'East Ridge', provisions: 0, materialPoints: 20, storesLedger: [] },
            { village: 'Harbor', warResources: 1000, preparations: [{ levels: { watchtower: 1 } }] },
        ];
        clearWarMapCache();
        try {
            const calls = stubFetch({ villages: summaries, contests: [] });
            assert.deepEqual((await fetchWarMap()).villages, summaries.map(row => ({ ...row, sectors: [] })));
            assert.equal((await fetchWarMap()).villages[1].materialPoints, undefined);
            assert.equal(calls(), 1);
        } finally { clearWarMapCache(); restore(); }
    });

    it('rejects incomplete maps and retries instead of memoizing a broken screen', async () => {
        clearWarMapCache();
        try {
            for (const partial of [{}, { villages: [] }, { villages: [{}], contests: [] },
                { villages: [{ village: 'East Ridge', sectorsHeld: 1, sectors: null }], contests: [] },
                { villages: [{ village: 'East Ridge', storesLedger: {} }], contests: [] },
                { villages: [{ village: 'East Ridge', preparations: null }], contests: [] },
                { villages: [{ sectors: [] }], contests: [] },
                { villages: [], contests: [null] }]) {
                stubFetch(partial);
                await assert.rejects(fetchWarMap(), /map is incomplete/);
            }
            const retry = stubFetch();
            assert.deepEqual((await fetchWarMap()).villages, []);
            assert.equal(retry(), 1);
        } finally { restore(); }
    });

    it('never memoizes a failure — the next caller really retries', async () => {
        clearWarMapCache();
        const calls = stubFailing();
        try {
            await assert.rejects(fetchWarMap());
            await assert.rejects(fetchWarMap());
            assert.equal(calls(), 2);
        } finally { restore(); }
    });

    it('an action POST drops the memo so the refresh that follows really re-reads', async () => {
        clearWarMapCache();
        let warMapCalls = 0;
        globalThis.fetch = (async (url: unknown, init?: { method?: string }) => {
            if (String(url).includes('/api/village/war-map')) {
                warMapCalls += 1;
                return { ok: true, json: async () => ({ villages: [], contests: [] }) } as unknown as Response;
            }
            assert.equal(init?.method, 'POST');
            return { ok: true, json: async () => ({ ok: true, alreadyOpen: false, cost: 250, intelBaseCost: 250 }) } as unknown as Response;
        }) as typeof globalThis.fetch;
        try {
            await fetchWarMap();
            await declareSectorWar('Kage', 'Frostfang Village', 26);
            await fetchWarMap();
            assert.equal(warMapCalls, 2, 'a post-action refresh must not be served stale');
        } finally { restore(); }
    });

    it('clearWarMapCache forces the next read back to the server', async () => {
        clearWarMapCache();
        const calls = stubFetch();
        try {
            await fetchWarMap();
            clearWarMapCache();
            await fetchWarMap();
            assert.equal(calls(), 2);
        } finally { restore(); }
    });
});

describe('engageOpenSectorBattle — an attack in a Pet or Card war is that war\'s game', () => {
    const realFetch = globalThis.fetch;
    const ENGAGE_ID = '0123456789abcdef01234567';

    it('keeps a late sector reroute out of the next player’s session', async () => {
        let current = false;
        let requests = 0;
        const screens: string[] = [];
        const attack = () => engageRefusedSectorAttack({ kind: 'pet', sectorWarId: '10:storm-vs-leaf' },
            'Raider', 'Warden', screen => screens.push(screen), () => current);
        globalThis.fetch = (async () => {
            requests++;
            current = false;
            return { ok: true, json: async () => ({ engageId: ENGAGE_ID }) } as unknown as Response;
        }) as typeof globalThis.fetch;
        try {
            await attack();
            assert.equal(requests, 0, 'a switched account must not initiate a new attack');
            current = true;
            await attack();
            assert.equal(requests, 1);
            assert.deepEqual(screens, [], 'the response belonged to the previous player');
        } finally { globalThis.fetch = realFetch; clearWarMapCache(); }
    });

    it('asks the war\'s own endpoint to fight the named player, and returns the battle to open', async () => {
        const seen: Array<{ url: string; body: Record<string, unknown> }> = [];
        globalThis.fetch = (async (url: unknown, init?: { body?: string }) => {
            seen.push({ url: String(url), body: JSON.parse(String(init?.body ?? '{}')) });
            return { ok: true, json: async () => ({ engageId: ENGAGE_ID, session: {} }) } as unknown as Response;
        }) as typeof globalThis.fetch;
        try {
            assert.deepEqual(await engageOpenSectorBattle('pet', 'Raider', '10:storm-vs-leaf', 'Warden'),
                { kind: 'pet', sectorWarId: '10:storm-vs-leaf', engageId: ENGAGE_ID });
            assert.deepEqual(await engageOpenSectorBattle('card', 'Raider', '10:storm-vs-leaf', 'Warden'),
                { kind: 'card', sectorWarId: '10:storm-vs-leaf', engageId: ENGAGE_ID });
            assert.deepEqual(seen.map((call) => call.url), ['/api/village/sector-pet', '/api/village/sector-card']);
            for (const call of seen) {
                // No pet or deck rides along: the server seals both sides from their saves.
                assert.deepEqual(call.body, { action: 'engage', playerName: 'Raider', sectorWarId: '10:storm-vs-leaf', target: 'Warden' });
            }
        } finally { globalThis.fetch = realFetch; clearWarMapCache(); }
    });

    it('throws the server\'s own sentence on a refusal, for the player\'s row to show', async () => {
        globalThis.fetch = (async () => ({
            ok: false, status: 409,
            json: async () => ({ error: 'That shinobi just lost a battle and is recovering. You can challenge them in 2 min.' }),
        }) as unknown as Response) as typeof globalThis.fetch;
        try {
            await assert.rejects(engageOpenSectorBattle('pet', 'Raider', '10:storm-vs-leaf', 'Warden'),
                { name: 'WarMapRequestError', message: 'That shinobi just lost a battle and is recovering. You can challenge them in 2 min.' });
        } finally { globalThis.fetch = realFetch; clearWarMapCache(); }
    });

    it('never opens a battle the server did not name', async () => {
        globalThis.fetch = (async () => ({ ok: true, json: async () => ({ ok: true }) }) as unknown as Response) as typeof globalThis.fetch;
        try {
            await assert.rejects(engageOpenSectorBattle('card', 'Raider', '10:storm-vs-leaf', 'Warden'), { name: 'WarMapRequestError' });
        } finally { globalThis.fetch = realFetch; clearWarMapCache(); }
    });
});

describe('war orders need an acknowledgement before the map can report success', () => {
    it('distinguishes an automatic garrison attack from a specific companion pick', async t => {
        const { garrisonSectorPet } = await import('./village-war-map');
        const orders: unknown[] = [];
        t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
            orders.push(JSON.parse(String(init.body)));
            return Response.json({ session: { sectorWarId: 'pass', garrison: true, status: 'done',
                seed: 1, winner: 'p1', p1: { name: 'River' }, p2: { name: 'Guard' } } });
        });
        await garrisonSectorPet('River', 'pass');
        await garrisonSectorPet('River', 'pass', 'owl');
        const base = { action: 'garrison-duel', playerName: 'River', sectorWarId: 'pass' };
        assert.deepEqual(orders, [base, { ...base, petId: 'owl' }]);
    });

    it('keeps declarations, stores, setting changes and paid orders tied to their replies', async t => {
        const war = await import('./village-war-map');
        let reply: unknown;
        t.mock.method(globalThis, 'fetch', async () => Response.json(reply));
        const player = 'River';
        const village = 'Frostfang Village';
        const id = 'ice-pass';
        const ok = { ok: true };
        const jobs: Array<[() => Promise<unknown>, Record<string, unknown>]> = [
            [() => war.declareSectorWar(player, village, 22), { ...ok, cost: 250, alreadyOpen: false, intelBaseCost: 250 }],
            [() => war.abandonSectorWar(player, 22), { ...ok, sector: 22 }],
            [() => war.setGarrisonFeed(player, id, true), { ...ok, village, garrisonFed: true }],
            [() => war.setSectorTerrain(player, village, 22, 'ridge'), { ...ok, sector: 22, terrain: 'ridge' }],
            [() => war.setSectorWinCondition(player, village, 22, 'pet'), { ...ok, sector: 22, winCondition: 'pet' }],
            [() => war.upgradeWarStructure(player, village, 'barracks', 2), { ...ok, structure: 'barracks', newLevel: 2 }],
            [() => war.registerSectorBattle(player, 22, id), { ...ok, registered: true, battleId: id }],
            [() => war.registerSectorBattle(player, 22, id), { ...ok, registered: false, battleId: id, noContest: true }],
            [() => war.resolveSectorBattle(player, id), { ...ok, outcome: 'win', attackerWon: true, points: 1 }],
            [() => war.joinSectorPet(player, id, 'companion'), { session: { sectorWarId: id, status: 'awaiting-defender', p1: { name: player } } }],
            [() => war.withdrawSectorPet(player, id, 12), { cancelled: true }],
            [() => war.garrisonSectorPet(player, id, 'companion'), { session: { sectorWarId: id, garrison: true, status: 'done',
                seed: 1, winner: 'p1', p1: { name: player }, p2: { name: 'Guard' } } }],
            [() => war.hireMerc(player, village, 'merc-ronin', { kind: 'village' }, 'order-001'),
                { ...ok, hireId: 'mh_order-001', tierId: 'merc-ronin', cost: 15, treasuryRyo: 3750, replayed: false }],
            [() => war.listMercs(player, village), { ...ok, contexts: [], leases: [], tiers: [] }],
            [() => war.deployMerc(player, village, id, 'target'),
                { ...ok, winner: 'merc', attackerPoints: 2, defenderPoints: 3, mercsRemaining: 1 }],
        ];
        for (const [send, valid] of jobs) {
            reply = valid;
            assert.deepEqual(await send(), reply);
            for (reply of [{}, null, [], { ok: false }, { error: 'Pending' }]) {
                await assert.rejects(send(), { name: 'WarMapRequestError' }, String(send));
            }
        }
        for (const [i, partial] of [
            [0, { ...ok, cost: -1 }], [2, { ...ok, garrisonFed: false }], [5, ok],
            [6, { ...ok, registered: true, battleId: 'wrong' }], [10, { cancelled: false }],
            [12, { ...ok, hireId: 'mh_other', cost: 0 }], [13, { ...ok, contexts: {}, tiers: [], leases: [] }],
            [14, { ...ok, winner: 'pending' }],
        ] as const) {
            reply = partial;
            await assert.rejects(jobs[i][0](), { name: 'WarMapRequestError' });
        }
    });

    it('a lost response after payment invalidates the previous map even before an order is retried', async t => {
        clearWarMapCache();
        let reads = 0;
        t.mock.method(globalThis, 'fetch', async (url: string) => {
            if (url.endsWith('sector-war')) throw new TypeError('Reply lost');
            reads++;
            return Response.json({ villages: [], contests: [] });
        });
        await fetchWarMap();
        await assert.rejects(declareSectorWar('River', 'Frostfang Village', 22), /Reply lost/);
        await fetchWarMap();
        assert.equal(reads, 2);
        clearWarMapCache();
    });
});

describe('combat garrison availability', () => {
    it('waits for two hours from the later of declaration and live battle, then closes at the whistle', () => {
        const startedAt = 10_000, lastLiveBattleAt = startedAt + 15_000;
        const unlock = lastLiveBattleAt + GARRISON_UNLOCK_IDLE_MS;
        const current = contest({ startedAt, lastLiveBattleAt, endsAt: unlock + 3000 });
        assert.equal(garrisonAssaultable(current, unlock - 1), false);
        assert.equal(garrisonAssaultable(current, unlock), true);
        assert.equal(garrisonAssaultable(current, current.endsAt), false);
        assert.equal(garrisonAssaultable({ ...current, flipped: true }, unlock), false);
        for (const winCondition of ['card', 'pet'] as const) {
            assert.equal(garrisonAssaultable({ ...current, winCondition }, unlock), false);
        }
    });

    it('opens the siege shortcut only inside the contest and infiltration windows', () => {
        const current = contest({ startedAt: 1000, endsAt: 5000, siege: { until: 3000, count: 0, target: 4 } });
        assert.equal(garrisonAssaultable(current, 999), false);
        assert.equal(garrisonAssaultable(current, 1000), true);
        assert.equal(garrisonAssaultable(current, 3000), false);
        assert.equal(garrisonAssaultable({ ...current, endsAt: 2000 }, 2000), false);
    });
});


it('leaving during the registration delay cancels the retry immediately', async t => {
    const war = await import('./village-war-map');
    const controller = new AbortController();
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async () => {
        calls++;
        return Response.json({ error: 'Retry' }, { status: 503 });
    });
    const pending = war.confirmSectorBattleRegistration('Wren', 41, 'ridge', {
        signal: controller.signal, isCurrent: () => true,
    });
    const cancelled = assert.rejects(pending, { name: 'AbortError' });
    await new Promise<void>(resolve => setImmediate(resolve));
    controller.abort();
    await cancelled;
    t.mock.timers.tick(6000);
    assert.equal(calls, 1);
});

it('a registration cannot retry from the prior account after a backoff', async t => {
    const war = await import('./village-war-map');
    let calls = 0;
    let current = true;
    const signal = new AbortController().signal;
    t.mock.method(globalThis, 'fetch', async () => {
        calls++;
        if (calls === 1) {
            setImmediate(() => { current = false; });
            return Response.json({ error: 'Retry' }, { status: 503 });
        }
        return Response.json({ ok: true, registered: true, battleId: 'ridge' });
    });
    await assert.rejects(war.confirmSectorBattleRegistration('Wren', 41, 'ridge', { signal, isCurrent: () => current }),
        { name: 'AbortError' });
    assert.equal(calls, 1);
});

it('a failed map read cannot hold every subsequent refresh open', async t => {
    clearWarMapCache();
    const signals: Array<AbortSignal | undefined> = [];
    t.mock.method(globalThis, 'fetch', async (_url: string, init?: RequestInit) => {
        signals.push(init?.signal ?? undefined);
        if (signals.length === 1) throw new DOMException('Timed out', 'TimeoutError');
        return Response.json({ villages: [], contests: [] });
    });
    await assert.rejects(fetchWarMap(), { name: 'TimeoutError' });
    assert.deepEqual((await fetchWarMap()).villages, []);
    await declareSectorWar('Wren', 'Frostfang Village', 41).catch(() => {});
    assert.equal(signals.length, 3);
    assert.ok(signals.every(signal => signal instanceof AbortSignal));
});
