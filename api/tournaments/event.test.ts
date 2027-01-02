import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { tournamentRules, type Tournament } from '../../shared/tournaments.js';
import { openBracket, advanceBracket } from './_bracket.js';
process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'tournament-admin-test';
process.env.ADMIN_CONTENT_PASSWORD = 'tournament-content-test';
process.env.SESSION_SECRET = 'tournament-session-test-secret-at-least-32';
let kv: typeof import('../_storage.js').kv;
let handler: typeof import('./event.js').default;
let store: typeof import('./_store.js');
let tokens: Record<string, string>;
const players = ['akira', 'ren', 'sora', 'yuki', 'ken'];
const admin = { 'x-admin-password': 'tournament-admin-test' };
const auth = (id: string) => ({ 'x-player-token': tokens[id], 'x-player-name': id });
async function request(body?: Record<string, unknown>, headers: Record<string, string> = admin) {
    const output = { status: 200, body: {} as any };
    const res = { setHeader() { return res; }, status(code: number) { output.status = code; return res; }, json(body: unknown) { output.body = body; return res; }, end() { return res; } };
    await handler({ method: body ? 'POST' : 'GET', body, headers, query: {}, socket: { remoteAddress: '127.0.0.89' } } as never, res as never);
    return output;
}
before(async () => {
    ({ kv } = await import('../_storage.js'));
    handler = (await import('./event.js')).default as unknown as typeof handler;
    store = await import('./_store.js');
    const { issuePlayerToken } = await import('../_auth.js');
    tokens = Object.fromEntries(players.map(p => [p, issuePlayerToken(p)!]));
});
let testClock = 0;
beforeEach(async context => {
    if (!('mock' in context)) throw new Error('Tournament fixtures require a test clock.');
    context.mock.timers.enable({ apis: ['Date'], now: Date.now() + (++testClock) * 60_001 });
    for (const prefix of ['game:tournaments:*', 'tower-pvp:*', 'battle-lock:*', 'lock:*']) {
        const keys = await kv.keys(prefix); if (keys.length) await kv.del(...keys);
    }
    for (const name of players) await kv.set(`save:${name}`, { character: { name, level: 30, hp: 1000, maxHp: 1000,
        maxChakra: 100, maxStamina: 100, stats: { strength: 50, speed: 50, defense: 50, intelligence: 50, agility: 50 },
        pets: [{ id: `${name}-pet`, name: `${name}'s pet`, level: 30, rarity: 'standard', hp: 800, attack: 120, defense: 90, speed: 60, element: 'Fire', role: 'tracker', unlockedForPve: true, jutsus: [] }],
        activePetIds: [`${name}-pet`], jutsus: [], equipment: {}, inventory: [] } });
});
const config = { action: 'create', name: 'Test Cup', mode: 'standard', signupMinutes: 1, maxEntries: 8, readySeconds: 120, petFormat: '1v1', notes: '' };
async function create(mode = 'standard') {
    const response = await request({ ...config, mode }); assert.equal(response.status, 200, JSON.stringify(response.body)); return response.body.event as Tournament;
}
async function join(event: Tournament, id: string, extra = {}) {
    const response = await request({ action: 'join', eventId: event.id, ...extra }, auth(id));
    assert.equal(response.status, 200, JSON.stringify(response.body)); return response.body.event as Tournament;
}
async function start(context: { mock: { timers: { tick(ms: number): void } } }, event: Tournament) {
    context.mock.timers.tick(60_000);
    await store.tickTournaments();
    const state = (await store.readTournament())!; assert.equal(state.id, event.id); return state;
}
test('admin authority, bounded configuration, stale events, and server identity', async () => {
    assert.equal((await request(undefined, {})).status, 401);
    assert.equal((await request(config, auth('akira'))).status, 403);
    assert.equal((await request(config, { 'x-admin-password': 'tournament-content-test' })).status, 401, 'Admin 2 may only read tournaments');
    for (const invalid of [{ signupMinutes: 0 }, { signupMinutes: Infinity }, { maxEntries: 100 }, { mode: 'fake' }, { readySeconds: 10 }, { notes: 'x'.repeat(1001) }]) {
        assert.equal((await request({ ...config, ...invalid })).status, 400);
    }
    const event = await create();
    assert.equal(event.endsAt - event.signupEndsAt, 3600_000);
    assert.equal((await request(config)).status, 409);
    assert.equal((await request({ action: 'join', eventId: 'old' }, auth('akira'))).status, 409);
    const joined = await join(event, 'akira', { playerId: 'ren' });
    assert.equal(joined.entries[0]!.members[0]!.id, 'akira');
    await join(event, 'akira');
    assert.equal((await store.readTournament())!.entries.length, 1);
    assert.equal((await request({ action: 'champion', eventId: event.id, winner: 'akira' }, auth('akira'))).status, 400);
});
test('2v2 partners explicitly accept, cannot be duplicated, and incomplete pairs are excluded', async context => {
    const event = await create('2v2');
    await join(event, 'akira', { partner: 'ren' });
    assert.equal((await request({ action: 'join', eventId: event.id, partner: 'ren' }, auth('sora'))).status, 409);
    await join(event, 'sora', { partner: 'yuki' });
    const accepted = await request({ action: 'accept', eventId: event.id }, auth('ren'));
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.event.entries[0].members.every((m: any) => m.accepted), true);
    const closed = await start(context, event);
    assert.equal(closed.status, 'cancelled');
    assert.equal((await request({ action: 'accept', eventId: event.id }, auth('yuki'))).status, 409);
});
test('solo matches publish once, keep tournament recovery leases, and advance only from combat', async context => {
    const event = await create(); await join(event, 'akira'); await join(event, 'ren');
    const live = await start(context, event), match = live.matches[0]!;
    assert.equal(live.status, 'live');
    assert.equal((await request({ action: 'join', eventId: event.id }, auth('sora'))).status, 409);
    assert.equal((await request({ action: 'ready', eventId: event.id, matchId: match.id }, auth('sora'))).status, 403);
    for (const id of ['akira', 'ren']) assert.equal((await request({ action: 'ready', eventId: event.id, matchId: match.id }, auth(id))).status, 200);
    const first = await request({ action: 'battle', eventId: event.id, matchId: match.id }, auth('akira'));
    const second = await request({ action: 'battle', eventId: event.id, matchId: match.id }, auth('ren'));
    assert.equal(first.body.match.matchId, second.body.match.matchId);
    assert.equal(first.body.match.roster.length, 2);
    assert.equal(first.body.match.rules.consumables, 'disabled');
    assert.equal((await request({ action: 'ready', eventId: event.id, matchId: match.id }, auth('ren'))).status, 200, 'lost ready responses can be retried after publication');
    assert.equal((await kv.get<any>('battle-lock:akira')).meta.mode, 'tournament');
    assert.equal((await request({ action: 'settle', eventId: event.id, matchId: match.id, winner: 'akira' }, auth('akira'))).status, 409);
    const { withTowerPvpMatchMutation, writeTowerPvpMatch } = await import('../towers/_pvp-store.js');
    await withTowerPvpMatchMutation(match.battleId, async battle => {
        battle!.status = 'done'; battle!.winner = 'amber'; battle!.combat.status = 'done'; battle!.combat.winner = 'squad';
        await writeTowerPvpMatch(battle!);
    });
    context.mock.timers.tick(3001);
    await store.tickTournaments();
    assert.equal((await store.readTournament())!.champion, match.a);
    assert.equal(await kv.get('battle-lock:akira'), null);
    const replacement = await create('ranked'); assert.notEqual(replacement.id, event.id);
    // Viewing an old result cannot overwrite the new event.
    assert.equal((await request({ action: 'settle', eventId: event.id, matchId: match.id }, auth('akira'))).status, 200);
    assert.equal((await store.readTournament())!.id, replacement.id);
});
test('fixed 2v2 pairs enter four-human combat with no team reshuffle', async context => {
    const event = await create('2v2'); await join(event, 'akira', { partner: 'ren' }); await join(event, 'sora', { partner: 'yuki' });
    for (const id of ['ren', 'yuki']) assert.equal((await request({ action: 'accept', eventId: event.id }, auth(id))).status, 200);
    const live = await start(context, event), match = live.matches[0]!;
    for (const id of players.slice(0, 4)) await request({ action: 'ready', eventId: event.id, matchId: match.id }, auth(id));
    const opened = await request({ action: 'battle', eventId: event.id, matchId: match.id }, auth('akira'));
    assert.equal(opened.body.match.roster.length, 4);
    const team = (id: string) => opened.body.match.roster.find((m: any) => m.slug === id).teamId;
    assert.equal(team('akira'), team('ren')); assert.equal(team('sora'), team('yuki')); assert.notEqual(team('akira'), team('sora'));
    await request({ action: 'cancel', eventId: event.id });
    const cancelled = await request({ action: 'battle', eventId: event.id, matchId: match.id }, auth('akira'));
    assert.equal(cancelled.body.match.status, 'cancelled');
    assert.ok(cancelled.body.match.version > opened.body.match.version);
    for (const id of players.slice(0, 4)) assert.equal(await kv.get(`battle-lock:${id}`), null);
});
test('round deadline rejects late actions and records the authoritative health winner', async context => {
    const event = await create('ranked'); await join(event, 'akira'); await join(event, 'ren');
    const live = await start(context, event), match = live.matches[0]!;
    for (const id of ['akira', 'ren']) await request({ action: 'ready', eventId: event.id, matchId: match.id }, auth(id));
    const { withTowerPvpMatchMutation, writeTowerPvpMatch, readTowerPvpMatch } = await import('../towers/_pvp-store.js');
    await withTowerPvpMatchMutation(match.battleId, async battle => {
        battle!.combat.actors.find(a => a.side === 'squad')!.hp = 1;
        await writeTowerPvpMatch(battle!);
    });
    context.mock.timers.tick(3600_000);
    const before = (await readTowerPvpMatch(match.battleId))!;
    const { applyTowerPvpCommand } = await import('../towers/_pvp-action.js');
    const result = await applyTowerPvpCommand({ matchId: match.battleId, slug: before.roster[0]!.slug, type: 'wait', moveToken: 'tournament_late_action_12345', expectedVersion: before.version });
    assert.equal(result.applied, false); assert.equal(result.match!.status, 'done'); assert.equal(result.match!.winner, 'violet');
    await store.tickTournaments();
    assert.equal((await store.readTournament())!.champion, match.b);
});
test('an interrupted admin cancellation persists its intent and the clock finishes cleanup', async context => {
    const event = await create(); await join(event, 'akira'); await join(event, 'ren');
    const live = await start(context, event), match = live.matches[0]!;
    for (const id of ['akira', 'ren']) await request({ action: 'ready', eventId: event.id, matchId: match.id }, auth(id));
    const read = kv.get.bind(kv);
    const failure = context.mock.method(kv, 'get', async (key: string) => {
        if (key === `tower-pvp:match:${match.battleId}`) throw new Error('simulated storage outage');
        return read(key);
    });
    assert.equal((await request({ action: 'cancel', eventId: event.id })).status, 500);
    failure.mock.restore();
    assert.equal((await store.readTournament())!.cancelRequested, true);
    context.mock.timers.tick(3001); await store.tickTournaments();
    assert.equal((await store.readTournament())!.status, 'cancelled');
    assert.equal(await kv.get('battle-lock:akira'), null);
    assert.equal(await kv.get('battle-lock:ren'), null);
});
test('no-shows and a server restart beyond the one-hour window cannot stall the bracket', async context => {
    const event = await create(); for (const id of players) await join(event, id);
    const live = await start(context, event);
    assert.equal(live.rounds, 3); assert.equal(live.matches.filter(m => m.reason === 'Bye').length, 3);
    const match = live.matches.find(m => m.status === 'waiting')!;
    const player = live.entries.find(e => e.id === match.a)!.members[0]!.id;
    await request({ action: 'ready', eventId: event.id, matchId: match.id }, auth(player));
    context.mock.timers.tick(120_000); await store.tickTournaments();
    assert.equal((await store.readTournament())!.matches.find(m => m.id === match.id)!.winner, match.a);
    context.mock.timers.tick(3600_000); await store.tickTournaments();
    const ended = (await store.readTournament())!; assert.equal(ended.status, 'complete'); assert.equal(ended.champion, null);
});
test('pet entrants see the sealed fight and verdict from their own seats', async context => {
    const event = await create('pet');
    assert.equal((await request({ action: 'join', eventId: event.id, petIds: ['ren-pet'] }, auth('akira'))).status, 409);
    await join(event, 'akira', { petIds: ['akira-pet'] }); await join(event, 'ren', { petIds: ['ren-pet'] });
    const live = await start(context, event), match = live.matches[0]!;
    for (const id of ['akira', 'ren']) assert.equal((await request({ action: 'ready', eventId: event.id, matchId: match.id }, auth(id))).status, 200);
    const a = await request({ action: 'battle', eventId: event.id, matchId: match.id }, auth('akira'));
    const b = await request({ action: 'battle', eventId: event.id, matchId: match.id }, auth('ren'));
    assert.ok(a.body.script); assert.ok(b.body.script);
    assert.equal(a.body.script.initialState.player[0].name, "akira's pet");
    assert.equal(b.body.script.initialState.player[0].name, "ren's pet");
    assert.deepEqual(a.body.script.initialState.player, b.body.script.initialState.enemy);
    assert.deepEqual(a.body.script.finalState.enemy, b.body.script.finalState.player);
    assert.notEqual(a.body.script.finalState.outcome, b.body.script.finalState.outcome);
    const ended = (await store.readTournament())!;
    const championName = ended.entries.find(entry => entry.id === ended.champion)!.members[0]!.id;
    assert.equal(a.body.script.finalState.outcome, championName === 'akira' ? 'win' : 'loss');
    assert.deepEqual((await request({ action: 'battle', eventId: event.id, matchId: match.id }, auth('akira'))).body.script, a.body.script);
    assert.equal((await store.readTournament())!.status, 'complete');
    assert.equal((await request({ action: 'battle', eventId: event.id, matchId: match.id }, auth('sora'))).status, 403);
});
test('every bracket size through 64 eliminates to exactly one champion with fair byes', () => {
    for (let size = 2; size <= 64; size++) {
        const event: Tournament = { id: 'size-test', name: 'Cup', mode: 'standard', notes: '', createdAt: 0, signupEndsAt: 1,
            endsAt: 3600_001, status: 'signup', maxEntries: 64, readySeconds: 120, petFormat: '1v1',
            entries: Array.from({ length: size }, (_, i) => ({ id: `e${i}`, members: [{ id: `p${i}`, name: `P${i}`, accepted: true }] })),
            matches: [], round: 0, rounds: 0, champion: null };
        openBracket(event, 1, upper => upper - 1);
        assert.equal(new Set(event.matches.flatMap(m => [m.a, m.b]).filter(Boolean)).size, size);
        while (event.status === 'live') {
            event.matches.filter(m => m.status !== 'done').forEach(m => { m.status = 'done'; m.winner = m.a; });
            advanceBracket(event, 10);
        }
        assert.ok(event.champion); assert.equal(event.matches.filter(m => m.a && m.b).length, size - 1);
        assert.ok(event.matches.every(m => m.endsAt <= event.endsAt));
    }
});


