import test, { before } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'coast-tide-run-test';

type Mod = typeof import('./_tide-run.js');
type Rules = typeof import('../../shared/coast-tide-run.js');
let kv: typeof import('../_storage.js').kv;
let tide: Mod;
let rules: Rules;
let noteJob: typeof import('./_faction-jobs.js').noteCoastJobActivity;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    tide = await import('./_tide-run.js');
    rules = await import('../../shared/coast-tide-run.js');
    noteJob = (await import('./_faction-jobs.js')).noteCoastJobActivity;
});

const DAY = 24 * 60 * 60 * 1000;

/** A pledged player with Brackwater (region 2) open, or region 1 only. */
async function seed(name: string, faction: string | null, region = 2) {
    const save = {
        _saveVersion: 1,
        questLines: { v: 1, active: {}, done: { 'crossing-war-1': { at: 1, marks: 1, opensRegion: region } } },
        character: { name, displayName: name, level: 85, ...(faction ? { coastPledge: { faction, at: 1 } } : {}) },
    };
    await kv.set(`save:${name}`, save);
    return save;
}

test('the sides rotate so every pair of factions is split within five weeks', () => {
    const { COAST_FACTIONS } = { COAST_FACTIONS: ['banner', 'sovereigns', 'wild', 'nameless', 'veil'] as const };
    for (const start of [0, 3, 2900]) {
        const split = new Set<string>();
        for (let week = start; week < start + 5; week += 1) {
            const sides = rules.tideRunSides(week);
            assert.equal(sides.flood.length + sides.ebb.length, 5);
            for (const a of sides.flood) for (const b of sides.ebb) split.add([a, b].sort().join('|'));
        }
        for (const a of COAST_FACTIONS) for (const b of COAST_FACTIONS) if (a < b) assert.ok(split.has([a, b].sort().join('|')), `${a} and ${b} met within five weeks from ${start}`);
    }
    assert.equal(rules.tideRunWeekEnds(rules.tideRunWeek(Date.UTC(2026, 11, 9, 15))), Date.UTC(2026, 11, 14), 'the week ends Monday 00:00 UTC');
});

test('coast activity fills the player\'s side once per event, and only for pledged players who reached region 2', async () => {
    const now = Date.UTC(2026, 11, 8, 12);
    const week = rules.tideRunWeek(now);
    const sides = rules.tideRunSides(week);
    await seed('tide-a1', sides.flood[0]);
    await seed('tide-n1', null);
    await seed('tide-r1', sides.flood[1], 1);
    await noteJob('tide-a1', 'gather', 'gather:t1', now);
    await noteJob('tide-a1', 'gather', 'gather:t1', now);
    await noteJob('tide-a1', 'patrol', 'coast-patrol:t2', now);
    await noteJob('tide-a1', 'explore', 'explore:t3', now);
    await noteJob('tide-n1', 'gather', 'gather:t4', now);
    await noteJob('tide-r1', 'gather', 'gather:t5', now);
    const view = await tide.tideRunView('tide-a1', now);
    assert.equal(view.side, 'flood');
    assert.deepEqual([view.sides.flood.refit, view.sides.flood.escort, view.sides.ebb.refit], [1, 1, 0]);
    assert.equal((await tide.tideRunView('tide-n1', now)).blocked, 'no-pledge');
    assert.equal((await tide.tideRunView('tide-r1', now)).blocked, 'region');
});

