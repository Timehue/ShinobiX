import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

type Kv = typeof import('../_storage.js').kv;
let kv: Kv;
let mod: typeof import('./_ranked-2v2.js');
let settle: typeof import('./_ranked-2v2-settlement.js');
let format: typeof import('./_ranked-format.js');
let towerEngine: typeof import('../towers/_engine.js');
let towerPvp: typeof import('../towers/_pvp-session.js');
let towerSession: typeof import('../towers/_tower-session.js');
let makeRng: typeof import('../towers/_sim.js').makeRng;

const A1 = 'ash', A2 = 'briar', B1 = 'cinder', B2 = 'dune';
const ALL = [A1, A2, B1, B2];
const ID_A = `r2v2-${'a'.repeat(32)}`;
const ID_B = `r2v2-${'b'.repeat(32)}`;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    mod = await import('./_ranked-2v2.js');
    settle = await import('./_ranked-2v2-settlement.js');
    format = await import('./_ranked-format.js');
    towerEngine = await import('../towers/_engine.js');
    towerPvp = await import('../towers/_pvp-session.js');
    towerSession = await import('../towers/_tower-session.js');
    ({ makeRng } = await import('../towers/_sim.js'));
});
after(() => { delete process.env.SHINOBIX_QA_MEMORY_KV; });

async function seed(level = 40): Promise<void> {
    for (const prefix of ['ranked-2v2:*', 'battle-lock:*', 'tower-pvp:*']) {
        for (const key of await kv.keys(prefix)) await kv.del(key);
    }
    for (const slug of ALL) {
        await kv.set(`save:${slug}`, {
            character: {
                name: slug, level, ranked2v2Rating: 1000,
                maxHp: 1200, maxChakra: 200, maxStamina: 200,
                specialty: 'Taijutsu', stats: { strength: 200 }, jutsu: [],
            },
        });
    }
}
beforeEach(() => seed());

const entry = (duoId: string, slugs: string[], rating: number, joinedAt: number) =>
    ({ duoId, slugs, rating, joinedAt });