test('hospitalized entrants cannot ready a human tournament fight', async context => {
    const event = await create(); await join(event, 'akira'); await join(event, 'ren');
    const live = await start(context, event), match = live.matches[0]!;
    const save = (await kv.get<any>('save:akira'))!;
    await kv.set('save:akira', { ...save, character: { ...save.character, hospitalized: true } });
    const result = await request({ action: 'ready', eventId: event.id, matchId: match.id }, auth('akira'));
    assert.equal(result.status, 409);
    assert.match(result.body.error, /hospital/);
    assert.ok(!(await store.readTournament())!.matches[0]!.ready.includes('akira'));
    assert.equal(await kv.get('tower-pvp:match:' + match.battleId), null);
    assert.equal(await kv.get('battle-lock:akira'), null);
});

for (const condition of ['admitted', 'timed', 'zero-hp', 'missing-save'] as const) {
    test('match publication rechecks a previously ready entrant: ' + condition, async context => {
        const event = await create(); await join(event, 'akira'); await join(event, 'ren');
        const live = await start(context, event), match = live.matches[0]!;
        assert.equal((await request({ action: 'ready', eventId: event.id, matchId: match.id }, auth('akira'))).status, 200);
        const save = (await kv.get<any>('save:akira'))!;
        if (condition === 'missing-save') await kv.del('save:akira');
        else await kv.set('save:akira', { ...save, character: { ...save.character,
            ...(condition === 'admitted' ? { hospitalized: true } : condition === 'timed' ? { hospitalizedUntil: Date.now() + 60_000 } : { hp: 0 }) } });
        assert.equal((await request({ action: 'ready', eventId: event.id, matchId: match.id }, auth('ren'))).status, 200);
        const waiting = (await store.readTournament())!.matches[0]!;
        assert.equal(waiting.status, 'waiting');
        assert.deepEqual(waiting.ready, ['ren']);
        assert.equal(await kv.get('tower-pvp:match:' + match.battleId), null);
        for (const id of ['akira', 'ren']) assert.equal(await kv.get('battle-lock:' + id), null);
        await kv.set('save:akira', save);
        assert.equal((await request({ action: 'ready', eventId: event.id, matchId: match.id }, auth('akira'))).status, 200);
        assert.equal((await store.readTournament())!.matches[0]!.status, 'active');
    });
}

