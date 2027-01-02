import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'dungeon-probe-handler-isolated-test-secret';

type Json = Record<string, unknown>;
let kv: typeof import('../_storage.js').kv;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
let onlineStore: typeof import('../_realtime/online-store.js').onlineStore;
let handler: (req: never, res: never) => Promise<unknown>;
let sequence = 0;
let player: string;
const requestId = 'dungeonrecoveryprobe01';

test('verified dungeon clear repairs interrupted Legacy delivery without repeating rewards', async () => {
    process.env.ENABLE_LEGACY = '1';
    const token = 'legacydungeonclearproof';
    const now = Date.now();
    await seed({ activeDungeonRun: {
        token, entry: 'key', startedAt: now - 60_000,
        combatAuthorityVersion: 1, wardenDefeated: true, wardenProofId: 'wardenproof123',
        cardAuthorityVersion: 1, cardDefeated: true, cardLastOutcome: 'player', cardSettledAt: now,
        cardDefeatedAt: now, cardProofId: 'cardproof123', cardLastProofId: 'cardproof123',
        petAuthorityVersion: 1, petDefeated: true, petLastOutcome: 'win', petSettledAt: now,
        petDefeatedAt: now, petProofId: 'petproof123', petLastProofId: 'petproof123', petLastPetIds: ['pet-one'],
    } });
    await kv.set(`legacy:stats:${player}`, { bootstrappedAt: now });
    const invoke = async () => {
        const output = { status: 200, body: {} as Json };
        const res = { setHeader: () => res, status: (status: number) => { output.status = status; return res; },
            json: (body: Json) => { output.body = body; return res; }, end: () => res };
        await handler({ method: 'POST', body: { action: 'settle', playerName: player, token },
            headers: { 'x-player-token': issuePlayerToken(player) }, socket: { remoteAddress: '203.0.113.121' } } as never, res as never);
        return output;
    };
    const original = kv.compareSet;
    let fail = true;
    kv.compareSet = async (key, expected, value, options) => {
        if (fail && key === `legacy:stats:${player}`) { fail = false; return false; }
        return original(key, expected, value, options);
    };
    try {
        assert.equal((await invoke()).status, 503);
        const rewarded = await storedCharacter();
        assert.equal(rewarded.auraStones, 5);
        kv.compareSet = original;
        assert.equal((await invoke()).status, 200);
        assert.equal((await invoke()).status, 200);
        assert.equal((await storedCharacter()).auraStones, 5);
        assert.equal((await kv.get<Json>(`legacy:stats:${player}`))?.dungeonClears, 1);
    } finally { kv.compareSet = original; delete process.env.ENABLE_LEGACY; }
});

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    ({ onlineStore } = await import('../_realtime/online-store.js'));
    handler = (await import('./run.js')).default as unknown as typeof handler;
});

beforeEach(async () => {
    player = `dungeonproberecovery${++sequence}`;
    await seed();
});

async function seed(character: Json = {}) {
    await kv.set(`save:${player}`, { _saveVersion: 1, character: {
        name: player, level: 50, hp: 100, maxHp: 100, stamina: 100, maxStamina: 100,
        inventory: [], itemStacks: [], ...character,
    } });
}

async function probe(options: { loseSuccessResponse?: boolean } = {}) {
    const output = { status: 200, body: {} as Json, committed: null as Json | null };
    let loseSuccess = options.loseSuccessResponse;
    const response = {
        setHeader: () => response,
        status: (status: number) => { output.status = status; return response; },
        json: (body: Json) => {
            if (loseSuccess && output.status === 200) {
                loseSuccess = false;
                output.committed = structuredClone(body);
                throw new Error('Injected lost dungeon probe acknowledgement.');
            }
            output.body = body;
            return response;
        },
        end: () => response,
    };
    await handler({ method: 'POST', body: { playerName: player, action: 'probe-free', sector: 33, requestId },
        headers: { 'x-player-token': issuePlayerToken(player) }, socket: { remoteAddress: '203.0.113.121' },
    } as never, response as never);
    return output;
}

