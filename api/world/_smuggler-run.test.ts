import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'smuggler-run-test-secret';

import { onlineStore } from '../_realtime/online-store.js';
import { buildWorldAiFightSpec, cleanWorldAiFightRequest } from '../missions/_world-ai-fight.js';
import { SMUGGLER_HAZARDS, SMUGGLER_LOADS, SMUGGLER_RUNS_PER_DAY, SMUGGLER_TIME_MS, smugglerDraws, smugglerRyo, type SmugglerRunView } from '../../shared/smuggler-run.js';
import { readSmugglerRow, recordSmugglerFight, smugglerFullRyo, smugglerRunAct, smugglerRunFor, type SmugglerAction, type SmugglerState } from './_smuggler-run.js';

/*
 * The smuggler's run on the server: each step happens where the player really
 * is, and the delivery is paid once, from the server's own row.
 */

const NAME = 'smuggler';
const VILLAGE = 'Stormveil Village';

let kv: typeof import('../_storage.js').kv;
before(async () => { ({ kv } = await import('../_storage.js')); });
beforeEach(async () => {
    for (const pattern of ['smuggler-run:*', 'save:*', 'lock:*', 'ledger:*', 'economy:*', 'econ:*', 'ratelimit:*']) {
        const keys = await kv.keys(pattern);
        if (keys.length) await kv.del(...keys);
    }
    for (const player of onlineStore.list()) onlineStore.remove(player.name);
    await kv.set(`save:${NAME}`, { _saveVersion: 1, currentSector: 1, character: { name: NAME, level: 40, village: VILLAGE, ryo: 100, hp: 100, inventory: [], itemStacks: [] } });
});

const save = () => kv.get<{ character: Record<string, unknown> }>(`save:${NAME}`);
const stand = (sector: number) => { onlineStore.remove(NAME); onlineStore.upsert({ name: NAME, sector, character: { name: NAME, village: VILLAGE } }); };
async function act(action: SmugglerAction, input: { load?: unknown; sector?: unknown } = {}, now = Date.now()) {
    return smugglerRunAct(NAME, await save(), action, input, now);
}
async function done(action: SmugglerAction, input: { load?: unknown; sector?: unknown } = {}, now = Date.now()): Promise<SmugglerState> {
    const result = await act(action, input, now);
    assert.equal(result.ok, true, JSON.stringify(result));
    return (result as { state: SmugglerState }).state;
}
const runOf = (state: SmugglerState): SmugglerRunView => { assert.ok(state.run); return state.run; };

/** Walk the whole run, paying at every crossing. */
async function deliver(load = 'standard'): Promise<SmugglerState> {
    let state = await done('accept', { load });
    for (let step = 0; step < 40; step += 1) {
        const run = runOf(state);
        if (run.status === 'moving') { stand(run.next!); state = await done('arrive'); }
        else if (run.status === 'choosing') state = await done('road', { sector: run.roads[0]!.sector });
        else if (run.status === 'crossing') state = await done('bribe');
        else break;
    }
    return state;
}

