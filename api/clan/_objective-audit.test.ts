import { test, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'clan-objective-audit-admin';
process.env.SESSION_SECRET = 'clan-objective-audit-secret';

/*
 * Fixes from the Clan Objectives audit (2026-12-03), on the in-memory store:
 * a finale never deadlocks the clan, won runs and points share one lifetime,
 * Fate Shards pay at most once a week, banned and ghost members do not count,
 * the rival row, lock reasons, the new view fields, member release on
 * leave/kick/ban/dissolve, admin reset and audit, and the stored hall tier.
 */

type Json = Record<string, any>;
let kv: typeof import('../_storage.js').kv;
let store: typeof import('./_objective-store.js');
let finale: typeof import('./_objective-finale.js');
let towers: typeof import('../towers/_tower-store.js');
let boost: typeof import('./_clan-boost.js');

before(async () => {
    ({ kv } = await import('../_storage.js'));
    store = await import('./_objective-store.js');
    finale = await import('./_objective-finale.js');
    towers = await import('../towers/_tower-store.js');
    boost = await import('./_clan-boost.js');
});
beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    store.evictClanObjectiveCache();
    boost.clearClanBoostCache();
});

const NOW = Date.now();
const DAY = 86_400_000;
const MEMBERS = ['akira', 'rei', 'kuro', 'mei'];

async function seed(objective: 'festival' | 'avenge-the-clan' = 'festival', clanExtra: Json = {}) {
    await kv.set('save:clan-azure', { name: 'Azure', founderName: 'akira', members: MEMBERS.map((name) => ({ name })), xp: 0, level: 1, notices: [], ...clanExtra });
    for (const name of MEMBERS) {
        await kv.set(`save:${name}`, { _saveVersion: 1, _saveAt: NOW - 3_600_000, character: {
            name, clan: 'Azure', level: 60, hp: 6000, maxHp: 6000, chakra: 900, maxChakra: 900, stamina: 900, maxStamina: 900,
            ryo: 1000, fateShards: 0, inventory: [], equipment: {}, itemStacks: [],
            stats: { strength: 100, speed: 100, taijutsuOffense: 900, taijutsuDefense: 900 },
        } });
    }
    if (objective === 'avenge-the-clan') {
        const { recordClanBeatenBy } = await import('./_clan-rival.js');
        await recordClanBeatenBy('Azure', 'Ember', NOW - DAY, 'war', NOW);
    }
    const view = await store.pickClanObjective('akira', objective, NOW);
    const run = view.run!;
    await fill(run.runId, 'akira', [40, 40, 40]);
    await fill(run.runId, 'rei', [40, 40, 40]);
    await fill(run.runId, 'mei', [2, 2, 2]);
    return run;
}
const fill = (runId: string, name: string, bars: [number, number, number]) => kv.set(store.clanObjectivePointsKey(runId, name),
    { runId, clan: 'Azure', bars, seen: [], daily: {}, updatedAt: NOW });
async function finish(runId: string, winner: 'squad' | 'enemy') {
    const session = (await towers.readSession(runId))!;
    session.status = 'done';
    session.winner = winner;
    await towers.writeSession(session);
}
const runRow = async () => (await kv.get<Json>('clan-objective:azure'))!;
const char = async (name: string) => (await kv.get<Json>(`save:${name}`))!.character;

describe('1. a finale never deadlocks the clan', () => {
    test('a missing session settles as a loss when a leader picks, and the pick goes through', async () => {
        await seed();
        const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
        assert.equal((await runRow()).status, 'finale');
        const keys = await kv.keys(`*${started.runId}*`);
        await kv.del(...keys);
        const picked = await store.pickClanObjective('akira', 'training-grounds', NOW + 10);
        assert.equal(picked.run?.objectiveId, 'training-grounds', 'the dead finale no longer holds the board');
    });

    test('any current member settles a finished finale, and a win pays', async () => {
        const run = await seed();
        const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
        await finish(started.runId, 'squad');
        const out = await finale.settleClanObjectiveFinale('kuro', started.runId, NOW + 10);
        assert.equal(out.won, true, 'kuro was not in the party but may settle it');
        assert.equal(out.objectiveId, 'festival');
        assert.equal((await runRow()).status, 'won');
        assert.equal((await char('akira')).ryo, 5000, '1,000 + 4,000 Elite ryo');
        assert.equal(run.runId, (await runRow()).runId);
    });

    test('a finished but unsettled win is paid when a leader picks over it', async () => {
        await seed();
        const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
        await finish(started.runId, 'squad');
        const picked = await store.pickClanObjective('akira', 'training-grounds', NOW + 10);
        assert.equal(picked.run?.objectiveId, 'training-grounds');
        assert.equal((await char('akira')).ryo, 5000, 'the won finale was paid before the switch');
    });

    test('a run stuck on "finale" with no fight in its lobby goes back to filling', async () => {
        await seed();
        await kv.set('clan-objective:azure', { ...(await runRow()), status: 'finale' });
        store.evictClanObjectiveCache();
        await finale.setFinaleReady('rei', true, NOW);
        assert.equal((await runRow()).status, 'filling');
    });

    test('the lapse path settles a lapsed finale: the run returns to filling', async () => {
        await seed();
        const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
        const { terminalizeLapsedTowerRun } = await import('../towers/_lapse.js');
        const result = await terminalizeLapsedTowerRun(started.runId, {
            now: () => NOW + 60 * DAY,
            settle: async () => ({ ok: true }),
            releaseLeases: async () => undefined,
            closeParty: async () => undefined,
        });
        assert.equal(result.ok, true);
        assert.equal((await towers.readSession(started.runId))?.winner, 'enemy', 'a lapse is a loss');
        assert.equal((await runRow()).status, 'filling');
        const lobby = (await kv.get<Json>('clan-objective-finale:azure'))!;
        assert.equal(lobby.active, undefined);
        assert.equal(lobby.last.won, false);
        // A second finale can start.
        const again = await finale.startClanObjectiveFinale('rei', {}, NOW + 60 * DAY);
        assert.notEqual(again.runId, started.runId);
    });

    test('the battle-lapse sweep settles a finished finale nobody settled', async () => {
        await seed();
        const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
        await finish(started.runId, 'enemy');
        const { reconcileLapsedBattle, resetLapseReconciliationForTests } = await import('../_battle-lapse.js');
        resetLapseReconciliationForTests();
        await reconcileLapsedBattle({ kind: 'tower', sessionId: started.runId } as never, 'akira');
        assert.equal((await runRow()).status, 'filling');
    });
});

