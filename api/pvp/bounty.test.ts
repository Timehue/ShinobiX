import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { contractHunterCooldownKey, contractHunterIdFor } from '../../shared/contract-hunter.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'pvp-bounty-test-secret-32-bytes-long!!';

/*
 * /api/pvp/bounty World Herald coverage: a posted bounty reaches the feed
 * ('medium'), a collected one reaches every village chat ('high'), and both
 * are exact-once under retries.
 */

type Handler = (req: never, res: never) => Promise<unknown>;
type Out = { statusCode: number; body?: Record<string, unknown> };

const PLACER = 'bountyplacer';
const HUNTER = 'bountyhunter';
const TARGET = 'bountytarget';

let kv: typeof import('../_storage.js').kv;
let handler: Handler;
let issuePlayerToken: (name: string) => string | null;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    handler = (await import('./bounty.js')).default as unknown as Handler;
});

beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    await kv.set(`save:${PLACER}`, { _saveVersion: 1, character: { name: 'Bounty Placer', ryo: 50_000, examsPassed: ['genin', 'chunin', 'jonin'] } });
    await kv.set(`save:${HUNTER}`, { _saveVersion: 1, character: { name: 'Bounty Hunter', ryo: 100 } });
    await kv.set(`save:${TARGET}`, { _saveVersion: 1, character: { name: 'Bounty Target', ryo: 100 } });
});

after(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    delete process.env.SHINOBIX_QA_MEMORY_KV;
    delete process.env.SESSION_SECRET;
});

async function call(playerName: string, body: Record<string, unknown>, method: 'GET' | 'POST' = 'POST'): Promise<Out> {
    const out: Out = { statusCode: 200 };
    const res = {
        setHeader: () => res,
        status: (statusCode: number) => { out.statusCode = statusCode; return res; },
        json: (b: Record<string, unknown>) => { out.body = b; return res; },
        end: () => res,
    };
    const req = {
        method,
        body: { ...body, playerName },
        headers: { 'x-player-name': playerName, 'x-player-token': issuePlayerToken(playerName) ?? '' },
        socket: { remoteAddress: '127.0.0.1' },
    };
    await handler(req as never, res as never);
    return out;
}

test('only Jonin may place a bounty and public records never identify the backer', async () => {
    const denied = await call(HUNTER, { action: 'place', target: 'Bounty Target', amount: 1_000 });
    assert.equal(denied.statusCode, 403);
    assert.equal((await kv.get<{ character: { ryo: number } }>(`save:${HUNTER}`))?.character.ryo, 100);

    const placed = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 1_000 });
    assert.equal(placed.statusCode, 200, JSON.stringify(placed.body));
    const posted = await call(PLACER, {}, 'GET');
    const entry = (posted.body?.bounties as Array<Record<string, unknown>>)?.[0];
    assert.equal(posted.statusCode, 200);
    assert.ok(entry);
    assert.equal('contributors' in entry, false);
    assert.doesNotMatch(JSON.stringify(posted.body), /Bounty Placer/);
});

test('level-based Jonin can place a bounty without the optional Jonin exam stamp', async () => {
    await kv.set(`save:${PLACER}`, {
        _saveVersion: 1,
        character: { name: 'Bounty Placer', level: 50, ryo: 50_000, examsPassed: ['genin', 'chunin'] },
    });

    const placed = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 1_000 });
    assert.equal(placed.statusCode, 200, JSON.stringify(placed.body));
    // 1,000 escrowed + the 150 posting fee burned (#30).
    assert.equal((placed.body?.balances as { ryo: number }).ryo, 48_850);
});

test('placing a bounty charges the stake plus a burned 15% posting fee', async () => {
    await kv.set(`save:${PLACER}`, { _saveVersion: 1, character: { name: 'Bounty Placer', ryo: 1_000, examsPassed: ['jonin'] } });
    const short = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 1_000 });
    assert.equal(short.statusCode, 400, JSON.stringify(short.body));
    assert.match(String(short.body?.error), /posting fee/);
    assert.equal((await kv.get<{ character: { ryo: number } }>(`save:${PLACER}`))?.character.ryo, 1_000, 'a refused placement charges nothing');

    await kv.set(`save:${PLACER}`, { _saveVersion: 1, character: { name: 'Bounty Placer', ryo: 1_150, examsPassed: ['jonin'] } });
    const placed = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 1_000 });
    assert.equal(placed.statusCode, 200, JSON.stringify(placed.body));
    assert.equal((placed.body?.balances as { ryo: number }).ryo, 0);
    const board = await kv.get<{ bounties: Array<{ amount: number }> }>('pvp:bounties');
    assert.equal(board?.bounties[0]?.amount, 1_000, 'only the stake is escrowed; the fee is destroyed');
});