async function storedCharacter(): Promise<Json> {
    return (await kv.get<Json>(`save:${player}`))!.character as Json;
}

function bePresent(sector = 33) {
    onlineStore.upsert({ name: player, sector, tile: 5, character: { level: 50 } });
}

test('no-presence retains its retry reason and spends nothing until presence is ready', async () => {
    const absent = await probe();
    assert.equal(absent.status, 409);
    assert.equal(absent.body.reason, 'no-presence');
    assert.equal((await storedCharacter()).serverFreeDungeonProbesToday, undefined);
    bePresent();
    const recovered = await probe();
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.requestId, requestId);
    assert.equal((await storedCharacter()).serverFreeDungeonProbesToday, 1);
});

test('sector mismatch is distinct from transient presence startup', async () => {
    bePresent(34);
    const refused = await probe();
    assert.equal(refused.status, 409);
    assert.equal(refused.body.reason, 'sector-mismatch');
    assert.equal((await storedCharacter()).serverFreeDungeonProbesToday, undefined);
});

// This test and the next seed today's probe and explore counters, and the
// handler reads its own day from Date.now(). A run that straddles UTC midnight
// would seed a day the handler no longer counts, so neither refusal would
// fire. Each freezes Date (Date.now and new Date alike) for the whole check.
test('daily cap explains its reset and still permits recovery of an existing receipt', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const at = Date.now();
    const day = new Date(at).toISOString().slice(0, 10);
    const capped = { serverFreeDungeonProbeDate: day, serverFreeDungeonProbesToday: 100,
        serverExploreDate: day, serverExploresToday: 100 };
    await seed(capped);
    bePresent();
    const refused = await probe();
    assert.equal(refused.status, 409);
    assert.equal(refused.body.reason, 'daily-limit');
    assert.match(String(refused.body.error), /midnight UTC/);
    assert.equal((await storedCharacter()).serverFreeDungeonProbesToday, 100);
    await seed({ ...capped, serverFreeDungeonProbeReceipts: [{ requestId, day, sector: 27, found: false, token: '', at }] });
    onlineStore.remove(player);
    const replay = await probe();
    assert.equal(replay.status, 200);
    assert.equal(replay.body.requestId, requestId);
    assert.equal(replay.body.sector, 27);
    assert.equal(replay.body.found, false);
    assert.equal(replay.body._saveVersion, 1);
    assert.equal((await storedCharacter()).serverFreeDungeonProbesToday, 100);
});

test('an unearned probe explains prior exploration without claiming a daily cap', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const day = new Date().toISOString().slice(0, 10);
    await seed({ serverFreeDungeonProbeDate: day, serverFreeDungeonProbesToday: 1,
        serverExploreDate: day, serverExploresToday: 0 });
    bePresent();
    const refused = await probe();
    assert.equal(refused.status, 409);
    assert.equal(refused.body.reason, 'dungeon-probe-not-earned');
    assert.match(String(refused.body.error), /previous exploration/);
    assert.equal((await storedCharacter()).serverFreeDungeonProbesToday, 1);
});

test('contention reports retryable busy and never mints a dungeon without the save lock', async () => {
    bePresent();
    await kv.set(`lock:save:${player}`, 'other-request', { ex: 30 });
    try {
        const busy = await probe();
        assert.equal(busy.status, 503);
        assert.equal(busy.body.reason, 'busy');
        assert.equal(busy.body.retryable, true);
        assert.equal((await storedCharacter()).serverFreeDungeonProbesToday, undefined);
    } finally { await kv.del(`lock:save:${player}`); }
    assert.equal((await probe()).status, 200);
    assert.equal((await storedCharacter()).serverFreeDungeonProbesToday, 1);
});

