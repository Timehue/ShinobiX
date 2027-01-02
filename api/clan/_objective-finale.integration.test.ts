import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

/*
 * The clan objective finale end to end on the in-memory store: ready marks,
 * one fight for the ready party (a lone player gets an AI ally), the result
 * read from the finished session, and a win paid exactly once.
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
const MEMBERS = ['akira', 'rei', 'kuro', 'mei'];
async function seed() {
    await kv.set('save:clan-azure', { name: 'Azure', founderName: 'akira', members: MEMBERS.map((name) => ({ name })), xp: 0, level: 1, notices: [] });
    for (const name of MEMBERS) {
        await kv.set(`save:${name}`, { _saveVersion: 1, _saveAt: NOW - 3_600_000, character: {
            name, clan: 'Azure', level: 60, hp: 6000, maxHp: 6000, chakra: 900, maxChakra: 900, stamina: 900, maxStamina: 900,
            ryo: 1000, inventory: [], equipment: {}, itemStacks: [],
            stats: { strength: 100, speed: 100, taijutsuOffense: 900, taijutsuDefense: 900 },
        } });
    }
    const view = await store.pickClanObjective('akira', 'festival', NOW);
    const run = view.run!;
    // Fill every bar: akira and rei carry most of it, mei adds a little.
    const fill = async (name: string, bars: [number, number, number]) => kv.set(store.clanObjectivePointsKey(run.runId, name),
        { runId: run.runId, clan: 'Azure', bars, seen: [], daily: {}, updatedAt: NOW });
    await fill('akira', [40, 40, 40]);
    await fill('rei', [40, 40, 40]);
    await fill('mei', [2, 2, 2]);
    return run;
}
async function finish(runId: string, winner: 'squad' | 'enemy') {
    const session = (await towers.readSession(runId))!;
    session.status = 'done';
    session.winner = winner;
    await towers.writeSession(session);
}

test('the finale stays locked until every bar is full', async () => {
    const run = await seed();
    await kv.set(store.clanObjectivePointsKey(run.runId, 'rei'), { runId: run.runId, clan: 'Azure', bars: [0, 0, 0], seen: [], daily: {}, updatedAt: NOW });
    await assert.rejects(finale.setFinaleReady('akira', true, NOW), /all three bars/);
    await assert.rejects(finale.startClanObjectiveFinale('akira', {}, NOW), /all three bars/);
});

test('ready members fight together; a lone starter gets one AI ally', async () => {
    await seed();
    await finale.setFinaleReady('rei', true, NOW);
    const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
    const humans = started.session.actors.filter((a) => a.side === 'squad' && !a.ai).map((a) => a.ownerSlug).sort();
    assert.deepEqual(humans, ['akira', 'rei']);
    assert.ok(started.runId.startsWith('cobjf-'));
    const replay = await finale.startClanObjectiveFinale('rei', {}, NOW + 1);
    assert.equal(replay.runId, started.runId, 'a retry returns the same fight');
    assert.equal(replay.replayed, true);
    await assert.rejects(finale.startClanObjectiveFinale('kuro', {}, NOW + 2), /already fighting/);

    await kv.del(...(await kv.keys('*')));
    store.evictClanObjectiveCache();
    await seed();
    const solo = await finale.startClanObjectiveFinale('kuro', {}, NOW);
    const squad = solo.session.actors.filter((a) => a.side === 'squad');
    assert.equal(squad.length, 2);
    assert.equal(squad.filter((a) => a.ai).length, 1, 'one AI ally');
});

test('a loss reopens the finale and pays nothing', async () => {
    await seed();
    const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
    await finish(started.runId, 'enemy');
    const out = await finale.settleClanObjectiveFinale('akira', started.runId, NOW + 10);
    assert.equal(out.won, false);
    assert.equal(out.payout, null);
    const view = await store.clanObjectiveView('akira', NOW + 20);
    assert.equal(view.run?.status, 'filling');
    assert.equal(view.run?.finaleOpen, true, 'the bars stay full for another try');
    assert.equal((await kv.get<Json>('save:akira'))!.character.ryo, 1000);
});

test('a win pays each tier once, the clan payoff once, and starts the clan boost', async () => {
    await seed();
    const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
    await finish(started.runId, 'squad');
    const out = await finale.settleClanObjectiveFinale('akira', started.runId, NOW + 10);
    assert.equal(out.won, true);
    const byName = Object.fromEntries(out.payout!.members.map((m) => [m.name, m]));
    assert.equal(byName.akira.tier, 'elite');
    assert.equal(byName.rei.tier, 'elite');
    assert.equal(byName.mei.tier, null, '6 points is below the Field floor of 10');
    assert.equal(byName.akira.fateShards, 0, 'Clan Festival pays no Fate Shards (owner ruling D2)');
    assert.equal((await kv.get<Json>('save:akira'))!.character.ryo, 5000, '1,000 + 4,000 Elite ryo');
    assert.equal((await kv.get<Json>('save:akira'))!.character.clanPoints, 120);

    // A retried settle pays nothing more.
    const again = await finale.settleClanObjectiveFinale('rei', started.runId, NOW + 20);
    assert.equal(again.replayed, true);
    assert.equal((await kv.get<Json>('save:akira'))!.character.ryo, 5000);
    assert.equal((await kv.get<Json>('save:rei'))!.character.ryo, 5000);

    const clan = (await kv.get<Json>('save:clan-azure'))!;
    const { addClanXpServer } = await import('./_mission-catalog.js');
    const expected = addClanXpServer(0, 1, 1000);
    assert.deepEqual({ xp: clan.xp, level: clan.level }, { xp: expected.xp, level: expected.level }, '1,000 clan XP, once');
    assert.equal(clan.clanObjectiveSettlements.length, 1);
    assert.equal(clan.notices.filter((n: Json) => String(n.id).startsWith('clan-objective:')).length, 1);
    assert.equal(await boost.clanBoostMultiplier('Azure', 'growth', NOW + 3_600_000), 1.5);
    assert.equal(await boost.clanBoostMultiplier('Azure', 'growth', NOW + 25 * 3_600_000), 1, 'the festival lasts 24 hours');
    assert.equal(await boost.clanBoostMultiplier('Azure', 'training', NOW + 3_600_000), 1);
    assert.equal((await store.clanObjectiveView('akira', NOW + 30)).run?.status, 'won');
    // Every member sees their own share on the card, including one who did not
    // settle the fight (rei settled; akira reads it from the receipt on their save).
    assert.deepEqual((await store.clanObjectiveView('akira', NOW + 30)).run?.myReward, { tier: 'elite', ryo: 4000, fateShards: 0, clanPoints: 120 });
    assert.equal((await store.clanObjectiveView('mei', NOW + 30)).run?.myReward, null, 'below the Field floor pays nothing');
    const { clanObjectiveRewardText } = await import('../../shared/clan-objectives.js');
    assert.equal(clanObjectiveRewardText({ tier: 'elite', ryo: 4000, fateShards: 0, clanPoints: 120 }), 'Your share: Elite tier. You earned 4,000 ryo, 120 Clan Points.');
    assert.equal(clanObjectiveRewardText({ tier: 'field', ryo: 1500, fateShards: 1, clanPoints: 40 }), 'Your share: Field tier. You earned 1,500 ryo, 1 Fate Shard, 40 Clan Points.');
    assert.equal(clanObjectiveRewardText(null), null);
});

test('a failed member save holds the run until a retry pays everyone exactly once', async () => {
    await seed();
    const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
    await finish(started.runId, 'squad');

    // Rei's save write fails while the finale settles.
    const store_ = kv as unknown as Record<string, (...args: any[]) => Promise<any>>;
    const originals = { compareSet: store_.compareSet, compareSetMany: store_.compareSetMany, set: store_.set };
    const touchesRei = (args: any[]) => JSON.stringify(args[0] ?? '').includes('save:rei');
    let failing = true;
    for (const method of Object.keys(originals) as Array<keyof typeof originals>) {
        const original = originals[method]!;
        store_[method] = async (...args: any[]) => {
            if (failing && touchesRei(args)) throw new Error('injected save failure');
            return original.apply(kv, args);
        };
    }
    try {
        await assert.rejects(finale.settleClanObjectiveFinale('akira', started.runId, NOW + 10));
        assert.equal((await kv.get<Json>('save:akira'))!.character.ryo, 5000, 'akira was paid before rei failed');
        assert.equal((await kv.get<Json>('save:rei'))!.character.ryo, 1000, 'rei is not paid yet');
        const held = await kv.get<Json>(store.clanObjectiveKey('Azure'));
        assert.equal(held!.status, 'won');
        assert.equal(held!.payout.paidAt, undefined, 'the payout is still pending');

        // Leadership tries to move on while rei's save still fails: refused, the run is kept.
        await assert.rejects(store.pickClanObjective('akira', 'training-grounds', NOW + 20), /still being paid/);
        assert.equal((await kv.get<Json>(store.clanObjectiveKey('Azure')))!.runId, held!.runId);
    } finally {
        failing = false;
        Object.assign(store_, originals);
    }

    // The save recovers. Switching now finishes the payout first, then picks.
    const picked = await store.pickClanObjective('akira', 'training-grounds', NOW + 30);
    assert.equal(picked.run?.objectiveId, 'training-grounds');
    assert.notEqual(picked.run?.runId, started.runId.replace('cobjf-', 'cobj-'));
    // A late retry of the old settle and of the switch pay nothing more.
    await finale.settleClanObjectiveFinale('rei', started.runId, NOW + 40).catch(() => undefined);
    await store.pickClanObjective('akira', 'training-grounds', NOW + 50);
    for (const name of ['akira', 'rei']) {
        const character = (await kv.get<Json>(`save:${name}`))!.character;
        assert.equal(character.ryo, 5000, `${name}: 1,000 + 4,000 Elite ryo, once`);
        assert.equal(character.clanPoints, 120, `${name}: Clan Points once`);
    }
    assert.equal((await kv.get<Json>('save:mei'))!.character.ryo, 1000, 'below the Field floor pays nothing');
    const clan = (await kv.get<Json>('save:clan-azure'))!;
    const { addClanXpServer } = await import('./_mission-catalog.js');
    assert.equal(clan.xp, addClanXpServer(0, 1, 1000).xp, 'clan XP once');
    assert.equal(clan.clanObjectiveSettlements.length, 1, 'the clan payoff once');
    assert.equal(clan.notices.filter((n: Json) => String(n.id).startsWith('clan-objective:')).length, 1);
});

/*
 * The settle saves a finished finale in two writes: the lobby's sealed result
 * first, the objective run's status second. These tests fail the second write
 * and prove the ordinary paths finish the job from the sealed result.
 */