test('the payroll chest: carried, raided to a hideout, won back, raided no more, then delivered and scored once', async () => {
    const now = Date.UTC(2026, 11, 15, 12);
    const week = rules.tideRunWeek(now);
    const sides = rules.tideRunSides(week);
    const flooder = await seed('tide-f2', sides.flood[0]);
    const ebber = await seed('tide-e2', sides.ebb[0]);
    const src = (owner: 'flood' | 'ebb', step: 'camp' | 'slip' | 'hideout') => rules.tideRunFightSource(week, owner, step);
    const win = (player: string, sourceId: string, proof: string) => tide.recordTideRunWin({ playerName: player, sourceId, proofId: proof, now });

    // Both sides may fight at the flood chest's camp; the ebb's fight there is a raid.
    assert.deepEqual(await tide.tideRunFightStart(flooder, 117, src('flood', 'camp'), now), { name: 'Wreck Camp Guard', statBonus: 4 });
    await assert.rejects(tide.tideRunFightStart(flooder, 111, src('flood', 'camp'), now), /somewhere else/);
    await assert.rejects(tide.tideRunFightStart(ebber, 111, src('flood', 'slip'), now), /other side/);
    const raidView = await tide.tideRunView('tide-e2', now);
    assert.ok(raidView.fights.some((fight) => fight.sourceId === src('flood', 'camp')), 'the raid is offered');

    assert.equal((await win('tide-e2', src('flood', 'camp'), 'p1')).state, 'stolen');
    assert.equal((await win('tide-e2', src('flood', 'camp'), 'p1')).reason, 'replay');
    let view = await tide.tideRunView('tide-f2', now);
    assert.equal(view.sides.flood.chest, 'stolen');
    assert.equal(view.sides.flood.heldBy, sides.ebb[0]);
    assert.equal(view.sides.ebb.raided, true);
    const hideout = rules.coastHideoutSector(sides.ebb[0]);
    const back = view.fights.find((fight) => fight.step === 'hideout')!;
    assert.equal(back.sector, hideout);
    assert.equal((await win('tide-f2', back.sourceId, 'p2')).state, 'camp');
    // One raid a week.
    await assert.rejects(tide.tideRunFightStart(ebber, 117, src('flood', 'camp'), now), /already raided/);
    assert.equal((await win('tide-e2', src('flood', 'camp'), 'p3')).reason, 'moved');

    assert.equal((await win('tide-f2', src('flood', 'camp'), 'p4')).state, 'carried');
    assert.equal((await win('tide-f2', src('flood', 'slip'), 'p5')).state, 'delivered');
    for (let index = 0; index < rules.TIDE_RUN_ESCORT_NEED + 3; index += 1) await noteJob('tide-f2', 'garrison', `coast-garrison:e${index}`, now);
    view = await tide.tideRunView('tide-f2', now);
    assert.deepEqual([view.sides.flood.escort, view.sides.flood.score, view.sides.ebb.score], [rules.TIDE_RUN_ESCORT_NEED, 2, 0]);
    assert.deepEqual(view.fights.map((fight) => fight.sourceId), [src('ebb', 'camp')], 'only the flood\'s own raid is left');

    // After the deadline the week is scored once: the flood's factions 2 each, the ebb's 0.
    const later = rules.tideRunWeekEnds(week) + DAY;
    const before = (await tide.tideRunView('tide-f2', later)).points;
    const again = (await tide.tideRunView('tide-f2', later + DAY)).points;
    assert.deepEqual(again, before);
    const scored = Object.fromEntries(before.map((entry) => [entry.faction, entry.points]));
    for (const faction of sides.flood) assert.ok(scored[faction] >= 2, `${faction} earned the win`);
    const last = (await tide.tideRunView('tide-f2', later)).lastWeek!;
    assert.equal(last.week, week);
    assert.equal(last.winner, 'flood');
    assert.equal(last.points[sides.ebb[0]], 0);
});

test('a week with no activity gives nobody points', async () => {
    const now = Date.UTC(2027, 1, 3, 12);
    const week = rules.tideRunWeek(now);
    await kv.del(tide.TIDE_RUN_POINTS_KEY);
    await kv.del(tide.tideRunKey(week));
    const points = await tide.settleTideRunWeeks(rules.tideRunWeekEnds(week) + DAY);
    assert.deepEqual(points.totals, {});
    assert.ok(points.settled.includes(week));
});

