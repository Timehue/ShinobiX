import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'wandering-master-test-secret';

import { onlineStore } from '../_realtime/online-store.js';
import adminHandler from '../admin/wandering-master.js';
import playerHandler from './wandering-master.js';
import { cardClashAiTokenKey } from '../card-clash/_ai-reward.js';
import { showdownAdmissionKey } from '../pet/_showdown-admission.js';
import { VILLAGE_OUTSKIRTS } from '../../shared/sector-geo.js';
import { merchantResourceDraws } from '../../shared/merchant-run.js';
import { eventMedallion } from './_event-medallion.js';
import {
    MASTER_FIGHTS_PER_DAY, MASTER_HALT_SHARE, MASTER_MATCHES_PER_DAY, MASTER_MATCH_MS, MASTER_MOVE_MS, MASTER_OPEN_MS, MASTER_PAY_PER_LOSS, MASTER_PAY_STRONG, MASTER_RESOURCE_DRAWS, MASTER_SECTORS,
    MASTER_STRONG_TABLE_WEAR, MASTER_TABLE_HEAL, type MasterBout, type MasterTable, type MasterView, type WanderingMaster,
} from '../../shared/wandering-master.js';
import {
    MASTER_KEY, masterFightStart, masterFullRyo, masterPublicRow, readMasterBoutRow, readMasterRow, recordMasterFight, seatMasterBout, startWanderingMaster, stopWanderingMaster,
    wanderingMasterAct, wanderingMasterFor, type MasterAction, type WanderingMasterState,
} from './_wandering-master.js';

/*
 * The Wandering Master on the server: everything is done from the sector he
 * stands in, all three kinds of match are read from the server's own record,
 * his health carries, and a win is paid once.
 */

const VILLAGE = 'Stormveil Village';
const LEVEL = 40;
const START_RYO = 100;
const PLAYERS = ['ann', 'ben', 'cal'];
const pet = (id: string) => ({
    id, name: `Pet ${id}`, element: 'Fire', role: 'assassin', rarity: 'rare', level: 40, xp: 0, maxLevel: 100,
    hp: 400, attack: 70, defense: 60, speed: 60, jutsus: [], unlockedForPve: true, trait: 'Loyal', happiness: 90,
});

let kv: typeof import('../_storage.js').kv;
before(async () => { ({ kv } = await import('../_storage.js')); });
beforeEach(async () => {
    for (const pattern of ['master:*', 'master-bout:*', 'save:*', 'lock:*', 'ledger:*', 'economy:*', 'econ:*', 'ratelimit:*', 'chat:*', 'card*', 'pet:*']) {
        const keys = await kv.keys(pattern);
        if (keys.length) await kv.del(...keys);
    }
    for (const player of onlineStore.list()) onlineStore.remove(player.name);
    // Cal has no companions.
    for (const name of PLAYERS) await kv.set(`save:${name}`, { _saveVersion: 1, currentSector: 1, character: { name, level: LEVEL, village: VILLAGE, ryo: START_RYO, hp: 100, inventory: [], itemStacks: [],
        ...(name === 'cal' ? {} : { pets: ['p1', 'p2', 'p3', 'p4'].map(pet), activePetId: 'p1' }) } });
});