async function withRunRowWritesFailing<T>(work: () => Promise<T>): Promise<T> {
    const store_ = kv as unknown as Record<string, (...args: any[]) => Promise<any>>;
    const originals = { compareSet: store_.compareSet, compareSetMany: store_.compareSetMany, set: store_.set };
    // The quoted form matches the run row only, never its lock or the lobby key.
    const runKey = JSON.stringify(store.clanObjectiveKey('Azure'));
    for (const method of Object.keys(originals) as Array<keyof typeof originals>) {
        const original = originals[method]!;
        store_[method] = async (...args: any[]) => {
            if (JSON.stringify(args[0] ?? '').includes(runKey)) throw new Error('injected run row failure');
            return original.apply(kv, args);
        };
    }
    try { return await work(); } finally { Object.assign(store_, originals); }
}
/** A finished finale whose result reached the lobby but not the objective run. */
async function strandFinale(winner: 'squad' | 'enemy') {
    await seed();
    const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
    await finish(started.runId, winner);
    await withRunRowWritesFailing(async () => {
        await assert.rejects(finale.settleClanObjectiveFinale('akira', started.runId, NOW + 10), /injected run row failure/);
    });
    const lobby = (await kv.get<Json>(finale.clanObjectiveFinaleKey('Azure')))!;
    assert.equal(lobby.last.won, winner === 'squad', 'the result is sealed on the lobby');
    assert.equal(lobby.active, undefined, 'the fight is no longer the active one');
    assert.equal((await kv.get<Json>(store.clanObjectiveKey('Azure')))!.status, 'finale', 'the run never heard the result');
    for (const name of MEMBERS) assert.equal((await kv.get<Json>(`save:${name}`))!.character.ryo, 1000, `${name} is not paid yet`);
    return started;
}
async function assertWinPaidOnce() {
    assert.equal((await kv.get<Json>(store.clanObjectiveKey('Azure')))!.status, 'won');
    for (const name of ['akira', 'rei']) {
        const character = (await kv.get<Json>(`save:${name}`))!.character;
        assert.equal(character.ryo, 5000, `${name}: 1,000 + 4,000 Elite ryo, once`);
        assert.equal(character.clanPoints, 120, `${name}: Clan Points once`);
    }
    assert.equal((await kv.get<Json>('save:mei'))!.character.ryo, 1000, 'below the Field floor pays nothing');
    const clan = (await kv.get<Json>('save:clan-azure'))!;
    assert.equal(clan.clanObjectiveSettlements.length, 1, 'the clan payoff once');
    assert.equal(clan.notices.filter((n: Json) => String(n.id).startsWith('clan-objective:')).length, 1, 'one clan notice');
    assert.equal(await boost.clanBoostMultiplier('Azure', 'growth', NOW + 3_600_000), 1.5);
}

