import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'invitation-retry-test-only';
delete process.env.ADMIN_PASSWORD;

let kv: typeof import('../_storage.js').kv;
let token: typeof import('../_auth.js').issuePlayerToken;
let invites: typeof import('../pvp/_challenge-authorization.js');
let handler: typeof import('./challenge.js').default;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken: token } = await import('../_auth.js'));
    invites = await import('../pvp/_challenge-authorization.js');
    handler = (await import('./challenge.js')).default as unknown as typeof handler;
});
beforeEach(async () => {
    for (const key of await kv.keys('*')) await kv.del(key);
    for (const name of ['reed', 'stone', 'pine']) {
        await kv.set(`save:${name}`, { _saveVersion: 1, character: { name, level: 35, pets: [] } });
    }
});

async function call(player: string, body: Record<string, unknown>, method = 'POST', endpoint = handler) {
    let status = 200;
    let data: Record<string, unknown> = {};
    const res = {
        setHeader() { return this; },
        status(value: number) { status = value; return this; },
        json(result: Record<string, unknown>) { data = result; return this; },
        end() { return this; },
    };
    await endpoint({
        method, body, headers: { 'content-type': 'application/json', 'x-player-token': token(player) },
        socket: { remoteAddress: '127.0.0.36' },
    } as never, res as never);
    return { status, data };
}
const send = (id: string, toName = 'stone', fromName = 'reed') => call(fromName, {
    targetName: toName, challenge: { id, fromName, toName, mode: 'standard' },
});
const open = (challengeId: string, battleId: string) => invites.reserveChallengeForPvpSession({
    challengeId, battleId, creator: 'stone', p1: 'reed', p2: 'stone', mode: 'standard',
});
const names = async (owner: string) => (await kv.get<{ id: string }[]>(`challenges:${owner}`) ?? []).map(c => c.id);
const outgoing = async () => (await kv.get<{ challengeId: string }>('challenge-outgoing:reed'))?.challengeId;
const first = 'spar-reed-001', next = 'spar-reed-002';

test('replaying a lost send reply retains one invitation that can still start its match', async () => {
    const sent = await send(first);
    assert.equal(sent.status, 200, JSON.stringify(sent.data));
    const original = await invites.loadChallengeRecord(first);
    assert.equal((await send(first)).data.replay, true);
    assert.deepEqual(await names('stone'), [first]);
    assert.equal(await outgoing(), first);
    assert.deepEqual(await invites.loadChallengeRecord(first), original);
    assert.ok(await open(first, 'spar-start-01'));
    await invites.releaseChallengePvpReservation(first, 'unrelated-battle');
    assert.equal((await invites.loadChallengeRecord(first))?.status, 'session-started');
    await invites.releaseChallengePvpReservation(first, 'spar-start-01');
    assert.ok(await open(first, 'spar-start-02'));
});

test('reusing a retired or unrelated id does not cancel the newer invitation', async () => {
    assert.equal((await send(first)).status, 200);
    assert.equal((await send(next, 'pine')).status, 200);
    assert.equal((await send(first)).status, 409);
    assert.equal((await send(next, 'stone')).status, 409);
    assert.deepEqual(await names('stone'), []);
    assert.deepEqual(await names('pine'), [next]);
    assert.equal(await outgoing(), next);
    assert.equal((await invites.loadChallengeRecord(next))?.status, 'pending');
    assert.equal(await open(first, 'old-battle'), null);
});

