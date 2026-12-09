import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'coast-objective-admin';
process.env.SESSION_SECRET = 'coast-objective-session-secret-at-least-32-chars';

/*
 * Hidden Training Grounds played on the coast (docs/coast-of-exiles-plan.md,
 * Phase 1). An officer posts it; two members fill the bars on different days
 * using coast play only, each held to their share and the daily caps; the
 * finale opens once; a member who missed the fight still trains under the
 * boost, inside the event cap; and the boost ends after seven days.
 *
 * The credits below use the same activity, event id and daily limit as the
 * coast settle points (api/world/explore.ts on a coast sector,
 * api/world/resource.ts, the coast garrison and patrol wins in
 * api/missions/report-ai-fight.ts, and the expedition champion in
 * api/coast/_expedition.ts). api/clan/_objective-wiring.test.ts pins those
 * call sites, so this file proves what the credits add up to.
 */

type Json = Record<string, any>;
let kv: typeof import('../_storage.js').kv;
let store: typeof import('./_objective-store.js');
let finale: typeof import('./_objective-finale.js');
let towers: typeof import('../towers/_tower-store.js');
let boost: typeof import('./_clan-boost.js');
let credit: typeof import('./_objective-credit.js').creditClanObjective;
let boostEvent: typeof import('../_boost-event.js');
let clearProcCache: () => void;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    store = await import('./_objective-store.js');
    finale = await import('./_objective-finale.js');
    towers = await import('../towers/_tower-store.js');
    boost = await import('./_clan-boost.js');
    ({ creditClanObjective: credit } = await import('./_objective-credit.js'));
    boostEvent = await import('../_boost-event.js');
    ({ __clearProcCache: clearProcCache } = await import('../_proc-cache.js'));
});
beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    store.evictClanObjectiveCache();
    boost.clearClanBoostCache();
    clearProcCache();
});

const DAY = 86_400_000;
// The fill and the fight happen in the past so the boost they start is live
// now, when the real training handler (which reads the real clock) runs.
const PICKED = Date.now() - 3 * DAY;
const WON = PICKED + 2 * DAY + 3_600_000;
const COAST_GARRISON_LIMIT = { key: 'coast-garrison', max: 10 };

function fighter(name: string, clan: string | undefined, saveAt: number) {
    return { _saveVersion: 1, _saveAt: saveAt, character: {
        name, ...(clan ? { clan } : {}), level: 85, hp: 9000, maxHp: 9000, chakra: 1200, maxChakra: 1200, stamina: 1200, maxStamina: 1200,
        ryo: 1000, inventory: [], equipment: {}, itemStacks: [], unspentStats: 0, totalStatsTrained: 0,
        stats: { strength: 100, speed: 100, intelligence: 100, willpower: 100, taijutsuOffense: 900, taijutsuDefense: 900 },
    } };
}
async function seed() {
    // Akira founded the clan and has been away a month, so the bars are sized
    // for the three members who play: Rei (an officer), Mei and Kuro.
    await kv.set('save:clan-tide', {
        name: 'Tide', founderName: 'akira', roleOverrides: { rei: 'Officer' },
        members: ['akira', 'rei', 'mei', 'kuro'].map((name) => ({ name })), xp: 0, level: 1, notices: [],
    });
    await kv.set('save:akira', fighter('akira', 'Tide', PICKED - 30 * DAY));
    for (const name of ['rei', 'mei', 'kuro']) await kv.set(`save:${name}`, fighter(name, 'Tide', PICKED - DAY));
}
const bars = async (runId: string, name: string) => (await kv.get<Json>(store.clanObjectivePointsKey(runId, name)))?.bars ?? [0, 0, 0];

async function coastExplores(player: string, count: number, at: number, tag: string) {
    for (let i = 0; i < count; i++) await credit({ player, activity: 'explore', eventId: `explore:${tag}-${i}`, now: at });
}
async function coastGathers(player: string, count: number, at: number, tag: string) {
    for (let i = 0; i < count; i++) await credit({ player, activity: 'gather', eventId: `gather:${tag}-${i}`, now: at });
}
async function garrisonWins(player: string, count: number, at: number, tag: string) {
    const added: number[] = [];
    for (let i = 0; i < count; i++) {
        const out = await credit({ player, activity: 'raidWin', eventId: `coast-garrison:${tag}-${i}`, dailyLimit: COAST_GARRISON_LIMIT, now: at });
        added.push(out?.bars[0]?.added ?? 0);
    }
    return added;
}

