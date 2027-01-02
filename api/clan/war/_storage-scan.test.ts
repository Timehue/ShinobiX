import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

import type { ClanWar } from './_storage.js';

type Kv = typeof import('../../_storage.js').kv;
type ClanWarStorage = typeof import('./_storage.js');

let kv: Kv;
let loadAllClanWars: ClanWarStorage['loadAllClanWars'];
let clanInActiveWar: ClanWarStorage['clanInActiveWar'];
let applyLazyClanWarExpiry: ClanWarStorage['applyLazyClanWarExpiry'];
let clanWarKey: ClanWarStorage['clanWarKey'];
let clanWarCooldownKey: ClanWarStorage['clanWarCooldownKey'];

const MATCH_ID = 'tpvp-0123456789abcdef0123456789abcdef';

before(async () => {
    ({ kv } = await import('../../_storage.js'));
    ({ loadAllClanWars, clanInActiveWar, applyLazyClanWarExpiry, clanWarKey, clanWarCooldownKey } = await import('./_storage.js'));
});

beforeEach(async () => {
    for (const key of await kv.keys('clan-war:*')) await kv.del(key);
});

function war(): ClanWar {
    return {
        id: clanWarKey('Alpha', 'Beta').slice('clan-war:'.length),
        clans: ['Alpha', 'Beta'],
        villages: { Alpha: 'moonshadow', Beta: 'stormveil' },
        hp: { Alpha: 1000, Beta: 1000 },
        startedAt: Date.now(),
        updatedAt: Date.now(),
        declaredBy: 'ash',
        pendingChallenges: [],
        completedChallenges: [],
    };
}

describe('clan-war scans', () => {
    it('list only war rows, not the 2v2 and cooldown rows under the same prefix', async () => {
        const record = war();
        await kv.set(clanWarKey('Alpha', 'Beta'), record);
        await kv.set(clanWarCooldownKey('Gamma', 'Delta'), Date.now());
        // A 2v2 duel publishes its match index when it starts and its
        // settlement receipt when it settles, both under `clan-war:`.
        await kv.set('clan-war:mpvp:cw-2v2-1', MATCH_ID);
        await kv.set(`clan-war:mpvp-settlement:${MATCH_ID}`, {
            version: 1,
            matchId: MATCH_ID,
            warId: record.id,
            challengeId: 'cw-2v2-1',
            result: 'from-wins',
            outcome: 'applied',
            settledAt: Date.now(),
        });

        const wars = await loadAllClanWars();
        assert.deepEqual(wars.map(entry => entry.id), [record.id]);
        // What the war list projects, and what declare asks before a new war.
        assert.doesNotThrow(() => wars.map(entry => applyLazyClanWarExpiry(entry, Date.now())));
        assert.equal(await clanInActiveWar('Alpha'), true);
        assert.equal(await clanInActiveWar('Gamma'), false, 'a clan that is not at war may declare one');
    });
});