test('a contributor who beats the target cannot reclaim their own stake (I-14)', async () => {
    const placed = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 2_000 });
    assert.equal(placed.statusCode, 200, JSON.stringify(placed.body));
    const ryoAfterPlacing = (await kv.get<{ character: { ryo: number } }>(`save:${PLACER}`))?.character.ryo;

    const selfBattle = 'pvp-bounty-self-claim-battle-1234';
    const now = Date.now();
    await kv.set(`pvp:${selfBattle}`, {
        battleId: selfBattle,
        p1: { name: 'Bounty Placer', character: { name: 'Bounty Placer' } },
        p2: { name: 'Bounty Target', character: { name: 'Bounty Target' } },
        status: 'done', winner: 'p1', rewardAuthority: 'world', joined: { p1: true, p2: true },
        baseRewards: true, log: [], createdAt: now - 5_000, endedAt: now,
    });
    const self = await call(PLACER, { action: 'claim', battleId: selfBattle });
    assert.equal(self.statusCode, 200, JSON.stringify(self.body));
    assert.equal(self.body?.amount, 0);
    assert.equal(self.body?.voided, 'contributor');
    assert.equal((await kv.get<{ character: { ryo: number } }>(`save:${PLACER}`))?.character.ryo, ryoAfterPlacing);
    const board = await kv.get<{ bounties: Array<{ amount: number }> }>('pvp:bounties');
    assert.equal(board?.bounties[0]?.amount, 2_000, 'the head stays on the board');

    // Another hunter still collects the whole pool.
    const battleId = 'pvp-bounty-after-self-claim-12345';
    await seedHunterWin(battleId);
    const hunted = await call(HUNTER, { action: 'claim', battleId });
    assert.equal(hunted.statusCode, 200, JSON.stringify(hunted.body));
    assert.equal(hunted.body?.amount, 2_000);
});

async function feedOf(type: string) {
    return ((await kv.get<Array<Record<string, unknown>>>('game:announcements')) ?? []).filter((a) => a.type === type);
}

async function seedHunterWin(battleId: string): Promise<void> {
    const now = Date.now();
    await kv.set(`pvp:${battleId}`, {
        battleId,
        p1: { name: 'Bounty Hunter', character: { name: 'Bounty Hunter' } },
        p2: { name: 'Bounty Target', character: { name: 'Bounty Target' } },
        status: 'done',
        winner: 'p1',
        rewardAuthority: 'world',
        joined: { p1: true, p2: true },
        baseRewards: true,
        log: [],
        createdAt: now - 5_000,
        endedAt: now,
    });
}

async function stampSharedConnection(): Promise<void> {
    const sharedIp = '86.123.45.67';
    await kv.set(`player-ip:${HUNTER}:v2:${sharedIp}`, true);
    await kv.set(`player-ip:${TARGET}:v2:${sharedIp}`, true);
}