test('a won finale whose run write failed is paid by the next objective read, once', async () => {
    const started = await strandFinale('squad');
    const view = await store.clanObjectiveView('rei', NOW + 20);
    assert.equal(view.run?.status, 'won');
    await assertWinPaidOnce();

    // Reading again and a late retry of the settle pay nothing more.
    await store.clanObjectiveView('akira', NOW + 30);
    const again = await finale.settleClanObjectiveFinale('rei', started.runId, NOW + 40);
    assert.equal(again.replayed, true);
    assert.equal(again.won, true);
    await assertWinPaidOnce();
});

test('a won finale whose run write failed is paid by the lapse hook, once', async () => {
    const started = await strandFinale('squad');
    assert.equal(await finale.settleClanFinaleForTowerRun(started.runId, ['akira'], NOW + 20), true);
    await assertWinPaidOnce();
    await finale.settleClanFinaleForTowerRun(started.runId, ['akira'], NOW + 30);
    await store.clanObjectiveView('akira', NOW + 40);
    await assertWinPaidOnce();
});

test('a stranded win is paid even after the run went back to filling, and no second finale starts over it', async () => {
    await strandFinale('squad');
    const key = store.clanObjectiveKey('Azure');
    await kv.set(key, { ...(await kv.get<Json>(key))!, status: 'filling' });
    store.evictClanObjectiveCache();
    await assert.rejects(finale.startClanObjectiveFinale('rei', {}, NOW + 20), /no objective waiting/);
    assert.equal((await kv.get<Json>(finale.clanObjectiveFinaleKey('Azure')))!.active, undefined, 'no new fight was started');
    await assertWinPaidOnce();
});