// ─── coast brackets (docs/coast-of-exiles-plan.md 10.1, api/coast/_bracket-prize.ts) ───
const pledges: Record<string, string> = { akira: 'banner', ren: 'wild', sora: 'veil', yuki: 'banner' };
async function pledgeAll() {
    for (const [name, faction] of Object.entries(pledges)) {
        const save = (await kv.get<any>(`save:${name}`))!;
        await kv.set(`save:${name}`, { ...save, character: { ...save.character, coastPledge: { faction, at: 1 } } });
    }
}
async function createCoast() {
    const response = await request({ ...config, mode: 'pet', maxEntries: 32, coast: true });
    assert.equal(response.status, 200, JSON.stringify(response.body)); return response.body.event as Tournament;
}

test('a coast bracket takes pledged players only, eight places, and cancels under four', async context => {
    assert.equal((await request({ ...config, mode: '2v2', coast: true })).status, 400, 'no 2v2 coast bracket');
    await pledgeAll();
    const event = await createCoast();
    assert.equal(event.coast, true); assert.equal(event.maxEntries, 8);
    const refused = await request({ action: 'join', eventId: event.id, petIds: ['ken-pet'] }, auth('ken'));
    assert.equal(refused.status, 409, JSON.stringify(refused.body));
    const joined = await join(event, 'akira', { petIds: ['akira-pet'] });
    assert.equal(joined.entries[0]!.members[0]!.faction, 'banner');
    await join(event, 'ren', { petIds: ['ren-pet'] }); await join(event, 'sora', { petIds: ['sora-pet'] });
    const closed = await start(context, event);
    assert.equal(closed.status, 'cancelled', 'three entrants do not open a coast bracket');
});