test('AI hunter start rejects stale contracts and active cooldowns', async () => {
    const placed = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 1_000 });
    assert.equal(placed.statusCode, 200, JSON.stringify(placed.body));
    const board = await kv.get<{ bounties: Array<{ target: string; amount: number; updatedAt: number; contributors: string[] }> }>('pvp:bounties');
    assert.ok(board?.bounties[0]);
    const hunterId = contractHunterIdFor('Bounty Target', board.bounties[0]);

    const open = await call(TARGET, { action: 'ai-hunter-start', hunterId });
    assert.equal(open.body?.ok, true, JSON.stringify(open));
    const { buildWorldAiFightSpec } = await import('../missions/_world-ai-fight.js');
    const fight = await buildWorldAiFightSpec({
        playerName: TARGET,
        request: { kind: 'bounty-hunter', sourceId: hunterId, sector: 25 },
        save: { currentSector: 25, character: { name: 'Bounty Target', level: 20 } },
    });
    assert.equal(fight.context.sourceId, hunterId, 'the sealed fight must accept the displayed hunter');

    const cooldownUntil = Date.now() + 60_000;
    await kv.set(contractHunterCooldownKey(TARGET, hunterId), { until: cooldownUntil });
    const cooled = await call(TARGET, { action: 'ai-hunter-start', hunterId });
    assert.equal(cooled.body?.reason, 'cooldown', JSON.stringify(cooled));
    assert.equal(cooled.body?.cooldownUntil, cooldownUntil);

    const renewed = { ...board.bounties[0], updatedAt: board.bounties[0].updatedAt + 1 };
    await kv.set('pvp:bounties', { ...board, bounties: [renewed] });
    const stale = await call(TARGET, { action: 'ai-hunter-start', hunterId });
    assert.equal(stale.body?.reason, 'stale-hunter');
    assert.deepEqual(stale.body?.bounty, {
        target: renewed.target,
        amount: renewed.amount,
        backerCount: renewed.contributors.length,
        updatedAt: renewed.updatedAt,
    });
    const newHunterId = contractHunterIdFor('Bounty Target', renewed);
    assert.equal((await call(TARGET, { action: 'ai-hunter-start', hunterId: newHunterId })).body?.ok, true);
});

test('placing a bounty posts Bounty Posted exactly once per board stamp', async () => {
    const frozen = 1_900_000_000_000;
    const realNow = Date.now;
    Date.now = () => frozen;
    try {
        const first = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 1_000 });
        assert.equal(first.statusCode, 200, JSON.stringify(first.body));
        // Same stamp (a retried request) -> same receipt -> no second post.
        const second = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 1_500 });
        assert.equal(second.statusCode, 200, JSON.stringify(second.body));
    } finally {
        Date.now = realNow;
    }
    const posts = await feedOf('bounty_placed');
    assert.equal(posts.length, 1, JSON.stringify(posts));
    assert.equal(posts[0].importance, 'medium');
    assert.equal(posts[0].title, 'Bounty Posted');
    // Thousands separators, en-US, so the Herald reads the same for everyone.
    assert.equal(posts[0].message, "A shinobi placed 1,000 ryo on Bounty Target's head (total 1,000).");
    assert.equal(posts[0].receiptId, `bounty-placed:${TARGET}:${frozen}`);
    // Medium importance is feed-only: no herald line in the village chats.
    assert.equal(await kv.get('chat:village:stormveil-village'), null);
    // The target is told — both stakes land in their inbox (cap 10).
    const notices = (await kv.get<Array<Record<string, unknown>>>(`offline-notices:${TARGET}`)) ?? [];
    assert.equal(notices.length, 2, JSON.stringify(notices));
    assert.deepEqual(
        notices.map((n) => [n.kind, n.by, n.sector, n.amount, n.total]),
        [['bounty-placed', 'Anonymous shinobi', 0, 1_000, 1_000], ['bounty-placed', 'Anonymous shinobi', 0, 1_500, 2_500]],
    );
    assert.equal(await kv.get(`offline-notices:${PLACER}`), null, 'placer gets no notice');
});

