import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'merchant-run-test-secret';

import { onlineStore } from '../_realtime/online-store.js';
import { buildWorldAiFightSpec, cleanWorldAiFightRequest } from '../missions/_world-ai-fight.js';
import type { PvpSession } from '../pvp/session.js';
import { ITEM_CATALOG } from '../pvp/_item-catalog.js';
import {
    MERCHANT_DUEL_TAKE, MERCHANT_GUARD_CHARMS, MERCHANT_GUARD_RESOURCE_DRAWS, MERCHANT_GUARD_WIN_TAKE, MERCHANT_RAID_WIN_CHARMS,
    MERCHANT_RAID_WIN_RESOURCE_DRAWS, MERCHANT_RAID_WIN_RYO_SHARE, MERCHANT_RESOURCE_POOL, MERCHANT_START_CARGO,
    merchantFightSource, merchantHop, merchantNextRun, merchantResourceDraws, merchantScheduleFor, merchantSchematic, merchantSector, type MerchantRun,
} from '../../shared/merchant-run.js';
import { eventMedallion } from './_event-medallion.js';
import { VILLAGE_OUTSKIRTS } from '../../shared/sector-geo.js';
import { ITEM_STACK_KEY_CAP, heldUnits } from '../../shared/stacked-materials.js';
import {
    MERCHANT_RUN_KEY, merchantRunAct, merchantRunFor, merchantRunFullPay, readMerchantRun, recordMerchantFight, resetMerchantCalendarForTests, settleMerchantDuel,
    startMerchantRun, startScheduledMerchantRun, stopMerchantRun,
} from './_merchant-run.js';

/*
 * The merchant run on the server: one village guards the walking merchant, a
 * different village robs him, and nothing is taken on the browser's word.
 */

const GUARDS = 'Stormveil Village', RAIDERS = 'Moonshadow Village';
const HOP = 60_000;

let kv: typeof import('../_storage.js').kv;
before(async () => { ({ kv } = await import('../_storage.js')); });
beforeEach(async () => {
    for (const pattern of ['merchant-run:*', 'save:*', 'lock:*', 'ledger:*', 'economy:*', 'econ:*', 'chat:*', 'ratelimit:*', 'player-fp:*', 'player-ip:*']) {
        const keys = await kv.keys(pattern);
        if (keys.length) await kv.del(...keys);
    }
    for (const player of onlineStore.list()) onlineStore.remove(player.name);
});

const save = (name: string) => kv.get<{ character: Record<string, unknown> }>(`save:${name}`);

/** A saved player of a village, standing in a sector. */
async function player(name: string, village: string, sector: number, level = 40) {
    await kv.set(`save:${name}`, { _saveVersion: 1, currentSector: sector, character: { name, level, village, ryo: 100, hp: 100, inventory: [], itemStacks: [] } });
    onlineStore.upsert({ name, sector, character: { name, village } });
}

/** A run from Stormveil's gate, and the moment it started. */
async function started(): Promise<{ run: MerchantRun; t0: number; sector: number }> {
    const t0 = Date.now();
    const result = await startMerchantRun({ guardVillage: GUARDS, raidVillage: RAIDERS, hopMs: HOP }, t0);
    assert.equal(result.ok, true, JSON.stringify(result));
    const run = (result as { run: MerchantRun }).run;
    return { run, t0, sector: merchantSector(run) };
}

/** The first of the two runs of a merchant day about `days` from now, so calendar tests never meet each other. */
function dayFirst(days: number) {
    const next = merchantNextRun(Date.now() + days * 86_400_000);
    return merchantScheduleFor(next.slot + (next.slot % 2));
}