async function trainNow(name: string) {
    const start = (await import('../training/start.js')).default as unknown as (req: never, res: never) => Promise<unknown>;
    const out = { status: 200, body: {} as Json };
    const res = { setHeader() { return res; }, status(code: number) { out.status = code; return res; }, json(value: Json) { out.body = value; return res; }, end() { return res; } };
    await start({ method: 'POST', body: { playerName: name, stat: 'strength', tierId: '1h' }, query: {},
        headers: { 'x-admin-password': 'coast-objective-admin' }, socket: { remoteAddress: '127.0.0.113' } } as never, res as never);
    assert.equal(out.status, 200, JSON.stringify(out.body));
    const gain = Number((await kv.get<Json>(`save:${name}`))?.activeTraining?.statGain);
    assert.ok(gain > 0, `${name} sealed a gain`);
    return gain;
}

test('Hidden Training Grounds, played on the coast: two shifts fill it, the finale opens once, and the boost reaches a member who missed the fight', async (context) => {
    await seed();

    // Only leadership posts it, and an officer counts as leadership.
    await assert.rejects(store.pickClanObjective('mei', 'training-grounds', PICKED), /leader or an officer/);
    const picked = await store.pickClanObjective('rei', 'training-grounds', PICKED);
    const run = picked.run!;
    assert.equal(run.objectiveId, 'training-grounds');
    assert.equal(run.countedMembers, 3, 'the founder who has been away does not size the bars');
    assert.equal(run.barSize, 60);
    assert.equal(run.memberCap, 40);

    // Rei's shift: day one and day two, on the coast.
    // Map the mountain: coast explores, one point per five, 20 points a day.
    await coastExplores('rei', 150, PICKED + 3_600_000, 'rei-d1');
    assert.equal((await bars(run.runId, 'rei'))[0], 20, 'the daily explore cap holds on the coast');
    // Clear the bandits: Brackwater garrison wins, 4 points each, 10 counted a day.
    const garrison = await garrisonWins('rei', 11, PICKED + 2 * 3_600_000, 'rei-d1');
    assert.deepEqual(garrison, [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 0], 'the eleventh garrison win of the day adds nothing');
    // Build the dojo: coast fishing and reed cutting, one point each.
    await coastGathers('rei', 45, PICKED + 3 * 3_600_000, 'rei-d1');
    assert.deepEqual(await bars(run.runId, 'rei'), [20, 40, 40], 'rei stops at the member share');
    await coastExplores('rei', 150, PICKED + DAY + 3_600_000, 'rei-d2');
    assert.deepEqual(await bars(run.runId, 'rei'), [40, 40, 40]);
    // A replayed settle adds nothing.
    assert.equal(await credit({ player: 'rei', activity: 'gather', eventId: 'gather:rei-d1-0', now: PICKED + DAY }), null);

    // The finale is not open while Mei's shift is still to come.
    assert.equal((await store.clanObjectiveView('rei', PICKED + DAY + 2 * 3_600_000)).run?.finaleOpen, false);
    await assert.rejects(finale.startClanObjectiveFinale('rei', {}, PICKED + DAY + 2 * 3_600_000), /all three bars/);

    // Mei's shift: the next evening, on the coast.
    const meiAt = PICKED + DAY + 20 * 3_600_000;
    await coastExplores('mei', 100, meiAt, 'mei-d2');
    // Two Brackwater patrols driven off (hunts, 6 points) and a banked Relay Ford expedition (10).
    for (const id of ['p1', 'p2']) await credit({ player: 'mei', activity: 'hunt', eventId: `coast-patrol:${id}`, now: meiAt });
    await credit({ player: 'mei', activity: 'dungeonClear', eventId: 'coast-exp:cexp-' + 'c'.repeat(32), now: meiAt });
    await coastGathers('mei', 20, meiAt, 'mei-d2');
    assert.deepEqual(await bars(run.runId, 'mei'), [20, 22, 20]);
    assert.deepEqual(await bars(run.runId, 'kuro'), [0, 0, 0], 'kuro played no part');

    const open = await store.clanObjectiveView('kuro', meiAt + 60_000);
    assert.equal(open.run?.finaleOpen, true, 'every bar is full');

    // The finale: Rei and Mei fight. Kuro is not there.
    await finale.setFinaleReady('mei', true, meiAt + 120_000);
    const started = await finale.startClanObjectiveFinale('rei', {}, meiAt + 180_000);
    const humans = started.session.actors.filter((a) => a.side === 'squad' && !a.ai).map((a) => a.ownerSlug).sort();
    assert.deepEqual(humans, ['mei', 'rei']);
    const session = (await towers.readSession(started.runId))!;
    session.status = 'done';
    session.winner = 'squad';
    await towers.writeSession(session);
    const settled = await finale.settleClanObjectiveFinale('rei', started.runId, WON);
    assert.equal(settled.won, true);

    // It unlocks once: a retried settle pays nothing more, the run is won, and
    // later coast play neither fills it nor opens another finale.
    assert.equal((await finale.settleClanObjectiveFinale('mei', started.runId, WON + 1_000)).replayed, true);
    const clan = (await kv.get<Json>('save:clan-tide'))!;
    assert.equal(clan.clanObjectiveSettlements.length, 1, 'the clan payoff once');
    assert.equal((await store.clanObjectiveView('kuro', WON + 2_000)).run?.status, 'won');
    assert.equal(await credit({ player: 'kuro', activity: 'explore', eventId: 'explore:late', now: WON + 3_000 }), null);
    await assert.rejects(finale.startClanObjectiveFinale('kuro', {}, WON + 4_000));

    // The boost belongs to the clan, so Kuro has it without fighting.
    assert.equal(await boost.clanBoostMultiplier('Tide', 'training', WON + 60_000), 1.25);
    assert.equal(await boost.clanBoostMultiplier('Tide', 'training', WON + 7 * DAY - 60_000), 1.25);
    boost.clearClanBoostCache();
    assert.equal(await boost.clanBoostMultiplier('Tide', 'training', WON + 7 * DAY + 60_000), 1, 'the boost ends after seven days');

    // A real training start: Kuro seals 1.25 times what the same ninja outside a clan seals.
    await kv.set('save:loner', fighter('loner', undefined, PICKED - DAY));
    const plain = await trainNow('loner');
    boost.clearClanBoostCache();
    const kuro = await trainNow('kuro');
    assert.equal(kuro, Math.round(plain * 1.25), 'kuro trains under the clan boost');

    // Inside the event cap: a ×2 training event and the clan boost together stay ×2.
    const now = Date.now();
    await kv.set(boostEvent.BOOST_EVENT_KEY, { id: 'coast-cap', multiplier: 2, targets: ['training'], startsAt: now - 60_000, endsAt: now + 3_600_000 });
    clearProcCache();
    assert.equal(await boostEvent.boostMultiplier('training'), 2);
    await kv.set('save:mei', fighter('mei', 'Tide', now - DAY));
    await kv.set('save:loner2', fighter('loner2', undefined, now - DAY));
    const eventOnly = await trainNow('loner2');
    boost.clearClanBoostCache();
    const capped = await trainNow('mei');
    assert.equal(capped, eventOnly, 'the clan boost adds nothing past the event maximum');
    await kv.del(boostEvent.BOOST_EVENT_KEY);
    clearProcCache();

    // Seven days after the win, a fresh start seals the plain gain again.
    context.mock.timers.enable({ apis: ['Date'], now: WON + 7 * DAY + 60_000 });
    try {
        boost.clearClanBoostCache();
        await kv.set('save:kuro', fighter('kuro', 'Tide', WON + 7 * DAY));
        await kv.set('save:loner3', fighter('loner3', undefined, WON + 7 * DAY));
        const later = await trainNow('loner3');
        boost.clearClanBoostCache();
        assert.equal(await trainNow('kuro'), later, 'the boost is over');
    } finally {
        context.mock.timers.reset();
    }
});