test('a coast bracket pays its champion, runner-up and faction once', async context => {
    await pledgeAll();
    for (const key of await kv.keys('coast:bracket-*')) await kv.del(key);
    const event = await createCoast();
    for (const name of Object.keys(pledges)) await join(event, name, { petIds: [`${name}-pet`] });
    let state = await start(context, event);
    assert.equal(state.status, 'live');
    for (let round = 0; state.status === 'live' && round < 4; round += 1) {
        for (const match of state.matches.filter(m => m.round === state.round && m.status !== 'done')) {
            for (const id of store.matchMembers(state, match)) {
                const ready = await request({ action: 'ready', eventId: event.id, matchId: match.id }, auth(id));
                assert.equal(ready.status, 200, JSON.stringify(ready.body));
            }
        }
        state = (await store.readTournament())!;
    }
    assert.equal(state.status, 'complete');
    const final = state.matches.find(m => m.round === state.rounds)!;
    const member = (entryId: string | null) => state.entries.find(e => e.id === entryId)!.members[0]!;
    const champion = member(state.champion);
    const runnerUp = member(final.a === state.champion ? final.b : final.a);
    const prizes = await import('../coast/_bracket-prize.js');
    const view = async (name: string) => prizes.coastBracketPrizeView(name, pledges[name] as never);
    assert.equal((await view(champion.id)).picks, prizes.COAST_BRACKET_CHAMPION_PICKS);
    assert.equal((await view(runnerUp.id)).picks, prizes.COAST_BRACKET_RUNNER_UP_PICKS);
    // A second award changes nothing.
    await prizes.awardCoastBracket(state);
    await store.tickTournaments();
    assert.equal((await view(champion.id)).picks, prizes.COAST_BRACKET_CHAMPION_PICKS);
    // Nor does an award that overlaps the tick, or a retry after the award row was lost mid-payout.
    await Promise.all([prizes.awardCoastBracket(state), prizes.awardCoastBracket(state), store.tickTournaments()]);
    await kv.del(`coast:bracket-award:${state.id}`);
    await prizes.awardCoastBracket(state);
    assert.equal((await view(champion.id)).picks, prizes.COAST_BRACKET_CHAMPION_PICKS);
    assert.equal((await view(runnerUp.id)).picks, prizes.COAST_BRACKET_RUNNER_UP_PICKS);

    // Picks: any good posted this week, receipt-keyed, refused when none are left.
    const { coastBrokerOffers } = await import('../../shared/coast-broker-catalog.js');
    const { coastBrokerWeekOf } = await import('../coast/_broker-shop.js');
    const good = coastBrokerOffers('nameless', coastBrokerWeekOf(Date.now()))[0]!;
    const first = await prizes.claimCoastBracketPick({ slug: runnerUp.id, goodId: good.id, requestId: 'pick-request-1' });
    assert.equal(first.ok, true, JSON.stringify(first));
    const again = await prizes.claimCoastBracketPick({ slug: runnerUp.id, goodId: good.id, requestId: 'pick-request-1' });
    assert.ok(again.ok && again.replayed, 'the same request does not grant twice');
    assert.ok(JSON.stringify((await kv.get<any>(`save:${runnerUp.id}`))!.character).includes(good.itemId), 'the good is in the save');
    // The save keeps only so many receipts. Once this one rolls off, the prize row still refuses the spent request.
    const stored = (await kv.get<any>(`save:${runnerUp.id}`))!;
    await kv.set(`save:${runnerUp.id}`, { ...stored, character: { ...stored.character, serverSettlementReceipts: [] } });
    const rolledOff = await prizes.claimCoastBracketPick({ slug: runnerUp.id, goodId: good.id, requestId: 'pick-request-1' });
    assert.equal(!rolledOff.ok && rolledOff.code, 'already-claimed');
    const none = await prizes.claimCoastBracketPick({ slug: runnerUp.id, goodId: good.id, requestId: 'pick-request-2' });
    assert.equal(!none.ok && none.code, 'no-picks');
    const bogus = await prizes.claimCoastBracketPick({ slug: champion.id, goodId: 'not-a-good', requestId: 'pick-request-3' });
    assert.equal(!bogus.ok && bogus.code, 'not-on-offer');
    assert.equal((await view(champion.id)).picks, prizes.COAST_BRACKET_CHAMPION_PICKS, 'a refused pick costs nothing');

    // Restock: the champion's faction only, once per window.
    const faction = pledges[champion.id]!;
    const mates = Object.keys(pledges).filter(name => pledges[name] === faction);
    for (const name of mates) {
        assert.equal((await view(name)).restock?.used, false);
        assert.equal((await prizes.useCoastBracketRestock(name)).ok, true);
        const twice = await prizes.useCoastBracketRestock(name);
        assert.equal(!twice.ok && twice.code, 'restock-used');
    }
    const outsider = Object.keys(pledges).find(name => pledges[name] !== faction)!;
    const out = await prizes.useCoastBracketRestock(outsider);
    assert.equal(!out.ok && out.code, 'no-restock');
    const later = await prizes.useCoastBracketRestock(mates[0]!, Date.now() + prizes.COAST_BRACKET_RESTOCK_MS + 1000);
    assert.equal(!later.ok && later.code, 'no-restock', 'the window closes after a day');
});