test('lead clans rotate among volunteers, and the next week the winning lead escorts and the losing lead intercepts', async () => {
    const leadsMod = await import('./_tide-leads.js');
    const { clanRecordKey } = await import('../_utils.js');
    const now = Date.UTC(2027, 2, 3, 12);
    const week = rules.tideRunWeek(now);
    const sides = rules.tideRunSides(week);
    const clan = async (name: string, founder: string, faction: string, members: string[]) =>
        kv.set(clanRecordKey(name), { name, founderName: founder, members: members.map((member) => ({ name: member })), coastBanner: faction, hallTier: 1, level: 10 });
    const member = async (name: string, faction: string, clanName: string) => {
        const save = await seed(name, faction);
        await kv.set(`save:${name}`, { ...save, character: { ...save.character, clan: clanName } });
    };
    await clan('Flood Oars', 'lead-f', sides.flood[0]!, ['lead-f', 'oar-f']);
    await clan('Ebb Hooks', 'lead-e', sides.ebb[0]!, ['lead-e']);
    await member('lead-f', sides.flood[0]!, 'Flood Oars');
    await member('oar-f', sides.flood[0]!, 'Flood Oars');
    await member('lead-e', sides.ebb[0]!, 'Ebb Hooks');
    await kv.del(leadsMod.TIDE_VOLUNTEERS_KEY);

    assert.equal((await leadsMod.setTideVolunteer('oar-f', true, now)).ok, false, 'only a founder or leader volunteers');
    assert.deepEqual(await leadsMod.setTideVolunteer('lead-f', true, now), { ok: true, volunteered: true });
    // The week is read before any ebb clan has volunteered: the ebb lead stays open.
    const early = await leadsMod.tideLeadsView('oar-f', now);
    assert.equal(early.leads.flood?.clan, 'Flood Oars');
    assert.equal(early.leads.ebb, undefined);
    assert.deepEqual(await leadsMod.setTideVolunteer('lead-e', true, now), { ok: true, volunteered: true });
    const view = await leadsMod.tideLeadsView('oar-f', now);
    assert.equal(view.leads.flood?.clan, 'Flood Oars');
    assert.equal(view.leads.ebb?.clan, 'Ebb Hooks');
    assert.equal(view.volunteer?.canSet, false);
    assert.equal(view.contracts, null, 'no contracts in a lead\'s first week');

    // The flood delivers its chest and fills its escort: it wins the week.
    const src = (step: 'camp' | 'slip') => rules.tideRunFightSource(week, 'flood', step);
    await tide.recordTideRunWin({ playerName: 'lead-f', sourceId: src('camp'), proofId: 'lc1', now });
    await tide.recordTideRunWin({ playerName: 'lead-f', sourceId: src('slip'), proofId: 'lc2', now });
    for (let index = 0; index < rules.TIDE_RUN_ESCORT_NEED; index += 1) await noteJob('lead-f', 'garrison', `coast-garrison:lc${index}`, now);

    const next = rules.tideRunWeekEnds(week) + DAY;
    const escort = await leadsMod.tideLeadsView('oar-f', next);
    assert.equal(escort.contracts?.set, 'escort');
    const intercept = await leadsMod.tideLeadsView('lead-e', next);
    assert.equal(intercept.contracts?.set, 'interception');
    const patrol = escort.contracts!.list.find((entry) => entry.kind === 'patrol')!;
    assert.equal((await leadsMod.claimTideContract('oar-f', patrol.id, next)).ok, false, 'not finished');
    for (let index = 0; index < patrol.need + 1; index += 1) await noteJob('oar-f', 'patrol', `coast-patrol:lc-next-${index}`, next);
    const before = (await kv.get<any>('save:oar-f')).character.tideCoins ?? 0;
    const paid = await leadsMod.claimTideContract('oar-f', patrol.id, next);
    assert.ok(paid.ok, JSON.stringify(paid));
    assert.equal((await kv.get<any>('save:oar-f')).character.tideCoins, before + leadsMod.TIDE_CONTRACT_TIDE_COINS);
    assert.equal(!(await leadsMod.claimTideContract('oar-f', patrol.id, next)).ok, true, 'paid once');
    assert.equal((await kv.get<any>('save:oar-f')).character.tideCoins, before + leadsMod.TIDE_CONTRACT_TIDE_COINS);
    assert.equal((await leadsMod.tideLeadsView('tide-a1', next)).contracts, null, 'a player outside the lead clans holds none');
});