const save = (name: string) => kv.get<{ character: Record<string, unknown> }>(`save:${name}`);
const ryo = async (name: string) => Number((await save(name))!.character.ryo);
const stand = (name: string, sector: number) => { onlineStore.remove(name); onlineStore.upsert({ name, sector, character: { name, village: VILLAGE } }); };
const act = async (name: string, action: MasterAction, table?: MasterTable, now?: number) => wanderingMasterAct(name, await save(name), action, { table }, now);
async function done(name: string, action: MasterAction, table?: MasterTable, now?: number): Promise<MasterView> {
    const result = await act(name, action, table, now);
    assert.equal(result.ok, true, JSON.stringify(result));
    return (result as { state: WanderingMasterState }).state.master!;
}
const state = async (name: string, now?: number) => (await wanderingMasterFor(name, await save(name), now))!;
const view = async (name: string, now?: number) => (await state(name, now)).master!;
const mine = async (name: string): Promise<MasterBout> => { const bout = await readMasterBoutRow(name); assert.ok(bout); return bout; };
const fightSave = (name: string) => ({ character: { name } });
/** Send Genzo out: strong at cards. */
async function out(who = 'genzo'): Promise<WanderingMaster> {
    const started = await startWanderingMaster({ who });
    assert.equal(started.ok, true, JSON.stringify(started));
    const { master } = started as { master: WanderingMaster };
    for (const name of PLAYERS) stand(name, master.sector);
    return master;
}
/** Fight him once, as the two mission endpoints would. */
async function fight(name: string, token: string, won: boolean, enemyShare = 0) {
    const { sector, me } = await view(name);
    assert.ok(me.fight, 'there is a fight to start');
    const spec = await masterFightStart(fightSave(name), sector, me.fight.sourceId, Date.now());
    const { counted } = await recordMasterFight({ playerName: name, sourceId: me.fight.sourceId, proofId: token, won, enemyShare });
    return { spec, counted, sourceId: me.fight.sourceId };
}
/** End a match as its own game's endpoint would: by writing the end on its session. */
async function finish(name: string, outcome: 'won' | 'lost' | 'draw') {
    const { match } = await mine(name);
    assert.ok(match);
    const key = match.table === 'cards' ? cardClashAiTokenKey(match.id) : showdownAdmissionKey(name, match.id);
    const session = await kv.get<Record<string, unknown>>(key);
    assert.ok(session, 'the game has a session for it');
    await kv.set(key, match.table === 'cards' ? { ...session, status: 'done', winner: outcome === 'won' ? 'player' : outcome === 'draw' ? 'draw' : 'opponent' } : { ...session, finished: true, outcome: outcome === 'won' ? 'win' : 'loss' });
}
async function seat(name: string) { assert.deepEqual(await seatMasterBout(name), { ok: true }); }
const call = async (run: typeof adminHandler, method: string, name: string, body?: unknown) => {
    let status = 0; let payload: unknown = null;
    const res = { setHeader() { return res; }, status(code: number) { status = code; return res; }, json(value: unknown) { payload = value; return res; }, end() { return res; } };
    await run({ method, headers: { 'x-player-name': name }, query: {}, body } as never, res as never);
    return { status, payload };
};

describe('setting out', () => {
    it('is one master at a time, in open wild land, told to every village', async () => {
        const master = await out();
        assert.ok(MASTER_SECTORS.includes(master.sector));
        assert.equal((await startWanderingMaster()).ok, false);
        assert.equal((await kv.keys('chat:village:*')).length, Object.keys(VILLAGE_OUTSKIRTS).length);
        assert.equal(await stopWanderingMaster(), true);
        assert.equal(await stopWanderingMaster(), false);
        assert.equal((await act('ann', 'sit', 'cards')).ok, false);
        assert.equal((await startWanderingMaster({ sector: Object.values(VILLAGE_OUTSKIRTS)[0] })).ok, false);
        assert.equal((await startWanderingMaster({ who: 'toma', sector: MASTER_SECTORS[0] })).ok, true);
    });

    it('moves on when his time in a sector is up, and everything is refused from the one he left', async () => {
        const master = await out();
        await kv.set(MASTER_KEY, { ...master, nextMoveAt: Date.now() - 1 });
        const next = await readMasterRow();
        assert.equal(next!.hops, 1);
        assert.notEqual(next!.sector, master.sector);
        const seen = await view('ann');
        assert.equal(seen.sector, next!.sector);
        assert.equal(seen.me.here, false);
        await assert.rejects(masterFightStart(fightSave('ann'), master.sector, seen.me.fight!.sourceId, Date.now()), /is in sector/);
        await assert.rejects(masterFightStart(fightSave('ann'), next!.sector, seen.me.fight!.sourceId, Date.now()), /is in sector/);
        stand('ann', next!.sector);
        assert.equal((await masterFightStart(fightSave('ann'), next!.sector, seen.me.fight!.sourceId, Date.now())).stage, 'road');
    });
});