test('a lost finale whose run write failed is reopened and pays nothing', async () => {
    await strandFinale('enemy');
    const view = await store.clanObjectiveView('rei', NOW + 20);
    assert.equal(view.run?.status, 'filling');
    assert.equal(view.run?.finaleOpen, true, 'the bars stay full for another try');
    for (const name of MEMBERS) assert.equal((await kv.get<Json>(`save:${name}`))!.character.ryo, 1000);
    assert.equal((await kv.get<Json>('save:clan-azure'))!.clanObjectiveSettlements, undefined);
    // The clan can fight again.
    const next = await finale.startClanObjectiveFinale('akira', {}, NOW + 30);
    assert.equal(next.replayed, false);
});

test('a member who left before the finale forfeits the personal reward', async () => {
    await seed();
    const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
    await finish(started.runId, 'squad');
    const save = (await kv.get<Json>('save:rei'))!;
    await kv.set('save:rei', { ...save, character: { ...save.character, clan: 'Ember' } });
    const out = await finale.settleClanObjectiveFinale('akira', started.runId, NOW + 10);
    assert.equal(out.payout!.members.find((m) => m.name === 'rei'), undefined, 'a member whose save names another clan is not paid');
    assert.equal((await kv.get<Json>('save:rei'))!.character.ryo, 1000);
});