test('collecting a bounty heralds Bounty Collected exactly once per battle', async () => {
    const placed = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 2_000 });
    assert.equal(placed.statusCode, 200, JSON.stringify(placed.body));

    const battleId = 'pvp-bounty-herald-battle-12345678';
    await seedHunterWin(battleId);

    const first = await call(HUNTER, { action: 'claim', battleId });
    assert.equal(first.statusCode, 200, JSON.stringify(first.body));
    assert.equal(first.body?.amount, 2_000);
    const second = await call(HUNTER, { action: 'claim', battleId });
    assert.equal(second.statusCode, 200, JSON.stringify(second.body));
    assert.equal(second.body?.alreadyClaimed, true);
    assert.equal(second.body?.amount, 2_000, 'the settled amount is replayed for the battle result');
    assert.deepEqual(second.body?.balances, first.body?.balances);
    const saveAfterReplay = await kv.get<{ character: { ryo: number } }>(`save:${HUNTER}`);
    assert.equal(saveAfterReplay?.character.ryo, 2_100, 'reading the receipt cannot pay twice');
    const readOnly = await call(HUNTER, { action: 'receipt', battleId });
    assert.equal(readOnly.statusCode, 200, JSON.stringify(readOnly.body));
    assert.equal(readOnly.body?.amount, 2_000);
    assert.equal((await call(TARGET, { action: 'receipt', battleId })).statusCode, 403, 'the loser cannot inspect the winner payout');
    assert.equal((await kv.get<{ character: { ryo: number } }>(`save:${HUNTER}`))?.character.ryo, 2_100);

    const session = await kv.get<Record<string, unknown>>(`pvp:${battleId}`);
    await kv.set(`pvp:${battleId}`, { ...session, createdAt: Date.now() - 2 * 60 * 60 * 1_000 - 1 });
    const lateReplay = await call(HUNTER, { action: 'claim', battleId });
    assert.equal(lateReplay.statusCode, 200, JSON.stringify(lateReplay.body));
    assert.equal(lateReplay.body?.amount, 2_000, 'the settled receipt remains readable after the new-claim window closes');

    const posts = await feedOf('bounty_claimed');
    assert.equal(posts.length, 1, JSON.stringify(posts));
    assert.equal(posts[0].importance, 'high');
    assert.equal(posts[0].title, 'Bounty Collected');
    assert.equal(posts[0].message, 'Bounty Hunter collected the 2,000-ryo bounty on Bounty Target.');
    assert.equal(posts[0].receiptId, `bounty-claimed:${battleId}`);
    const chat = (await kv.get<Array<Record<string, unknown>>>('chat:village:ashen-leaf-village')) ?? [];
    assert.equal(chat.filter((m) => m.receiptId === posts[0].receiptId).length, 1);
    // The loser is told exactly once (the retry short-circuits before paying).
    const notices = (await kv.get<Array<Record<string, unknown>>>(`offline-notices:${TARGET}`)) ?? [];
    const claimed = notices.filter((n) => n.kind === 'bounty-claimed');
    assert.equal(claimed.length, 1, JSON.stringify(notices));
    assert.equal(claimed[0].by, 'Bounty Hunter');
    assert.equal(claimed[0].amount, 2_000);
    assert.equal(claimed[0].sector, 0);
    assert.equal(await kv.get(`offline-notices:${HUNTER}`), null, 'winner gets no notice');
});

test('legacy shared proxy IP cannot block bounty placement or payout', async () => {
    const oldProxyIp = '79.127.200.33';
    for (const player of [PLACER, HUNTER, TARGET]) {
        await kv.set(`player-ip:${player}:${oldProxyIp}`, true);
    }
    await kv.set(`player-fp:${HUNTER}:${'a'.repeat(32)}`, true);
    await kv.set(`player-fp:${TARGET}:${'b'.repeat(32)}`, true);

    const placed = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 2_000 });
    assert.equal(placed.statusCode, 200, JSON.stringify(placed.body));

    const battleId = 'pvp-bounty-legacy-proxy-ip-12345678';
    await seedHunterWin(battleId);
    const claimed = await call(HUNTER, { action: 'claim', battleId });
    assert.equal(claimed.statusCode, 200, JSON.stringify(claimed.body));
    assert.equal(claimed.body?.amount, 2_000);
    assert.equal(claimed.body?.voided, undefined);
    assert.equal((await kv.get<{ character: { ryo: number } }>(`save:${HUNTER}`))?.character.ryo, 2_100);
});

test('verified shared visitor IP still blocks bounty placement', async () => {
    const sharedVisitorIp = '86.123.45.67';
    await kv.set(`player-ip:${PLACER}:v2:${sharedVisitorIp}`, true);
    await kv.set(`player-ip:${TARGET}:v2:${sharedVisitorIp}`, true);

    const result = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 2_000 });
    assert.equal(result.statusCode, 403, JSON.stringify(result.body));
    assert.equal((await kv.get<{ character: { ryo: number } }>(`save:${PLACER}`))?.character.ryo, 50_000);
});