test('Black Veil freight: one slot a side, the back road needs its fight, the direct crossing is inspected, a raid loses it', async () => {
    const { clanRecordKey } = await import('../_utils.js');
    const { COAST_FREIGHT_COST, COAST_FREIGHT_PAYOUT } = await import('../../shared/coast-expeditions.js');
    const now = Date.UTC(2027, 3, 7, 12);
    const week = rules.tideRunWeek(now);
    const side = rules.tideRunSideOf('veil', week);
    const other = rules.otherTideSide(side);
    const ally = rules.tideRunSides(week)[side].find((faction) => faction !== 'veil')!;
    const raider = rules.tideRunSides(week)[other][0]!;
    await kv.set(clanRecordKey('Night Ledger'), { name: 'Night Ledger', founderName: 'veil-a', members: [{ name: 'veil-a' }, { name: 'veil-b' }], coastBanner: 'veil', hallTier: 1, level: 10 });
    for (const name of ['veil-a', 'veil-b']) {
        const save = await seed(name, 'veil');
        await kv.set(`save:${name}`, { ...save, character: { ...save.character, clan: 'Night Ledger', tideCoins: 200 } });
    }
    await seed('ally-c', ally);
    await seed('raid-d', raider);
    const src = (owner: 'flood' | 'ebb', step: 'camp' | 'slip' | 'hideout' | 'freight') => rules.tideRunFightSource(week, owner, step);
    const win = (player: string, sourceId: string, proof: string) => tide.recordTideRunWin({ playerName: player, sourceId, proofId: proof, now });
    const coins = async (name: string) => (await kv.get<any>(`save:${name}`)).character.tideCoins;

    assert.equal((await tide.loadTideFreight('ally-c', 'detour', now) as { code?: string }).code, 'not-pledged', 'only the Black Veil loads freight');
    assert.equal((await tide.loadTideFreight('veil-a', 'sideways', now) as { code?: string }).code, 'bad-way');
    assert.deepEqual(await tide.loadTideFreight('veil-a', 'detour', now), { ok: true, tideCoins: 200 - COAST_FREIGHT_COST });
    assert.equal((await tide.loadTideFreight('veil-b', 'direct', now) as { code?: string }).code, 'freight-taken', 'one slot a side');
    assert.deepEqual(await tide.loadTideFreight('veil-a', 'detour', now), { ok: true, tideCoins: null }, 'a repeat charges nothing');
    assert.equal(await coins('veil-a'), 200 - COAST_FREIGHT_COST);

    // The back-road fight is the loader's alone, at the Crossing.
    await assert.rejects(tide.tideRunFightStart((await kv.get<any>('save:veil-b'))!, 111, src(side, 'freight'), now), /loader/);
    assert.deepEqual(await tide.tideRunFightStart((await kv.get<any>('save:veil-a'))!, 111, src(side, 'freight'), now), { name: 'Watch Outrider', statBonus: 4 });
    assert.ok((await tide.tideRunView('veil-a', now)).fights.some((fight) => fight.step === 'freight'));
    assert.ok(!(await tide.tideRunView('veil-b', now)).fights.some((fight) => fight.step === 'freight'));

    // Delivering the chest alone does not deliver detour freight; the back-road win does, and pays once.
    await win('ally-c', src(side, 'camp'), 'fr1');
    await win('ally-c', src(side, 'slip'), 'fr2');
    let view = await tide.tideRunView('veil-a', now);
    assert.equal(view.freight?.slot?.result, null);
    assert.equal((await win('veil-a', src(side, 'freight'), 'fr3')).counted, true);
    assert.equal((await win('veil-a', src(side, 'freight'), 'fr3')).reason, 'replay');
    view = await tide.tideRunView('veil-a', now);
    assert.equal(view.freight?.slot?.result, 'delivered');
    assert.equal(await coins('veil-a'), 200 - COAST_FREIGHT_COST + COAST_FREIGHT_PAYOUT);
    await tide.tideRunView('veil-a', now);
    assert.equal(await coins('veil-a'), 200 - COAST_FREIGHT_COST + COAST_FREIGHT_PAYOUT, 'paid once');

    // Next week: direct freight on a chest that is raided is lost, and nothing is paid.
    const later = now + 7 * DAY;
    const nextWeek = rules.tideRunWeek(later);
    const nextSide = rules.tideRunSideOf('veil', nextWeek);
    const enemy = rules.tideRunSides(nextWeek)[rules.otherTideSide(nextSide)][0]!;
    await kv.set('save:raid-d', { ...(await kv.get<any>('save:raid-d')), character: { ...(await kv.get<any>('save:raid-d')).character, coastPledge: { faction: enemy, at: 1 } } });
    assert.equal((await tide.loadTideFreight('veil-b', 'direct', later)).ok, true);
    const stolen = await tide.recordTideRunWin({ playerName: 'raid-d', sourceId: rules.tideRunFightSource(nextWeek, nextSide, 'camp'), proofId: 'fr4', now: later });
    assert.equal(stolen.state, 'stolen');
    const lost = await tide.tideRunView('veil-b', later);
    assert.equal(lost.freight?.slot?.result, 'lost');
    assert.equal(await coins('veil-b'), 200 - COAST_FREIGHT_COST);
    assert.equal(lost.freight?.canLoad, false);
});