test('a won Claim New Ground raises the hall one tier, once', async () => {
    await seed();
    // Level 15 opens the Compound; the hall is still the Dojo.
    await kv.set('save:clan-azure', { ...(await kv.get<Json>('save:clan-azure'))!, level: 15, hallTier: 1 });
    const view = await store.pickClanObjective('akira', 'claim-new-ground', NOW);
    for (const name of ['akira', 'rei']) {
        await kv.set(store.clanObjectivePointsKey(view.run!.runId, name), { runId: view.run!.runId, clan: 'Azure', bars: [40, 40, 40], seen: [], daily: {}, updatedAt: NOW });
    }
    const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
    assert.equal(started.session.floor, finale.FINALE_FLOORS['claim-new-ground']);
    await finish(started.runId, 'squad');
    await finale.settleClanObjectiveFinale('akira', started.runId, NOW + 10);
    await finale.settleClanObjectiveFinale('rei', started.runId, NOW + 20);
    assert.equal((await kv.get<Json>('save:clan-azure'))!.hallTier, 2, 'Dojo to Compound, once');
});

test('Avenge the Clan: opens after a lost war, counts only wins over the rival, and hangs their banner', async () => {
    await seed();
    await kv.set('save:clan-azure', { ...(await kv.get<Json>('save:clan-azure'))!, level: 30, hallTier: 3 });
    // No lost war yet: locked.
    let view = await store.clanObjectiveView('akira', NOW);
    assert.equal(view.board.find((b) => b.id === 'avenge-the-clan')?.locked, true);
    // The war-end settlement records the winner on the loser's rival row.
    const { recordClanWarLoss } = await import('./_clan-rival.js');
    await recordClanWarLoss({ clans: ['Azure', 'Ember'], winnerClan: 'Ember', endedAt: NOW - 86_400_000 }, NOW);
    view = await store.clanObjectiveView('akira', NOW);
    const card = view.board.find((b) => b.id === 'avenge-the-clan')!;
    assert.equal(card.locked, false);
    assert.match(card.tagline, /Target: Ember\./);

    const picked = await store.pickClanObjective('akira', 'avenge-the-clan', NOW);
    assert.equal(picked.run?.rival, 'Ember');
    const { creditClanObjective } = await import('./_objective-credit.js');
    assert.equal(await creditClanObjective({ player: 'rei', activity: 'pvpWin', eventId: 'pvp:stranger', opponentClan: 'Gale', now: NOW }), null, 'a win over anyone else does not count');
    const rivalWin = await creditClanObjective({ player: 'rei', activity: 'pvpWin', eventId: 'pvp:rival', opponentClan: 'ember', now: NOW });
    assert.deepEqual(rivalWin?.bars, [{ key: 'sabotage', label: 'Sabotage', added: 8 }]);

    for (const name of ['akira', 'rei']) {
        await kv.set(store.clanObjectivePointsKey(picked.run!.runId, name), { runId: picked.run!.runId, clan: 'Azure', bars: [40, 40, 40], seen: [], daily: {}, updatedAt: NOW });
    }
    const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
    await finish(started.runId, 'squad');
    const out = await finale.settleClanObjectiveFinale('akira', started.runId, NOW + 10);
    const clan = (await kv.get<Json>('save:clan-azure'))!;
    assert.deepEqual(clan.trophies.map((t: Json) => [t.kind, t.clan]), [['rival-banner', 'Ember']]);
    assert.equal(out.payout!.members.find((m) => m.name === 'akira')!.fateShards, 3, 'a new-build objective pays Fate Shards (ruling D2)');
});

