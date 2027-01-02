import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'infiltration-test-secret';

import { onlineStore } from '../_realtime/online-store.js';
import { buildWorldAiFightSpec, cleanWorldAiFightRequest } from '../missions/_world-ai-fight.js';
import { INFIL_JOBS_PER_DAY, INFIL_TIME_MS, infilFightSource, infilLayout, infilRyo, type Infiltration } from '../../shared/infiltration.js';
import { infilGhostRoute } from '../../shared/infiltration-solver.js';
import { infilFullRyo, infiltrationAct, infiltrationFor, readInfiltrationRow, recordInfilFight, type InfilAction, type InfiltrationState } from './_infiltration.js';

/*
 * The infiltration on the server: every step is taken from the storehouse's
 * sector and played from the server's own row, and the job is paid once.
 */

const NAME = 'sneak';
const VILLAGE = 'Stormveil Village';

let kv: typeof import('../_storage.js').kv;
before(async () => { ({ kv } = await import('../_storage.js')); });
beforeEach(async () => {
    for (const pattern of ['infiltration:*', 'save:*', 'lock:*', 'ledger:*', 'economy:*', 'econ:*', 'ratelimit:*', 'world-ai-active:*']) {
        const keys = await kv.keys(pattern);
        if (keys.length) await kv.del(...keys);
    }
    for (const player of onlineStore.list()) onlineStore.remove(player.name);
    await kv.set(`save:${NAME}`, { _saveVersion: 1, currentSector: 1, character: { name: NAME, level: 40, village: VILLAGE, ryo: 100, hp: 100, inventory: [], itemStacks: [] } });
});

const save = () => kv.get<{ character: Record<string, unknown> }>(`save:${NAME}`);
const stand = (sector: number) => { onlineStore.remove(NAME); onlineStore.upsert({ name: NAME, sector, character: { name: NAME, village: VILLAGE } }); };
async function act(action: InfilAction, input: { dx?: number; dy?: number } = {}) { return infiltrationAct(NAME, await save(), action, input); }
async function done(action: InfilAction, input: { dx?: number; dy?: number } = {}): Promise<InfiltrationState> {
    const result = await act(action, input);
    assert.equal(result.ok, true, JSON.stringify(result));
    return (result as { state: InfiltrationState }).state;
}
const row = async (): Promise<Infiltration> => { const run = (await readInfiltrationRow(NAME)).run; assert.ok(run); return run; };
const put = async (change: (run: Infiltration) => Infiltration) => { const stored = await readInfiltrationRow(NAME); await kv.set(`infiltration:${NAME}`, { ...stored, run: change(stored.run!) }); };
const ryo = async () => Number((await save())!.character.ryo);