describe('ranked 2v2 pairing', { concurrency: false }, () => {
    it('requires an accepted partner before the duo can queue', async () => {
        const invited = await mod.inviteRanked2v2Partner({ actor: A1, target: A2 });
        assert.equal(invited.ok, true);
        if (!invited.ok) return;
        assert.equal(invited.value.status, 'forming');
        assert.equal(mod.duoIsQueueable(invited.value), false, 'an unaccepted invite is not a duo');

        const early = await mod.queueRanked2v2(A1);
        assert.equal(early.ok, false);
        if (!early.ok) assert.equal(early.code, 'duo-incomplete');

        const accepted = await mod.acceptRanked2v2Invite(A2);
        assert.equal(accepted.ok, true);
        if (!accepted.ok) return;
        assert.equal(accepted.value.status, 'ready');
        assert.equal(mod.duoIsQueueable(accepted.value), true);
    });

    it('refuses self-pairing, double-booking, and poaching a partnered shinobi', async () => {
        assert.equal((await mod.inviteRanked2v2Partner({ actor: A1, target: A1 })).ok, false);
        await mod.inviteRanked2v2Partner({ actor: A1, target: A2 });
        assert.equal((await mod.inviteRanked2v2Partner({ actor: A1, target: B1 })).ok, false, 'cannot hold two duos');
        assert.equal((await mod.inviteRanked2v2Partner({ actor: B1, target: A2 })).ok, false, 'cannot poach');
    });

    it('reserves the same invitee only once across simultaneous invitations', async () => {
        const attempts = await Promise.all([A1, B1].map(actor => mod.inviteRanked2v2Partner({ actor, target: A2 })));
        assert.equal(attempts.filter(attempt => attempt.ok).length, 1);
        const partner = (await mod.duoForPlayer(A2))!;
        for (const actor of [A1, B1]) {
            const duo = await mod.duoForPlayer(actor);
            if (partner.members.some(m => m.slug === actor)) assert.equal(duo?.id, partner.id);
            else assert.equal(duo, null);
        }
    });

    it('unqueue leaves both partners able to queue again without another invitation', async () => {
        await mod.inviteRanked2v2Partner({ actor: A1, target: A2 });
        await mod.acceptRanked2v2Invite(A2);
        await mod.queueRanked2v2(A1);
        for (const actor of [A2, A1]) assert.ok((await mod.unqueueRanked2v2(actor)).ok);
        for (const actor of [A1, A2]) {
            const view = await mod.ranked2v2Status(actor);
            assert.equal(view.queue.state, 'idle');
            assert.equal(view.duo?.status, 'ready');
        }
        assert.ok((await mod.queueRanked2v2(A2)).ok);
        assert.equal((await mod.ranked2v2Status(A1)).queue.state, 'queued');
    });

    it('does not queue a disbanded duo if the partner leaves during admission', async t => {
        await mod.inviteRanked2v2Partner({ actor: A1, target: A2 });
        await mod.acceptRanked2v2Invite(A2);
        const get = kv.get.bind(kv);
        let left = false;
        t.mock.method(kv, 'get', async (key: string) => {
            if (!left && key === 'save:' + A2) {
                left = true;
                assert.ok((await mod.leaveRanked2v2Duo(A2)).ok);
            }
            return get(key);
        });
        const result = await mod.queueRanked2v2(A1);
        assert.ok(left);
        assert.equal(result.ok, false);
        assert.equal(await kv.get(mod.RANKED_2V2_QUEUE_KEY), null);
    });

    it('does not use an old waiting row when a duo has expired or a partner has moved on', async () => {
        for (const missing of ['record', 'partner']) {
            await seed();
            await mod.inviteRanked2v2Partner({ actor: A1, target: A2 });
            const accepted = await mod.acceptRanked2v2Invite(A2);
            assert.ok(accepted.ok);
            assert.ok((await mod.queueRanked2v2(A1)).ok);
            if (missing === 'record') await kv.del(mod.duoKey(accepted.value.id));
            else await kv.set(mod.duoPlayerKey(A2), ID_B);
            await mod.inviteRanked2v2Partner({ actor: B1, target: B2 });
            await mod.acceptRanked2v2Invite(B2);
            const next = await mod.queueRanked2v2(B1);
            assert.ok(next.ok && next.value.state === 'queued', missing);
            assert.equal(next.value.waiting, 1);
            for (const slug of ALL) {
                assert.equal(await kv.get(mod.duoMatchKey(slug)), null);
                assert.equal(await kv.get('battle-lock:' + slug), null);
            }
        }
    });

    it('does not strand the inviter when the partner index write fails', async t => {
        const set = kv.set.bind(kv);
        const outage = t.mock.method(kv, 'set', async (...args: Parameters<Kv['set']>) => {
            if (args[0] === mod.duoPlayerKey(A2)) throw new Error('invite index interrupted');
            return set(...args);
        });
        await assert.rejects(mod.inviteRanked2v2Partner({ actor: A1, target: A2 }), /invite index interrupted/);
        outage.mock.restore();
        for (const slug of [A1, A2]) assert.equal(await kv.get(mod.duoPlayerKey(slug)), null);
        assert.ok((await mod.inviteRanked2v2Partner({ actor: A1, target: A2 })).ok);
    });

    it('publishes no battle when a player index fails and allows a clean retry', async t => {
        for (const [actor, target] of [[A1, A2], [B1, B2]] as const) {
            await mod.inviteRanked2v2Partner({ actor, target });
            await mod.acceptRanked2v2Invite(target);
        }
        await mod.queueRanked2v2(A1);
        const set = kv.set.bind(kv);
        const outage = t.mock.method(kv, 'set', async (...args: Parameters<Kv['set']>) => {
            if (args[0] === mod.duoMatchKey(A1)) throw new Error('match index interrupted');
            return set(...args);
        });
        await assert.rejects(mod.queueRanked2v2(B1), /match index interrupted/);
        outage.mock.restore();
        assert.deepEqual(await kv.keys('tower-pvp:match:*'), []);
        for (const slug of ALL) {
            assert.equal(await kv.get(mod.duoMatchKey(slug)), null);
            assert.equal(await kv.get('battle-lock:' + slug), null);
            assert.equal((await mod.duoForPlayer(slug))?.status, 'ready');
        }
        const redo = await mod.queueRanked2v2(B1);
        assert.ok(redo.ok && redo.value.state === 'matched');
        for (const slug of ALL) assert.equal((await mod.ranked2v2Status(slug)).match?.matchId, redo.value.matchId);
    });

    it('keeps all four seats if a team status write is interrupted after publication', async t => {
        for (const [actor, target] of [[A1, A2], [B1, B2]] as const) {
            await mod.inviteRanked2v2Partner({ actor, target });
            await mod.acceptRanked2v2Invite(target);
        }
        await mod.queueRanked2v2(A1);
        const key = mod.duoKey((await mod.duoForPlayer(A1))!.id);
        const set = kv.set.bind(kv);
        const outage = t.mock.method(kv, 'set', async (...args: Parameters<Kv['set']>) => {
            if (args[0] === key) throw new Error('team status interrupted');
            return set(...args);
        });
        const started = await mod.queueRanked2v2(B1);
        outage.mock.restore();
        assert.ok(started.ok && started.value.state === 'matched');
        assert.equal(await kv.get(mod.RANKED_2V2_QUEUE_KEY), null);
        for (const slug of ALL) {
            const lease = await kv.get<{ battleId: string }>('battle-lock:' + slug);
            assert.equal(lease?.battleId, started.value.matchId);
            assert.equal((await mod.ranked2v2Status(slug)).match?.matchId, started.value.matchId);
        }
    });

    it('requires both partners to be above level 10', async () => {
        await seed(10);
        const low = await mod.inviteRanked2v2Partner({ actor: A1, target: A2 });
        assert.equal(low.ok, false);
        if (!low.ok) assert.equal(low.code, 'ranked-level-locked');
        await seed(11);
        assert.equal((await mod.inviteRanked2v2Partner({ actor: A1, target: A2 })).ok, true);
    });

    it('rechecks both partners when an existing duo queues', async () => {
        await seed(11);
        await mod.inviteRanked2v2Partner({ actor: A1, target: A2 });
        await mod.acceptRanked2v2Invite(A2);
        const saved = await kv.get<{ character: { level: number } }>(`save:${A2}`);
        assert.ok(saved);
        await kv.set(`save:${A2}`, { ...saved, character: { ...saved.character, level: 10 } });
        const queued = await mod.queueRanked2v2(A1);
        assert.equal(queued.ok, false);
        if (!queued.ok) assert.equal(queued.code, 'ranked-level-locked');
    });

    it('preserves the waiting duo if an incoming partner is injured as the queue is read', async t => {
        for (const [actor, target] of [[A1, A2], [B1, B2]] as const) {
            await mod.inviteRanked2v2Partner({ actor, target });
            await mod.acceptRanked2v2Invite(target);
        }
        assert.ok((await mod.queueRanked2v2(A1)).ok);
        const waiting = await kv.get(mod.RANKED_2V2_QUEUE_KEY);
        const get = kv.get.bind(kv);
        const before = await kv.get<{ character: Record<string, unknown> }>(`save:${B2}`);
        assert.ok(before);
        let injured = false;
        t.mock.method(kv, 'get', async (key: string) => {
            if (!injured && key === mod.RANKED_2V2_QUEUE_KEY) {
                injured = true;
                await kv.set(`save:${B2}`, { ...before, character: { ...before.character, hp: 0 } });
            }
            return get(key);
        });
        const result = await mod.queueRanked2v2(B1);
        assert.ok(injured);
        assert.ok(!result.ok && result.code === 'member-unavailable');
        assert.deepEqual(await kv.get(mod.RANKED_2V2_QUEUE_KEY), waiting);
        assert.deepEqual(await kv.keys('tower-pvp:match:*'), []);
        assert.equal((await mod.ranked2v2Status(B2)).queue.state, 'idle');
        await kv.set(`save:${B2}`, before);
        const recovered = await mod.queueRanked2v2(B2);
        assert.ok(recovered.ok && recovered.value.state === 'matched');
    });

    it('lets either partner leave, freeing both to pair again', async () => {
        await mod.inviteRanked2v2Partner({ actor: A1, target: A2 });
        await mod.acceptRanked2v2Invite(A2);
        await mod.leaveRanked2v2Duo(A2);
        assert.equal(await mod.duoForPlayer(A1), null, 'the abandoned partner is not stranded');
        assert.equal(await mod.duoForPlayer(A2), null);
        assert.equal((await mod.inviteRanked2v2Partner({ actor: A1, target: B1 })).ok, true);
    });
});