test('Forge a Legendary Blade: the smith is protected, a win forges the blade once and hands it to the top level-90 contributor', async () => {
    await seed();
    // Rei is level 92; Akira ranks first on the tie but is below the blade's level.
    const rei = (await kv.get<Json>('save:rei'))!;
    await kv.set('save:rei', { ...rei, character: { ...rei.character, level: 92 } });
    await kv.set('save:clan-azure', { ...(await kv.get<Json>('save:clan-azure'))!, level: 15, hallTier: 1 });
    const picked = await store.pickClanObjective('akira', 'forge-blade', NOW);
    const fill = (name: string, bars: number[]) => kv.set(store.clanObjectivePointsKey(picked.run!.runId, name), { runId: picked.run!.runId, clan: 'Azure', bars, seen: [], daily: {}, updatedAt: NOW });
    await fill('akira', [40, 40, 40]);
    await fill('rei', [40, 40, 40]);
    await fill('kuro', [0, 0, 5]);
    const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
    assert.equal(started.session.floor, finale.FINALE_FLOORS['forge-blade']);
    assert.equal(started.session.actors.find((a) => a.side === 'npc')?.name, 'The Clan Smith');
    await finish(started.runId, 'squad');
    await finale.settleClanObjectiveFinale('akira', started.runId, NOW + 10);
    await finale.settleClanObjectiveFinale('rei', started.runId, NOW + 20);
    const clan = (await kv.get<Json>('save:clan-azure'))!;
    assert.equal(clan.clanBlade.def.name, 'Azure Blade');
    assert.equal(clan.clanBlade.holder.slug, 'rei');
    assert.equal(clan.clanBlade.history.length, 1, 'forged and handed over once');
    const view = await store.clanObjectiveView('akira', NOW + 30);
    assert.equal(view.blade?.holder, 'rei');
    assert.equal(view.canStyleBlade, true, 'the founder names the blade');
    assert.equal((await store.clanObjectiveView('rei', NOW + 30)).canStyleBlade, false);
});

test('Recover a Forbidden Scroll: crafts fill Gear up, the exit opens on round 4, and a win grants the clan jutsu once', async () => {
    await seed();
    await kv.set('save:clan-azure', { ...(await kv.get<Json>('save:clan-azure'))!, level: 15, hallTier: 2 });
    const picked = await store.pickClanObjective('akira', 'forbidden-scroll', NOW);
    const { creditClanObjective } = await import('./_objective-credit.js');
    const crafted = await creditClanObjective({ player: 'mei', activity: 'craft', eventId: 'craft:one', now: NOW });
    assert.deepEqual(crafted?.bars, [{ key: 'gear', label: 'Gear up', added: 3 }]);
    for (const name of ['akira', 'rei']) {
        await kv.set(store.clanObjectivePointsKey(picked.run!.runId, name), { runId: picked.run!.runId, clan: 'Azure', bars: [40, 40, 40], seen: [], daily: {}, updatedAt: NOW });
    }
    const started = await finale.startClanObjectiveFinale('akira', {}, NOW);
    assert.equal(started.session.floor, finale.FINALE_FLOORS['forbidden-scroll']);
    assert.equal(started.session.map.goalOpensRound, 4);
    assert.equal(started.session.map.objectiveTiles.length, 1);
    const { CLAN_JUTSU_ID } = await import('../../shared/clan-jutsu.js');
    const carries = (a: Json) => (a.character.jutsu as Json[] ?? []).some((j) => j.id === CLAN_JUTSU_ID);
    assert.equal(started.session.actors.some(carries), false, 'no grant yet, so nobody carries the jutsu');
    await finish(started.runId, 'squad');
    const out = await finale.settleClanObjectiveFinale('akira', started.runId, NOW + 10);
    await finale.settleClanObjectiveFinale('rei', started.runId, NOW + 20);
    const { CLAN_JUTSU_DURATION_MS } = await import('../../shared/clan-jutsu.js');
    const clan = (await kv.get<Json>('save:clan-azure'))!;
    assert.equal(clan.clanJutsu.until, NOW + 10 + CLAN_JUTSU_DURATION_MS, 'four weeks, granted once');
    assert.equal(out.payout!.members.find((m) => m.name === 'akira')!.fateShards, 3, 'a new-build objective pays Fate Shards (ruling D2)');
});