describe('2. run and points lifetimes', () => {
    test('a won run expires a week after the win; points outlive any run', () => {
        assert.equal(store.runExpiresAt({ startedAt: NOW, status: 'won', wonAt: NOW + DAY }, NOW), NOW + DAY + store.WON_RUN_KEEP_MS);
        assert.equal(store.runExpiresAt({ startedAt: NOW, status: 'filling' }, NOW), NOW + store.RUN_LIFETIME_MS);
        assert.ok(store.OBJECTIVE_POINTS_TTL_SEC * 1000 > store.RUN_LIFETIME_MS, 'a points row written after the pick outlives the run');
    });

    test('a leader can still pick over a won run', async () => {
        await seed();
        await kv.set('clan-objective:azure', { ...(await runRow()), status: 'won', wonAt: NOW });
        store.evictClanObjectiveCache();
        const picked = await store.pickClanObjective('akira', 'festival', NOW + 10);
        assert.equal(picked.run?.status, 'filling');
    });
});

describe('3. Fate Shards at most once a week', () => {
    test('a second big win in the same week pays ryo and Clan Points but no shards', async () => {
        await seed('avenge-the-clan', { level: 30, hallTier: 3 });
        const { payClanObjective, SHARD_WEEK_FIELD } = await import('./_objective-payout.js');
        const first = await runRow();
        await kv.set('clan-objective:azure', { ...first, status: 'won', wonAt: NOW });
        await payClanObjective({ clan: 'Azure', runId: first.runId, bonus: {}, caller: 'akira', now: NOW });
        const after1 = await char('akira');
        assert.equal(after1.fateShards, 3);
        const { clanPointWeekKey } = await import('../_clan-points.js');
        assert.equal(after1[SHARD_WEEK_FIELD], clanPointWeekKey(new Date(NOW)));

        const second = { ...first, runId: 'cobj-second', status: 'won', wonAt: NOW + 1000 };
        await kv.set('clan-objective:azure', second);
        await fill('cobj-second', 'akira', [40, 40, 40]);
        const out = await payClanObjective({ clan: 'Azure', runId: 'cobj-second', bonus: {}, caller: 'akira', now: NOW + 1000 });
        const mine = out.members.find((m) => m.name === 'akira')!;
        assert.equal(mine.fateShards, 0, 'no shards twice in a week (ruling D2)');
        assert.equal(mine.ryo, 4000, 'Elite ryo');
        const after2 = await char('akira');
        assert.equal(after2.fateShards, 3);
        assert.equal(after2.ryo, after1.ryo + 4000);
    });
});