describe('the infiltration', () => {
    it('offers one job a day and one at a time', async () => {
        const seen = await infiltrationFor(NAME, await save());
        assert.equal(seen?.run, null);
        assert.equal(seen?.offer?.jobsLeft, INFIL_JOBS_PER_DAY);
        assert.equal(seen?.offer?.pay.ghost, infilRyo('ghost', false, infilFullRyo(40)));
        const state = await done('accept');
        assert.equal(state.run?.status, 'briefed');
        assert.equal(state.offer, null);
        assert.equal((await act('accept')).ok, false);
    });

    it('lets nobody in who is not standing at the storehouse', async () => {
        const { run } = await done('accept');
        assert.equal((await act('enter')).ok, false);
        stand(run!.sector === 1 ? 2 : 1);
        assert.equal((await act('enter')).ok, false);
        stand(run!.sector);
        assert.equal((await done('enter')).run?.status, 'inside');
        // A step sent from somewhere else is refused too.
        stand(run!.sector === 1 ? 2 : 1);
        assert.equal((await act('step', { dx: 0, dy: 0 })).ok, false);
    });

    it('plays an unseen job step by step and pays it once, at the best rate', async () => {
        const { run: briefed } = await done('accept');
        stand(briefed!.sector);
        await done('enter');
        const route = infilGhostRoute(await row());
        assert.ok(route);
        let state: InfiltrationState | null = null;
        for (const [dx, dy] of route) state = await done('step', { dx, dy });
        assert.equal(state?.run?.canExtract, true);
        assert.equal(state?.run?.spotted, 0);
        // The view never carries a sentry the player cannot see, nor the rounds.
        assert.equal(JSON.stringify(state).includes('"lanes"'), false);
        const out = await done('extract');
        assert.equal(out.run?.status, 'done');
        assert.equal(out.run?.rating, 'ghost');
        const pay = infilRyo('ghost', (await row()).hasBox, infilFullRyo(40));
        assert.equal(out.run?.paid?.ryo, pay);
        assert.equal((await save())?.character.boneCharms, 1, 'unseen pays one Bone Charm');
        assert.equal(await ryo(), 100 + pay);
        assert.ok(out.payout?.character);
        // Looking again pays nothing more.
        const again = await infiltrationFor(NAME, await save());
        assert.equal(again?.run?.paid?.ryo, pay);
        assert.equal(await ryo(), 100 + pay);
        assert.equal(again?.offer?.jobsLeft, INFIL_JOBS_PER_DAY - 1);
    });

    it('seals the fight with the sentry who caught the player, and a win costs the quiet pay', async () => {
        const { run: briefed } = await done('accept');
        stand(briefed!.sector);
        await done('enter');
        // Walk the player straight into the key-room sentry.
        await put((run) => ({ ...run, pos: run.guards[0]!.pos, guards: run.guards.map((guard) => guard.id === 0 ? guard : { ...guard, down: true }) }));
        const caught = await done('step', { dx: 0, dy: 0 });
        assert.equal(caught.run?.status, 'fight');
        const sourceId = caught.run!.fight!.sourceId;
        assert.equal(sourceId, infilFightSource(await row()));
        const spec = (sector: number, source: string) => (async () => buildWorldAiFightSpec({
            playerName: NAME, save: { ...(await save()), currentSector: sector } as never, request: cleanWorldAiFightRequest({ kind: 'infiltration', sourceId: source, sector })!,
        } as never))();
        const built = await spec(briefed!.sector, sourceId);
        assert.equal(built.context.kind, 'infiltration');
        assert.equal(built.context.displayName, 'The Key-room Sentry');
        await assert.rejects(spec(briefed!.sector, sourceId.replace(/:0$/, ':1')));
        await assert.rejects(spec(briefed!.sector === 1 ? 2 : 1, sourceId));
        assert.deepEqual(await recordInfilFight({ playerName: NAME, sourceId, proofId: 'token-a', won: true }), { counted: true });
        assert.deepEqual(await recordInfilFight({ playerName: NAME, sourceId, proofId: 'token-a', won: true }), { counted: false });
        const after = await row();
        assert.equal(after.status, 'inside');
        assert.equal(after.fights, 1);
        assert.equal(after.guards[0]!.down, true);
        await put((run) => ({ ...run, pos: infilLayout(run.id, run.key).exit, hasLedger: true }));
        const out = await done('extract');
        assert.equal(out.run?.rating, 'loud');
        assert.ok(!(await save())?.character.boneCharms, 'after a fight it pays none');
        assert.equal(await ryo(), 100 + infilRyo('loud', false, infilFullRyo(40)));
    });

    it('ends unpaid on a lost fight, a walk-away, or when the time runs out', async () => {
        const { run: briefed } = await done('accept');
        stand(briefed!.sector);
        await done('enter');
        await put((run) => ({ ...run, startedAt: run.startedAt - INFIL_TIME_MS, expiresAt: run.expiresAt - INFIL_TIME_MS }));
        const late = await infiltrationFor(NAME, await save());
        assert.equal(late?.run?.status, 'failed');
        assert.equal(late?.run?.paid, null);
        assert.equal(await ryo(), 100);
        assert.equal((await act('step', { dx: 0, dy: 0 })).ok, false);
        assert.equal((await act('abandon')).ok, false);
    });
});
