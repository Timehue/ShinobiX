import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'test-only-ambush-delivery';
delete process.env.ADMIN_PASSWORD;

let kv: typeof import('../_storage.js').kv;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
let handler: typeof import('./wanderer-ambush.js').default;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    handler = (await import('./wanderer-ambush.js')).default as unknown as typeof handler;
});

let sequence = 0;
let playerName = '';
let saveKey: string;
let tokenKey: string;
const chain = { chainId: 'grove_wave_018', sector: 60, kind: 'wanderer-ambush', sourceId: 'wanderer-ambush' };
const token = { ...chain, baseline: 70, at: 1001, authority: 'world-ai-chain' };
const wins = [0, 1, 2, 3].map(stage => ({ ...chain, stage, id: chain.chainId + ':' + stage, proofId: 'wave_' + stage }));
const pending = {
    ...chain, kind: 'wanderer-ambush-reward', claimId: `ambush:${chain.chainId}:${chain.sector}`, createdAt: 12,
};
const base = {
    name: playerName, level: 45, ryo: 500, fateShards: 8, boneCharms: 1, totalAiKills: 74,
    worldAiChainWins: wins, worldAiPendingOutcome: pending,
};
beforeEach(async () => {
    // Keep unrelated sessions independent of the per-player request budget.
    playerName = base.name = 'grovewatch' + ++sequence;
    saveKey = `save:${playerName}`;
    tokenKey = `wanderer-ambush:${playerName}`;
    for (const key of await kv.keys('*')) await kv.del(key);
    await kv.set(saveKey, { _saveVersion: 1, character: base });
    await kv.set(tokenKey, token);
});

async function claim(claimId?: unknown) {
    let status = 200;
    let data: Record<string, unknown> = {};
    const res = {
        setHeader() { return this; },
        status(value: number) { status = value; return this; },
        json(value: Record<string, unknown>) { data = value; return this; },
        end() { return this; },
    };
    await handler({
        method: 'POST', body: { action: 'claim', playerName, ...(claimId !== undefined ? { claimId } : {}) },
        headers: { 'x-player-token': issuePlayerToken(playerName) },
        socket: { remoteAddress: '127.0.0.128' },
    } as never, res as never);
    assert.equal(status, 200, JSON.stringify(data));
    return data;
}

const saved = async () => (await kv.get<{character: Record<string, unknown>}>(saveKey))!.character;

test('a token surviving a committed ambush reward cannot pay the same chain a second time', async () => {
    const paid = await claim();
    assert.equal(paid.ok, true);
    assert.equal(paid.replayed, undefined);
    const before = await saved();
    assert.equal(before.wandererAmbushRewardCount, 1);
    assert.equal(before.worldAiPendingOutcome, null);
    // Simulate interruption after the save commit and before token cleanup.
    await kv.set(tokenKey, token);
    const retry = await claim();
    assert.equal(retry.replayed, true);
    assert.deepEqual(retry.reward, paid.reward);
    assert.deepEqual(retry.totals, paid.totals);
    assert.deepEqual(await saved(), before);
    assert.equal(await kv.get(tokenKey), null);
});

test('settling an earlier handoff leaves the new ambush token untouched', async () => {
    const newer = { ...token, at: 2002, chainId: 'next_wave_012' };
    await kv.set(tokenKey, newer);
    assert.equal((await claim()).ok, true);
    assert.deepEqual(await kv.get(tokenKey), newer);
    assert.equal((await claim()).reason, 'incomplete');
    assert.equal((await saved()).wandererAmbushRewardCount, 1);
});

test('gaps cannot count as wave zero or block a complete, correctly bound ambush', async () => {
    await kv.set(saveKey, { _saveVersion: 1, character: {
        ...base, worldAiChainWins: [{ ...wins[0], stage: null }, ...wins.slice(1)],
    } });
    assert.equal((await claim()).reason, 'incomplete');
    assert.equal((await saved()).ryo, base.ryo);
    await kv.set(saveKey, { _saveVersion: 2, character: {
        ...base, worldAiChainWins: [null, ...wins], redeemedWandererAmbushes: [null],
    } });
    assert.equal((await claim()).ok, true);
    assert.equal((await claim()).replayed, true);
    assert.equal((await saved()).wandererAmbushRewardCount, 1);
});

test('token-only recovery of a sealed clear and a late pending outcome refer to one payout', async () => {
    await kv.set(saveKey, { _saveVersion: 1, character: { ...base, worldAiPendingOutcome: null } });
    const paid = await claim();
    assert.equal(paid.ok, true);
    const before = await saved();
    await kv.set(saveKey, { _saveVersion: 3, character: { ...before, worldAiPendingOutcome: pending } });
    const replay = await claim();
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.totals, paid.totals);
    assert.equal((await saved()).worldAiPendingOutcome, null);
    assert.equal((await saved()).wandererAmbushRewardCount, 1);
});