describe('4-5. member release', () => {
    test('dissolving deletes the objective, lobby and boost rows and empties the Scroll slot', async () => {
        await seed();
        const save = (await kv.get<Json>('save:rei'))!;
        await kv.set('save:rei', { ...save, character: { ...save.character, equipment: { hand: 'x', scroll: 'clan-forbidden-binding-circle' } } });
        await kv.set('clan-objective-finale:azure', { objectiveRunId: 'x', ready: {} });
        await kv.set('clan-boost:azure', { growth: { runId: 'r', target: 'growth', multiplier: 1.5, until: NOW + DAY } });
        await kv.set('clan-rival:azure', { clan: 'Ember', at: NOW, reason: 'war' });
        await kv.set('catacombs-pass:azure', { runId: 'r', until: NOW + 7 * DAY });
        const { dissolveClanUnderLock } = await import('./_dissolve.js');
        await dissolveClanUnderLock('save:clan-azure', await kv.get('save:clan-azure'), 'akira');
        // A clan refounded under the name must not open with a grudge it never earned.
        for (const key of ['clan-objective:azure', 'clan-objective-finale:azure', 'clan-boost:azure', 'clan-rival:azure', 'catacombs-pass:azure']) assert.equal(await kv.get(key), null, key);
        const rei = await char('rei');
        assert.equal(rei.equipment.scroll, null);
        assert.equal(rei.equipment.hand, 'x');
    });

    test('the release patch drops the blade holder and Beast Host turns of that member only', async () => {
        const { clanStandingReleasePatch } = await import('./_member-release.js');
        const record = {
            clanBlade: { def: { id: 'b' }, holder: { slug: 'rei', from: 1, until: 2 }, history: [] },
            beastSeal: { tails: 1, beastId: 'x', from: 1, until: 2, hosts: ['akira', 'rei', 'mei'] },
        };
        const patch = clanStandingReleasePatch(record, 'Rei')!;
        assert.equal((patch.clanBlade as Json).holder, null);
        assert.deepEqual((patch.beastSeal as Json).hosts, ['akira', 'mei']);
        assert.equal(clanStandingReleasePatch(record, 'kuro'), null);
    });

    for (const action of ['leave', 'kick'] as const) {
        test(`${action} clears the blade, the host turn and the Scroll slot`, async () => {
            await seed('festival', {
                clanBlade: { def: { id: 'b' }, holder: { slug: 'rei', from: NOW, until: NOW + DAY }, history: [] },
                beastSeal: { tails: 1, beastId: 'x', from: NOW, until: NOW + DAY, hosts: ['akira', 'rei', 'mei'] },
            });
            const player = (await kv.get<Json>('save:rei'))!;
            await kv.set('save:rei', { ...player, character: { ...player.character,
                equipment: { scroll: 'clan-forbidden-binding-circle', hand: 'dagger' },
            } });
            const actor = action === 'leave' ? 'rei' : 'akira';
            const route = action === 'leave' ? await import('./leave.js') : await import('./kick.js');
            const response = await call(route.default as never, { playerName: actor, clan: 'Azure', targetName: 'rei' }, actor);
            assert.equal(response.status, 200, JSON.stringify(response.body));
            const clan = (await kv.get<Json>('save:clan-azure'))!;
            assert.equal(clan.clanBlade.holder, null);
            assert.deepEqual(clan.beastSeal.hosts, ['akira', 'mei']);
            assert.deepEqual(clan.members.map((m: Json) => m.name), ['akira', 'kuro', 'mei']);
            assert.equal(clan.founderName, 'akira');
            const after = (await kv.get<Json>('save:rei'))!;
            assert.equal(after.character.clan, null);
            assert.equal(after.character.equipment.scroll, null);
            assert.equal(after.character.equipment.hand, 'dagger');
            assert.equal(after._saveVersion, player._saveVersion + 1);
        });
    }

    test('a server reset empties the Scroll slot', async () => {
        const { stripWorldStanding } = await import('../admin/server-reset.js');
        const out = stripWorldStanding({ clan: 'Azure', equipment: { scroll: 'clan-forbidden-binding-circle', hand: 'x' } });
        assert.deepEqual(out.equipment, { scroll: null, hand: 'x' });
        assert.equal((stripWorldStanding({ clan: 'Azure', equipment: { hand: 'x' } }).equipment as Json).hand, 'x');
    });

    test('a permanent ban releases the blade and the host turn under the clan lock', async () => {
        await seed();
        await kv.set('save:clan-azure', { ...(await kv.get<Json>('save:clan-azure'))!,
            clanBlade: { def: { id: 'b' }, holder: { slug: 'rei', from: 1, until: NOW + DAY }, history: [] },
            beastSeal: { tails: 1, beastId: 'x', from: 1, until: NOW + DAY, hosts: ['rei', 'akira'] } });
        const { releasePermanentlyBannedStanding } = await import('../admin/_permanent-ban-release.js');
        const out = await releasePermanentlyBannedStanding('rei');
        assert.ok(out.released.includes('clan-blade:azure'));
        assert.ok(out.released.includes('clan-beast-host:azure'));
        const clan = (await kv.get<Json>('save:clan-azure'))!;
        assert.equal(clan.clanBlade.holder, null);
        assert.deepEqual(clan.beastSeal.hosts, ['akira']);
        assert.equal(clan.members.length, 4, 'a banned player stays on the roster');
    });

    test('a deleted account (the guest sweep included) releases the blade and the host turn', async () => {
        await seed();
        await kv.set('save:clan-azure', { ...(await kv.get<Json>('save:clan-azure'))!,
            clanBlade: { def: { id: 'b' }, holder: { slug: 'rei', from: 1, until: NOW + DAY }, history: [] },
            beastSeal: { tails: 1, beastId: 'x', from: 1, until: NOW + DAY, hosts: ['rei', 'akira'] } });
        const { deletePlayerAccount } = await import('../_delete-player-account.js');
        await deletePlayerAccount('rei');
        const clan = (await kv.get<Json>('save:clan-azure'))!;
        assert.equal(clan.clanBlade.holder, null);
        assert.deepEqual(clan.beastSeal.hosts, ['akira']);
        assert.ok(!clan.members.some((m: Json) => m.name === 'rei'), 'the deleted account leaves the roster');
    });
});