test('lost response replays the committed discovery without another daily attempt', async () => {
    bePresent();
    const lost = await probe({ loseSuccessResponse: true });
    assert.equal(lost.status, 500);
    assert.ok(lost.committed);
    onlineStore.remove(player);
    const recovered = await probe();
    assert.equal(recovered.status, 200);
    for (const field of ['requestId', 'found', 'token', 'sector', '_saveVersion']) {
        assert.deepEqual(recovered.body[field], lost.committed[field], field);
    }
    const saved = await storedCharacter();
    assert.equal(saved.serverFreeDungeonProbesToday, 1);
    assert.equal((saved.serverFreeDungeonProbeReceipts as unknown[]).length, 1);
});

test('a discovered dungeon repairs a missing run once and then replays read-only', async () => {
    const at = Date.now();
    const day = new Date(at).toISOString().slice(0, 10);
    const token = 'restored-free-dungeon';
    await seed({ serverFreeDungeonProbeReceipts: [{ requestId, day, sector: 27, found: true, token, at }] });

    const repair = await probe();
    assert.equal(repair.status, 200);
    assert.equal(repair.body._saveVersion, 2);
    const active = (await storedCharacter()).activeDungeonRun as Json;
    assert.equal(active.token, token);
    assert.equal(active.sector, 27);
    const retry = await probe();
    assert.equal(retry.status, 200);
    assert.equal(retry.body._saveVersion, 2);
    assert.deepEqual((await storedCharacter()).activeDungeonRun, active);
});

test('the side-chamber ward and both hold outcomes belong only to the current run', async () => {
    const { dungeonMapKey, dungeonWardTaken } = await import('./_ward.js');
    const { readBossHoldProofs } = await import('../solo-pve/_boss-hold-proof.js');
    const token = 'shrine-tunnel-set', previous = 'shrine-tunnel-before';
    const outcome = (kind: 'card' | 'pet') => {
        const prefix = kind + 'Hold', id = kind + '-hold-confirmed';
        return {
            [prefix + 'AuthorityVersion']: 1, [prefix + 'LastOutcome']: kind === 'card' ? 'player' : 'win',
            [prefix + 'LastProofId']: id, [prefix + 'ProofId']: id,
            [prefix + 'Defeated']: true, [prefix + 'SettledAt']: Date.now(), [prefix + 'DefeatedAt']: Date.now(),
        };
    };
    const run = { token, ...outcome('card'), ...outcome('pet'), petHoldLastPetIds: ['companion'],
        petHoldLosses: 1, cardHoldAttempt: 2 };
    await seed({ activeDungeonRun: run });
    assert.equal(await dungeonWardTaken(player, token), false);
    await kv.set(dungeonMapKey(player), { token, ward: true, position: 8, visited: '', recent: [] });
    assert.equal(await dungeonWardTaken(player, token), true);
    assert.equal(await dungeonWardTaken(player, previous), false);
    assert.deepEqual(await readBossHoldProofs(player, previous), { card: false, pet: false });
    assert.deepEqual(await readBossHoldProofs(player, token), { card: true, pet: true, losses: { card: 2, pet: 1 } });
    await seed({ activeDungeonRun: { ...run, cardHoldLastProofId: 'old-proof', petHoldLastPetIds: [] } });
    assert.deepEqual(await readBossHoldProofs(player, token), { card: false, pet: false, losses: { card: 2, pet: 1 } });
});

test('an unavailable ward or hold record cannot be treated as a negative answer', async () => {
    const { dungeonMapKey, dungeonWardTaken } = await import('./_ward.js');
    const { readBossHoldProofs } = await import('../solo-pve/_boss-hold-proof.js');
    const token = 'closed-bridge';
    const get = kv.get.bind(kv);
    try {
        kv.get = (async (key: string) => {
            if (key === dungeonMapKey(player) || key === `save:${player}`) throw new Error('read interrupted');
            return get(key);
        }) as typeof kv.get;
        await assert.rejects(dungeonWardTaken(player, token), /read interrupted/);
        await assert.rejects(readBossHoldProofs(player, token), /read interrupted/);
    } finally { kv.get = get; }
});