describe('ranked 2v2 matchmaking', { concurrency: false }, () => {
    it('requires BOTH duos to accept the rating gap', () => {
        const now = 1_000_000;
        const fresh = entry(ID_A, [A1, A2], 1000, now);
        assert.equal(mod.duosPairable(fresh, entry(ID_B, [B1, B2], 1080, now), now), true);
        assert.equal(mod.duosPairable(fresh, entry(ID_B, [B1, B2], 2000, now), now), false);
        // A long wait widens only the waiter's own tolerance.
        assert.equal(mod.duosPairable(entry(ID_B, [B1, B2], 2000, now - 120_000), fresh, now), false);
    });

    it('never matches a duo against itself or a shared account', () => {
        const now = 1_000_000;
        const a = entry(ID_A, [A1, A2], 1000, now);
        assert.equal(mod.duosPairable(a, a, now), false);
        assert.equal(mod.duosPairable(a, entry(ID_B, [A1, B2], 1000, now), now), false,
            'the same shinobi cannot appear on both sides');
    });

    it('pairs the longest-waiting eligible duo', () => {
        const now = 1_000_000;
        const picked = mod.selectOpponentDuo(entry(ID_A, [A1, A2], 1000, now), [
            entry(`r2v2-${'c'.repeat(32)}`, ['echo', 'fern'], 1010, now - 1_000),
            entry(ID_B, [B1, B2], 1020, now - 30_000),
        ], now);
        assert.equal(picked?.duoId, ID_B, 'oldest-waiting first, so nobody starves');
    });

    it('drops stale, duplicate and malformed queue rows', () => {
        const now = 1_000_000;
        const kept = mod.pruneQueue([
            entry(ID_A, [A1, A2], 1000, now - 1_000),
            entry(ID_A, [A1, A2], 1000, now - 2_000),
            entry(ID_B, [B1, B2], 1000, now - 10 * 60_000),
            entry(`r2v2-${'d'.repeat(32)}`, [A1], 1000, now),
            { duoId: 'nope', slugs: [A1, A2], rating: 1000, joinedAt: now },
        ], now);
        assert.deepEqual(kept.map(row => row.duoId), [ID_A]);
    });

    it('publishes one four-player match with each duo kept whole', async () => {
        await mod.inviteRanked2v2Partner({ actor: A1, target: A2 });
        await mod.acceptRanked2v2Invite(A2);
        const queued = await mod.queueRanked2v2(A1);
        assert.ok(queued.ok && queued.value.state === 'queued', 'first duo waits');

        await mod.inviteRanked2v2Partner({ actor: B1, target: B2 });
        await mod.acceptRanked2v2Invite(B2);
        const matched = await mod.queueRanked2v2(B1);
        assert.ok(matched.ok && matched.value.state === 'matched', 'second duo completes the match');

        const match = (await mod.ranked2v2Status(A1)).match!;
        assert.equal(match.binding?.kind, 'ranked-2v2');
        const amber = match.roster.filter(m => m.teamId === 'amber').map(m => m.slug).sort();
        const violet = match.roster.filter(m => m.teamId === 'violet').map(m => m.slug).sort();
        const duoA = [A1, A2].sort();
        const duoB = [B1, B2].sort();
        // Whichever side each duo lands on, a PAIR is never split across teams.
        assert.ok(
            (JSON.stringify(amber) === JSON.stringify(duoA) && JSON.stringify(violet) === JSON.stringify(duoB))
            || (JSON.stringify(amber) === JSON.stringify(duoB) && JSON.stringify(violet) === JSON.stringify(duoA)),
            `duos must stay whole, got amber=${amber} violet=${violet}`,
        );
        for (const slug of ALL) {
            const lease = await kv.get<{ meta?: { mode?: string } }>(`battle-lock:${slug}`);
            assert.equal(lease?.meta?.mode, 'ranked-2v2', `${slug} holds a ranked lease`);
        }
    });

    it('equalizes stats, mastery and gear for every fighter but keeps their own chosen weapon', async () => {
        // Give each fighter deliberately different real stats/gear/weapon
        // choices, and leave one (B2) with no ranked weapon preference at all.
        for (const [slug, weapon] of [
            [A1, 'elderbranch-katana'], [A2, 'tempest-fang-blade'],
            [B1, 'black-lotus-dagger'], [B2, undefined],
        ] as const) {
            await kv.set(`save:${slug}`, {
                character: {
                    name: slug, level: slug === A1 ? 15 : slug === B1 ? 100 : 40, ranked2v2Rating: 1000,
                    maxHp: 1200, maxChakra: 200, maxStamina: 200,
                    specialty: 'Taijutsu', stats: { strength: 1 },
                    equippedJutsuIds: ['starter-nin-fire-2'],
                    jutsuMastery: [{ jutsuId: 'starter-nin-fire-2', level: 1 }],
                    equipment: { hand: 'training-katana', body: 'cloth-robe' },
                    ...(weapon ? { rankedFormatWeaponId: weapon } : {}),
                },
            });
        }
        await mod.inviteRanked2v2Partner({ actor: A1, target: A2 });
        await mod.acceptRanked2v2Invite(A2);
        await mod.queueRanked2v2(A1);
        await mod.inviteRanked2v2Partner({ actor: B1, target: B2 });
        await mod.acceptRanked2v2Invite(B2);
        await mod.queueRanked2v2(B1);

        const match = (await mod.ranked2v2Status(A1)).match!;
        const weaponBySlug: Record<string, string> = {
            [A1]: 'elderbranch-katana', [A2]: 'tempest-fang-blade',
            [B1]: 'black-lotus-dagger', [B2]: format.RANKED_FORMAT_DEFAULT_WEAPON_ID,
        };
        for (const slug of ALL) {
            const actor = match.combat.actors.find(candidate => candidate.ownerSlug === slug)!;
            const character = actor.character as Record<string, unknown>;
            const stats = character.stats as Record<string, number>;
            for (const field of Object.keys(format.RANKED_FORMAT_MAX_STATS)) {
                assert.equal(stats[field], format.RANKED_FORMAT_MAX_STATS[field], `${slug}.${field} is maxed`);
            }
            const equipment = character.equipment as Record<string, string>;
            assert.equal(equipment.body, format.RANKED_FORMAT_NEUTRAL_EQUIPMENT.body, `${slug} wears the neutral set, not their own`);
            assert.equal(equipment.thrown, format.RANKED_FORMAT_NEUTRAL_EQUIPMENT.thrown);
            assert.equal(equipment.item3, 'item-smoke-bomb', `${slug} receives the neutral Smoke Bomb`);
            assert.ok((character.pvpItems as Array<{ id: string }>).some(item => item.id === 'item-smoke-bomb'),
                `${slug} can use the equipped Smoke Bomb`);
            assert.equal(equipment.hand, weaponBySlug[slug], `${slug} keeps their own chosen (or defaulted) weapon`);
            assert.equal(character.rankedFormatCombat, true);
            assert.equal((character.jutsuMastery as Array<{ jutsuId: string; level: number }>).find(row => row.jutsuId === 'starter-nin-fire-2')?.level, 50);
            assert.equal(actor.itemCharges?.[format.RANKED_FORMAT_NEUTRAL_EQUIPMENT.thrown], format.RANKED_FORMAT_CONSUMABLE_CHARGES);
            assert.equal(actor.itemCharges?.['item-smoke-bomb'], format.RANKED_FORMAT_CONSUMABLE_CHARGES);
            assert.equal((await kv.get<{ character: { jutsuMastery: Array<{ level: number }> } }>(`save:${slug}`))?.character.jutsuMastery[0]?.level, 1);
        }
        towerEngine.startRound(match.combat);
        const caster = towerSession.activeActor(match.combat)!;
        assert.ok(towerEngine.applyAction(match.combat, towerPvp.TOWER_PVP_FLOOR,
            { actorId: caster.id, type: 'item', itemId: 'item-smoke-bomb' }, makeRng(1)).applied);
        assert.equal(caster.itemCharges?.['item-smoke-bomb'], format.RANKED_FORMAT_CONSUMABLE_CHARGES - 1);
        for (const actor of match.combat.actors) {
            assert.ok(actor.statuses.some(status => status.source === 'item-smoke-bomb' && status.kind === 'negative'),
                `${actor.name} is covered by the ranked Smoke Bomb`);
        }
    });

    it('refuses to queue a duo whose partner is already in another battle', async () => {
        await mod.inviteRanked2v2Partner({ actor: A1, target: A2 });
        await mod.acceptRanked2v2Invite(A2);
        await kv.set(`battle-lock:${A2}`, {
            battleId: 'tower-elsewhere', kind: 'battleTowers', screen: 'battleTowers',
            startedAt: Date.now(), meta: { runId: 'tower-elsewhere' },
        });
        const blocked = await mod.queueRanked2v2(A1);
        assert.equal(blocked.ok, false);
        if (!blocked.ok) assert.equal(blocked.code, 'member-busy');
    });
});