test('a won sealing binds the beast it fought, boosts the buildings, and names the Beast Hosts once', async () => {
    const run = await seed();
    // The objective is locked until the beast art lands, so the won run is written directly.
    await kv.set(store.clanObjectiveKey('Azure'), { ...run, objectiveId: 'seal-beast', status: 'won', wonAt: NOW });
    const { payClanObjective } = await import('./_objective-payout.js');
    const out = await payClanObjective({ clan: 'Azure', runId: run.runId, bonus: {}, caller: 'akira', now: NOW, beastTails: 3 });
    await payClanObjective({ clan: 'Azure', runId: run.runId, bonus: {}, caller: 'rei', now: NOW + 5, beastTails: 3 });
    const { BEAST_SEAL_MS } = await import('../../shared/beast-seal.js');
    const clan = (await kv.get<Json>('save:clan-azure'))!;
    assert.equal(clan.beastSeal.tails, 3);
    assert.equal(clan.beastSeal.beastId, 'mirewing-heron');
    assert.equal(clan.beastSeal.until, NOW + BEAST_SEAL_MS, 'sealed once');
    assert.deepEqual(clan.beastSeal.hosts, ['akira', 'rei', 'mei'], 'top contributors first');
    assert.equal(out.members.find((m) => m.name === 'akira')!.fateShards, 3, 'a new-build objective pays Fate Shards');
    const akira = (await kv.get<Json>('save:akira'))!.character;
    assert.deepEqual(akira.clanBeastBoost, { tails: 3, until: NOW + BEAST_SEAL_MS });
    const view = await store.clanObjectiveView('rei', NOW + 30);
    assert.deepEqual(view.beast, { name: 'Mirewing the Three Tail', tails: 3, until: NOW + BEAST_SEAL_MS, host: 'akira', hostUntil: NOW + 7 * 86_400_000 },
        'the card shows the sealed beast and this week\'s host');
    const { trainingBonusPct } = await import('../training/_session.js');
    const base = { clan: 'Azure', clanUpgradeLevels: { trainingGrounds: 5 } };
    const gain = trainingBonusPct({ ...base, clanBeastBoost: akira.clanBeastBoost }) - trainingBonusPct(base);
    assert.ok(Math.abs(gain - 0.6) < 1e-9, `three more Training Grounds levels at 0.2% each (got ${gain})`);
});

test('combined boosts never pass the event maximum', () => {
    assert.equal(boost.combineBoosts(1, 1.25), 1.25);
    assert.equal(boost.combineBoosts(2, 1.25), 2);
    assert.equal(boost.combineBoosts(1.5, 1.5), 2);
});

test('the finale lists eligible members in launch order and expires readiness at the same instant', async () => {
    const run = await seed();
    await finale.setFinaleReady('rei', true, NOW + 1);
    await finale.setFinaleReady('kuro', true, NOW + 2);
    await finale.setFinaleReady('mei', true, NOW + 3);
    await finale.setFinaleReady('rei', true, NOW + 4);
    // Kuro changed clans before the old roster caught up.
    const save = await kv.get<{ character: Record<string, unknown> }>('save:kuro');
    await kv.set('save:kuro', { ...save, character: { ...save!.character, clan: 'Violet' } });

    const view = await store.clanObjectiveView('rei', NOW + 5);
    assert.deepEqual(view.finale?.ready, ['mei', 'rei']);
    assert.equal(view.finale?.imReady, true);
    const expiry = NOW + 3 + finale.FINALE_READY_TTL_MS;
    const later = await store.clanObjectiveView('mei', expiry);
    assert.deepEqual(later.finale?.ready, ['rei']);
    assert.equal(later.finale?.imReady, false);
    const started = await finale.startClanObjectiveFinale('akira', {}, expiry);
    const active = await store.clanObjectiveView('akira', expiry + 1);
    assert.deepEqual(active.finale?.ready, []);
    assert.deepEqual(active.finale?.active?.party, ['akira', 'rei']);
    assert.equal(active.finale?.active?.towerRunId, started.runId);
    const next = await finale.finaleView('Azure', { ...run, runId: 'later-run' }, 'rei', expiry + 1);
    assert.deepEqual(next, { ready: [], imReady: false, active: null, last: null });
});