describe('the merchant run', () => {
    it('starts one run at a time and tells both villages', async () => {
        const { run, t0 } = await started();
        assert.equal(run.cargo, MERCHANT_START_CARGO);
        assert.equal((await startMerchantRun({}, t0 + 1)).ok, false, 'he is already on the road');
        assert.equal((await startMerchantRun({ guardVillage: GUARDS, raidVillage: GUARDS }, t0)).ok, false);
        for (const village of ['stormveil-village', 'moonshadow-village']) {
            assert.match(JSON.stringify(await kv.get(`chat:village:${village}`)), /A merchant is on the road/);
        }
        assert.doesNotMatch(JSON.stringify(await kv.get('chat:village:frostfang-village')), /merchant/);
        assert.equal(await stopMerchantRun(t0 + 2), true);
        assert.equal((await startMerchantRun({}, t0 + 3)).ok, true, 'a stopped run frees the road');
    });

    it('lets only the guarding village guard, and only from beside him', async () => {
        const { t0, sector } = await started();
        await player('guard', GUARDS, sector);
        await player('raider', RAIDERS, sector);
        await player('far', GUARDS, sector + 1);
        await player('other', 'Frostfang Village', sector);

        assert.equal((await merchantRunAct('raider', await save('raider'), 'stand', {}, t0 + 1_000)).ok, false, 'a raider cannot stand guard');
        assert.equal((await merchantRunAct('far', await save('far'), 'stand', {}, t0 + 1_000)).ok, false, 'not in his sector');
        assert.equal((await merchantRunAct('other', await save('other'), 'stand', {}, t0 + 1_000)).ok, false, 'not one of the two villages');
        assert.equal((await merchantRunAct('guard', await save('guard'), 'attack', {}, t0 + 1_000)).ok, false, 'a guard cannot attack the cart');

        const stood = await merchantRunAct('guard', await save('guard'), 'stand', {}, t0 + 1_000);
        assert.equal(stood.ok, true, JSON.stringify(stood));
        const view = (stood as { view: Awaited<ReturnType<typeof merchantRunFor>> }).view!;
        assert.equal(view.side, 'guard');
        assert.equal(view.me.aboard, true);
        assert.deepEqual([view.stop.riders, view.stop.seats], [1, 6]);
        assert.ok(view.roads.length >= 1);

        // A village with no part in it still sees him, and can do nothing.
        const watching = (await merchantRunFor('other', await save('other'), t0 + 2_000))!;
        assert.equal(watching.side, null);
        assert.equal(watching.me.fights.length, 0);
        assert.equal(watching.roads.length, 0);
    });

    it('sends a raider who attacks the cart against a defender the server picks', async () => {
        const { run, t0, sector } = await started();
        for (const name of ['r1', 'r2', 'r3', 'r4']) await player(name, RAIDERS, sector);
        await player('rider', GUARDS, sector);
        await player('novice', GUARDS, sector, 5);
        const now = t0 + 2_000;
        const source = merchantFightSource(run.id, merchantHop(run), 'guard');
        const attack = async (name: string, roll: number) => merchantRunAct(name, await save(name), 'attack', {}, now, () => roll);
        const fight = async (name: string) => buildWorldAiFightSpec({
            playerName: name, save: (await save(name))!, now,
            request: cleanWorldAiFightRequest({ kind: 'merchant-run', sourceId: source, sector })!,
        });
        for (const name of ['rider', 'novice']) assert.equal((await merchantRunAct(name, await save(name), 'stand', {}, now)).ok, true);

        // Three defenders are free: the rider and the two caravan guards. The novice is aboard but too
        // low a level for a world attack, so the pick never lands on them.
        const first = await attack('r1', 0);
        assert.deepEqual(first.ok && first.match, { kind: 'rider', slug: 'rider', name: 'rider', village: GUARDS });
        assert.deepEqual((await readMerchantRun(now))!.stop.duels.rider?.by, 'r1');
        assert.equal((await merchantRunFor('rider', await save('rider'), now))!.me.matched, true);
        assert.equal((await attack('r1', 0)).ok, false, 'one fight at a time');

        // The rider is held, so the next attacks can only meet the caravan guards.
        const second = await attack('r2', 0);
        assert.deepEqual(second.ok && second.match, { kind: 'guard', sourceId: source, name: 'Caravan Guard' });
        const spec = await fight('r2');
        assert.equal(spec.context.kind, 'merchant-run');
        assert.equal(spec.context.displayName, 'Caravan Guard');
        assert.equal((await attack('r3', 0.99)).ok, true);
        await fight('r3');
        const none = await attack('r4', 0.5);
        assert.deepEqual(none, { ok: false, status: 409, error: 'Every defender on the cart is already fighting. Wait for one to be free.' });
        await assert.rejects(fight('r4'), /already fighting or beaten/);

        // A win is counted once per fight token; a loss puts the fighter out for this stop.
        assert.deepEqual(await recordMerchantFight({ playerName: 'r2', sourceId: source, proofId: 'token-r2', won: true, now }), { counted: true });
        assert.equal((await recordMerchantFight({ playerName: 'r2', sourceId: source, proofId: 'token-r2', won: true, now })).reason, 'replay');
        assert.equal((await readMerchantRun(now))!.cargo, MERCHANT_START_CARGO - MERCHANT_GUARD_WIN_TAKE);
        assert.deepEqual(await recordMerchantFight({ playerName: 'r3', sourceId: source, proofId: 'token-r3', won: false, now }), { counted: true });
        await assert.rejects(fight('r3'), /You were beaten here/);
        assert.equal((await attack('r3', 0)).ok, false);
    });

    it('holds a picked rider who is fighting, frees one the attacker never fought, and drops one who left a real duel unjoined', async () => {
        const { run, t0, sector } = await started();
        await player('raider', RAIDERS, sector);
        await player('rider', GUARDS, sector);
        const now = t0 + 2_000;
        await merchantRunAct('rider', await save('rider'), 'stand', {}, now);
        assert.equal((await merchantRunAct('raider', await save('raider'), 'attack', {}, now, () => 0)).ok, true);

        // In the fight: the hold is renewed and the cart waits past its time to leave.
        onlineStore.setInBattle('rider', true);
        onlineStore.upsert({ name: 'rider', sector, character: { name: 'rider', village: GUARDS } });
        const waiting = (await readMerchantRun(t0 + HOP + 5_000))!;
        assert.equal(merchantHop(waiting), 0, 'the cart waits for the fight');
        assert.ok(waiting.stop.duels.rider!.until > t0 + HOP + 5_000);

        // The attacker never opened the fight: the rider keeps the seat once the hold runs out.
        onlineStore.setInBattle('rider', false);
        const row = (await kv.get<MerchantRun>(MERCHANT_RUN_KEY))!;
        await kv.set(MERCHANT_RUN_KEY, { ...row, stop: { ...row.stop, duels: { rider: { by: 'raider', until: t0 + 2_500 } } } });
        const free = (await readMerchantRun(t0 + 3_000))!;
        assert.deepEqual(free.stop.duels, {});
        assert.ok(free.guards.rider, 'an attacker who never came costs the rider nothing');
        assert.equal(free.id, run.id);

        // A real duel the rider never joined: off the cart, with nothing paid to the attacker.
        await kv.set(MERCHANT_RUN_KEY, row);
        const at = t0 + HOP + 5_000;
        const forfeit = {
            battleId: 'pvp-merchant-noshow', status: 'done', terminalReason: 'no-show', rewardAuthority: 'world', progressionAuthorityVersion: 1,
            joined: { p1: true, p2: false }, winner: 'p1', p1: { name: 'raider' }, p2: { name: 'rider' }, rewardSector: sector, endedAt: at,
        } as unknown as PvpSession;
        assert.deepEqual(await settleMerchantDuel(forfeit, at), { counted: false, reason: 'no-show' });
        const dropped = (await kv.get<MerchantRun>(MERCHANT_RUN_KEY))!;
        assert.equal(dropped.guards.rider, undefined);
        assert.equal(dropped.wins.raider, undefined);
        assert.equal(dropped.status, 'travelling', 'his caravan guards still stand');
        assert.equal(dropped.id, run.id);
    });

    it('lets the cart fall to an attack when no defender is left on it', async () => {
        const { t0, sector } = await started();
        await player('raider', RAIDERS, sector);
        const row = (await kv.get<MerchantRun>(MERCHANT_RUN_KEY))!;
        await kv.set(MERCHANT_RUN_KEY, { ...row, stop: { ...row.stop, npcGuards: 0 } });
        const taken = await merchantRunAct('raider', await save('raider'), 'attack', {}, t0 + 2_000, () => 0);
        assert.equal(taken.ok, true, JSON.stringify(taken));
        assert.equal(taken.ok && taken.match, undefined);
        assert.deepEqual([taken.ok && taken.view.status, taken.ok && taken.view.cargo], ['robbed', 0]);
    });

    it('refuses a fight for the wrong side, the wrong sector or an old stop', async () => {
        const { run, t0, sector } = await started();
        await player('guard', GUARDS, sector);
        await player('away', RAIDERS, sector + 1);
        const now = t0 + 2_000;
        const start = async (name: string, sourceId: string, at = sector) => buildWorldAiFightSpec({
            playerName: name, save: (await save(name))!, now, request: cleanWorldAiFightRequest({ kind: 'merchant-run', sourceId, sector: at })!,
        });
        await assert.rejects(start('guard', merchantFightSource(run.id, 0, 'guard')), /your own caravan guards/);
        await assert.rejects(start('guard', merchantFightSource(run.id, 0, 'bandits')), /Board the cart first|No bandits/);
        await assert.rejects(start('away', merchantFightSource(run.id, 0, 'guard'), sector + 1), /moved on/);
        await assert.rejects(start('guard', merchantFightSource(run.id, 3, 'guard')), /moved on/);
        await assert.rejects(start('guard', merchantFightSource('0000000000000000', 0, 'guard')), /over/);
    });

    it('counts a duel between the two villages once, and only beside him', async () => {
        const { t0, sector } = await started();
        await player('guard', GUARDS, sector);
        await player('raider', RAIDERS, sector);
        await player('friend', GUARDS, sector);
        const now = t0 + 3_000;
        await merchantRunAct('guard', await save('guard'), 'stand', {}, now);
        const session = (patch: Record<string, unknown> = {}) => ({
            battleId: 'pvp-merchant-1', rewardAuthority: 'world', progressionAuthorityVersion: 1, joined: { p1: true, p2: true }, winner: 'p1',
            p1: { name: 'raider' }, p2: { name: 'guard' }, rewardSector: sector, endedAt: now, ...patch,
        }) as unknown as PvpSession;

        assert.equal(await settleMerchantDuel(session({ rewardAuthority: 'spar' }), now), null, 'a spar');
        assert.equal(await settleMerchantDuel(session({ winner: 'draw' }), now), null, 'a draw');
        assert.equal(await settleMerchantDuel(session({ rewardSector: sector + 1 }), now), null, 'somewhere else');
        assert.equal(await settleMerchantDuel(session({ p1: { name: 'friend' } }), now), null, 'two of the same village');
        assert.equal(await settleMerchantDuel(session({ endedAt: t0 - 60_000 }), now), null, 'fought before he came');

        assert.deepEqual(await settleMerchantDuel(session(), now), { counted: true });
        const run = (await readMerchantRun(now))!;
        assert.equal(run.cargo, MERCHANT_START_CARGO - MERCHANT_DUEL_TAKE);
        assert.ok(run.stop.out.includes('guard'), 'the beaten guard is out for this stop');
        assert.equal(run.guards.guard, undefined);
        assert.equal((await settleMerchantDuel(session(), now))?.reason, 'replay');
        assert.equal((await readMerchantRun(now))!.cargo, MERCHANT_START_CARGO - MERCHANT_DUEL_TAKE);

        // A guard who wins takes nothing and puts the raider out.
        await player('guard2', GUARDS, sector);
        assert.deepEqual(await settleMerchantDuel(session({ battleId: 'pvp-merchant-2', p1: { name: 'guard2' }, p2: { name: 'raider' } }), now), { counted: true });
        const after = (await readMerchantRun(now))!;
        assert.equal(after.cargo, MERCHANT_START_CARGO - MERCHANT_DUEL_TAKE);
        assert.ok(after.stop.out.includes('raider'));
    });

    it('pays guards for what arrives and raiders for every win, in Ryō, Bone Charms, resources and a schematic, once', async () => {
        const { run, t0, sector } = await started();
        await player('guard', GUARDS, sector, 40);
        await player('raider', RAIDERS, sector, 40);
        await player('idle', GUARDS, sector, 40);
        const source = merchantFightSource(run.id, 0, 'guard');
        await merchantRunAct('guard', await save('guard'), 'stand', {}, t0 + 1_000);
        await buildWorldAiFightSpec({ playerName: 'raider', save: (await save('raider'))!, now: t0 + 2_000, request: cleanWorldAiFightRequest({ kind: 'merchant-run', sourceId: source, sector })! });
        await recordMerchantFight({ playerName: 'raider', sourceId: source, proofId: 'token-pay', won: true, now: t0 + 3_000 });

        // What each stands to earn shows while he is still on the road.
        const full = merchantRunFullPay(40);
        const live = (await merchantRunFor('raider', await save('raider'), t0 + 4_000))!;
        assert.deepEqual(live.stake, { ryo: Math.round(full * MERCHANT_RAID_WIN_RYO_SHARE), boneCharms: MERCHANT_RAID_WIN_CHARMS });
        assert.equal(live.me.wins, 1);

        // Hand the guard a second stop's credit and bring him home.
        const row = (await kv.get<MerchantRun>(MERCHANT_RUN_KEY))!;
        await kv.set(MERCHANT_RUN_KEY, { ...row, score: { guard: 2 } });
        const end = t0 + 40 * HOP;
        const over = (await readMerchantRun(end))!;
        assert.equal(over.status, 'arrived');
        // Resources stack; a medallion is a loose copy in the pack.
        const held = (character: Record<string, unknown>) => {
            const all: Record<string, number> = Object.fromEntries((character.itemStacks as Array<{ itemId: string; count: number }>).map((stack) => [stack.itemId, stack.count]));
            for (const itemId of character.inventory as string[]) all[itemId] = (all[itemId] ?? 0) + 1;
            return all;
        };
        const goods = (items: Array<{ itemId: string; count: number }>) => Object.fromEntries(items.map((item) => [item.itemId, item.count]));

        const share = over.cargo / MERCHANT_START_CARGO;
        const guardView = (await merchantRunFor('guard', await save('guard'), end))!;
        const guardPaid = guardView.paid!;
        assert.equal(guardPaid.ryo, Math.round(full * share));
        assert.equal(guardPaid.boneCharms, Math.max(1, Math.round(MERCHANT_GUARD_CHARMS * share)));
        assert.deepEqual(guardPaid.items, [...merchantResourceDraws(run.id, 'guard', Math.max(1, Math.round(MERCHANT_GUARD_RESOURCE_DRAWS * share))), merchantSchematic(run.id, 'guard', 40), ...eventMedallion('world', run.id, 'guard')]);
        assert.ok(guardPaid.items.length > 0);
        const guardSave = (await save('guard'))!.character;
        assert.equal(guardSave.ryo, 100 + guardPaid.ryo);
        assert.equal(guardSave.boneCharms, guardPaid.boneCharms);
        assert.deepEqual(held(guardSave), goods(guardPaid.items), 'everything he was paid is in the pack');
        assert.deepEqual(guardSave.inventory, eventMedallion('world', run.id, 'guard').map((item) => item.itemId), 'only a medallion is left loose');
        assert.equal((guardView.payout?.character as Record<string, unknown>).ryo, guardSave.ryo, 'the paying read hands back the saved character');

        const raiderView = (await merchantRunFor('raider', await save('raider'), end))!;
        const raiderPaid = raiderView.paid!;
        assert.deepEqual(raiderPaid, { ryo: Math.round(full * MERCHANT_RAID_WIN_RYO_SHARE), boneCharms: MERCHANT_RAID_WIN_CHARMS, items: merchantResourceDraws(run.id, 'raider', MERCHANT_RAID_WIN_RESOURCE_DRAWS) });
        const raiderSave = (await save('raider'))!.character;
        assert.equal(raiderSave.ryo, 100 + raiderPaid.ryo);
        assert.equal(raiderSave.boneCharms, raiderPaid.boneCharms);
        assert.deepEqual(held(raiderSave), goods(raiderPaid.items));
        assert.ok(raiderPaid.ryo < guardPaid.ryo, 'one win pays less than the delivery');

        // Reading again pays nothing more, and a villager who did nothing is paid nothing.
        const again = (await merchantRunFor('guard', await save('guard'), end + 1_000))!;
        assert.deepEqual(again.paid, guardPaid);
        assert.equal(again.payout, undefined);
        assert.deepEqual((await save('guard'))!.character, guardSave);
        assert.equal((await merchantRunFor('idle', await save('idle'), end))!.paid, null);
        assert.equal((await save('idle'))!.character.ryo, 100);

        // If the run forgets it paid, the receipt on the save still stops a second payment,
        // even after the player has levelled up.
        const paidRow = (await kv.get<MerchantRun>(MERCHANT_RUN_KEY))!;
        await kv.set(MERCHANT_RUN_KEY, { ...paidRow, paid: {} });
        await kv.set('save:guard', { ...(await save('guard'))!, character: { ...guardSave, level: 80 } });
        const retried = (await merchantRunFor('guard', await save('guard'), end + 2_000))!;
        assert.deepEqual(retried.paid, guardPaid, 'the receipt says what was handed over');
        assert.equal((await save('guard'))!.character.ryo, guardSave.ryo);
        assert.deepEqual(held((await save('guard'))!.character), held(guardSave));
    });

    it('hands out only real resources that stack, under their catalog names', () => {
        for (const [itemId, name] of MERCHANT_RESOURCE_POOL) {
            assert.equal(ITEM_CATALOG[itemId]?.name, name, itemId);
            assert.equal(ITEM_CATALOG[itemId]?.stackable, true, `${itemId} is kept as a stack`);
        }
        for (const level of [30, 50, 65, 80]) for (let index = 0; index < 20; index += 1) {
            const { itemId, name } = merchantSchematic(`run-${index}`, 'guard', level)!;
            assert.equal(ITEM_CATALOG[itemId]?.name, name, itemId);
        }
    });

    it('credits the schematic to a full pack, once, when the resources no longer fit', async () => {
        const { run, t0, sector } = await started();
        await player('guard', GUARDS, sector, 50);
        const full = Array.from({ length: ITEM_STACK_KEY_CAP }, (_, index) => ({ itemId: `filler-${index}`, count: 1 }));
        const before = (await save('guard'))!;
        await kv.set('save:guard', { ...before, character: { ...before.character, itemStacks: full } });
        const row = (await kv.get<MerchantRun>(MERCHANT_RUN_KEY))!;
        await kv.set(MERCHANT_RUN_KEY, { ...row, score: { guard: 2 } });
        const end = t0 + 40 * HOP;
        const schematic = merchantSchematic(run.id, 'guard', 50)!;
        assert.deepEqual((await merchantRunFor('guard', await save('guard'), end))!.paid!.items, [schematic, ...eventMedallion('world', run.id, 'guard')]);
        await merchantRunFor('guard', await save('guard'), end + 1_000);
        const after = (await save('guard'))!.character;
        assert.equal(heldUnits(after, schematic.itemId), 1, 'held once, as a loose copy until a stack is free');
        assert.deepEqual(after.itemStacks, full, 'nothing else was pushed out');
    });

    it('starts a run by the calendar once, for the villages whose turn it is', async () => {
        resetMerchantCalendarForTests();
        const due = dayFirst(400);
        const on = {} as NodeJS.ProcessEnv;
        assert.equal(await startScheduledMerchantRun(due.at - 1, on), null, 'not before its hour');
        assert.equal(await startScheduledMerchantRun(due.at + 60_000, { DISABLE_SCHEDULED_JOBS: '1' } as NodeJS.ProcessEnv), null, 'off where scheduled jobs are off');
        assert.equal(await readMerchantRun(due.at + 60_000), null);

        const run = (await startScheduledMerchantRun(due.at + 60_000, on))!;
        assert.deepEqual([run.guardVillage, run.raidVillage, run.slot, run.status], [due.guardVillage, due.raidVillage, due.slot, 'travelling']);
        assert.equal(run.destination, VILLAGE_OUTSKIRTS[due.guardVillage]);
        const heralds = async (village: string) => JSON.stringify(await kv.get(`chat:village:${village.toLowerCase().replace(/ /g, '-')}`)).match(/A merchant is on the road/g)?.length ?? 0;
        assert.equal(await heralds(due.guardVillage), 1);
        assert.equal(await heralds(due.raidVillage), 1);

        // Asked again, by this server or one that has just started, it does not start a second.
        assert.equal(await startScheduledMerchantRun(due.at + 120_000, on), null);
        resetMerchantCalendarForTests();
        assert.equal(await startScheduledMerchantRun(due.at + 120_000, on), null);
        assert.equal((await readMerchantRun(due.at + 120_000))!.id, run.id);
        // Nor after it is stopped, nor after a run started by hand in its place.
        assert.equal(await stopMerchantRun(due.at + 130_000), true);
        resetMerchantCalendarForTests();
        assert.equal(await startScheduledMerchantRun(due.at + 140_000, on), null);
        const byHand = await startMerchantRun({ guardVillage: GUARDS, raidVillage: RAIDERS, hopMs: HOP }, due.at + 150_000);
        assert.equal(byHand.ok && byHand.run.slot, due.slot, 'a run started by hand keeps the calendar\'s place');
        assert.equal(await stopMerchantRun(due.at + 160_000), true);
        resetMerchantCalendarForTests();
        assert.equal(await startScheduledMerchantRun(due.at + 170_000, on), null);
    });

    it('sends the day\'s second merchant only once the first is home, and pays anyone the first still owes', async () => {
        resetMerchantCalendarForTests();
        const first = dayFirst(1_200), second = merchantScheduleFor(first.slot + 1);
        const on = {} as NodeJS.ProcessEnv;
        assert.equal(new Set([first.guardVillage, first.raidVillage, second.guardVillage, second.raidVillage]).size, 4);

        // Nobody was on at the first's hour: he sets out late, and is still out when the second's hour comes.
        const late = second.at - 30_000;
        const one = (await startScheduledMerchantRun(late, on))!;
        assert.equal(one.slot, first.slot);
        assert.equal(await startScheduledMerchantRun(second.at + 1_000, on), null, 'two merchants are never out at once');
        assert.equal((await readMerchantRun(second.at + 1_000))!.id, one.id);

        // A guard of the first run who never looks at it again after it ends.
        await player('absent', first.guardVillage, merchantSector(one), 40);
        const row = (await kv.get<MerchantRun>(MERCHANT_RUN_KEY))!;
        await kv.set(MERCHANT_RUN_KEY, { ...row, score: { absent: 2 } });

        const home = second.at + 40 * 60_000;
        const ended = (await readMerchantRun(home))!;
        assert.equal(ended.status, 'arrived');
        const share = ended.cargo / MERCHANT_START_CARGO;
        assert.ok(share > 0);
        const two = (await startScheduledMerchantRun(home, on))!;
        assert.deepEqual([two.slot, two.guardVillage, two.raidVillage, two.status], [second.slot, second.guardVillage, second.raidVillage, 'travelling']);
        assert.notEqual(two.id, one.id);
        const absent = (await save('absent'))!.character;
        assert.equal(absent.ryo, 100 + Math.round(merchantRunFullPay(40) * share), 'paid before the second run took the row');
        assert.equal(absent.boneCharms, Math.max(1, Math.round(MERCHANT_GUARD_CHARMS * share)));
        assert.ok((absent.itemStacks as unknown[]).length > 0);

        // Neither starts again that day.
        resetMerchantCalendarForTests();
        assert.equal(await startScheduledMerchantRun(home + 60_000, on), null);
        assert.equal(await stopMerchantRun(home + 61_000), true);
        resetMerchantCalendarForTests();
        assert.equal(await startScheduledMerchantRun(home + 62_000, on), null);
    });

    it('lets a run started by hand finish before the calendar starts its own', async () => {
        resetMerchantCalendarForTests();
        const due = dayFirst(800);
        const on = {} as NodeJS.ProcessEnv;
        const byHand = await startMerchantRun({ guardVillage: GUARDS, raidVillage: RAIDERS, hopMs: HOP }, due.at - 30_000);
        assert.equal(byHand.ok, true);
        assert.equal(await startScheduledMerchantRun(due.at + 1_000, on), null, 'he is still on the road');
        const later = due.at + 40 * HOP;
        assert.notEqual((await readMerchantRun(later))!.status, 'travelling');
        assert.equal((await startScheduledMerchantRun(later, on))?.slot, due.slot);
    });
});
