import assert from 'node:assert/strict';
import { test } from 'node:test';
import { _makeMemoryKv } from '../_storage.js';
import { extendAiFightAuthority } from './_ai-fight-extend.js';
import { AI_FIGHT_EXTENDED_MAX_SECONDS, AI_FIGHT_TOKEN_TTL_SECONDS, aiFightTokenExpiresAt, aiFightTokenKey, type AiFightToken } from './_ai-fight-token.js';
import { inspectAiFightRedemptionAuthority } from './_ai-fight-redemption-authority.js';
import { worldAiActiveKey, worldAiChainKey } from './_world-ai-fight.js';

const MIN = 60_000;
const NAME = 'extendfixture';

function token(mintedAt: number, extra: Partial<AiFightToken> = {}): AiFightToken {
    return { playerName: NAME, tokenId: 'tok-1', mintedAt, maxXp: 1, maxRyo: 1, battleKind: 'world', sessionRuntime: 'solo-pve', sessionId: 'sess-1', ...extra };
}

// The report used to refuse a fight won after minute 30 of its token's life,
// although the session it settles from was still live (its expiry slides with
// every action). A played fight now carries its authority with it.
test('a fight still being played extends its token, pointer and raid reservation', async () => {
    const kv = _makeMemoryKv();
    const minted = 1_000_000_000;
    await kv.set(aiFightTokenKey(NAME, 'tok-1'), token(minted, { raidTokenId: 'raid-0001' }));
    await kv.set(worldAiActiveKey(NAME), { playerName: NAME, token: 'tok-1', sessionId: 'sess-1' });
    await kv.set(`raid-token:${NAME}:raid-0001`, { status: 'reserved', aiFightToken: 'tok-1', sessionId: 'sess-1' });

    // Early in the fight, plenty of life is left: nothing is rewritten.
    await extendAiFightAuthority({ sessionId: 'sess-1', ownerSlug: NAME, expiresAt: minted + 35 * MIN }, minted + 5 * MIN, kv);
    assert.equal((await kv.get<AiFightToken>(aiFightTokenKey(NAME, 'tok-1')))?.extendedUntil, undefined);

    // At minute 25 the session runs to minute 55: the token follows it.
    await extendAiFightAuthority({ sessionId: 'sess-1', ownerSlug: NAME, expiresAt: minted + 55 * MIN }, minted + 25 * MIN, kv);
    const extended = await kv.get<AiFightToken>(aiFightTokenKey(NAME, 'tok-1'));
    assert.equal(extended?.extendedUntil, minted + 65 * MIN);
    assert.equal(aiFightTokenExpiresAt(extended!), minted + 65 * MIN);

    // The payout check honours it: a win at minute 33 is redeemable.
    const inspection = inspectAiFightRedemptionAuthority({ character: {}, token: 'tok-1', fingerprint: 'f', mintedAt: minted,
        now: minted + 33 * MIN, date: '2026-12-16', paysReward: false, extendedUntil: extended!.extendedUntil });
    assert.equal(inspection.ok, true);
    // Without the extension the same report would have been refused.
    const unextended = inspectAiFightRedemptionAuthority({ character: {}, token: 'tok-1', fingerprint: 'f', mintedAt: minted,
        now: minted + 33 * MIN, date: '2026-12-16', paysReward: false });
    assert.equal(unextended.ok, false);
});

test('progress during a long world wave keeps only its own live cursor available to settle', async () => {
    const minted = 1_000_000_000;
    for (const state of ['same', 'later', 'different', 'closed', 'missing']) {
        const kv = _makeMemoryKv();
        const worldContext = { kind: 'wanderer-ambush' as const, sourceId: 'wanderer-ambush', sector: 10,
            stage: 1, chainId: 'chain1234', displayName: 'Road Bandit', nextStage: 2 };
        const key = worldAiChainKey(NAME, worldContext.kind, worldContext.sourceId);
        await kv.set(aiFightTokenKey(NAME, 'tok-1'), token(minted, { worldContext }));
        await kv.set(worldAiActiveKey(NAME), { playerName: NAME, token: 'tok-1', sessionId: 'sess-1', context: worldContext });
        if (state !== 'missing') await kv.set(key, { ...worldContext, playerName: NAME, createdAt: minted,
            chainId: state === 'different' ? 'chain5678' : worldContext.chainId,
            inFlightStage: state === 'later' ? 2 : 1, nextStage: state === 'later' ? 2 : 1,
            status: state === 'closed' ? 'closed' : 'active' });
        const refreshes: number[] = [];
        const store = {
            get: kv.get.bind(kv), mget: kv.mget.bind(kv),
            compareSet: async (...args: Parameters<typeof kv.compareSet>) => {
                if (args[0] === key) refreshes.push(args[3]?.ex ?? 0);
                return kv.compareSet(...args);
            },
        };
        const before = await kv.get(key);
        await extendAiFightAuthority({ sessionId: 'sess-1', ownerSlug: NAME, expiresAt: minted + 55 * MIN }, minted + 25 * MIN, store);
        assert.equal(refreshes.length, state === 'same' ? 1 : 0, state);
        if (state === 'same') assert.ok(refreshes[0]! >= 40 * 60);
        assert.deepEqual(await kv.get(key), before);
    }
});

test('the extension never outlives its cap, and never revives a consumed token', async () => {
    const kv = _makeMemoryKv();
    const minted = 2_000_000_000;
    const capped = aiFightTokenExpiresAt(token(minted, { extendedUntil: minted + 99 * 60 * MIN }));
    assert.equal(capped, minted + AI_FIGHT_EXTENDED_MAX_SECONDS * 1000);
    assert.equal(aiFightTokenExpiresAt(token(minted)), minted + AI_FIGHT_TOKEN_TTL_SECONDS * 1000);

    // The report consumed the token: an action landing afterwards writes nothing back.
    await kv.set(`ai-fight-active:${NAME}`, { playerName: NAME, token: 'tok-1', sessionId: 'sess-1' });
    await extendAiFightAuthority({ sessionId: 'sess-1', ownerSlug: NAME, expiresAt: minted + 55 * MIN }, minted + 25 * MIN, kv);
    assert.equal(await kv.get(aiFightTokenKey(NAME, 'tok-1')), null);

    // Another fight's pointer is left alone.
    await kv.set(aiFightTokenKey(NAME, 'tok-1'), token(minted));
    await extendAiFightAuthority({ sessionId: 'other', ownerSlug: NAME, expiresAt: minted + 55 * MIN }, minted + 25 * MIN, kv);
    assert.equal((await kv.get<AiFightToken>(aiFightTokenKey(NAME, 'tok-1')))?.extendedUntil, undefined);
});