describe('the fights', () => {
    it('carry his health from a loss, once per fight token', async () => {
        await out();
        const first = await fight('ann', 't1', false, 0.5);
        assert.equal(first.counted, true);
        assert.equal(first.spec.hpShare, 1 - MASTER_HALT_SHARE);
        const share = MASTER_HALT_SHARE + (1 - MASTER_HALT_SHARE) * 0.5;
        assert.equal((await mine('ann')).share, share);
        assert.deepEqual(await recordMasterFight({ playerName: 'ann', sourceId: first.sourceId, proofId: 't1', won: true, enemyShare: 0 }), { counted: false });
        assert.deepEqual(await recordMasterFight({ playerName: 'ann', sourceId: first.sourceId, proofId: 't9', won: true, enemyShare: 0 }), { counted: false });
        const second = await fight('ann', 't2', false, 1);
        assert.equal(second.spec.hpShare, share - MASTER_HALT_SHARE);
        // One player's work is not another's.
        assert.equal((await view('ben')).me.healthPct, 100);
        // A token already counted cannot be counted against a later fight.
        const { sector, me } = await view('ann');
        await masterFightStart(fightSave('ann'), sector, me.fight!.sourceId, Date.now());
        assert.deepEqual(await recordMasterFight({ playerName: 'ann', sourceId: me.fight!.sourceId, proofId: 't1', won: true, enemyShare: 0 }), { counted: false });
    });

    it('are limited by the day', async () => {
        await out();
        for (let n = 0; n < MASTER_FIGHTS_PER_DAY; n += 1) await fight('ann', `t${n}`, false, 1);
        const { sector, me } = await view('ann');
        assert.equal(me.fightsLeft, 0);
        await assert.rejects(masterFightStart(fightSave('ann'), sector, me.fight!.sourceId, Date.now()), /tomorrow/);
    });

    it('still count when he has moved on or gone home since they began', async () => {
        const master = await out();
        const { sector, me } = await view('ann');
        await masterFightStart(fightSave('ann'), sector, me.fight!.sourceId, Date.now());
        await stopWanderingMaster();
        assert.deepEqual(await recordMasterFight({ playerName: 'ann', sourceId: me.fight!.sourceId, proofId: 'x', won: true, enemyShare: 0 }), { counted: true });
        assert.equal((await mine('ann')).stage, 'halt');
        assert.equal((await mine('ann')).masterId, master.id);
    });
});

