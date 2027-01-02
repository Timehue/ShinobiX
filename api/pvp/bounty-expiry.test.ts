import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { BOUNTY_BOARD_MAX, BOUNTY_EXPIRY_MS, BOUNTY_EXPIRY_SINCE, bountyPostedAt, creditBountyPlacement, expiredBounties, normalizeBoard, placeBounty, type BountyBoard } from './_bounty.js';

// Board-brick exploit: a head left the board only when its target lost a duel
// or deleted their account, so 50 minimum stakes on inactive accounts filled
// the board forever. Heads now expire BOUNTY_EXPIRY_DAYS after first posting
// and each backer's recorded stake is refunded exactly once.

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.BOUNTY_OWNER_REFUNDS_ENABLED = '1';
let kv: typeof import('../_storage.js').kv;
let expiry: typeof import('./_bounty-expiry.js');
let refunds: typeof import('./_bounty-deleted-target.js');
let handler: (req: never, res: never) => Promise<unknown>;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    expiry = await import('./_bounty-expiry.js');
    refunds = await import('./_bounty-deleted-target.js');
    handler = (await import('./bounty.js')).default as unknown as typeof handler;
});
const KEY = 'pvp:bounties';
const ids = { kaze: '11111111-1111-4111-8111-111111111111', rival: '22222222-2222-4222-8222-222222222222' };
const save = (name: string) => ({ _saveVersion: 1, character: { name, ryo: 100 } });
const balance = async (name: string) => (await kv.get<ReturnType<typeof save>>(`save:${name}`))!.character.ryo;
const place = (board: BountyBoard, owner: keyof typeof ids, amount: number, at: number, target = 'Sleeper') =>
    normalizeBoard(creditBountyPlacement(board, { placer: owner, ownerId: ids[owner], target, amount }, at)!);
const T0 = 1_000_000;

beforeEach(async () => {
    for (const key of await kv.keys('*')) await kv.del(key);
    for (const name of ['kaze', 'rival']) await kv.set(`save:${name}`, save(name));
    for (const [name, bountyOwnerId] of Object.entries(ids)) await kv.set(`auth:${name}`, { bountyOwnerId, hash: name, salt: name });
});

test('expiry runs from the first posting; a top-up does not extend it', () => {
    let board = place({ bounties: [] }, 'kaze', 2_000, T0);
    board = place(board, 'rival', 1_000, T0 + BOUNTY_EXPIRY_MS - 10);
    assert.equal(bountyPostedAt(board.bounties[0]), T0);
    assert.equal(expiredBounties(board, T0 + BOUNTY_EXPIRY_MS - 1).length, 0);
    assert.equal(expiredBounties(board, T0 + BOUNTY_EXPIRY_MS).length, 1);
    // A legacy head with no postedAt falls back to updatedAt, and a top-up keeps that stamp.
    const later = BOUNTY_EXPIRY_SINCE + 1_000;
    const legacy = normalizeBoard({ bounties: [{ target: 'Old', amount: 1_000, contributors: ['kaze'], updatedAt: later }] });
    assert.equal(bountyPostedAt(place(legacy, 'rival', 1_000, later + 5, 'Old').bounties[0]), later);
    // A head older than the expiry feature starts its clock at the cutover, so
    // the deploy itself does not take every old head down at once.
    assert.equal(bountyPostedAt({ updatedAt: T0 }), BOUNTY_EXPIRY_SINCE);
});

test('an expired head comes down and refunds each backer their recorded stake, not the fee', async () => {
    let board = place({ bounties: [] }, 'kaze', 2_000, T0);
    board = place(board, 'rival', 1_000, T0 + 1);
    board = place(board, 'kaze', 500, T0 + 2);
    board = place(board, 'rival', 1_000, T0 + 3, 'Fresh');
    await kv.set(KEY, board);

    assert.deepEqual((await expiry.expireStaleBounties(T0 + BOUNTY_EXPIRY_MS - 1)).expired, []);
    assert.equal(normalizeBoard(await kv.get(KEY)).bounties.length, 2);

    const out = await expiry.expireStaleBounties(T0 + BOUNTY_EXPIRY_MS);
    assert.deepEqual(out.expired, ['sleeper']);
    assert.deepEqual(out.refunded, { kaze: 2_500, rival: 1_000 });
    assert.deepEqual(out.failures, []);
    assert.equal(await balance('kaze'), 2_600, 'the stakes come back; the burned 15% fee does not');
    assert.equal(await balance('rival'), 1_100);
    assert.deepEqual(normalizeBoard(await kv.get(KEY)).bounties.map(b => b.target), ['Fresh'], 'a younger head stays');
    // Each backer is told once per head, with their whole stake on it.
    const inbox = async (name: string) => (await kv.get<Array<{ kind: string; by: string; amount?: number }>>(`offline-notices:${name}`)) ?? [];
    assert.deepEqual((await inbox('kaze')).map(n => [n.kind, n.by, n.amount]), [['bounty-refunded', 'sleeper', 2_500]]);
    assert.deepEqual((await inbox('rival')).map(n => [n.kind, n.by, n.amount]), [['bounty-refunded', 'sleeper', 1_000]]);

    // Idempotent: another sweep, or the refund settler, never pays twice.
    await expiry.expireStaleBounties(T0 + BOUNTY_EXPIRY_MS + 1);
    await refunds.settleBountyOwnerRefunds(T0 + BOUNTY_EXPIRY_MS + 2);
    assert.equal(await balance('kaze'), 2_600);
    assert.equal(await balance('rival'), 1_100);
    assert.equal((await inbox('kaze')).length, 1, 'a repeat sweep sends no second notice');
});