describe('6. banned and ghost members do not count', () => {
    test('bars, contributors, the active count and the payout skip them', async () => {
        const run = await seed();
        await kv.set('mod:ban:rei', { permanent: true, until: 0 });
        const mei = (await kv.get<Json>('save:mei'))!;
        await kv.set('save:mei', { ...mei, character: { ...mei.character, clan: 'Ember' } });
        const eligible = await store.eligibleRosterSlugs(await kv.get('save:clan-azure'));
        assert.deepEqual(eligible.sort(), ['akira', 'kuro']);
        const view = await store.clanObjectiveView('akira', NOW);
        assert.deepEqual(view.run!.bars.map((b) => b.total), [40, 40, 40], 'only akira\'s points count');
        assert.deepEqual(view.run!.contributors.map((c) => c.name), ['akira']);
        assert.equal(view.run!.finaleOpen, false);

        await kv.set('clan-objective:azure', { ...(await runRow()), status: 'won', wonAt: NOW });
        const { payClanObjective } = await import('./_objective-payout.js');
        const out = await payClanObjective({ clan: 'Azure', runId: run.runId, bonus: {}, caller: 'akira', now: NOW });
        assert.deepEqual(out.members.map((m) => m.name).sort(), ['akira', 'kuro'], 'rei (banned) and mei (ghost) are not paid');
        assert.equal((await char('rei')).ryo, 1000);
    });

    test('a timed ban still counts', async () => {
        await seed();
        await kv.set('mod:ban:rei', { until: NOW + DAY });
        assert.ok((await store.eligibleRosterSlugs(await kv.get('save:clan-azure'))).includes('rei'));
    });

    test('blade ranking skips anyone not eligible', async () => {
        const { rankForBlade } = await import('./_objective-payout.js');
        const ranked = rankForBlade([{ slug: 'rei', score: 90 }, { slug: 'akira', score: 50 }], new Map([['akira', 95]]));
        assert.deepEqual(ranked, [{ slug: 'akira', level: 95 }]);
    });
});