describe('his table', () => {
    it('opens the game\'s own sessions, his strong one harder, and neither can pay', async () => {
        await out('genzo');
        await seat('ann'); await seat('ben');
        const cards = await done('ann', 'sit', 'cards');
        const duel = await kv.get<Record<string, unknown>>(cardClashAiTokenKey(cards.me.match!.id));
        assert.deepEqual([duel!.playerName, duel!.difficulty, duel!.settlementMode], ['ann', 'hard', 'external']);
        const pets = await done('ben', 'sit', 'pets');
        const bout = await kv.get<Record<string, unknown>>(showdownAdmissionKey('ben', pets.me.match!.id));
        assert.deepEqual([bout!.tier, bout!.rewardEligible, bout!.format], ['scrapper', false, '2v2']);
        // Sitting back down is the same match, untouched.
        assert.equal((await done('ann', 'sit', 'cards')).me.match!.id, cards.me.match!.id);
        assert.deepEqual(await kv.get(cardClashAiTokenKey(cards.me.match!.id)), duel);
        assert.equal((await act('ann', 'sit', 'pets')).ok, false);
        assert.equal((await mine('ann')).matchesToday, 1);
    });

    it('is read from those sessions and from nothing else', async () => {
        await out('genzo');
        await seat('ann');
        await done('ann', 'sit', 'cards');
        assert.equal((await view('ann')).me.stage, 'halt');
        // A session with another player's name on it proves nothing.
        const { match } = await mine('ann');
        const duel = await kv.get<Record<string, unknown>>(cardClashAiTokenKey(match!.id));
        await finish('ann', 'won');
        const won = await view('ann');
        assert.deepEqual([won.me.stage, won.me.settled, won.me.healthPct], ['last', { table: 'cards', strong: true }, Math.round(100 * (MASTER_HALT_SHARE - MASTER_STRONG_TABLE_WEAR))]);
        assert.ok(duel);
        await seat('ben');
        await done('ben', 'sit', 'cards');
        const bens = (await mine('ben')).match!;
        await kv.set(cardClashAiTokenKey(bens.id), { ...duel, status: 'done', winner: 'player', playerName: 'ann' });
        assert.equal((await view('ben')).me.stage, 'halt');
        assert.equal(await ryo('ann'), START_RYO);
    });

    it('rests him when the match is lost, given up, left too long, or its session is gone', async () => {
        await out('genzo');
        for (const name of ['ann', 'ben', 'cal']) await seat(name);
        const share = MASTER_HALT_SHARE + MASTER_TABLE_HEAL;
        await done('ann', 'sit', 'pets');
        await finish('ann', 'lost');
        assert.equal((await view('ann')).me.healthPct, Math.round(share * 100));
        await done('ben', 'sit', 'pets');
        assert.equal((await done('ben', 'concede')).me.matchesLost, 1);
        assert.equal((await mine('ben')).share, share);
        await done('cal', 'sit', 'cards');
        await kv.set('master-bout:cal', { ...(await mine('cal')), match: { ...(await mine('cal')).match!, until: Date.now() - 1 } });
        assert.equal((await view('cal')).me.matchesLost, 1);
        await done('cal', 'sit', 'cards');
        // A match taken but not opened yet has a moment before its missing session means anything.
        const { opened: _opened, ...taken } = (await mine('cal')).match!;
        const held = { ...(await mine('cal')), match: taken };
        await kv.set('master-bout:cal', held);
        await kv.del(cardClashAiTokenKey(held.match.id));
        assert.equal((await view('cal')).me.matchesLost, 1);
        await kv.set('master-bout:cal', { ...held, match: { ...held.match, startedAt: Date.now() - MASTER_MATCH_MS / 2 } });
        assert.equal((await view('cal')).me.matchesLost, 2);
        // Giving up a match that has just been won keeps the win.
        await done('ann', 'sit', 'pets');
        await finish('ann', 'won');
        assert.equal((await act('ann', 'concede')).ok, false);
        assert.equal((await view('ann')).me.stage, 'last');
    });

    it('counts a companion match given up on its own screen at once', async () => {
        await out();
        await seat('ann');
        const begun = await done('ann', 'sit', 'pets');
        const showdown = (await import('../pet/showdown.js')).default as unknown as typeof playerHandler;
        const { issuePlayerToken } = await import('../_auth.js');
        const token = issuePlayerToken('ann');
        const reply = { status: 0 };
        const res = { setHeader() { return res; }, status(code: number) { reply.status = code; return res; }, json() { return res; }, end() { return res; } };
        await showdown({ method: 'POST', headers: { 'x-player-name': 'ann', 'x-player-token': token }, query: {}, body: { action: 'forfeit', playerName: 'ann', sessionId: begun.me.match!.id }, socket: { remoteAddress: '127.0.0.1' } } as never, res as never);
        assert.equal(reply.status, 200);
        const after = await view('ann');
        assert.equal(after.me.match, null);
        assert.equal(after.me.matchesLost, 1);
        assert.equal(after.me.healthPct, Math.round((MASTER_HALT_SHARE + MASTER_TABLE_HEAL) * 100));
    });

    it('needs four free companions for one table, costs nothing to be refused, and is limited by the day', async () => {
        await out('genzo');
        await seat('cal');
        assert.equal((await state('cal')).petsReady, false);
        assert.equal((await act('cal', 'sit', 'pets')).ok, false);
        assert.equal((await act('cal', 'sit', 'chess' as MasterTable)).ok, false);
        assert.equal((await mine('cal')).matchesToday, 0);
        for (let n = 0; n < MASTER_MATCHES_PER_DAY; n += 1) { await done('cal', 'sit', 'cards'); await done('cal', 'concede'); }
        assert.equal((await act('cal', 'sit', 'cards')).ok, false);
    });

    it('is refused from anywhere else, from the hospital, and before the halt', async () => {
        const master = await out();
        assert.equal((await act('ann', 'sit', 'cards')).ok, false);
        await seat('ann');
        stand('ann', master.sector === 1 ? 2 : 1);
        assert.equal((await act('ann', 'sit', 'cards')).ok, false);
        onlineStore.remove('ann');
        assert.equal((await act('ann', 'sit', 'cards')).ok, false);
        stand('ann', master.sector);
        const stored = (await save('ann'))!;
        const hurt = { character: { ...stored.character, hospitalized: true, hospitalizedUntil: Date.now() + 60_000 } };
        assert.equal((await wanderingMasterAct('ann', hurt, 'sit', { table: 'cards' })).ok, false);
        assert.equal((await act('ann', 'sit', 'cards')).ok, true);
    });
});