test('a delayed reward confirmation can still collect a bounty that predates the battle', async () => {
    const battleId = 'pvp-bounty-delayed-settlement-12345678';
    const createdAt = Date.now() - 3 * 60 * 60_000;
    const endedAt = createdAt + 5 * 60_000;
    await kv.set('pvp:bounties', { bounties: [{
        target: 'Bounty Target', amount: 2_000, contributors: [PLACER], updatedAt: createdAt - 60_000,
    }] });
    await seedHunterWin(battleId);
    const session = await kv.get<Record<string, unknown>>(`pvp:${battleId}`);
    await kv.set(`pvp:${battleId}`, { ...session, createdAt, endedAt });

    const result = await call(HUNTER, { action: 'claim', battleId });
    assert.equal(result.statusCode, 200, JSON.stringify(result.body));
    assert.equal(result.body?.amount, 2_000);
    assert.equal((await kv.get<{ character: { ryo: number } }>(`save:${HUNTER}`))?.character.ryo, 2_100);
});

test('a delayed claim cannot collect a bounty posted after its battle', async () => {
    const battleId = 'pvp-bounty-later-head-12345678';
    const createdAt = Date.now() - 3 * 60 * 60_000;
    const endedAt = createdAt + 5 * 60_000;
    await seedHunterWin(battleId);
    const session = await kv.get<Record<string, unknown>>(`pvp:${battleId}`);
    await kv.set(`pvp:${battleId}`, { ...session, createdAt, endedAt });
    const placed = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 2_000 });
    assert.equal(placed.statusCode, 200, JSON.stringify(placed.body));

    const result = await call(HUNTER, { action: 'claim', battleId });
    assert.equal(result.statusCode, 200, JSON.stringify(result.body));
    assert.equal(result.body?.amount, 0);
    assert.equal((await kv.get<{ character: { ryo: number } }>(`save:${HUNTER}`))?.character.ryo, 100);
    const board = await kv.get<{ bounties: Array<{ amount: number }> }>('pvp:bounties');
    assert.equal(board?.bounties[0]?.amount, 2_000);
});

test('a battle beyond the sealed recovery horizon cannot collect a bounty', async () => {
    const battleId = 'pvp-bounty-expired-recovery-12345678';
    const endedAt = Date.now() - 49 * 60 * 60_000;
    await kv.set('pvp:bounties', { bounties: [{
        target: 'Bounty Target', amount: 2_000, contributors: [PLACER], updatedAt: endedAt - 60_000,
    }] });
    await seedHunterWin(battleId);
    const session = await kv.get<Record<string, unknown>>(`pvp:${battleId}`);
    await kv.set(`pvp:${battleId}`, { ...session, createdAt: endedAt - 5 * 60_000, endedAt });

    const result = await call(HUNTER, { action: 'claim', battleId });
    assert.equal(result.statusCode, 409, JSON.stringify(result.body));
    assert.equal((await kv.get<{ character: { ryo: number } }>(`save:${HUNTER}`))?.character.ryo, 100);
});

test('a no-bounty win settles successfully even when both players share a connection', async () => {
    const battleId = 'pvp-no-bounty-shared-connection-12345678';
    await stampSharedConnection();
    await seedHunterWin(battleId);

    const first = await call(HUNTER, { action: 'claim', battleId });
    assert.equal(first.statusCode, 200, JSON.stringify(first.body));
    assert.equal(first.body?.ok, true);
    assert.equal(first.body?.amount, 0);
    assert.equal(first.body?.voided, undefined, 'no bounty is a plain successful no-op');
    assert.ok(await kv.get(`pvp:bounty-claimed:${battleId}`), 'the battle is consumed even when no bounty exists');

    // A bounty posted after this battle must not become collectible by retrying
    // the old settlement callback.
    const placedLater = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 1_000 });
    assert.equal(placedLater.statusCode, 200, JSON.stringify(placedLater.body));
    const retry = await call(HUNTER, { action: 'claim', battleId });
    assert.equal(retry.statusCode, 200, JSON.stringify(retry.body));
    assert.equal(retry.body?.alreadyClaimed, true);
    const board = await kv.get<{ bounties: Array<{ target: string; amount: number }> }>('pvp:bounties');
    assert.equal(board?.bounties[0]?.amount, 1_000, 'the later bounty remains available to a legitimate hunter');
});

