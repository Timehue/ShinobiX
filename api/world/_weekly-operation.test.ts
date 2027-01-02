import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'weekly-operation-test-secret';

import { onlineStore } from '../_realtime/online-store.js';
import { countOwned } from '../craft/_forge.js';
import { dailyLoginRyo } from '../player/_daily-login.js';
import { WEEK_MS, weekKey } from '../missions/_weekly-board.js';
import { WKOP_CAPTAIN_TRIES_PER_DAY, WKOP_HOLD_NAME, WKOP_WRIT_ID, wkopCampSector, wkopNames, wkopPay } from '../../shared/weekly-operation.js';
import { readWeeklyOpRow, recordWeeklyOpFight, recordWeeklyOpStage, weeklyOpFightStart, weeklyOperationAct, weeklyOperationFor } from './_weekly-operation.js';

/*
 * The weekly Operation on the server: its parts are taken in order, each
 * result changes the fight at the camp, the writ is handed over, topped up and
 * taken back, and the week is paid once.
 */

const NAME = 'opera';
const LEVEL = 40;
const NOW = Date.now();
const WEEK = weekKey(NOW);
const CAMP = wkopCampSector(WEEK);
const AWAY = CAMP === 2 ? 3 : 2;

let kv: typeof import('../_storage.js').kv;
before(async () => { ({ kv } = await import('../_storage.js')); });
beforeEach(async () => {
    for (const pattern of ['weekly-op:*', 'save:*', 'lock:*', 'ledger:*', 'economy:*', 'econ:*', 'ratelimit:*']) {
        const keys = await kv.keys(pattern);
        if (keys.length) await kv.del(...keys);
    }
    for (const player of onlineStore.list()) onlineStore.remove(player.name);
    await kv.set(`save:${NAME}`, { _saveVersion: 1, currentSector: CAMP, character: { name: NAME, level: LEVEL, village: 'Stormveil Village', ryo: 100, boneCharms: 1, fateShards: 1, hp: 100, inventory: [], itemStacks: [] } });
});

type Stored = { character: Record<string, unknown> };
const save = async () => (await kv.get<Stored>(`save:${NAME}`))!;
const writs = async () => countOwned((await save()).character, WKOP_WRIT_ID);
const stand = (sector: number) => { onlineStore.remove(NAME); onlineStore.upsert({ name: NAME, sector, character: { name: NAME, village: 'Stormveil Village' } }); };
const look = async (now = NOW) => (await weeklyOperationFor(NAME, await save(), now))!;
const ledger = (rating: 'ghost' | 'quiet' | 'loud', at = NOW) => recordWeeklyOpStage(NAME, 'infiltration', { rating, at }, NOW);
const hunt = (opening: 'ambush' | 'cornered' | 'alert', at = NOW) => recordWeeklyOpStage(NAME, 'manhunt', { opening, at }, NOW);
const startFight = async (sector = CAMP, sourceId?: string) => weeklyOpFightStart(await save(), sector, sourceId ?? (await look()).op.camp!.next.sourceId, NOW);
let token = 0;
/** Start the next camp fight and settle it. */
async function fight(won: boolean) {
    const sourceId = (await look()).op.camp!.next.sourceId;
    const started = await weeklyOpFightStart(await save(), CAMP, sourceId, NOW);
    assert.deepEqual(await recordWeeklyOpFight({ playerName: NAME, sourceId, proofId: `token-${token += 1}`, won, now: NOW }), { counted: true });
    return started;
}

