import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'sealed-messenger-test-secret';

import { onlineStore } from '../_realtime/online-store.js';
import type { PvpSession } from '../pvp/session.js';
import { dailyLoginRyo } from '../player/_daily-login.js';
import { MERCHANT_GUARD_CHARMS, MERCHANT_RAID_WIN_CHARMS, MERCHANT_RAID_WIN_RYO_SHARE, merchantResourceDraws } from '../../shared/merchant-run.js';
import {
    MESSENGER_CATCH_BONUS_CHARMS, MESSENGER_CATCH_BONUS_RYO_SHARE, MESSENGER_LOST_SHARE, MESSENGER_UNCONTESTED_SHARE,
    messengerCandidates, messengerClueCost, messengerCourierSector, messengerGuardSource, messengerMinderSource, type MessengerRun, type MessengerView,
} from '../../shared/sealed-messenger.js';
import { merchantRunFullPay } from './_merchant-run.js';
import {
    MESSENGER_KEY, messengerAct, messengerFightStart, messengerFor, readMessengerRun, recordMessengerFight, settleMessengerDuel, startMessengerRun, stopMessengerRun,
} from './_sealed-messenger.js';

/*
 * The sealed messenger on the server: one village sends three couriers, another
 * hunts the real one, and nothing is taken on the browser's word.
 */

const DEFEND = 'Stormveil Village', RAID = 'Moonshadow Village';
const HOP = 60_000, MUSTER = 10_000;

let kv: typeof import('../_storage.js').kv;
before(async () => { ({ kv } = await import('../_storage.js')); });
beforeEach(async () => {
    for (const pattern of ['messenger:*', 'save:*', 'lock:*', 'ledger:*', 'economy:*', 'econ:*', 'chat:*', 'ratelimit:*', 'player-fp:*', 'player-ip:*']) {
        const keys = await kv.keys(pattern);
        if (keys.length) await kv.del(...keys);
    }
    for (const player of onlineStore.list()) onlineStore.remove(player.name);
});

const save = (name: string) => kv.get<{ character: Record<string, unknown> }>(`save:${name}`);
const row = async () => (await kv.get<MessengerRun>(MESSENGER_KEY))!;
const chat = async (village: string) => JSON.stringify(await kv.get(`chat:village:${village.toLowerCase().replace(/ /g, '-')}`));

/** A saved player of a village, standing in a sector. */
async function player(name: string, village: string, sector: number, level = 40, ryo = 100) {
    await kv.set(`save:${name}`, { _saveVersion: 1, currentSector: sector, character: { name, level, village, ryo, hp: 100, inventory: [], itemStacks: [] } });
    onlineStore.upsert({ name, sector, character: { name, village } });
}
/** Put a player down in another sector. A beat cannot move one who is already placed (travel is the server's), so the record is replaced. */
const walk = (name: string, village: string, sector: number) => { onlineStore.remove(name); onlineStore.upsert({ name, sector, character: { name, village } }); };
const act = async (name: string, action: Parameters<typeof messengerAct>[2], courier?: number, now = Date.now(), roll = 0) =>
    messengerAct(name, await save(name), action, { courier }, now, () => roll);
const view = async (name: string, now: number) => (await messengerFor(name, await save(name), now))!;

/** An event mustering at Stormveil's gate, and the moment it started. */
async function started(npcGuards?: number): Promise<{ run: MessengerRun; t0: number }> {
    const t0 = Date.now();
    const result = await startMessengerRun({ defendVillage: DEFEND, raidVillage: RAID, hopMs: HOP, musterMs: MUSTER, npcGuards }, t0);
    assert.equal(result.ok, true, JSON.stringify(result));
    return { run: (result as { run: MessengerRun }).run, t0 };
}
/** The event once the couriers have left the gate: each stands in the second sector of its road. */
async function onTheRoad(npcGuards?: number, setUp?: (run: MessengerRun, t0: number) => Promise<void>) {
    const { run, t0 } = await started(npcGuards);
    await setUp?.(run, t0);
    const now = t0 + MUSTER + 2_000;
    const live = (await readMessengerRun(now))!;
    assert.equal(live.status, 'running');
    const real = live.real!, fake = [0, 1, 2].find((index) => index !== real)!;
    const at = (index: number) => messengerCourierSector(live.couriers[index]!);
    return { run: live, t0, now, real, fake, at };
}