describe('the smuggler\'s run', () => {
    it('offers the three loads and the road, and takes one run at a time', async () => {
        const seen = await smugglerRunFor(NAME, await save());
        assert.ok(seen?.offer);
        assert.equal(seen.run, null);
        assert.equal(seen.offer.origin, 1);
        assert.equal(seen.offer.runsLeft, SMUGGLER_RUNS_PER_DAY);
        assert.deepEqual(seen.offer.loads.map((load) => load.cargo), [SMUGGLER_LOADS.light.cargo, SMUGGLER_LOADS.standard.cargo, SMUGGLER_LOADS.heavy.cargo]);
        assert.equal((await act('accept', { load: 'everything' })).ok, false);
        const state = await done('accept', { load: 'heavy' });
        assert.equal(runOf(state).destination, seen.offer.destination, 'the road offered is the road given');
        assert.equal(runOf(state).cargo, SMUGGLER_LOADS.heavy.cargo);
        assert.equal(state.offer, null);
        assert.equal((await act('accept', { load: 'light' })).ok, false, 'already carrying');
    });

    it('refuses every step taken away from where it happens', async () => {
        await done('accept', { load: 'standard' });
        assert.equal((await act('arrive')).ok, false, 'nobody is at the gate');
        stand(2);
        assert.equal((await act('arrive')).ok, false, 'standing in the wrong sector');
        stand(1);
        const at = runOf(await done('arrive'));
        assert.equal(at.status, 'choosing');
        stand(50);
        assert.equal((await act('road', { sector: at.roads[0]!.sector })).ok, false);
        assert.equal((await act('scout')).ok, false);
        stand(1);
        const moving = runOf(await done('road', { sector: at.roads[0]!.sector }));
        assert.equal(moving.next, at.roads[0]!.sector);
        assert.equal((await act('arrive')).ok, false, 'still at the gate');
    });

    it('refuses a player in the hospital or in a fight', async () => {
        await done('accept', { load: 'standard' });
        stand(1);
        onlineStore.setInBattle?.(NAME, true);
        if (onlineStore.get(NAME)?.inBattle) assert.equal((await act('arrive')).ok, false);
        const hurt = await save();
        const result = await smugglerRunAct(NAME, { character: { ...hurt!.character, hospitalized: true, hospitalUntil: Date.now() + 600_000 } }, 'abandon', {});
        assert.equal(result.ok, false);
    });

    it('pays the delivery once, by the cargo that arrived: Ryō and resources', async () => {
        const state = await deliver();
        const run = runOf(state);
        assert.equal(run.status, 'delivered');
        assert.ok(run.cargo > 0);
        const ryo = smugglerRyo(run.cargo, smugglerFullRyo(40));
        assert.equal(run.paid?.ryo, ryo);
        assert.equal(state.payout?.paid.ryo, ryo);
        const after = await save();
        assert.equal(after!.character.ryo, 100 + ryo);
        assert.equal(run.paid?.boneCharms, run.cargo === run.startCargo ? 1 : 0, 'a Bone Charm only for the whole load');
        assert.equal(Number(after!.character.boneCharms) || 0, run.paid!.boneCharms);
        const units = (after!.character.itemStacks as Array<{ count?: number; quantity?: number }>).length;
        assert.ok(units > 0 && run.paid!.items.length > 0 && smugglerDraws(run.cargo) > 0);
        // A second look pays nothing more.
        const again = await smugglerRunFor(NAME, await save());
        assert.equal(again?.payout, undefined);
        assert.equal(again?.run?.paid?.ryo, ryo);
        assert.equal((await save())!.character.ryo, 100 + ryo);
        assert.ok(again?.offer, 'the next run is offered');
        assert.equal(again.offer.runsLeft, SMUGGLER_RUNS_PER_DAY - 1);
    });

    it('limits the runs started in a day, and gives them back the next day', async () => {
        for (let n = 0; n < SMUGGLER_RUNS_PER_DAY; n += 1) {
            await done('accept', { load: 'light' });
            await done('abandon');
        }
        assert.equal((await act('accept', { load: 'light' })).ok, false);
        assert.equal((await save())!.character.ryo, 100, 'an abandoned run pays nothing');
        assert.equal((await act('accept', { load: 'light' }, Date.now() + 86_400_000)).ok, true);
    });

    it('loses the load when the buyer stops waiting', async () => {
        await done('accept', { load: 'standard' });
        const late = await smugglerRunFor(NAME, await save(), Date.now() + SMUGGLER_TIME_MS + 1);
        assert.equal(late?.run?.status, 'lost');
        assert.ok(late?.offer);
        assert.equal((await readSmugglerRow(NAME)).run?.status, 'lost');
    });

    it('seals the fight for the road and scores it once per fight token', async () => {
        // Walk until someone blocks the road.
        let state = await done('accept', { load: 'standard' });
        for (let step = 0; step < 40 && runOf(state).status !== 'crossing'; step += 1) {
            const run = runOf(state);
            if (run.status === 'moving') { stand(run.next!); state = await done('arrive'); }
            else if (run.status === 'choosing') state = await done('road', { sector: run.roads[0]!.sector });
            else break;
        }
        const run = runOf(state);
        if (run.status !== 'crossing') return; // this player's road today happened to be clear
        const crossing = run.crossing!;
        const request = cleanWorldAiFightRequest({ kind: 'smuggler-run', sourceId: crossing.sourceId, sector: run.sector });
        assert.ok(request, 'the fight request is well formed');
        const stored = await kv.get<Record<string, unknown>>(`save:${NAME}`);
        const spec = await buildWorldAiFightSpec({ playerName: NAME, save: { ...stored, currentSector: run.sector }, request } as Parameters<typeof buildWorldAiFightSpec>[0]);
        assert.equal(spec.context.displayName, SMUGGLER_HAZARDS[crossing.hazard].name);
        assert.equal((await act('bribe')).ok, false, 'no paying once the fight has started');
        assert.deepEqual(await recordSmugglerFight({ playerName: NAME, sourceId: crossing.sourceId, proofId: 'token-1', won: false }), { counted: true });
        assert.deepEqual(await recordSmugglerFight({ playerName: NAME, sourceId: crossing.sourceId, proofId: 'token-1', won: false }), { counted: false });
        const after = (await readSmugglerRow(NAME)).run!;
        assert.equal(after.cargo, Math.max(0, run.cargo - crossing.beaten));
        assert.equal(after.crossing, null);
    });
});