test('a shared-connection bounty is preserved but does not fail battle completion', async () => {
    const placed = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 2_000 });
    assert.equal(placed.statusCode, 200, JSON.stringify(placed.body));
    await stampSharedConnection();

    const battleId = 'pvp-bounty-shared-connection-12345678';
    await seedHunterWin(battleId);
    const result = await call(HUNTER, { action: 'claim', battleId });

    assert.equal(result.statusCode, 200, JSON.stringify(result.body));
    assert.equal(result.body?.ok, true);
    assert.equal(result.body?.amount, 0);
    assert.equal(result.body?.voided, 'shared-connection');
    assert.ok(await kv.get(`pvp:bounty-claimed:${battleId}`), 'the voided callback is idempotently consumed');

    const hunterSave = await kv.get<{ character: { ryo: number } }>(`save:${HUNTER}`);
    assert.equal(hunterSave?.character.ryo, 100, 'the shared-connection winner receives no payout');
    const board = await kv.get<{ bounties: Array<{ target: string; amount: number }> }>('pvp:bounties');
    assert.equal(board?.bounties[0]?.amount, 2_000, 'the bounty remains for another player');
    assert.equal((await feedOf('bounty_claimed')).length, 0, 'a voided payout emits no herald');
});

async function expiredContract() {
    const { creditBountyPlacement, BOUNTY_EXPIRY_MS } = await import('./_bounty.js');
    const deadline = Date.now() - 60_000;
    const board = creditBountyPlacement({ bounties: [] }, {
        placer: PLACER, ownerId: '11111111-1111-4111-8111-111111111111', amount: 2_000, target: 'Bounty Target',
    }, deadline - BOUNTY_EXPIRY_MS)!;
    await kv.set('pvp:bounties', board);
    return { board, deadline, hunterId: contractHunterIdFor('Bounty Target', board.bounties[0]) };
}

test('a contract waiting for the refund sweep no longer sends a hunter', async () => {
    const { hunterId } = await expiredContract();
    const result = await call(TARGET, { action: 'ai-hunter-start', hunterId });
    assert.deepEqual(result.body, { ok: false, reason: 'no-bounty' });
});

test('a hunter fight cannot open at the exact expiry of its contract', async () => {
    const { hunterId, deadline } = await expiredContract();
    const { buildWorldAiFightSpec } = await import('../missions/_world-ai-fight.js');
    const start = (now: number) => buildWorldAiFightSpec({
        playerName: TARGET, now, request: { kind: 'bounty-hunter', sourceId: hunterId, sector: 25 },
        save: { currentSector: 25, character: { name: 'Bounty Target', level: 20 } },
    });
    assert.equal((await start(deadline - 1)).context.sourceId, hunterId);
    await assert.rejects(start(deadline), /world-bounty-missing/);
});

for (const mode of ['duel', 'camp'] as const) {
    test(`a ${mode} win cannot take a pool due back to its contributors before the next board read`, async () => {
        const { board } = await expiredContract();
        if (mode === 'duel') {
            const battleId = 'pvp-late-contract-claim-123456';
            await seedHunterWin(battleId);
            const reply = await call(HUNTER, { action: 'claim', battleId });
            assert.equal(reply.statusCode, 200);
            assert.equal(reply.body?.amount, 0);
        } else {
            const { settleBountyForSessionlessKill } = await import('./_bounty-settle.js');
            const result = await settleBountyForSessionlessKill({
                attackerSlug: HUNTER, victimSlug: TARGET, victimName: 'Bounty Target', rewardEligible: true,
            });
            assert.equal(result.amount, 0);
        }
        assert.deepEqual(await kv.get('pvp:bounties'), board);
        assert.equal((await kv.get<{ character: { ryo: number } }>(`save:${HUNTER}`))?.character.ryo, 100);
    });
}

test('a recent win cannot collect a bounty that was first posted after the duel', async () => {
    const battleId = 'pvp-recent-contract-claim-123456';
    await seedHunterWin(battleId);
    const session = await kv.get<Record<string, unknown>>(`pvp:${battleId}`);
    await kv.set(`pvp:${battleId}`, { ...session, createdAt: Date.now() - 30_000, endedAt: Date.now() - 20_000 });
    const placed = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 2_000 });
    assert.equal(placed.statusCode, 200);
    const board = await kv.get('pvp:bounties');
    const claim = await call(HUNTER, { action: 'claim', battleId });
    assert.equal(claim.statusCode, 200);
    assert.equal(claim.body?.amount, 0);
    assert.deepEqual(await kv.get('pvp:bounties'), board);
});