describe('the sealed messenger', () => {
    it('starts one event at a time and tells both villages', async () => {
        const { run, t0 } = await started();
        assert.equal(run.status, 'muster');
        assert.equal(run.real, null, 'nobody is real until the village has voted');
        assert.equal((await startMessengerRun({}, t0 + 1)).ok, false, 'one is already mustering');
        assert.equal((await startMessengerRun({ defendVillage: DEFEND, raidVillage: DEFEND }, t0)).ok, false);
        for (const village of [DEFEND, RAID]) assert.match(await chat(village), /Three couriers are mustering/);
        assert.doesNotMatch(await chat('Frostfang Village'), /couriers/);
        assert.equal(await stopMessengerRun(t0 + 2), true);
        const next = await startMessengerRun({}, t0 + 3);
        assert.equal(next.ok, true, 'a stopped event frees the row');
        // Each event has a random secret of its own, and it is not its public id.
        assert.match(run.secret, /^[0-9a-f]{32}$/);
        assert.ok(next.ok && next.run.secret !== run.secret && !run.secret.includes(run.id) && !run.id.includes(run.secret));
    });

    it('takes votes and escorts only from the defending village, and only from where the couriers stand', async () => {
        const { run, t0 } = await started();
        await player('voter', DEFEND, run.gate);
        await player('second', DEFEND, run.gate);
        await player('far', DEFEND, run.gate + 1);
        await player('novice', DEFEND, run.gate, 5);
        await player('raider', RAID, run.gate);
        await player('other', 'Frostfang Village', run.gate);
        const now = t0 + 1_000;

        assert.deepEqual(await act('raider', 'vote', 0, now), { ok: false, status: 409, error: 'That is the defenders\' work.' });
        assert.match(String((await act('far', 'vote', 0, now) as { error: string }).error), /Go there to vote/);
        assert.match(String((await act('far', 'escort', 0, now) as { error: string }).error), /Go to it first/);
        assert.match(String((await act('other', 'vote', 0, now) as { error: string }).error), /between Stormveil Village and Moonshadow Village/);
        assert.match(String((await act('voter', 'waylay', 0, now) as { error: string }).error), /You are defending this message/);
        assert.match(String((await act('novice', 'escort', 0, now) as { error: string }).error), /must be level/);
        assert.match(String((await act('raider', 'waylay', 0, now) as { error: string }).error), /not left the gate/);

        const voted = await act('voter', 'vote', 2, now);
        assert.equal(voted.ok, true, JSON.stringify(voted));
        assert.equal((await act('second', 'vote', 2, now)).ok, true);
        assert.equal((await act('novice', 'vote', 0, now)).ok, true, 'anyone of the village may vote');
        const escorted = await act('second', 'escort', 2, now);
        assert.equal(escorted.ok, true, JSON.stringify(escorted));
        const mine = (escorted as { view: MessengerView }).view;
        assert.deepEqual([mine.side, mine.me.vote, mine.me.escort], ['defend', 2, 2]);
        assert.deepEqual(mine.couriers.map((courier) => courier.votes), [1, 0, 2]);
        assert.equal(mine.couriers[2]!.escorts, 1);
        assert.ok(mine.couriers.every((courier) => courier.real === null), 'nobody is real during the muster');

        // The muster ends: the most-voted courier carries the message, and only the defenders are told.
        const after = t0 + MUSTER + 1_000;
        assert.equal((await readMessengerRun(after))!.real, 2);
        const told = await view('voter', after);
        assert.deepEqual(told.couriers.map((courier) => courier.real), [false, false, true]);
        assert.ok(!JSON.stringify(told).includes((await row()).secret), 'a defender is not shown the secret either');
        assert.match(await chat(DEFEND), /The couriers have left the gate/);
        assert.match(await chat(RAID), /An informant in sector \d+ knows a mark of the real satchel/);
        assert.doesNotMatch(await chat(RAID), /cord|wax|stamp is/);
        assert.match(String((await act('voter', 'vote', 0, after) as { error: string }).error), /vote is closed/);
    });

    it('never tells a raider which courier is real, in a read or in the reply to an action', async () => {
        const { run, now, real, at } = await onTheRoad(undefined, async (fresh, t0) => {
            await player('voter', DEFEND, fresh.gate);
            assert.equal((await act('voter', 'vote', 1, t0 + 1_000)).ok, true);
        });
        assert.equal(real, 1);
        await player('raider', RAID, at(real));
        await player('watcher', 'Frostfang Village', at(real));
        const secret = (seen: MessengerView) => {
            assert.ok(seen.couriers.every((courier) => courier.real === null), 'no courier is marked real or decoy');
            assert.ok(seen.couriers.every((courier) => courier.route === null && courier.votes === null));
            assert.ok(seen.couriers.every((courier) => courier.here || courier.marks === null), 'a satchel shows only from beside it');
            assert.equal(seen.me.vote, null);
            const text = JSON.stringify(seen);
            assert.ok(run.secret.length === 32 && !text.includes(run.secret), 'the event\'s secret is not in the reply');
            assert.doesNotMatch(text, /"secret"/);
            assert.doesNotMatch(text, /"real":(true|false)/);
            assert.doesNotMatch(text, /"defenders"|"caughtRealBy"|"proofs"|"votes":\{/);
        };
        const read = await view('raider', now);
        secret(read);
        assert.equal(read.side, 'raid');
        assert.equal(read.couriers[real]!.here, true);
        assert.deepEqual(read.couriers[real]!.marks, run.couriers[real]!.marks);
        const waylaid = await act('raider', 'waylay', real, now);
        assert.equal(waylaid.ok, true, JSON.stringify(waylaid));
        secret((waylaid as { view: MessengerView }).view);
        secret(await view('watcher', now));
        assert.equal((await view('watcher', now)).informantSector, null);

        // The informant's reply holds this raider's clue and nothing more.
        walk('raider', RAID, run.informantSector);
        const asked = await act('raider', 'ask', undefined, now);
        assert.equal(asked.ok, true, JSON.stringify(asked));
        const told = (asked as { view: MessengerView }).view;
        secret(told);
        assert.equal(told.me.clues.length, 1);
        assert.equal(told.me.clues[0]!.value, run.couriers[real]!.marks[told.me.clues[0]!.kind]);
        assert.equal(messengerCandidates(run.couriers.map((courier) => courier.marks), told.me.clues).length, 2);
        await player('raider2', RAID, run.informantSector);
        assert.deepEqual((await view('raider2', now)).me.clues, [], 'another raider has been told nothing');
    });

    it('refuses a waylay from anywhere but beside the courier, and sends the raider against its guard', async () => {
        const { run, now, fake, real, at } = await onTheRoad();
        const elsewhere = [1, 2, 3, 4, 5, 6].find((sector) => !run.couriers.some((courier) => messengerCourierSector(courier) === sector))!;
        await player('raider', RAID, elsewhere);
        const refused = await act('raider', 'waylay', fake, now);
        assert.deepEqual(refused, { ok: false, status: 409, error: `That courier is in sector ${at(fake)}. Go to it first.` });
        const source = messengerGuardSource(run.id, fake, run.couriers[fake]!.at);
        await assert.rejects(messengerFightStart((await save('raider'))!, at(fake), source, now), /You are not there/);

        walk('raider', RAID, at(fake));
        await assert.rejects(messengerFightStart((await save('raider'))!, at(fake), source, now), /Waylay the courier first/);
        const waylaid = await act('raider', 'waylay', fake, now);
        assert.deepEqual(waylaid.ok && waylaid.match, { kind: 'guard', sourceId: source, name: 'Courier\'s Guard' });
        assert.deepEqual(await messengerFightStart((await save('raider'))!, at(fake), source, now), { name: 'Courier\'s Guard', statBonus: 4, foe: 'guard' });
        await assert.rejects(messengerFightStart((await save('raider'))!, at(fake) + 1, source, now), /You are not there|moved on/);
        await assert.rejects(messengerFightStart((await save('raider'))!, at(fake), messengerGuardSource('0000000000000000', fake, 1), now), /over/);
        await player('defender', DEFEND, at(fake));
        await assert.rejects(messengerFightStart((await save('defender'))!, at(fake), source, now), /raiding village/);

        // A win is counted once per fight token. The guard was its last defender, so the satchel is opened for everyone.
        assert.deepEqual(await recordMessengerFight({ playerName: 'raider', sourceId: source, proofId: 'token-1', won: true, now }), { counted: true });
        assert.equal((await recordMessengerFight({ playerName: 'raider', sourceId: source, proofId: 'token-1', won: true, now })).reason, 'replay');
        const after = (await readMessengerRun(now))!;
        assert.deepEqual([after.couriers[fake]!.status, after.couriers[fake]!.caughtBy, after.wins.raider, after.status], ['caught', 'raider', 1, 'running']);
        for (const village of [DEFEND, RAID]) assert.match(await chat(village), /A courier has been caught — .*It was a decoy\./);
        const seen = await view('raider', now);
        assert.equal(seen.couriers[fake]!.real, false, 'an opened satchel is shown to everyone');
        assert.equal(seen.couriers[real]!.real, null);
        assert.deepEqual([seen.me.wins, seen.me.waylaysLeft], [1, 1]);

        // Two couriers is the limit: the second waylay is the last.
        const third = [0, 1, 2].find((index) => index !== fake && index !== real)!;
        walk('raider', RAID, at(third));
        assert.equal((await act('raider', 'waylay', third, now)).ok, true);
        walk('raider', RAID, at(real));
        assert.match(String((await act('raider', 'waylay', real, now) as { error: string }).error), /already waylaid 2 couriers/);
    });

    it('puts a beaten raider out, and catches the real courier when its last defender falls', async () => {
        const { run, now, real, at } = await onTheRoad();
        await player('loser', RAID, at(real));
        await player('winner', RAID, at(real));
        const source = messengerGuardSource(run.id, real, run.couriers[real]!.at);
        assert.equal((await act('loser', 'waylay', real, now)).ok, true);
        await messengerFightStart((await save('loser'))!, at(real), source, now);
        assert.match(String((await act('winner', 'waylay', real, now) as { error: string }).error), /already fighting/);
        assert.deepEqual(await recordMessengerFight({ playerName: 'loser', sourceId: source, proofId: 'token-lose', won: false, now }), { counted: true });
        assert.match(String((await act('loser', 'waylay', real, now) as { error: string }).error), /beaten here/);
        assert.equal((await view('loser', now)).couriers[real]!.out, true);

        assert.equal((await act('winner', 'waylay', real, now)).ok, true);
        await messengerFightStart((await save('winner'))!, at(real), source, now);
        await recordMessengerFight({ playerName: 'winner', sourceId: source, proofId: 'token-win', won: true, now });
        const over = (await readMessengerRun(now))!;
        assert.deepEqual([over.status, over.caughtRealBy], ['intercepted', 'winner']);
        for (const village of [DEFEND, RAID]) assert.match(await chat(village), /It held the real message\./);
        assert.deepEqual((await view('loser', now)).couriers.map((courier) => courier.real), [0, 1, 2].map((index) => index === real), 'once it is over, everyone is told');
        assert.equal((await recordMessengerFight({ playerName: 'winner', sourceId: source, proofId: 'token-late', won: true, now })).counted, false);
    });

    it('sends a raider against an escort before the guard, drops an escort who never fights, and counts the duel once', async () => {
        const { run, now, real, at } = await onTheRoad();
        const sector = at(real);
        await player('escort', DEFEND, sector);
        await player('shielded', DEFEND, sector);
        await kv.set('save:shielded', { ...(await save('shielded'))!, character: { ...(await save('shielded'))!.character, pvpShieldUntil: now + 3_600_000 } });
        await player('raider', RAID, sector);
        await player('raider2', RAID, sector);
        for (const name of ['escort', 'shielded']) assert.equal((await act(name, 'escort', real, now)).ok, true);
        assert.equal((await view('raider', now)).couriers[real]!.escorts, 2, 'a raider beside the courier sees how many escorts it has');

        // The escort who can be fought answers. The shielded one cannot hold the courier and loses the place.
        const first = await act('raider', 'waylay', real, now, 0.99);
        assert.deepEqual(first.ok && first.match, { kind: 'escort', slug: 'escort', name: 'escort', village: DEFEND });
        const held = (await readMessengerRun(now))!;
        assert.deepEqual(held.couriers[real]!.stop.duels.escort?.by, 'raider');
        assert.equal(held.escorts.shielded, undefined);
        assert.equal((await view('escort', now)).me.matched, true);
        assert.match(String((await act('raider', 'waylay', real, now) as { error: string }).error), /already matched/);
        // The escort is held, so the next raider meets the guard.
        const second = await act('raider2', 'waylay', real, now);
        assert.equal(second.ok && second.match?.kind, 'guard');

        const session = (patch: Record<string, unknown> = {}) => ({
            battleId: 'pvp-messenger-1', rewardAuthority: 'world', progressionAuthorityVersion: 1, joined: { p1: true, p2: true }, winner: 'p1',
            p1: { name: 'escort' }, p2: { name: 'raider' }, rewardSector: sector, endedAt: now, ...patch,
        }) as unknown as PvpSession;
        assert.equal(await settleMessengerDuel(session({ rewardAuthority: 'spar' }), now), null, 'a spar');
        assert.equal(await settleMessengerDuel(session({ winner: 'draw' }), now), null, 'a draw');
        assert.equal(await settleMessengerDuel(session({ rewardSector: sector + 30 }), now), null, 'somewhere else');
        assert.equal(await settleMessengerDuel(session({ p1: { name: 'raider2' } }), now), null, 'two of the same village');
        assert.equal(await settleMessengerDuel(session({ endedAt: run.startedAt - 60_000 }), now), null, 'fought before the courier came');

        // The escort wins: the raider is out for this stop, and it counts once.
        assert.deepEqual(await settleMessengerDuel(session(), now), { counted: true });
        assert.equal((await settleMessengerDuel(session(), now))?.reason, 'replay');
        const kept = (await readMessengerRun(now))!;
        assert.ok(kept.couriers[real]!.stop.out.includes('raider'));
        assert.ok(kept.escorts.escort);
        assert.equal(kept.wins.raider, undefined);

        // Picked again by a raider who never opens the fight, the escort keeps the place.
        await player('raider3', RAID, sector);
        assert.equal((await act('raider3', 'waylay', real, now)).ok, true);
        const picked = (await kv.get<MessengerRun>(MESSENGER_KEY))!;
        const lapsed = structuredClone(picked);
        lapsed.couriers[real]!.stop.duels.escort!.until = now;
        await kv.set(MESSENGER_KEY, lapsed);
        const free = (await readMessengerRun(now))!;
        assert.ok(free.escorts.escort);
        assert.equal(free.couriers[real]!.stop.duels.escort, undefined);
        // Leaving a real duel unjoined loses it, and nobody is paid for it.
        await kv.set(MESSENGER_KEY, picked);
        const forfeit = session({ battleId: 'pvp-messenger-2', status: 'done', terminalReason: 'no-show', joined: { p1: false, p2: true }, winner: 'p2', p2: { name: 'raider3' } });
        assert.deepEqual(await settleMessengerDuel(forfeit, now), { counted: false, reason: 'no-show' });
        const dropped = (await kv.get<MessengerRun>(MESSENGER_KEY))!;
        assert.equal(dropped.escorts.escort, undefined);
        assert.equal(dropped.wins.raider3, undefined);
        assert.equal(dropped.couriers[real]!.status, 'walking', 'its own guard still stands');
    });

    it('catches a courier whose only defender is an escort beaten in a duel', async () => {
        const { now, real, at } = await onTheRoad(0);
        const sector = at(real);
        await player('escort', DEFEND, sector);
        await player('raider', RAID, sector);
        assert.equal((await act('escort', 'escort', real, now)).ok, true);
        const waylaid = await act('raider', 'waylay', real, now);
        assert.equal(waylaid.ok && waylaid.match?.kind, 'escort');
        const session = { battleId: 'pvp-messenger-2', rewardAuthority: 'world', progressionAuthorityVersion: 1, joined: { p1: true, p2: true }, winner: 'p1',
            p1: { name: 'raider' }, p2: { name: 'escort' }, rewardSector: sector, endedAt: now } as unknown as PvpSession;
        assert.deepEqual(await settleMessengerDuel(session, now), { counted: true });
        const over = (await readMessengerRun(now))!;
        assert.deepEqual([over.status, over.caughtRealBy, over.wins.raider], ['intercepted', 'raider', 1]);
    });

    it('sells the second mark for Ryō once, or for a win against the minder', async () => {
        const { run, now, real } = await onTheRoad();
        const marks = run.couriers.map((courier) => courier.marks);
        const cost = messengerClueCost(dailyLoginRyo(40));
        await player('rich', RAID, run.informantSector, 40, cost + 50);
        await player('poor', RAID, run.informantSector, 40, cost - 1);
        await player('fighter', RAID, run.informantSector);
        await player('away', RAID, run.gate);
        await player('defender', DEFEND, run.informantSector);

        assert.match(String((await act('away', 'ask', undefined, now) as { error: string }).error), /The informant is in sector \d+\. Go to him first\./);
        assert.match(String((await act('defender', 'ask', undefined, now) as { error: string }).error), /You are defending this message/);
        assert.match(String((await act('rich', 'buy', undefined, now) as { error: string }).error), /Ask him what he knows first/);
        assert.equal((await save('rich'))!.character.ryo, cost + 50, 'nothing is taken for a refusal');
        for (const name of ['rich', 'poor', 'fighter']) assert.equal((await act(name, 'ask', undefined, now)).ok, true);
        assert.deepEqual((await view('rich', now)).me.clueCost, cost);

        // Ryō: taken on the server, once, and the reply carries the saved character.
        assert.match(String((await act('poor', 'buy', undefined, now) as { error: string }).error), /You do not have it/);
        assert.equal((await save('poor'))!.character.ryo, cost - 1);
        assert.equal((await view('poor', now)).me.clues.length, 1);
        const bought = await act('rich', 'buy', undefined, now);
        assert.equal(bought.ok, true, JSON.stringify(bought));
        const reply = bought as { view: MessengerView; character?: Record<string, unknown> };
        assert.equal((await save('rich'))!.character.ryo, 50);
        assert.equal(reply.character?.ryo, 50);
        assert.deepEqual(messengerCandidates(marks, reply.view.me.clues), [real], 'two marks name the real courier');
        assert.match(String((await act('rich', 'buy', undefined, now) as { error: string }).error), /told you all he knows/);
        assert.equal((await save('rich'))!.character.ryo, 50);
        // If the event forgets the sale, the receipt on the save stops a second charge.
        const stored = await row();
        await kv.set(MESSENGER_KEY, { ...stored, clues: { ...stored.clues, rich: stored.clues.rich!.slice(0, 1) } });
        assert.equal((await act('rich', 'buy', undefined, now)).ok, true);
        assert.equal((await save('rich'))!.character.ryo, 50);

        // The minder: a sealed world fight in the informant's sector, scored once per token.
        const minder = messengerMinderSource(run.id);
        assert.equal((await view('fighter', now)).me.minder?.sourceId, minder);
        await assert.rejects(messengerFightStart((await save('away'))!, run.informantSector, minder, now), /You are not there/);
        await assert.rejects(messengerFightStart((await save('rich'))!, run.informantSector, minder, now), /told you all he knows/);
        assert.deepEqual(await messengerFightStart((await save('fighter'))!, run.informantSector, minder, now), { name: 'Informant\'s Minder', statBonus: 5, foe: 'minder' });
        assert.deepEqual(await recordMessengerFight({ playerName: 'fighter', sourceId: minder, proofId: 'minder-1', won: true, now }), { counted: true });
        assert.equal((await recordMessengerFight({ playerName: 'fighter', sourceId: minder, proofId: 'minder-1', won: true, now })).counted, false);
        assert.deepEqual(messengerCandidates(marks, (await view('fighter', now)).me.clues), [real]);
        assert.equal((await save('fighter'))!.character.ryo, 100, 'the fight costs no Ryō');
        assert.equal((await readMessengerRun(now))!.wins.fighter, undefined, 'the minder is not a paid win');
        // A loss leaves only the price.
        await recordMessengerFight({ playerName: 'poor', sourceId: minder, proofId: 'minder-2', won: false, now });
        await assert.rejects(messengerFightStart((await save('poor'))!, run.informantSector, minder, now), /only take Ryō/);
    });

    it('pays defenders when the message arrives and raiders for their wins, in Ryō, Bone Charms and resources, once', async () => {
        const { run, t0, now, fake, at } = await onTheRoad(undefined, async (fresh, start) => {
            await player('voter', DEFEND, fresh.gate);
            await player('idle', DEFEND, fresh.gate);
            assert.equal((await act('voter', 'vote', 0, start + 1_000)).ok, true);
        });
        await player('raider', RAID, at(fake));
        const source = messengerGuardSource(run.id, fake, run.couriers[fake]!.at);
        assert.equal((await act('raider', 'waylay', fake, now)).ok, true);
        await messengerFightStart((await save('raider'))!, at(fake), source, now);
        await recordMessengerFight({ playerName: 'raider', sourceId: source, proofId: 'token-pay', won: true, now });

        const full = merchantRunFullPay(40);
        const live = await view('raider', now);
        assert.deepEqual(live.stake, {
            ryo: Math.round(full * MERCHANT_RAID_WIN_RYO_SHARE), boneCharms: MERCHANT_RAID_WIN_CHARMS,
            bonus: { ryo: Math.round(full * MESSENGER_CATCH_BONUS_RYO_SHARE), boneCharms: MESSENGER_CATCH_BONUS_CHARMS },
        });
        assert.equal(live.paid, null);

        const end = t0 + MUSTER + 40 * HOP;
        assert.equal((await readMessengerRun(end))!.status, 'delivered');
        for (const village of [DEFEND, RAID]) assert.match(await chat(village), /The message has arrived/);
        // Resources stack; a medallion is a loose copy in the pack.
        const held = (character: Record<string, unknown>) => {
            const all: Record<string, number> = Object.fromEntries((character.itemStacks as Array<{ itemId: string; count: number }>).map((stack) => [stack.itemId, stack.count]));
            for (const itemId of character.inventory as string[]) all[itemId] = (all[itemId] ?? 0) + 1;
            return all;
        };
        const goods = (items: Array<{ itemId: string; count: number }>) => Object.fromEntries(items.map((item) => [item.itemId, item.count]));

        const voterView = await messengerFor('voter', await save('voter'), end);
        const voterPaid = voterView!.paid!;
        assert.equal(voterPaid.ryo, full, 'contested and delivered pays in full');
        assert.equal(voterPaid.boneCharms, MERCHANT_GUARD_CHARMS);
        assert.ok(voterPaid.items.length > 0);
        const voterSave = (await save('voter'))!.character;
        assert.equal(voterSave.ryo, 100 + full);
        assert.equal(voterSave.boneCharms, MERCHANT_GUARD_CHARMS);
        assert.deepEqual(held(voterSave), goods(voterPaid.items), 'everything paid is in the pack');
        assert.equal((voterView!.payout?.character as Record<string, unknown>).ryo, voterSave.ryo, 'the paying read hands back the saved character');

        const raiderPaid = (await view('raider', end)).paid!;
        assert.deepEqual(raiderPaid, { ryo: Math.round(full * MERCHANT_RAID_WIN_RYO_SHARE), boneCharms: MERCHANT_RAID_WIN_CHARMS, items: merchantResourceDraws(run.id, 'raider', 2) }, 'a decoy opened pays the win and no bonus');
        assert.equal((await save('raider'))!.character.ryo, 100 + raiderPaid.ryo);
        assert.ok(raiderPaid.ryo < voterPaid.ryo);

        // Reading again pays nothing more, and a villager who did nothing is paid nothing.
        const again = await messengerFor('voter', await save('voter'), end + 1_000);
        assert.deepEqual(again!.paid, voterPaid);
        assert.equal(again!.payout, undefined);
        assert.deepEqual((await save('voter'))!.character, voterSave);
        assert.equal((await view('idle', end)).paid, null);
        assert.equal((await save('idle'))!.character.ryo, 100);

        // If the event forgets it paid, the receipt on the save still stops a second payment.
        const paidRow = await row();
        await kv.set(MESSENGER_KEY, { ...paidRow, paid: {} });
        await kv.set('save:voter', { ...(await save('voter'))!, character: { ...voterSave, level: 80 } });
        assert.deepEqual((await view('voter', end + 2_000)).paid, voterPaid, 'the receipt says what was handed over');
        assert.equal((await save('voter'))!.character.ryo, voterSave.ryo);
    });

    it('pays the smaller shares when nobody raided or the message was lost, and pays the catch its bonus', async () => {
        // Nobody of the other village took any part.
        const quiet = await started();
        await player('voter', DEFEND, quiet.run.gate);
        assert.equal((await act('voter', 'vote', 1, quiet.t0 + 1_000)).ok, true);
        const full = merchantRunFullPay(40);
        const end = quiet.t0 + MUSTER + 40 * HOP;
        assert.equal((await view('voter', end)).paid!.ryo, Math.round(full * MESSENGER_UNCONTESTED_SHARE));

        // The next event takes the row. The real courier has no guard and is caught by a waylay alone.
        assert.equal((await startMessengerRun({ defendVillage: DEFEND, raidVillage: RAID, hopMs: HOP, musterMs: MUSTER, npcGuards: 0 }, end + 1_000)).ok, true);
        const second = await row();
        const start = second.startedAt;
        onlineStore.upsert({ name: 'voter', sector: second.gate, character: { name: 'voter', village: DEFEND } });
        // The presence record is the server's own clock, so this event is played at the real present.
        await kv.set(MESSENGER_KEY, { ...second, startedAt: Date.now(), musterEndsAt: Date.now() + MUSTER, hardEndsAt: Date.now() + MUSTER + 3_600_000,
            couriers: second.couriers.map((courier) => ({ ...courier, stop: { ...courier.stop, enteredAt: Date.now(), leaveAt: Date.now() + MUSTER, haltBy: Date.now() + MUSTER + 360_000 } })) });
        assert.ok(start > 0);
        const t1 = Date.now();
        assert.equal((await act('voter', 'vote', 0, t1 + 1_000)).ok, true);
        const now = t1 + MUSTER + 2_000;
        const live = (await readMessengerRun(now))!;
        assert.equal(live.real, 0);
        await player('raider', RAID, messengerCourierSector(live.couriers[0]!));
        const caught = await act('raider', 'waylay', 0, now);
        assert.equal(caught.ok, true, JSON.stringify(caught));
        assert.equal(caught.ok && caught.match, undefined, 'nobody was left to fight');
        assert.equal(caught.ok && caught.view.status, 'intercepted');

        const before = (await save('voter'))!.character.ryo as number;
        assert.equal((await view('voter', now)).paid!.ryo, Math.round(full * MESSENGER_LOST_SHARE));
        assert.equal((await save('voter'))!.character.ryo, before + Math.round(full * MESSENGER_LOST_SHARE));
        const bonus = (await view('raider', now)).paid!;
        assert.deepEqual([bonus.ryo, bonus.boneCharms], [Math.round(full * MESSENGER_CATCH_BONUS_RYO_SHARE), MESSENGER_CATCH_BONUS_CHARMS]);
        assert.ok(MESSENGER_UNCONTESTED_SHARE > MESSENGER_LOST_SHARE && MESSENGER_UNCONTESTED_SHARE < 1);
    });

    it('pays anyone the last event still owes before a new one takes the row', async () => {
        const { run, t0 } = await started();
        await player('absent', DEFEND, run.gate);
        assert.equal((await act('absent', 'vote', 0, t0 + 1_000)).ok, true);
        const end = t0 + MUSTER + 40 * HOP;
        assert.equal((await startMessengerRun({ defendVillage: DEFEND, raidVillage: RAID }, end)).ok, true);
        assert.notEqual((await row()).id, run.id);
        assert.equal((await save('absent'))!.character.ryo, 100 + Math.round(merchantRunFullPay(40) * MESSENGER_UNCONTESTED_SHARE));
    });
});