describe('the end and the pay', () => {
    async function beat(name: string) {
        await fight(name, `${name}-1`, true);
        await done(name, 'sit', 'cards');
        await finish(name, 'won');
        await fight(name, `${name}-2`, false, 0.5);
        return fight(name, `${name}-3`, true);
    }

    it('pays a win once, by how it was done', async () => {
        const master = await out('genzo');
        const last = await beat('ann');
        assert.equal(last.spec.stage, 'last');
        assert.equal(last.spec.bossTransformation!.phases.length, 1);
        const share = MASTER_PAY_STRONG - MASTER_PAY_PER_LOSS;
        const pay = Math.round(masterFullRyo(LEVEL) * share);
        const [one, two] = await Promise.all([state('ann'), state('ann')]);
        assert.equal(await ryo('ann'), START_RYO + pay);
        assert.equal([one, two].filter((seen) => seen.payout?.character).length, 1);
        assert.equal((await view('ann')).me.paid!.ryo, pay);
        assert.deepEqual((await mine('ann')).paid!.items, [...merchantResourceDraws(master.id, 'ann', Math.round(MASTER_RESOURCE_DRAWS * share)), ...eventMedallion('world', master.id, 'ann')]);
        // The mark lost from the row is not a second purse.
        await kv.set('master-bout:ann', { ...(await mine('ann')), paid: null });
        assert.equal((await view('ann')).me.paid!.ryo, pay);
        assert.equal(await ryo('ann'), START_RYO + pay);
        assert.equal(await ryo('ben'), START_RYO);
    });

    it('still pays a win over a master who has gone home, before and after the next sets out', async () => {
        await out('genzo');
        await beat('ann');
        await stopWanderingMaster();
        await out('toma');
        const seen = await state('ann');
        assert.ok(seen.payout!.paid.ryo > 0);
        assert.equal(seen.master!.me.stage, 'road');
        assert.equal(seen.master!.me.paid, null);
        const after = await ryo('ann');
        await fight('ann', 'new-1', false, 0.5);
        await state('ann');
        assert.equal(await ryo('ann'), after);
        assert.equal((await mine('ann')).fightNo, 1);
    });
});

describe('what is never sent', () => {
    it('his secret, or where he goes next, is in no reply, id or fight source', async () => {
        const master = await out('rokuro');
        assert.match(master.secret, /^[a-f0-9]{32}$/);
        assert.equal(master.secret.includes(master.id), false);
        const replies: unknown[] = [masterPublicRow(master), await state('ann')];
        const start = async (name: string) => { const { sector, me } = await view(name); replies.push(me, await masterFightStart(fightSave(name), sector, me.fight!.sourceId, Date.now())); return me.fight!.sourceId; };
        replies.push(await recordMasterFight({ playerName: 'ann', sourceId: await start('ann'), proofId: 'a', won: true, enemyShare: 0 }));
        replies.push(await act('ann', 'sit', 'pets'), await act('ann', 'sit', 'cards'), await state('ann'), await act('ann', 'concede'), await act('ann', 'concede'), await act('ann', 'sit', 'cards'));
        await finish('ann', 'won');
        replies.push(await state('ann'));
        replies.push(await recordMasterFight({ playerName: 'ann', sourceId: await start('ann'), proofId: 'b', won: true, enemyShare: 0 }), await state('ann'), await save('ann'));
        const refused = await call(adminHandler, 'POST', 'ann', { action: 'seat', player: 'ann' });
        assert.equal(refused.status, 403);
        const stranger = await call(playerHandler as never, 'GET', 'ann');
        assert.notEqual(stranger.status, 200);
        await stopWanderingMaster();
        replies.push(refused, stranger, await state('ben'), await act('ben', 'sit', 'cards'));
        const sent = JSON.stringify(replies);
        assert.ok(sent.length > 3_000, 'there is something to search');
        assert.equal(sent.includes(master.secret), false);
        assert.equal(sent.includes(master.secret.slice(0, 12)), false);
        assert.equal(/"(secret|key|seed)":/.test(sent), false);
        // Two masters with nothing different but the secret do not walk the same road.
        const roads = new Set<string>();
        for (let n = 0; n < 8; n += 1) {
            await kv.set(MASTER_KEY, { ...master, secret: `${n}`.repeat(32), startedAt: Date.now() - 9 * MASTER_MOVE_MS, nextMoveAt: Date.now() - 8 * MASTER_MOVE_MS, endsAt: Date.now() + MASTER_OPEN_MS });
            roads.add(String((await readMasterRow())!.sector));
        }
        assert.ok(roads.size > 1);
    });
});