test('a token-only receipt written under its original id is honored after the handoff returns', async () => {
    const reward = { ryo: 25, fateShards: 1, boneCharms: 0 };
    const paid = { id: token.baseline + ':' + token.at, source: 'legacy', reward };
    await kv.set(saveKey, { _saveVersion: 3, character: {
        ...base, redeemedWandererAmbushes: [paid], wandererAmbushRewardCount: 1,
    } });
    const replay = await claim();
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.reward, reward);
    assert.equal((await saved()).worldAiPendingOutcome, null);
    assert.equal((await saved()).ryo, base.ryo);
    assert.deepEqual((await saved()).redeemedWandererAmbushes, [paid]);
});

test('a replacement token arriving during reward cleanup survives the committed claim', async t => {
    const replacement = { ...token, chainId: 'fresh_wave_037', at: 4018 };
    const delIfEqual = kv.delIfEqual.bind(kv);
    t.mock.method(kv, 'delIfEqual', async (key: string, expected: unknown) => {
        if (key === tokenKey) await kv.set(tokenKey, replacement);
        return delIfEqual(key, expected);
    });
    assert.equal((await claim()).ok, true);
    assert.deepEqual(await kv.get(tokenKey), replacement);
    assert.equal((await saved()).wandererAmbushRewardCount, 1);
});

test('the same four exact waves are required when a duplicate replaces a missing victory', async () => {
    const other = { ...wins[2], chainId: 'different_run' };
    const incomplete = [wins[0], wins[1], wins[1], other, wins[3]];
    await kv.set(saveKey, { _saveVersion: 1, character: { ...base, worldAiChainWins: incomplete } });
    const response = await claim();
    assert.equal(response.ok, false);
    assert.equal(response.reason, 'incomplete');
    assert.deepEqual(await kv.get(tokenKey), token);
    assert.deepEqual((await saved()).worldAiPendingOutcome, pending);
    assert.equal((await saved()).ryo, base.ryo);
});

test('a clear deferred at the daily cap remains collectible the following day without a token', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const capped = { ...base, wandererAmbushRewardDate: today, wandererAmbushRewardCount: 3 };
    await kv.set(saveKey, { _saveVersion: 1, character: capped });
    const deferred = await claim(pending.claimId);
    assert.equal(deferred.reason, 'daily-cap');
    assert.ok(typeof deferred.retryAfterMs === 'number' && deferred.retryAfterMs > 0 && deferred.retryAfterMs <= 86_400_000);
    assert.deepEqual(await saved(), capped);
    await kv.del(tokenKey);
    await kv.set(saveKey, { _saveVersion: 2, character: { ...capped, wandererAmbushRewardDate: '2000-01-01' } });
    assert.equal((await claim()).ok, true);
    assert.equal((await saved()).wandererAmbushRewardCount, 1);
    assert.equal((await saved()).worldAiPendingOutcome, null);
    assert.equal((await claim()).replayed, true);
});

test('a late or malformed ambush request cannot collect the current four waves', async () => {
    for (const id of ['ambush:stale_wave_119:60', 'ambush:grove_wave_018:61', {}, '', null]) {
        const response = await claim(id);
        assert.equal(response.ok, false);
        assert.deepEqual(await saved(), base);
        assert.deepEqual(await kv.get(tokenKey), token);
    }
    const paid = await claim(pending.claimId);
    assert.equal(paid.ok, true);
    assert.equal(paid.claimId, pending.claimId);
    const replay = await claim(pending.claimId);
    assert.equal(replay.claimId, pending.claimId);
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.reward, paid.reward);
    assert.equal((await claim('ambush:stale_wave_119:60')).ok, false);
    assert.equal((await saved()).wandererAmbushRewardCount, 1);
});

test('a delayed retry returns its own receipt while leaving a later complete run intact', async () => {
    const previous = { claimId: 'ambush:other_wave_079:60', reward: { ryo: 123, boneCharms: 1, fateShards: 0 } };
    const before = {
        ...base, redeemedWandererAmbushes: [{ ...previous, id: 'world:' + previous.claimId, source: 'world-ai-chain' }],
    };
    await kv.set(saveKey, { _saveVersion: 4, character: before });
    const retry = await claim(previous.claimId);
    assert.equal(retry.replayed, true);
    assert.equal(retry.claimId, previous.claimId);
    assert.deepEqual(retry.reward, previous.reward);
    assert.equal(retry._saveVersion, 4);
    assert.deepEqual(await saved(), before);
    assert.deepEqual(await kv.get(tokenKey), token);
    const paid = await claim(pending.claimId);
    assert.equal(paid.claimId, pending.claimId);
    assert.equal(paid.replayed, undefined);
    const oldAgain = await claim(previous.claimId);
    assert.equal(oldAgain.claimId, previous.claimId);
    assert.equal(oldAgain.replayed, true);
    assert.deepEqual(oldAgain.reward, previous.reward);
    assert.deepEqual(oldAgain.character, paid.character);
    assert.equal((await saved()).wandererAmbushRewardCount, 1);
});

test('an identified claim cannot fall back to an unrelated preexisting start token', async () => {
    const before = { ...base, worldAiPendingOutcome: null, worldAiChainWins: [] };
    await kv.set(saveKey, { _saveVersion: 4, character: before });
    const old = { baseline: 70, at: 1001 };
    await kv.set(tokenKey, old);
    assert.equal((await claim(pending.claimId)).ok, false);
    assert.deepEqual(await saved(), before);
    assert.deepEqual(await kv.get(tokenKey), old);
});