test('a late retry cannot reopen a declined spar or replace the reply', async () => {
    assert.equal((await send(first)).status, 200);
    const response = await call('stone', {
        targetName: 'reed', challenge: { id: first, fromName: 'stone', toName: 'reed', declined: true },
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.challengeId, first);
    assert.equal((await send(first)).status, 409);
    assert.equal(await outgoing(), undefined);
    assert.deepEqual(await names('stone'), []);
    assert.deepEqual(await names('reed'), [first]);
});

test('simultaneous sends from one player leave only the latest live challenge', async () => {
    const replies = await Promise.all([send(first), send(next, 'pine')]);
    assert.deepEqual(replies.map(r => r.status), [200, 200]);
    const latest = await outgoing();
    assert.ok(latest === first || latest === next);
    assert.deepEqual([...await names('stone'), ...await names('pine')], [latest]);
    assert.equal((await invites.loadChallengeRecord(latest))?.status, 'pending');
    assert.equal((await invites.loadChallengeRecord(latest === first ? next : first))?.status, 'cancelled');
});

test('another delivery cannot extend an unanswered spar past three minutes or expire a bound match', async t => {
    const time = Date.now();
    let now = time;
    t.mock.method(Date, 'now', () => now);
    assert.equal((await send(first)).status, 200);
    now = time + 179_999;
    assert.equal((await send(first)).status, 200);
    assert.equal((await send(next, 'stone', 'pine')).status, 200);
    now = time + 180_000;
    assert.equal(await open(first, 'stale-spar'), null);
    assert.equal((await send(first)).status, 409);
    assert.ok(await invites.reserveChallengeForPvpSession({
        challengeId: next, battleId: 'started-battle', creator: 'stone', p1: 'pine', p2: 'stone', mode: 'standard',
    }));
    now += 180_000;
    const confirmation = await invites.resolveChallengeRecord({
        id: next, responder: 'stone', target: 'pine', resolution: 'accepted', battleId: 'started-battle',
    });
    assert.equal(confirmation?.record.status, 'accepted');
});

test('an interrupted send can restore its inbox copy without replacing a later spar', async () => {
    assert.equal((await send(first)).status, 200);
    const original = await invites.loadChallengeRecord(first);
    await kv.del('challenges:stone');
    assert.equal((await send(first)).data.replay, true);
    assert.deepEqual(await names('stone'), [first]);
    assert.deepEqual(await invites.loadChallengeRecord(first), original);
    assert.ok(await open(first, 'started-spar'));
    assert.equal((await send(next, 'pine')).status, 200);
    assert.equal((await send(first)).status, 409);
    const cancelled = await call('reed', { challengeId: first, fromName: 'reed', targetName: 'stone' }, 'DELETE');
    assert.equal(cancelled.status, 409);
    assert.equal((await invites.loadChallengeRecord(first))?.status, 'session-started');
    assert.equal(await outgoing(), next);
    assert.deepEqual(await names('pine'), [next]);
});

test('a heartbeat omits stale spars while keeping responses, live battles and event invitations', async () => {
    const heartbeat = (await import('./heartbeat.js')).default as unknown as typeof import('./heartbeat.js').default;
    const createdAt = Date.now() - 181_000;
    const old = { id: 'stale-spar', fromName: 'reed', toName: 'stone', mode: 'standard', createdAt };
    const kept = [
        { ...old, id: 'current-spar', createdAt: Date.now() },
        { ...old, id: 'resolved-spar', accepted: true },
        { ...old, id: 'declined-spar', declined: true },
        { ...old, id: 'sector-fight', battleId: 'sector-active' },
        { ...old, id: 'kage-invite', kageChallengeId: 'kage-active' },
        { ...old, id: 'campaign-fight', villageWarObjective: { objectiveId: 'fight' } },
    ];
    await kv.set('challenges:stone', [old, ...kept]);
    const beat = await call('stone', { name: 'stone', sector: 12, tile: 5, character: { level: 35 } }, 'POST', heartbeat);
    assert.equal(beat.status, 200, JSON.stringify(beat.data));
    assert.deepEqual(beat.data.pendingChallenges, kept);
    assert.deepEqual(await kv.get('challenges:stone'), [old, ...kept]);
});

test('an expired pet invitation cannot be accepted or declined even if its record remains for retries', async () => {
    const createdAt = Date.now() - 180_000;
    const id = 'pet-invite-123';
    const challenge = { id, mode: 'clanWarPet', fromName: 'reed', toName: 'stone', createdAt };
    await invites.saveChallengeRecord({ id, createdAt, from: 'reed', to: 'stone', mode: 'clanWarPet', status: 'pending', challenge });
    for (const resolution of ['accepted', 'declined'] as const) {
        const response = await call('stone', {
            targetName: 'reed', challenge: { id, fromName: 'stone', toName: 'reed', [resolution]: true },
        });
        assert.equal(response.status, 409);
        assert.match(String(response.data.error), /expired/i);
        assert.equal(await invites.resolveChallengeRecord({ id, responder: 'stone', target: 'reed', resolution }), null);
    }
    assert.equal((await invites.loadChallengeRecord(id))?.status, 'pending');
    assert.deepEqual(await names('reed'), []);
});

test('replacing a ranked notice for the same pairing keeps its entry until the live notice is cancelled', async () => {
    const ranked = await import('../pet/_ranked-preparation.js');
    const matchId = 'player-ranked-a9a9a9a9-1234-4123-8123-1234567890ab';
    await ranked.ensurePetRankedSeasonGate(kv, 1);
    await ranked.reservePlayerRankedAdmission(kv, ranked.makePlayerRankedAdmission({
        a: 'reed', b: 'stone', aLevel: 35, bLevel: 35, aRating: 1000, bRating: 1000,
        createdAt: Date.now(), matchId, seasonId: 1, seasonEpoch: 1,
    }));
    const notice = (id: string) => call('reed', {
        targetName: 'stone', challenge: {
            id, fromName: 'reed', toName: 'stone', mode: 'ranked',
            rankedMatchId: matchId, rankedSeasonId: 1, rankedSeasonEpoch: 1,
        },
    });
    assert.equal((await notice(first)).status, 200);
    assert.equal((await notice(next)).status, 200);
    assert.equal((await ranked.getPlayerRankedAdmission(kv, matchId))?.phase, 'queued');
    assert.equal((await notice(first)).status, 409);
    assert.deepEqual(await names('stone'), [next]);
    assert.equal((await notice(next)).data.replay, true);
    const battleId = 'pvp-a9a9a9a9-1234-4123-8123-1234567890ab';
    assert.ok(await invites.reserveChallengeForPvpSession({
        challengeId: next, creator: 'stone', p1: 'reed', p2: 'stone', mode: 'ranked', battleId,
    }));
    await invites.releaseChallengePvpReservation(next, battleId);
    const cancel = await call('reed', { challengeId: next, fromName: 'reed', targetName: 'stone' }, 'DELETE');
    assert.equal(cancel.status, 200);
    assert.equal(await ranked.getPlayerRankedAdmission(kv, matchId), null);
});

test('an interrupted replacement finishes after retiring its predecessor without displacing a live one', async () => {
    assert.equal((await send(first)).status, 200);
    const original = await invites.loadChallengeRecord(first);
    assert.ok(original);
    // A new id was reserved. No cancellation or inbox write has landed yet.
    await invites.saveChallengeRecord({ ...original, id: next, challenge: { ...original.challenge, id: next } });
    assert.equal((await send(next)).status, 409);
    assert.deepEqual(await names('stone'), [first]);
    assert.equal(await outgoing(), first);
    await invites.cancelChallengeRecord(first, 'reed');
    // Recovery after cancellation, before the inbox or outgoing id was saved.
    assert.equal((await send(next)).data.replay, true);
    assert.deepEqual(await names('stone'), [next]);
    assert.equal(await outgoing(), next);
    assert.ok(await open(next, 'recovered-spar'));
});