test('expiry refunds pay by default, with the deletion cutover flag unset', async () => {
    delete process.env.BOUNTY_OWNER_REFUNDS_ENABLED;
    try {
        await kv.set(KEY, place(place({ bounties: [] }, 'kaze', 2_000, T0), 'rival', 1_000, T0));
        const out = await expiry.expireStaleBounties(T0 + BOUNTY_EXPIRY_MS);
        assert.deepEqual(out.expired, ['sleeper']);
        assert.deepEqual(out.refunded, { kaze: 2_000, rival: 1_000 });
        assert.deepEqual(out.failures, []);
        assert.equal(await balance('kaze'), 2_100);
        assert.equal(await balance('rival'), 1_100);
        assert.deepEqual(Object.keys(await kv.hgetall(expiry.EXPIRY_REFUNDS_KEY) ?? {}), [], 'the payout intent is closed');
        // Re-running, with or without the flag, never pays again.
        await expiry.expireStaleBounties(T0 + BOUNTY_EXPIRY_MS + 1);
        process.env.BOUNTY_OWNER_REFUNDS_ENABLED = '1';
        await refunds.settleBountyOwnerRefunds(T0 + BOUNTY_EXPIRY_MS + 2);
        assert.equal(await balance('kaze'), 2_100);
        assert.equal(await balance('rival'), 1_100);
    } finally { process.env.BOUNTY_OWNER_REFUNDS_ENABLED = '1'; }
});

test('with the flag unset, an expiry payout interrupted mid-way resumes on the next board read', async () => {
    delete process.env.BOUNTY_OWNER_REFUNDS_ENABLED;
    const original = kv.compareSet;
    try {
        await kv.set(KEY, place(place({ bounties: [] }, 'kaze', 2_000, T0), 'rival', 1_000, T0));
        kv.compareSet = async (key, expected, value, ...rest) => {
            // The reservation lands; every write recording a credit as paid is lost.
            const paidRow = (value as { entries?: Array<{ paidAt?: number }> } | null)?.entries?.some(entry => entry.paidAt !== undefined);
            if (key.startsWith(refunds.BOUNTY_OWNER_REFUND_PREFIX) && paidRow) throw new Error('lost escrow write');
            return original.call(kv, key, expected, value, ...rest);
        };
        const first = await expiry.expireStaleBounties(T0 + BOUNTY_EXPIRY_MS);
        kv.compareSet = original;
        assert.ok(first.failures.length > 0);
        assert.equal(await balance('kaze'), 2_100, 'the credit landed before the lost write');
        const resumed = await expiry.expireStaleBounties(T0 + BOUNTY_EXPIRY_MS + 1);
        assert.deepEqual(resumed.refunded, {}, 'the receipt proves the earlier credit');
        assert.deepEqual(resumed.failures, []);
        assert.equal(await balance('kaze'), 2_100);
        assert.equal(await balance('rival'), 1_100);
        assert.deepEqual(Object.keys(await kv.hgetall(expiry.EXPIRY_REFUNDS_KEY) ?? {}), []);
    } finally { kv.compareSet = original; process.env.BOUNTY_OWNER_REFUNDS_ENABLED = '1'; }
});

test('a refund retried after a lost escrow write pays each backer once (receipt per head + backer)', async () => {
    await kv.set(KEY, place(place({ bounties: [] }, 'kaze', 2_000, T0), 'rival', 1_000, T0));
    const original = kv.compareSet;
    let dropped = 0;
    kv.compareSet = async (key, expected, value, ...rest) => {
        // The credits commit, then the write recording them as paid is lost.
        const paidRow = (value as { entries?: Array<{ paidAt?: number }> } | null)?.entries?.some(entry => entry.paidAt !== undefined);
        if (key.startsWith(refunds.BOUNTY_OWNER_REFUND_PREFIX) && paidRow && dropped++ === 0) throw new Error('lost escrow write');
        return original.call(kv, key, expected, value, ...rest);
    };
    let first;
    try { first = await expiry.expireStaleBounties(T0 + BOUNTY_EXPIRY_MS); } finally { kv.compareSet = original; }
    assert.ok(first.failures.length > 0, JSON.stringify(first));
    assert.equal(await balance('kaze'), 2_100, JSON.stringify(first));
    assert.equal(await balance('rival'), 1_100);
    const retried = await refunds.settleBountyOwnerRefunds(T0 + BOUNTY_EXPIRY_MS + 1);
    assert.deepEqual(retried.refunded, {}, 'the retry finds each in-save receipt and credits nothing');
    assert.deepEqual(retried.remaining, []);
    assert.equal(await balance('kaze'), 2_100);
    assert.equal(await balance('rival'), 1_100);
});