describe('ranked 2v2 rating', { concurrency: false }, () => {
    async function matchedPair() {
        await mod.inviteRanked2v2Partner({ actor: A1, target: A2 });
        await mod.acceptRanked2v2Invite(A2);
        await mod.queueRanked2v2(A1);
        await mod.inviteRanked2v2Partner({ actor: B1, target: B2 });
        await mod.acceptRanked2v2Invite(B2);
        await mod.queueRanked2v2(B1);
        return (await mod.ranked2v2Status(A1)).match!;
    }

    it('moves both winners up and both losers down, exactly once', async () => {
        const base = await matchedPair();
        const amberSlugs = base.roster.filter(m => m.teamId === 'amber').map(m => m.slug);
        const done = { ...base, status: 'done' as const, winner: 'amber' as const, updatedAt: Date.now() };

        const lines = await settle.settleRanked2v2Match(done);
        assert.ok(lines && lines.length === 4, 'every fighter is rated');
        for (const line of lines!) {
            assert.equal(line.outcome, amberSlugs.includes(line.slug) ? 'win' : 'loss');
            assert.ok(line.delta >= 8, 'a rated result moves at least the Elo floor');
        }
        const winner = await kv.get<{ character?: Record<string, number> }>(`save:${amberSlugs[0]}`);
        assert.ok((winner?.character?.ranked2v2Rating ?? 0) > 1000, 'winner gained');
        assert.equal(winner?.character?.ranked2v2Wins, 1);

        const settledRating = winner?.character?.ranked2v2Rating;
        for (let attempt = 0; attempt < 3; attempt += 1) await settle.settleRanked2v2Match(done);
        const stable = await kv.get<{ character?: Record<string, number> }>(`save:${amberSlugs[0]}`);
        assert.equal(stable?.character?.ranked2v2Rating, settledRating, 'rating never moves twice for one match');
        assert.equal(stable?.character?.ranked2v2Wins, 1);
        for (const slug of ALL) {
            assert.equal((await mod.ranked2v2Status(slug)).match, null, `${slug} is released from the finished match`);
            assert.equal((await mod.duoForPlayer(slug))?.status, 'ready', `${slug} can queue again`);
        }
        // The route's towerPvpState call releases terminal battle leases before
        // settlement; this unit test drives the rating function directly.
        const { releaseTowerBattleLeases } = await import('../towers/_battle-lease.js');
        await releaseTowerBattleLeases(base.matchId, ALL);
        const requeued = await mod.queueRanked2v2(A1);
        assert.ok(requeued.ok && requeued.value.state === 'queued', 'a settled duo can start another search');
    });

    it('keeps a partly settled match recoverable until all four saves are credited', async () => {
        const base = await matchedPair();
        const done = { ...base, status: 'done' as const, winner: 'amber' as const };
        const missing = B2;
        const saved = await kv.get(`save:${missing}`);
        await kv.del(`save:${missing}`);
        const partial = await settle.settleRanked2v2Match(done);
        assert.equal(partial?.length, 3);
        assert.equal((await mod.ranked2v2Status(A1)).match?.matchId, base.matchId);
        await kv.set(`save:${missing}`, saved);
        const complete = await settle.settleRanked2v2Match(done);
        assert.equal(complete?.length, 4);
        assert.equal((await mod.ranked2v2Status(A1)).match, null);
    });

    it('keeps the idle recovery all four fighters earned since their last save', async () => {
        // Any one of the four settles all four, and the other three are
        // usually offline by then. A raw version bump fenced their
        // regeneration cursors to now and discarded every point recovered.
        const base = await matchedPair();
        // The route releases the terminal battle leases before it settles
        // (towerPvpState); a held lease is a battle, not idle time.
        const { releaseTowerBattleLeases } = await import('../towers/_battle-lease.js');
        await releaseTowerBattleLeases(base.matchId, ALL);
        const at = Date.now() - 30_000;
        for (const slug of ALL) {
            const saved = await kv.get<{ character: Record<string, unknown> }>(`save:${slug}`);
            await kv.set(`save:${slug}`, {
                ...saved, _saveVersion: 1, _saveAt: at, _regenAt: at,
                character: { ...saved!.character, hp: 10, maxHp: 100, chakra: 20, maxChakra: 100, stamina: 0, maxStamina: 100 },
            });
        }
        const lines = await settle.settleRanked2v2Match({ ...base, status: 'done', winner: 'amber', updatedAt: Date.now() });
        assert.equal(lines?.length, 4, 'every fighter is rated');
        for (const line of lines!) {
            const saved = await kv.get<Record<string, any>>(`save:${line.slug}`);
            const character = saved!.character;
            assert.equal(character.ranked2v2Rating, 1000 + (line.outcome === 'win' ? line.delta : -line.delta), `${line.slug} was rated`);
            assert.equal(line.saveVersion, saved!._saveVersion, `${line.slug}: the line reports the committed version`);
            assert.ok(character.hp >= 40, `${line.slug}: hp ${character.hp} lost the idle recovery`);
            assert.ok(character.chakra >= 50, `${line.slug}: chakra ${character.chakra} lost the idle recovery`);
            assert.ok(character.stamina >= 30, `${line.slug}: stamina ${character.stamina} lost the idle recovery`);
            // Rating moves no vital, so the write carries the settled cursor.
            assert.ok(Number(saved!._regenAt) >= at + 30_000 - 1_000, `${line.slug}: cursor ${saved!._regenAt} fell behind the recovery`);
            assert.equal((Number(saved!._regenAt) - at) % 1_000, 0, `${line.slug}: cursor ${saved!._regenAt} was fenced to the write, not carried`);
        }
    });

    it('rates nobody for a duel that never happened', async () => {
        const base = await matchedPair();
        const cancelled = { ...base, status: 'cancelled' as const, winner: null, updatedAt: Date.now() };
        assert.deepEqual(await settle.settleRanked2v2Match(cancelled), []);
        const untouched = await kv.get<{ character?: Record<string, number> }>(`save:${A1}`);
        assert.equal(untouched?.character?.ranked2v2Rating, 1000);
        assert.equal(untouched?.character?.ranked2v2Wins ?? 0, 0);
        assert.equal(untouched?.character?.ranked2v2Losses ?? 0, 0);
    });

    it('leaves the solo 1v1 ladder untouched', async () => {
        const base = await matchedPair();
        await settle.settleRanked2v2Match({ ...base, status: 'done', winner: 'amber', updatedAt: Date.now() });
        const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${A1}`);
        assert.equal(save?.character?.rankedRating, undefined, '2v2 must not touch the solo ladder');
    });

    it('ignores a match that is not ranked 2v2', async () => {
        const base = await matchedPair();
        assert.equal(await settle.settleRanked2v2Match({
            ...base,
            binding: { kind: 'public-queue' as const },
            status: 'done' as const,
            winner: 'amber' as const,
        }), null, 'the open queue can never move a ladder');
    });
});