describe('7. Avenge the Clan reads one rival row', () => {
    test('a lost war records the winner for the loser only', async () => {
        const { recordClanWarLoss } = await import('./_clan-rival.js');
        await recordClanWarLoss({ endedAt: NOW - 1000, winnerClan: 'Ember', clans: ['Azure', 'Ember'] }, NOW);
        assert.equal(await store.latestRival('Azure', NOW), 'Ember');
        assert.equal(await store.latestRival('Ember', NOW), null);
        assert.deepEqual(await kv.keys('clan-war:*'), [], 'no war rows are needed');
    });

    test('a draw records nothing, and an older loss never replaces a newer one', async () => {
        const { recordClanWarLoss, recordClanBeatenBy } = await import('./_clan-rival.js');
        await recordClanWarLoss({ endedAt: NOW - 1000, clans: ['Azure', 'Ember'] }, NOW);
        assert.equal(await store.latestRival('Azure', NOW), null);
        await recordClanBeatenBy('Azure', 'Gale', NOW - 1000, 'war', NOW);
        await recordClanBeatenBy('Azure', 'Ember', NOW - 5000, 'war', NOW);
        assert.equal(await store.latestRival('Azure', NOW), 'Gale');
    });

    test('a sector lost to a raid records the raider\'s clan', async () => {
        await kv.set('save:raider', { _saveVersion: 1, character: { name: 'raider', clan: 'Gale' } });
        const { recordTerritoryBreachLoss } = await import('./_clan-rival.js');
        const row = { sector: 7, ownerClan: 'Azure', hp: 0, breachedAt: NOW - 13 * 3_600_000, breachEndsAt: NOW - 3_600_000,
            serverRaidDamageReceipts: [{ playerName: 'other', hpAfter: 300 }, { playerName: 'raider', hpAfter: 0 }] };
        await recordTerritoryBreachLoss(row, NOW);
        assert.equal(await store.latestRival('Azure', NOW), 'Gale');
        await kv.del('clan-rival:azure');
        await recordTerritoryBreachLoss({ ...row, hp: 500 }, NOW);
        assert.equal(await store.latestRival('Azure', NOW), null, 'a repaired sector is not lost');
    });

    test('a sector lost to a village sector war records the clan with the most attackers', async () => {
        for (const [name, clan] of [['s1', 'Gale'], ['s2', 'Ember'], ['s3', 'Ember'], ['s4', 'Azure'], ['s5', 'Azure'], ['s6', 'Azure'], ['s7', '']]) {
            await kv.set(`save:${name}`, { _saveVersion: 1, character: { name, clan } });
        }
        const { recordSectorCaptureLoss } = await import('./_clan-rival.js');
        await recordSectorCaptureLoss('Azure', ['s1', 's2', 's3', 's4', 's5', 's6', 's7'], NOW - 1000, NOW);
        assert.equal(await store.latestRival('Azure', NOW), 'Ember', 'the losing clan\'s own members and clanless fighters never count');
        await kv.del('clan-rival:azure');
        await recordSectorCaptureLoss('Azure', ['s7', 's4'], NOW - 1000, NOW);
        assert.equal(await store.latestRival('Azure', NOW), null, 'no attacking clan, no rival');
        await recordSectorCaptureLoss('', ['s1'], NOW - 1000, NOW);
        assert.deepEqual(await kv.keys('clan-rival:*'), [], 'an unheld sector records nothing');
    });

    test('sector war settlement reads the holder before the capture clears it', () => {
        const settle = readFileSync('api/_sector-war-settle.ts', 'utf8');
        assert.match(settle, /const heldBy = [\s\S]*?await captureSectorForVillage\([\s\S]*?recordSectorCaptureLoss\(heldBy, captureContributors\(verdict\.session\)/);
    });
});

describe('8. lock reasons', () => {
    test('each locked board entry says why; a locked contract never gives the Avenge text', async () => {
        await seed();
        const view = await store.clanObjectiveView('akira', NOW);
        const avenge = view.board.find((b) => b.id === 'avenge-the-clan')!;
        assert.equal(avenge.locked, true);
        assert.equal(avenge.lockReason, 'Needs the War Fortress (clan level 25). Each Claim New Ground win moves the hall up one tier.');
        assert.equal(view.board.find((b) => b.id === 'festival')!.lockReason, undefined);
        await assert.rejects(store.pickClanObjective('akira', 'summoning-contract', NOW), (error: Error) => !/Avenge/.test(error.message));
        const { CLAN_OBJECTIVES } = await import('../../shared/clan-objectives.js');
        assert.match(store.objectiveLockReason(CLAN_OBJECTIVES['avenge-the-clan'], { level: 30, hallTier: 3 }, null)!, /Avenge the Clan opens/);
        assert.equal(store.objectiveLockReason(CLAN_OBJECTIVES['summoning-contract'], { level: 30, hallTier: 3 }, null), null);
        // Claim New Ground names the level and hall it waits for, and says so plainly at the top.
        assert.equal(store.objectiveLockReason(CLAN_OBJECTIVES['claim-new-ground'], { level: 3, hallTier: 0 }, null),
            'Claim New Ground opens at clan level 7, when the Fortified Dojo can be built.');
        assert.equal(store.objectiveLockReason(CLAN_OBJECTIVES['claim-new-ground'], { level: 45, hallTier: 4 }, null),
            'Your clan already holds the Legendary Clan Citadel, the highest hall.');
        const labels = await import('../../shared/clan-objectives.js');
        assert.equal(labels.clanObjectiveTierLabel('elite'), 'Elite');
        assert.equal(labels.clanObjectiveTierLabel(null), 'Under 10 pts');
        assert.equal(labels.clanObjectiveBoostText({ kind: 'training', mult: 1.25, until: 7 * 86_400_000 }, 0), 'Clan boost: 1.25× stat training, 7 days left');
        assert.equal(labels.clanObjectiveBoostText({ kind: 'growth', mult: 1.5, until: 23 * 3_600_000 }, 0), 'Clan boost: 1.5× stat growth from battles and missions, 23h left');
    });
});

describe('9. view fields', () => {
    test('scrolls, trophies and the boost', async () => {
        await seed('festival', {
            clanJutsu: { grantedAt: NOW - 1000, until: NOW + DAY },
            trophies: [{ kind: 'rival-banner', clan: 'Ember', runId: 'r1', at: 5 }],
        });
        const akira = (await kv.get<Json>('save:akira'))!;
        await kv.set('save:akira', { ...akira, character: { ...akira.character, equipment: { scroll: 'clan-forbidden-binding-circle' } } });
        await kv.set('clan-boost:azure', { growth: { runId: 'r', target: 'growth', multiplier: 1.5, until: NOW + 3_600_000 } });
        const view = await store.clanObjectiveView('akira', NOW);
        assert.deepEqual(view.scrolls, [{ id: 'clan-forbidden-binding-circle', name: 'Forbidden Scroll', until: NOW + DAY, usesLeft: 5, worn: true }]);
        assert.deepEqual(view.trophies, [{ label: "Ember's banner", at: 5 }]);
        assert.deepEqual(view.boost, { kind: 'growth', mult: 1.5, until: NOW + 3_600_000 });
        const rei = await store.clanObjectiveView('rei', NOW);
        assert.equal(rei.scrolls[0]?.worn, false);
    });
});

type Res = { status: number; body: Json };
async function call(handler: (req: never, res: never) => Promise<unknown>, body: Json, player?: string, query?: Json): Promise<Res> {
    const headers = player ? { 'x-player-name': player, 'x-player-token': (await import('../_auth.js')).issuePlayerToken(player) }
        : { 'x-admin-password': 'clan-objective-audit-admin' };
    const out: Res = { status: 200, body: {} };
    const res = { setHeader() { return res; }, status(code: number) { out.status = code; return res; }, json(value: Json) { out.body = value; return res; }, end() { return res; } };
    return handler({ method: query ? 'GET' : 'POST', body, query: query ?? {}, headers, socket: { remoteAddress: '127.0.0.61' } } as never, res as never)
        .then(() => out);
}

describe('10. admin', () => {
    test('an admin settle as a player is audited and returns an objective event', async () => {
        await seed();
        const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
        await finish(started.runId, 'squad');
        const handler = (await import('./objective.js')).default as never;
        const out = await call(handler, { action: 'finale-settle', playerName: 'akira', runId: started.runId });
        assert.equal(out.status, 200, JSON.stringify(out.body));
        assert.equal(out.body.objectiveEvent.kind, 'finale-won');
        assert.match(out.body.objectiveEvent.text, /^Your clan won the Clan Festival finale\.$/);
        const audit = (await kv.get<Json[]>('audit:admin')) ?? [];
        assert.ok(audit.some((row) => row.action === 'clan-objective.finale-settle' && row.entityId === 'akira'));
    });

    test('a lost finale returns a finale-lost event', async () => {
        await seed();
        const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
        await finish(started.runId, 'enemy');
        const out = await call((await import('./objective.js')).default as never, { action: 'finale-settle', playerName: 'kuro', runId: started.runId });
        assert.equal(out.body.objectiveEvent.kind, 'finale-lost');
    });

    test('the admin reset reopens a stuck finale, clears the lobby, and is audited', async () => {
        await seed();
        await finale.startClanObjectiveFinale('akira', {}, NOW);
        const handler = (await import('../admin/clan-boss-operations.js')).default as never;
        const refused = await call(handler, { action: 'reset-clan-objective', clan: 'Azure' });
        assert.equal(refused.status, 400);
        const request = { action: 'reset-clan-objective', clan: 'Azure', confirm: true, reason: 'operator-request' };
        const stale = await call(handler, { ...request, expectedRunId: 'previous-objective' });
        assert.equal(stale.status, 409);
        assert.equal((await runRow()).status, 'finale');
        const out = await call(handler, request);
        assert.equal(out.status, 200, JSON.stringify(out.body));
        assert.equal((await runRow()).status, 'filling');
        assert.equal(await kv.get('clan-objective-finale:azure'), null);
        const audit = (await kv.get<Json[]>('audit:combat')) ?? [];
        assert.ok(audit.some((row) => row.action === 'clan-objective.reset' && row.entityId === 'azure'));
    });

    test('an admin can read one clan\'s objective state', async () => {
        await seed('festival', { level: 20, hallTier: 1,
            clanBlade: { def: { id: 'b', name: 'Dawnfang' }, holder: { slug: 'rei', from: 1, until: NOW + DAY }, history: [] } });
        const handler = (await import('../admin/clan-boss-operations.js')).default as never;
        const out: Res = { status: 200, body: {} };
        const res = { setHeader() { return res; }, status(code: number) { out.status = code; return res; }, json(value: Json) { out.body = value; return res; }, end() { return res; } };
        await (handler as (req: never, res: never) => Promise<unknown>)({ method: 'GET', query: { clan: 'Azure' }, headers: { 'x-admin-password': 'clan-objective-audit-admin' }, socket: { remoteAddress: '127.0.0.62' } } as never, res as never);
        assert.equal(out.status, 200, JSON.stringify(out.body));
        const state = out.body.objective;
        assert.equal(state.run.name, 'Clan Festival');
        assert.deepEqual(state.hallTier, { stored: 1, allowedByLevel: 2 });
        assert.equal(state.blade.holder.slug, 'rei');
    });

    test('admin repairs touch one field each, are audited, and refuse a hall tier the level has not reached', async () => {
        await seed('festival', { level: 20, hallTier: 1,
            clanBlade: { def: { id: 'b' }, holder: { slug: 'rei', from: 1, until: NOW + DAY }, history: [] },
            beastSeal: { tails: 3, beastId: 'x', from: 1, until: NOW + DAY, hosts: ['rei'] } });
        await kv.set('clan-rival:azure', { clan: 'Ember', at: NOW, reason: 'war' });
        const handler = (await import('../admin/clan-boss-operations.js')).default as never;
        const repair = (repair: string, extra: Json = {}) => call(handler, { action: 'repair-clan-objective', clan: 'Azure', repair, confirm: true, reason: 'operator-request', ...extra });
        assert.equal((await call(handler, { action: 'repair-clan-objective', clan: 'Azure', repair: 'end-beast-seal' })).status, 400, 'confirm and reason are required');
        assert.equal((await repair('set-hall-tier', { hallTier: 3 })).status, 400, 'a level 20 clan allows tier 2 at most');
        assert.equal((await repair('set-hall-tier', { hallTier: 2 })).status, 200);
        assert.equal((await repair('clear-blade-holder')).status, 200);
        assert.equal((await repair('end-beast-seal')).status, 200);
        assert.equal((await repair('clear-rival')).status, 200);
        const clan = (await kv.get<Json>('save:clan-azure'))!;
        assert.equal(clan.hallTier, 2);
        assert.equal(clan.clanBlade.holder, null);
        assert.equal(clan.beastSeal, null);
        assert.equal(await kv.get('clan-rival:azure'), null);
        assert.equal(clan.members.length, 4, 'nothing else on the record changed');
        const audit = (await kv.get<Json[]>('audit:combat')) ?? [];
        for (const action of ['set-hall-tier', 'clear-blade-holder', 'end-beast-seal', 'clear-rival']) {
            assert.ok(audit.some((row) => row.action === `clan-objective.${action}` && row.entityId === 'azure'), action);
        }
    });
});

describe('11. hall tier', () => {
    test('the validator accepts only a numeric hall tier', async () => {
        const { validateClanSaveWrite } = await import('../_clan-save-validate.js');
        const existing = { name: 'Azure', founderName: 'akira', members: [{ name: 'akira' }], level: 30, hallTier: 2 };
        assert.equal(validateClanSaveWrite(existing, { ...existing, hallTier: '4' } as never, { callerName: '', isAdmin: true }).next.hallTier, 2);
        assert.equal(validateClanSaveWrite(existing, { ...existing, hallTier: true } as never, { callerName: '', isAdmin: true }).next.hallTier, 2);
        assert.equal(validateClanSaveWrite(existing, { ...existing, hallTier: 3 }, { callerName: '', isAdmin: true }).next.hallTier, 3);
        assert.equal(validateClanSaveWrite(existing, { ...existing, hallTier: 4 }, { callerName: 'akira', isAdmin: false }).next.hallTier, 2);
        const unstamped = { ...existing, hallTier: '1' };
        assert.equal(validateClanSaveWrite(unstamped as never, unstamped as never, { callerName: 'akira', isAdmin: false }).next.hallTier, 3,
            'a non-number stored tier is restamped from the level');
    });

    test('a brand-new clan is stamped at the Camp on its first write', async () => {
        const { validateClanSaveWrite } = await import('../_clan-save-validate.js');
        const created = { name: 'Fresh', founderName: 'akira', members: [{ name: 'akira' }], hallTier: 4, level: 40 };
        const out = validateClanSaveWrite(null, created as never, { callerName: 'akira', isAdmin: false });
        assert.equal(out.next.hallTier, 0, 'the creator cannot pick a tier');
        assert.ok(Number(out.next.level ?? 1) <= 1, 'nor a level that would grandfather one');
    });

    test('clan XP stamps the tier of the level before the XP', async () => {
        const { addClanXpServer } = await import('./_mission-catalog.js');
        const leveled = addClanXpServer(0, 14, 10_000_000, undefined);
        assert.ok(leveled.level > 14);
        assert.equal(leveled.hallTier, 1, 'levelling up does not move the hall by itself');
        assert.equal(addClanXpServer(0, 30, 10, 2).hallTier, 2);
        assert.deepEqual(Object.keys(addClanXpServer(0, 1, 10)), ['xp', 'level'], 'the three-argument form is unchanged');
    });

    test('every server clan XP write carries the stored hall tier', () => {
        const writers = ['api/_save-debit-kinds.ts', 'api/clan/_objective-payout.ts', 'api/clan/_program-rules.ts', 'api/clan/_program.ts',
            'api/clan/mission/_settlement.ts', 'api/clan/war/_war-xp.ts', 'api/cron/_clan-boss-weekly.ts'];
        for (const file of writers) {
            const source = readFileSync(file, 'utf8');
            assert.match(source, /addClanXpServer\(/, `${file} still adds clan XP`);
            assert.match(source, /hallTier/, `${file} must pass and keep the stored hallTier`);
        }
        const mission = readFileSync('api/clan/mission/_settlement.ts', 'utf8');
        assert.match(mission, /grant\.clanXp, clan\.hallTier\)/);
        assert.match(mission, /hallTier: leveled\.hallTier/);
    });
});

describe('12. scroll debit', () => {
    test('an admin taking a turn never debits the player\'s scroll uses', () => {
        const source = readFileSync('api/towers/action.ts', 'utf8');
        assert.match(source, /if \(!identity\.admin\) await debitClanScrollUses\(/);
        const uses = readFileSync('api/clan/_clan-scroll-uses.ts', 'utf8');
        assert.match(uses, /the player keeps that use for free/);
    });
});


describe('Clan Boss diagnostics', () => {
    test('paging older parties finishes discovery even as earlier pages populate the registry', async () => {
        const handler = (await import('../admin/clan-boss-operations.js')).default as never;
        const { createPartyRecord, listRegisteredPartyIds, partyKey } = await import('../clan-boss/_party.js');
        const ids = [1, 2, 3].map(n => 'cbp-' + String(n).padStart(32, '0'));
        // The route checks presence against the clock on each request.
        const seenAt = Date.now();
        const records = ids.map((id, n) => ({
            ...createPartyRecord({
                id, weekId: 'week-5', bossId: 'lake', sectorId: 1, visibility: 'public',
                now: seenAt - (n === 0 ? 120_000 : 0),
                player: { slug: 'member-' + n, displayName: 'Private Member', clanName: 'Azure', saveVersion: 1, character: {} },
            }),
            status: ['forming', 'queued', 'active'][n],
            ...(n === 2 ? { runId: 'missing-session' } : {}),
        }));
        for (const record of [...records].reverse()) await kv.set(partyKey(record.id), record);

        const page = async (cursor: string | null, limit = 1) => {
            const { status, body } = await call(handler, {}, undefined, { cursor, limit });
            assert.equal(status, 200);
            assert.equal(body.ok, true);
            assert.equal(body.page.cursor, cursor);
            assert.doesNotMatch(JSON.stringify(body), /Private Member|member-[012]|missing-session/);
            return body;
        };
        let cursor: string | null = null;
        for (const [n, id] of ids.entries()) {
            const data = await page(cursor);
            assert.deepEqual(data.parties.map((row: Json) => row.partyId), [id]);
            assert.equal(data.page.registryTotal, 3);
            assert.equal(data.page.legacyFallback, true);
            assert.equal(data.totals.scope, 'page');
            assert.equal(data.totals.staleMembers, Number(n === 0));
            assert.equal(data.totals.publicQueued, Number(n === 1));
            assert.equal(data.totals.missingSessions, Number(n === 2));
            assert.deepEqual((await listRegisteredPartyIds()).ids, ids.slice(0, n + 1));
            cursor = data.page.nextCursor;
            assert.equal(!!cursor, n < 2);
        }
        const indexed = await page(null, 2);
        assert.equal(indexed.page.legacyFallback, false);
        assert.equal(indexed.page.nextCursor, ids[1]);
        const last = await page(indexed.page.nextCursor, 2);
        assert.equal(last.parties[0].partyId, ids[2]);
        assert.equal(last.page.nextCursor, null);
        assert.equal(last.page.legacyFallback, false);
        const all = await page(null, 10);
        assert.equal(all.totals.scope, 'all');
        assert.equal(all.totals.parties, 3);
        for (const record of records) assert.deepEqual(await kv.get(partyKey(record.id)), record);
    });
});

describe('staff recovery preserves earned clan rewards', () => {
    for (const stage of ['finished fight', 'sealed lobby', 'payment in progress']) {
        test(`a ${stage} survives a reset request and still pays each member once`, async () => {
            const run = await seed();
            const fight = await finale.startClanObjectiveFinale('akira', {}, NOW);
            await finish(fight.runId, 'squad');
            const key = 'clan-objective-finale:azure';
            if (stage !== 'finished fight') {
                const lobby = (await kv.get<Json>(key))!;
                delete lobby.active;
                lobby.last = { towerRunId: fight.runId, won: true, settledAt: NOW + 1, bonus: {} };
                await kv.set(key, lobby);
                if (stage === 'payment in progress') {
                    await kv.set('clan-objective:azure', { ...await runRow(), status: 'won', wonAt: NOW + 1, payout: { bonus: {} } });
                }
            }
            const before = await runRow();
            const lobbyBefore = await kv.get(key);
            await assert.rejects(finale.resetClanObjectiveRun('Azure', NOW + 2), { status: 409, message: /rewards/i }, stage);
            assert.deepEqual(await runRow(), before);
            assert.deepEqual(await kv.get(key), lobbyBefore);
            assert.equal(((await kv.get<Json[]>('audit:combat')) ?? []).some(row => row.action === 'clan-objective.reset'), false);

            await finale.healStaleClanFinale('Azure', NOW + 5);
            const paid = await runRow();
            assert.equal(paid.runId, run.runId);
            assert.ok(paid.payout?.paidAt);
            const amounts = await Promise.all(MEMBERS.map(async name => (await char(name)).ryo));
            assert.equal(amounts[0], 5000);
            assert.equal(amounts[1], 5000);
            await finale.healStaleClanFinale('Azure', NOW + 10);
            assert.deepEqual(await Promise.all(MEMBERS.map(async name => (await char(name)).ryo)), amounts);
            const cleared = await finale.resetClanObjectiveRun('Azure', NOW + 11, { expectedRunId: run.runId, expectedStatus: 'won' });
            assert.equal(cleared.before?.runId, run.runId);
            assert.equal(cleared.after, null);
            assert.equal(await kv.get('clan-objective:azure'), null);
            assert.deepEqual(await Promise.all(MEMBERS.map(async name => (await char(name)).ryo)), amounts);
        });
    }
    test('a stale recovery screen cannot reset a different run, stage or battle', async () => {
        const run = await seed();
        const fight = await finale.startClanObjectiveFinale('akira', {}, NOW);
        const expected = { expectedRunId: run.runId, expectedStatus: 'finale', expectedFight: fight.runId };
        for (const patch of [{ expectedRunId: 'older' }, { expectedStatus: 'filling' }, { expectedFight: 'previous' }, { expectedFight: null }]) {
            await assert.rejects(finale.resetClanObjectiveRun('Azure', NOW + 1, { ...expected, ...patch }), { status: 409 });
            assert.equal((await runRow()).status, 'finale');
            assert.equal((await kv.get<Json>('clan-objective-finale:azure'))!.active.towerRunId, fight.runId);
        }
        const reopened = await finale.resetClanObjectiveRun('Azure', NOW + 2, expected);
        assert.equal(reopened.after?.status, 'filling');
        assert.equal((await runRow()).status, 'filling');
    });
});