test('the board and new stake receipts hide heads whose refund is still pending', async t => {
    const { board } = await expiredContract();
    const { EXPIRY_REFUNDS_KEY } = await import('./_bounty-expiry.js');
    const write = kv.hset.bind(kv);
    let blocked = 0;
    t.mock.method(kv, 'hset', async (...args: Parameters<typeof kv.hset>) => {
        if (args[0] === EXPIRY_REFUNDS_KEY) {
            blocked++;
            throw new Error('refund journal unavailable');
        }
        return write(...args);
    });
    const listed = await call(HUNTER, {}, 'GET');
    assert.equal(listed.statusCode, 200);
    assert.deepEqual(listed.body?.bounties, []);
    assert.deepEqual(await kv.get('pvp:bounties'), board);
    const rejected = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 2_000 });
    assert.equal(rejected.statusCode, 400);
    assert.equal((await kv.get<{ character: { ryo: number } }>(`save:${PLACER}`))?.character.ryo, 50_000);

    const placed = await call(PLACER, { action: 'place', target: 'Bounty Hunter', amount: 2_000 });
    assert.equal(placed.statusCode, 200);
    assert.ok(blocked > 0);
    assert.deepEqual((placed.body?.bounties as { target: string }[]).map(head => head.target), ['Bounty Hunter']);
});

test('a pre-deadline reservation remains payable once after the contract expires', async () => {
    const { board, deadline } = await expiredContract();
    const { reserveBountyClaim } = await import('./_bounty.js');
    const { duelBountyClaimId } = await import('./_bounty-claim.js');
    const battleId = 'pvp-on-time-reservation-123456';
    const at = deadline - 1;
    await seedHunterWin(battleId);
    const session = await kv.get<Record<string, unknown>>(`pvp:${battleId}`);
    await kv.set(`pvp:${battleId}`, { ...session, createdAt: at - 10_000, endedAt: at });
    const reserved = reserveBountyClaim(board, 'Bounty Target', { id: duelBountyClaimId(battleId), winner: HUNTER, at, battleId });
    assert.equal(reserved.ok, true);
    await kv.set('pvp:bounties', reserved.board);
    for (let i = 0; i < 2; i++) {
        const reply = await call(HUNTER, { action: 'claim', battleId });
        assert.equal(reply.statusCode, 200);
        assert.equal(reply.body?.amount, 2_000);
        assert.equal((await kv.get<{ character: { ryo: number } }>(`save:${HUNTER}`))?.character.ryo, 2_100);
    }
});

// Owner ruling, 2027-01-02: a top-up after the knockout does not cancel the
// hunter's claim. Only a bounty first posted after the duel is off limits.
test('a recent duel still collects a bounty that was topped up after the win', async () => {
    const battleId = 'pvp-recent-top-up-claim-123456';
    const at = Date.now() - 20_000;
    const { creditBountyPlacement } = await import('./_bounty.js');
    const before = creditBountyPlacement({ bounties: [] }, {
        placer: PLACER, amount: 2_000, target: 'Bounty Target',
    }, at - 15_000)!;
    await kv.set('pvp:bounties', before);
    await seedHunterWin(battleId);
    const session = await kv.get<Record<string, unknown>>(`pvp:${battleId}`);
    await kv.set(`pvp:${battleId}`, { ...session, createdAt: at - 10_000, endedAt: at });
    const topUp = await call(PLACER, { action: 'place', target: 'Bounty Target', amount: 3_000 });
    assert.equal(topUp.statusCode, 200);
    const claim = await call(HUNTER, { action: 'claim', battleId });
    assert.equal(claim.statusCode, 200);
    assert.equal(claim.body?.amount, 5_000);
    assert.deepEqual((await kv.get<{ bounties: unknown[] }>('pvp:bounties'))?.bounties, []);
    assert.equal((await kv.get<{ character: { ryo: number } }>(`save:${HUNTER}`))?.character.ryo, 5_100);
});