// ─── tile-card brackets (api/card-clash/_tournament-duel.ts) ───
async function unlockCards(...names: string[]) {
    for (const name of names) {
        const save = (await kv.get<any>(`save:${name}`))!;
        await kv.set(`save:${name}`, { ...save, character: { ...save.character, starterCardsClaimed: true } });
    }
}
async function cardRound(context: { mock: { timers: { tick(ms: number): void } } }) {
    const event = await create('card');
    assert.equal((await request({ action: 'join', eventId: event.id }, auth('akira'))).status, 409, 'starter tiles first');
    await unlockCards('akira', 'ren');
    await join(event, 'akira'); await join(event, 'ren');
    const live = await start(context, event), match = live.matches[0]!;
    // A card round is not blocked by the hospital: the duel needs no health.
    const save = (await kv.get<any>('save:akira'))!;
    await kv.set('save:akira', { ...save, character: { ...save.character, hospitalized: true } });
    for (const id of ['akira', 'ren']) assert.equal((await request({ action: 'ready', eventId: event.id, matchId: match.id }, auth(id))).status, 200);
    const opened = (await store.readTournament())!.matches[0]!;
    assert.equal(opened.status, 'active');
    assert.match(opened.cardMatchId ?? '', /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const pair = await kv.get<any>(`cc-pair:${opened.cardMatchId}`);
    assert.deepEqual([pair.p1Name, pair.p2Name, pair.tournament.bracketMatchId], ['akira', 'ren', match.id]);
    assert.equal(await kv.get('battle-lock:akira'), null, 'no tower lease for a card duel');
    return { event, match: opened };
}

test('a tile-card round opens a bound Chronicle duel and advances its winner', async context => {
    const { match } = await cardRound(context);
    const id = match.cardMatchId!;
    await kv.set(`cc-freeplay:${id}`, { matchId: id, rulesVersion: 'x', p1Name: 'akira', p2Name: 'ren', p1Deck: [], p2Deck: [], status: 'done',
        state: { status: 'complete', winner: 'p2', p1: { lifePoints: 0 }, p2: { lifePoints: 3000 } }, createdAt: 1, updatedAt: 1,
        tournament: { eventId: 'x', bracketMatchId: match.id } });
    await kv.del('game:tournaments:tick');
    await store.tickTournaments();
    const ended = (await store.readTournament())!;
    assert.equal(ended.status, 'complete');
    assert.equal(ended.entries.find(e => e.id === ended.champion)!.members[0]!.id, 'ren');
    assert.equal(ended.matches[0]!.reason, 'Duel result');
});

test('at the round deadline a tile-card duel nobody finished goes to the one who opened it', async context => {
    const { match } = await cardRound(context);
    const id = match.cardMatchId!;
    await kv.set(`cc-freeplay:${id}`, { matchId: id, rulesVersion: 'x', p1Name: 'akira', p2Name: 'ren', p1Deck: ['t'], status: 'awaiting-opponent', createdAt: 1, updatedAt: 1 });
    await kv.del('game:tournaments:tick');
    await store.tickTournaments();
    assert.equal((await store.readTournament())!.status, 'live', 'not before the deadline');
    context.mock.timers.tick(match.endsAt - Date.now() + 1000);
    await kv.del('game:tournaments:tick');
    await store.tickTournaments();
    const ended = (await store.readTournament())!;
    assert.equal(ended.matches[0]!.reason, 'Opponent never opened the duel');
    assert.equal(ended.entries.find(e => e.id === ended.champion)!.members[0]!.id, 'akira');
});

test('a tournament-bound card duel pays no Legacy or Chronicle Points', async () => {
    const matchHandler = (await import('../card-clash/match.js')).default as unknown as typeof handler;
    const { CHRONICLE_RULES_VERSION, CHRONICLE_STARTER_GRANT_IDS, createMatch } = await import('../../shared/chronicle-duel.js');
    const id = '11111111-2222-4333-8444-555555555555';
    const deck = CHRONICLE_STARTER_GRANT_IDS.slice(0, 40);
    const done = { ...createMatch('akira', deck, 'ren', deck, Math.random, Date.now()), status: 'complete' as const, winner: 'p1' as const, turnNumber: 20 };
    await kv.set(`cc-freeplay:${id}`, { matchId: id, rulesVersion: CHRONICLE_RULES_VERSION, p1Name: 'akira', p2Name: 'ren', p1Deck: [], p2Deck: [],
        status: 'done', state: done, participation: { startedAt: 1, p1Actions: 30, p2Actions: 30 }, createdAt: 1, updatedAt: 2,
        tournament: { eventId: 'e', bracketMatchId: 'm' } });
    const out = { status: 0, body: {} as any };
    const res = { setHeader() { return res; }, status(code: number) { out.status = code; return res; }, json(b: unknown) { out.body = b; return res; }, end() { return res; } };
    await matchHandler({ method: 'POST', body: { action: 'state', matchId: id }, headers: auth('akira'), query: {}, socket: { remoteAddress: '127.0.0.90' } } as never, res as never);
    const session = await kv.get<any>(`cc-freeplay:${id}`);
    assert.equal(out.status, 200, JSON.stringify(out.body));
    assert.equal(session.legacyCredit, undefined);
    assert.equal(session.cpCredit, undefined);
    assert.equal(out.body.chroniclePoints, undefined);
});

test('a coast card bracket distinguishes unpaid duels from the broker prizes', () => {
    const event = { mode: 'card', petFormat: '1v1', readySeconds: 90 } as const;
    const normal = tournamentRules(event);
    assert.match(normal, /saved deck/i);
    assert.match(normal, /Legacy/);
    assert.doesNotMatch(normal, /broker|loadouts lock/i);
    const coast = tournamentRules({ ...event, coast: true });
    assert.match(coast, /champion picks two/i);
    assert.doesNotMatch(coast, /no rewards/i);
    assert.match(coast, /4 entrants/);
    assert.match(tournamentRules({ ...event, mode: 'pet', petFormat: '2v2' }), /two pets/i);
    assert.match(tournamentRules({ ...event, mode: '2v2' }), /both players must accept/i);
});

for (const afterWrite of [false, true]) {
    test('a card pairing interruption ' + (afterWrite ? 'after' : 'before') + ' publication can recover', async context => {
        const event = await create('card');
        await unlockCards('akira', 'ren');
        await join(event, 'akira'); await join(event, 'ren');
        const live = await start(context, event);
        const match = live.matches[0]!;
        match.ready = ['akira', 'ren'];
        await kv.set(store.TOURNAMENT_KEY, live);
        const write = kv.set.bind(kv);
        const failure = context.mock.method(kv, 'set', async (...args: Parameters<typeof write>) => {
            if (args[0].startsWith('cc-pair:')) {
                if (afterWrite) await write(...args);
                throw new Error('Pairing interruption');
            }
            return write(...args);
        });
        await assert.rejects(store.progressTournament(live), /Pairing interruption/);
        failure.mock.restore();
        const saved = (await store.readTournament())!;
        assert.equal(saved.matches[0]!.status, 'waiting');
        assert.equal(saved.matches[0]!.cardMatchId, undefined);
        if (afterWrite) context.mock.timers.tick(match.readyEndsAt - Date.now() + 1);
        await store.progressTournament(saved);
        const recovered = (await store.readTournament())!.matches[0]!;
        assert.equal(recovered.status, 'active');
        assert.ok(recovered.cardMatchId);
        const pair = await kv.get<any>('cc-pair:' + recovered.cardMatchId);
        assert.equal(pair.tournament.bracketMatchId, match.id);
        assert.deepEqual([pair.p1Name, pair.p2Name], ['akira', 'ren']);
    });
}

async function cardRequest(id: string, action: string) {
    const matchHandler = (await import('../card-clash/match.js')).default as unknown as typeof handler;
    const out = { status: 0, body: {} as any };
    const res = { setHeader() { return res; }, status(code: number) { out.status = code; return res; }, json(b: unknown) { out.body = b; return res; }, end() { return res; } };
    await matchHandler({ method: 'POST', body: { action, matchId: id }, headers: auth('akira'), query: {}, socket: { remoteAddress: '127.0.0.90' } } as never, res as never);
    return out;
}

test('an unclaimed tournament pairing cannot be opened at the round deadline', async context => {
    const { match } = await cardRound(context);
    const id = match.cardMatchId!;
    context.mock.timers.tick(match.endsAt - Date.now());
    const answer = await cardRequest(id, 'state');
    assert.equal(answer.status, 409);
    assert.match(answer.body.error, /round/i);
    assert.deepEqual(answer.body.session, { status: 'done', terminalReason: 'round-closed' });
    assert.equal(await kv.get('cc-freeplay:' + id), null);
});

test('a late tournament tick cannot turn a life-point win into a missed turn after the deadline', async context => {
    const { match, event } = await cardRound(context);
    const id = match.cardMatchId!;
    const { CHRONICLE_RULES_VERSION, CHRONICLE_STARTER_GRANT_IDS, createMatch, TURN_TIMEOUT_MS } = await import('../../shared/chronicle-duel.js');
    const deck = CHRONICLE_STARTER_GRANT_IDS.slice(0, 40);
    const state = createMatch('akira', deck, 'ren', deck, () => 0.5, match.endsAt - 1);
    state.p1.lifePoints = 3000;
    state.p2.lifePoints = 2000;
    state.activePlayer = 'p1';
    state.actedThisTurn = false;
    state.afkStrikes = { p1: 1 };
    const key = 'cc-freeplay:' + id;
    await kv.set(key, { matchId: id, rulesVersion: CHRONICLE_RULES_VERSION, p1Name: 'akira', p2Name: 'ren', p1Deck: deck, p2Deck: deck,
        status: 'active', state, createdAt: 1, updatedAt: 1, tournament: { eventId: event.id, bracketMatchId: match.id } });
    context.mock.timers.tick(match.endsAt - Date.now() + TURN_TIMEOUT_MS);
    await store.progressTournament((await store.readTournament())!);
    const ended = (await store.readTournament())!;
    assert.equal(ended.entries.find(e => e.id === ended.champion)!.members[0]!.id, 'akira');
    assert.equal(ended.matches[0]!.reason, 'More life points at the deadline');
    const saved = await kv.get<any>(key);
    assert.equal(saved.status, 'done');
    assert.equal(saved.state.winner, 'p1');
    assert.equal(saved.state.status, 'complete');
    assert.equal((await cardRequest(id, 'state')).status, 200);
    assert.equal((await cardRequest(id, 'join')).status, 200);
    assert.deepEqual(await kv.get(key), saved);
});

test('an old waiting bracket that saved only the duel id can still publish both seats', async context => {
    const { match } = await cardRound(context);
    const saved = (await store.readTournament())!;
    const pending = saved.matches[0]!;
    pending.status = 'waiting';
    await kv.del('cc-pair:' + match.cardMatchId);
    await store.progressTournament(saved);
    const active = (await store.readTournament())!.matches[0]!;
    assert.equal(active.status, 'active');
    assert.equal(active.cardMatchId, match.cardMatchId);
    assert.equal((await cardRequest(match.cardMatchId!, 'state')).status, 200);
});

test('an unrelated pairing cannot promote a waiting match past its ready deadline', async context => {
    const { match } = await cardRound(context);
    const live = (await store.readTournament())!;
    live.matches[0]!.status = 'waiting';
    delete live.matches[0]!.cardMatchId;
    const key = 'cc-pair:' + match.cardMatchId;
    const pair = await kv.get<any>(key);
    await kv.set(key, { ...pair, p1Name: 'outsider' });
    context.mock.timers.tick(match.readyEndsAt - Date.now() + 1);
    await store.progressTournament(live);
    assert.equal(live.matches[0]!.status, 'done');
    assert.equal(live.matches[0]!.winner, null);
    assert.equal(live.matches[0]!.cardMatchId, undefined);
});

test('a cancelled card round cannot be resumed through an older pairing', async context => {
    const { match } = await cardRound(context);
    const saved = (await store.readTournament())!;
    const id = match.cardMatchId!;
    assert.equal((await cardRequest(id, 'state')).status, 200);
    const before = await kv.get('cc-freeplay:' + id);
    await store.cancelTournament(saved);
    assert.equal((await cardRequest(id, 'join')).status, 409);
    assert.deepEqual(await kv.get('cc-freeplay:' + id), before);
});