describe('older clan war deadlines', () => {
    function waiting(id: string, fromClan: string, expiresAt: number, status: 'pending' | 'queuing' | 'accepted' = 'pending'): ClanWar['pendingChallenges'][number] {
        return { id, mode: 'pvp1v1', fromClan, fromPlayer: 'ash', status, expiresAt, createdAt: expiresAt - 3_600_000 };
    }

    it('chooses MVPs before a closing batch of cancellations or expirations truncates history', async () => {
        const { MAX_COMPLETED_HISTORY, applyFinalResult, finalizeClanWarEnd } = await import('./_storage.js');
        const record = war();
        const end = record.startedAt + 4_000_000;
        record.hp.Beta = 5;
        record.completedChallenges = Array.from({ length: MAX_COMPLETED_HISTORY }, (_, i) => ({
            ...waiting('past-' + i, 'Beta', end - 1), status: 'completed',
            result: i === MAX_COMPLETED_HISTORY - 1 ? 'from-wins' : 'draw',
            fromPlayer: 'ice', acceptedPlayer: 'ash', completedAt: end - 1 - i,
        }));
        const duel = waiting('duel', 'Alpha', end + 1000, 'accepted');
        record.pendingChallenges = [duel, waiting('invitation', 'Alpha', end)];
        const results = [
            finalizeClanWarEnd(record, { endedAt: end, reason: 'dissolution', winnerClan: 'Beta' }),
            applyLazyClanWarExpiry(record, end + 1).war,
            applyFinalResult(record, duel, 'from-wins', end).war,
        ];
        for (const closed of results) {
            assert.equal(closed.endedAt, end);
            assert.equal(closed.mvpByClan?.Beta, 'ice');
            assert.equal(closed.completedChallenges.length, MAX_COMPLETED_HISTORY);
            assert.equal(closed.pendingChallenges.length, 0);
        }
        assert.deepEqual(results[2].mvpByClan, { Alpha: 'ash', Beta: 'ice' });
        assert.equal(record.pendingChallenges.length, 2);
        assert.equal(record.endedAt, undefined);
    });

    it('settles either side or a draw in every mode and caps ongoing history', async () => {
        const { CHALLENGE_DAMAGE, MAX_COMPLETED_HISTORY, applyFinalResult } = await import('./_storage.js');
        for (const mode of Object.keys(CHALLENGE_DAMAGE) as (keyof typeof CHALLENGE_DAMAGE)[]) {
            for (const result of ['from-wins', 'to-wins', 'draw'] as const) {
                const record = war();
                const now = record.startedAt + 500;
                const duel = { ...waiting('duel', 'Beta', now + 1000, 'accepted'), mode,
                    tentativeResult: result, tentativeBy: 'ice', tentativeAt: now - 1 };
                record.pendingChallenges = [duel];
                record.completedChallenges = Array.from({ length: MAX_COMPLETED_HISTORY }, (_, i) => ({
                    ...waiting('past-' + i, 'Alpha', now), status: 'cancelled',
                }));
                const settled = applyFinalResult(record, duel, result, now);
                assert.deepEqual(settled.war.hp, {
                    Alpha: 1000 - (result === 'from-wins' ? CHALLENGE_DAMAGE[mode] : 0),
                    Beta: 1000 - (result === 'to-wins' ? CHALLENGE_DAMAGE[mode] : 0),
                });
                assert.equal(settled.warJustEnded, false);
                assert.equal(settled.war.completedChallenges.length, MAX_COMPLETED_HISTORY);
                assert.equal(settled.war.completedChallenges[0].result, result);
                assert.equal(settled.completed.tentativeResult, undefined);
                assert.equal(settled.completed.tentativeAt, undefined);
                assert.equal(settled.completed.tentativeBy, undefined);
                assert.deepEqual(settled.war.pendingChallenges, []);
            }
        }
    });

    it('keeps a sparse declaration active until its original deadline and closes it once', async () => {
        const { CLAN_WAR_MAX_DURATION_MS, redactClanWarForViewer, settleElapsedClanWar } = await import('./_storage.js');
        const { id, clans, startedAt } = war();
        const current = { id, clans, startedAt } as ClanWar;
        const row = clanWarKey(...clans);
        const deadline = startedAt + CLAN_WAR_MAX_DURATION_MS;
        await kv.set(row, current);
        const projected = applyLazyClanWarExpiry(current, startedAt + 1);
        assert.equal(projected.changed, false);
        assert.equal(projected.war.endedAt, undefined);
        assert.equal(await clanInActiveWar(clans[0]), true);
        assert.deepEqual(redactClanWarForViewer(current, '').pendingChallenges, []);
        assert.deepEqual(projected.war.completedChallenges, []);
        assert.deepEqual(current, { id, clans, startedAt });
        assert.deepEqual(await kv.get(row), current);

        const { closed } = await settleElapsedClanWar(row, current, deadline + 2);
        assert.ok(closed);
        assert.equal(closed.endedAt, deadline);
        assert.equal(closed.updatedAt, deadline);
        assert.equal(closed.winnerClan, undefined);
        assert.deepEqual(closed.mvpByClan, {});
        assert.equal(await kv.get(clanWarCooldownKey(...clans)), deadline);
        assert.equal((await settleElapsedClanWar(row, closed, deadline + 5)).closed, undefined);
        assert.equal(await clanInActiveWar(clans[1]), false);
    });

    it('still resolves a pending challenge when the completed list was never saved', async () => {
        const { EXPIRY_PENALTY_HP } = await import('./_storage.js');
        const record = war();
        delete (record as Partial<ClanWar>).completedChallenges;
        const due = record.startedAt + 60_000;
        record.pendingChallenges = [waiting('first', 'Alpha', due)];
        const updated = applyLazyClanWarExpiry(record, due + 1).war;
        assert.equal(updated.hp.Beta, record.hp.Beta - EXPIRY_PENALTY_HP);
        assert.deepEqual(updated.completedChallenges.map(ch => [ch.id, ch.status]), [['first', 'expired']]);
        assert.deepEqual(updated.pendingChallenges, []);
        assert.equal(applyLazyClanWarExpiry(updated, due + 2).changed, false);
    });

    it('resolves the earliest lethal penalty before later challenges, even on the first read after the war deadline', async () => {
        const { CLAN_WAR_MAX_DURATION_MS, EXPIRY_PENALTY_HP } = await import('./_storage.js');
        const record = war();
        const first = record.startedAt + 4_000_000;
        record.hp = { Alpha: EXPIRY_PENALTY_HP, Beta: EXPIRY_PENALTY_HP };
        record.pendingChallenges = [waiting('later', 'Beta', first + 100), waiting('earlier', 'Alpha', first)];
        const snapshot = structuredClone(record);
        for (const now of [first + 1, first + 101, record.startedAt + CLAN_WAR_MAX_DURATION_MS + 1]) {
            const result = applyLazyClanWarExpiry(record, now);
            assert.equal(result.war.winnerClan, 'Alpha');
            assert.equal(result.war.endedAt, first);
            assert.equal(result.needsCooldownStamp, true);
            assert.deepEqual(result.war.hp, { Alpha: EXPIRY_PENALTY_HP, Beta: 0 });
            assert.deepEqual(result.war.pendingChallenges, []);
            assert.deepEqual(result.war.completedChallenges.map(ch => [ch.id, ch.status, ch.completedAt]),
                [['later', 'cancelled', first], ['earlier', 'expired', first]]);
            assert.equal(applyLazyClanWarExpiry(result.war, now + 1).changed, false);
        }
        assert.deepEqual(record, snapshot);
    });

    it('treats simultaneous knockouts as a draw regardless of clan or challenge order', async () => {
        const { EXPIRY_PENALTY_HP } = await import('./_storage.js');
        const record = war();
        const at = record.startedAt + 4_000_000;
        record.hp = { Alpha: EXPIRY_PENALTY_HP, Beta: EXPIRY_PENALTY_HP };
        record.pendingChallenges = [waiting('a', 'Alpha', at), waiting('b', 'Beta', at)];
        for (const clans of [['Alpha', 'Beta'], ['Beta', 'Alpha']] as [string, string][]) {
            const { war: ended } = applyLazyClanWarExpiry({ ...record, clans }, at + 1);
            assert.equal(ended.winnerClan, undefined);
            assert.equal(ended.endedAt, at);
            assert.deepEqual(ended.hp, { Alpha: 0, Beta: 0 });
            assert.equal(ended.completedChallenges.filter(ch => ch.status === 'expired').length, 2);
            record.pendingChallenges.reverse();
        }
    });

    it('never charges a queue, a fight in progress or a challenge whose deadline follows the war', async () => {
        const { CLAN_WAR_MAX_DURATION_MS } = await import('./_storage.js');
        const record = war();
        const end = record.startedAt + CLAN_WAR_MAX_DURATION_MS;
        record.pendingChallenges = [waiting('solo', 'Beta', end - 9, 'queuing'), waiting('battle', 'Alpha', end - 8, 'accepted'),
            waiting('late', 'Alpha', end + 3)];
        const { war: expired } = applyLazyClanWarExpiry(record, end + 100);
        assert.equal(expired.endedAt, end);
        assert.equal(expired.winnerClan, undefined);
        assert.deepEqual(expired.hp, record.hp);
        assert.deepEqual(expired.completedChallenges.map(ch => [ch.id, ch.status]),
            [['battle', 'cancelled'], ['late', 'cancelled'], ['solo', 'expired']]);
    });
});