describe('the weekly Operation', () => {
    it('opens on this week\'s crew with part 1 to do', async () => {
        const { op } = await look();
        assert.deepEqual([op.week, op.stage, op.campSector, op.crew], [WEEK, 1, CAMP, wkopNames(WEEK).crew]);
        assert.deepEqual(op.stages.map((stage) => stage.state), ['open', 'locked', 'locked']);
        assert.deepEqual([op.pay.ryo, op.paid, op.camp], [wkopPay(dailyLoginRyo(LEVEL)).ryo, null, null]);
        assert.ok(op.endsAt > NOW && op.endsAt - NOW <= WEEK_MS);
    });

    it('enforces the order of its parts: a manhunt before the ledger does not count', async () => {
        assert.deepEqual(await hunt('cornered'), { counted: false });
        assert.equal((await look()).op.stage, 1);
        assert.equal(await writs(), 0);
        assert.deepEqual(await ledger('quiet', NOW - 1_000), { counted: true });
        assert.deepEqual(await ledger('ghost'), { counted: false }, 'the first job of the week is the ledger');
        // The hunt that ended before the ledger was taken is heard of again (a retried payout): still nothing.
        assert.deepEqual(await hunt('cornered', NOW - 2_000), { counted: false });
        assert.equal((await look()).op.stage, 2);
        assert.deepEqual(await hunt('alert'), { counted: true });
        assert.deepEqual(await hunt('cornered'), { counted: false }, 'the first hunt after the ledger is the lieutenant');
        const { op } = await look();
        assert.deepEqual([op.stage, op.stages[0].result, op.stages[1].result], [3, 'quiet', 'alert']);
        // Nothing from another week counts.
        assert.deepEqual(await recordWeeklyOpStage('someone', 'infiltration', { rating: 'ghost', at: NOW - WEEK_MS }, NOW), { counted: false });
    });

    it('refuses a camp fight before part 2, from another sector, or from a player who is not there', async () => {
        await ledger('ghost');
        await assert.rejects(weeklyOpFightStart(await save(), CAMP, `wkop-${WEEK}:0`, NOW), /Run down the lieutenant first/);
        await hunt('cornered');
        await assert.rejects(startFight(), /camp is in sector/, 'the server has not seen the player at the camp');
        stand(AWAY);
        await assert.rejects(startFight(AWAY), /camp is in sector/);
        await assert.rejects(startFight(CAMP), /camp is in sector/);
        stand(CAMP);
        await assert.rejects(startFight(CAMP, `wkop-${WEEK}:4`), /That fight is over/);
        await assert.rejects(startFight(CAMP, 'wkop-w1:0'), /new week/);
        assert.equal((await readWeeklyOpRow(NAME, NOW)).op.fight, null, 'a refused fight changes nothing');
        assert.equal((await startFight()).name, wkopNames(WEEK).captain);
    });

    it('a ghost ledger and a cornered lieutenant: no guards, two writs, a captain with one form', async () => {
        await ledger('ghost');
        await hunt('cornered');
        assert.equal(await writs(), 2, 'the writs are in the pack as soon as the lieutenant is run down');
        const { op } = await look();
        assert.deepEqual([op.camp?.guards, op.camp?.guardsLeft, op.camp?.forms, op.camp?.writs, op.camp?.next.stage], [0, 0, 1, 2, 'captain']);
        stand(CAMP);
        const captain = await startFight();
        assert.deepEqual([captain.name, captain.archetype, captain.forms?.phases.length], [wkopNames(WEEK).captain, 'boss', 1]);
        assert.deepEqual(captain.hold, { breakerItemId: WKOP_WRIT_ID, name: WKOP_HOLD_NAME, charges: 2 });
    });

    it('a loud ledger and a ready lieutenant: two guard fights first, one writ, a captain with two forms', async () => {
        await ledger('loud');
        await hunt('alert');
        assert.equal(await writs(), 1);
        stand(CAMP);
        const first = await fight(false);
        assert.deepEqual([first.name, first.archetype, first.hold, first.forms], [wkopNames(WEEK).guard, 'bruiser', undefined, undefined]);
        assert.equal((await look()).op.camp?.guardsLeft, 2, 'a lost guard fight costs only the attempt');
        await fight(true);
        assert.deepEqual([(await look()).op.camp?.guardsLeft, (await look()).op.camp?.next.stage], [1, 'guard']);
        await fight(true);
        const { op } = await look();
        assert.deepEqual([op.camp?.guardsLeft, op.camp?.next.stage, op.camp?.triesLeft, op.camp?.forms], [0, 'captain', WKOP_CAPTAIN_TRIES_PER_DAY, 2]);
        const captain = await startFight();
        assert.deepEqual([captain.archetype, captain.forms?.phases.length, captain.hold?.charges], ['boss', 2, 1]);
        assert.ok(captain.levelOffset > first.levelOffset && captain.statBonus > first.statBonus);
        // One fight at a time. A start that is retried is the same fight and costs no second try.
        await assert.rejects(startFight(CAMP, `wkop-${WEEK}:4`), /Finish your fight first/);
        assert.equal((await startFight(CAMP, `wkop-${WEEK}:3`)).hold?.charges, 1);
        assert.equal((await readWeeklyOpRow(NAME, NOW)).op.captainTries, 1);
    });

    it('tops the player back up to one writ before each captain fight, and stops after the day\'s tries', async () => {
        await ledger('ghost');
        await hunt('alert');
        stand(CAMP);
        for (let n = 0; n < WKOP_CAPTAIN_TRIES_PER_DAY; n += 1) {
            // The writ was spent in the last fight, win or lose.
            const spent = await save();
            await kv.set(`save:${NAME}`, { ...spent, character: { ...spent.character, itemStacks: [] } });
            assert.equal(await writs(), 0);
            const captain = await fight(false);
            assert.equal(captain.hold?.charges, 1);
            assert.equal(await writs(), 1, 'topped up to one, never more');
        }
        assert.equal((await look()).op.camp?.triesLeft, 0);
        await assert.rejects(startFight(), /Come back tomorrow/);
        assert.equal((await look()).op.stage, 3, 'losing costs the attempt and nothing else');
    });

    it('pays the week once when the captain falls, and takes the leftover writ back', async () => {
        await ledger('ghost');
        await hunt('cornered');
        stand(CAMP);
        const sourceId = (await look()).op.camp!.next.sourceId;
        await startFight(CAMP, sourceId);
        assert.equal((await weeklyOperationAct(NAME, await save(), 'claim', NOW)).ok, false, 'nothing to collect before he falls');
        assert.deepEqual(await recordWeeklyOpFight({ playerName: NAME, sourceId, proofId: 'win', won: true, now: NOW }), { counted: true });
        assert.deepEqual(await recordWeeklyOpFight({ playerName: NAME, sourceId, proofId: 'win', won: true, now: NOW }), { counted: false });
        const pay = wkopPay(dailyLoginRyo(LEVEL));
        const paid = (await save()).character;
        assert.deepEqual([paid.ryo, paid.boneCharms, paid.fateShards], [100 + pay.ryo, 1 + pay.boneCharms, 1 + pay.fateShards]);
        assert.equal(await writs(), 0, 'the leftover writs went with the pay');
        const { op } = await look();
        assert.deepEqual([op.stage, op.camp, op.paid?.ryo, op.stages[2].state], [4, null, pay.ryo, 'done']);
        assert.ok((op.paid?.items.length ?? 0) > 0, 'resources came with it');
        // Looking again, asking again, and a late duplicate report pay nothing more.
        const claimed = await weeklyOperationAct(NAME, await save(), 'claim', NOW);
        assert.equal(claimed.ok, true);
        await recordWeeklyOpFight({ playerName: NAME, sourceId, proofId: 'another', won: true, now: NOW });
        await look();
        const after = (await save()).character;
        assert.deepEqual([after.ryo, after.boneCharms, after.fateShards], [100 + pay.ryo, 1 + pay.boneCharms, 1 + pay.fateShards]);
        // A row whose paid mark was lost pays nothing twice either: the receipt answers.
        const stored = await readWeeklyOpRow(NAME, NOW);
        await kv.set(`weekly-op:${NAME}`, { ...stored, paid: null });
        assert.equal((await look()).op.paid?.ryo, pay.ryo);
        assert.equal((await save()).character.ryo, 100 + pay.ryo);
        await assert.rejects(startFight(CAMP, `wkop-${WEEK}:1`), /already beaten/);
    });

    it('hands the changed save back once when the writs or the pay were written behind a fight', async () => {
        await ledger('ghost');
        assert.equal((await look()).saved, undefined, 'nothing changed, nothing to show');
        await hunt('cornered');
        const writsShown = (await look()).saved;
        assert.equal(countOwned(writsShown!.character, WKOP_WRIT_ID), 2);
        assert.ok((writsShown!._saveVersion ?? 0) > 1);
        assert.equal((await look()).saved, undefined, 'shown once');
        stand(CAMP);
        await fight(true);
        const paidShown = (await look()).saved;
        assert.equal(paidShown!.character.ryo, 100 + wkopPay(dailyLoginRyo(LEVEL)).ryo);
        assert.equal(countOwned(paidShown!.character, WKOP_WRIT_ID), 0);
        assert.equal((await look()).saved, undefined);
    });

    it('starts over in a new week and takes last week\'s writs back', async () => {
        await ledger('loud');
        await hunt('cornered');
        assert.equal(await writs(), 2);
        const next = NOW + WEEK_MS;
        const { op } = await look(next);
        assert.deepEqual([op.week, op.stage], [weekKey(next), 1]);
        assert.deepEqual(op.stages.map((stage) => stage.state), ['open', 'locked', 'locked']);
        assert.equal(await writs(), 0, 'the old week\'s writs are gone');
        assert.equal((await readWeeklyOpRow(NAME, next)).sweep, false);
        // The new week grants its own.
        await recordWeeklyOpStage(NAME, 'infiltration', { rating: 'ghost', at: next }, next);
        await recordWeeklyOpStage(NAME, 'manhunt', { opening: 'alert', at: next }, next);
        assert.equal(await writs(), 1);
    });
});