test('a full board of stale minimum heads clears on the next board read', async () => {
    let board: BountyBoard = { bounties: [] };
    for (let i = 0; i < BOUNTY_BOARD_MAX; i++) board = place(board, 'kaze', 1_000, T0, `Idle${i}`);
    await kv.set(KEY, board);
    const full = placeBounty({ placerName: 'rival', targetName: 'Someone', amount: 1_000, placerRyo: 10_000, targetExists: true, board: normalizeBoard(await kv.get(KEY)) }, Date.now());
    assert.equal(full.ok, false);

    const res = { status(code: number) { this.code = code; return this; }, setHeader() {}, json(body: unknown) { this.body = body; return this; }, end() { return this; }, code: 0, body: null as unknown };
    await handler({ method: 'GET', headers: {}, query: {} } as never, res as never);
    assert.equal(res.code, 200);
    assert.deepEqual((res.body as { bounties: unknown[] }).bounties, []);
    assert.equal(await balance('kaze'), 100 + BOUNTY_BOARD_MAX * 1_000);
    const reopened = placeBounty({ placerName: 'rival', targetName: 'Someone', amount: 1_000, placerRyo: 10_000, targetExists: true, board: normalizeBoard(await kv.get(KEY)) }, Date.now());
    assert.equal(reopened.ok, true);
});

test('a legacy head whose stakes cannot be attributed stays on the board instead of vanishing', async () => {
    await kv.set(KEY, { bounties: [{ target: 'Old', amount: 3_000, contributors: ['kaze'], updatedAt: T0 }] });
    assert.deepEqual((await expiry.expireStaleBounties(T0 + BOUNTY_EXPIRY_MS)).expired, [], 'old heads get the grace period first');
    const out = await expiry.expireStaleBounties(BOUNTY_EXPIRY_SINCE + BOUNTY_EXPIRY_MS * 10);
    assert.deepEqual(out.expired, []);
    assert.equal(normalizeBoard(await kv.get(KEY)).bounties[0]?.amount, 3_000, 'the pool stays claimable on the board');
    assert.equal((await kv.keys(`${refunds.BOUNTY_OWNER_REFUND_PREFIX}*`)).length, 0, 'nothing is moved into a held escrow');
    // A head that is only PARTLY attributed is treated the same way.
    let board = place({ bounties: [] }, 'kaze', 2_000, T0);
    board = { bounties: [{ ...board.bounties[0], amount: 2_500 }] };
    assert.equal(expiredBounties(normalizeBoard(board), T0 + BOUNTY_EXPIRY_MS * 10).length, 0);
});

test('the board tells players when each head comes down, and shows no date on one that never will', async () => {
    const now = Date.now();
    let board = place({ bounties: [] }, 'kaze', 2_000, now, 'Fresh');
    board = { bounties: [...board.bounties, { target: 'Old', amount: 3_000, contributors: ['kaze'], updatedAt: now }] };
    await kv.set(KEY, board);
    const res = { status(code: number) { this.code = code; return this; }, setHeader() {}, json(body: unknown) { this.body = body; return this; }, end() { return this; }, code: 0, body: null as unknown };
    await handler({ method: 'GET', headers: {}, query: {} } as never, res as never);
    const rows = (res.body as { bounties: Array<{ target: string; expiresAt?: number }> }).bounties;
    assert.equal(rows.find((r) => r.target === 'Fresh')?.expiresAt, now + BOUNTY_EXPIRY_MS, 'the same clock expiry uses');
    assert.equal(rows.find((r) => r.target === 'Old')?.expiresAt, undefined, 'an unattributed head never expires');
});

test('an expired contract rejects a fresh stake while the refund is outstanding', async () => {
    const board = place({ bounties: [] }, 'kaze', 2_000, T0);
    const stake = (now: number) => placeBounty({
        board, targetName: 'Sleeper', targetExists: true, placerName: 'rival',
        ownerId: ids.rival, placerRyo: 10_000, amount: 1_000,
    }, now);
    assert.ok(stake(T0 + BOUNTY_EXPIRY_MS - 1).ok);
    assert.equal(stake(T0 + BOUNTY_EXPIRY_MS).ok, false);
});
