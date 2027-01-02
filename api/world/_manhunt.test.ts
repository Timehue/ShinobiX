import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'manhunt-test-secret';

import { onlineStore } from '../_realtime/online-store.js';
import { buildWorldAiFightSpec, cleanWorldAiFightRequest } from '../missions/_world-ai-fight.js';
import { MANHUNTS_PER_DAY, MANHUNT_OPENINGS, MANHUNT_STEP_MS, manhuntFightSource, manhuntIndex, manhuntRyo, type Manhunt } from '../../shared/manhunt.js';
import { manhuntAct, manhuntFor, manhuntFullRyo, readManhuntRow, recordManhuntFight, type ManhuntAction, type ManhuntState } from './_manhunt.js';

/*
 * The manhunt on the server: every step happens where the hunter really is,
 * the fight opens the way the hunt earned, and the catch is paid once.
 */

const NAME = 'hunter';
const VILLAGE = 'Stormveil Village';

let kv: typeof import('../_storage.js').kv;
before(async () => { ({ kv } = await import('../_storage.js')); });
beforeEach(async () => {
    for (const pattern of ['manhunt:*', 'save:*', 'lock:*', 'ledger:*', 'economy:*', 'econ:*', 'ratelimit:*', 'world-ai-active:*']) {
        const keys = await kv.keys(pattern);
        if (keys.length) await kv.del(...keys);
    }
    for (const player of onlineStore.list()) onlineStore.remove(player.name);
    await kv.set(`save:${NAME}`, { _saveVersion: 1, currentSector: 1, character: { name: NAME, level: 40, village: VILLAGE, ryo: 100, hp: 100, inventory: [], itemStacks: [] } });
});

const save = () => kv.get<{ character: Record<string, unknown> }>(`save:${NAME}`);
const stand = (sector: number) => { onlineStore.remove(NAME); onlineStore.upsert({ name: NAME, sector, character: { name: NAME, village: VILLAGE } }); };
async function act(action: ManhuntAction) { return manhuntAct(NAME, await save(), action); }
async function done(action: ManhuntAction): Promise<ManhuntState> {
    const result = await act(action);
    assert.equal(result.ok, true, JSON.stringify(result));
    return (result as { state: ManhuntState }).state;
}
const look = async () => { const state = await manhuntFor(NAME, await save()); assert.ok(state); return state; };
const row = async (): Promise<Manhunt> => { const hunt = (await readManhuntRow(NAME)).hunt; assert.ok(hunt); return hunt; };
/** Let time pass: everything in the hunt's row moves `ms` into the past. */
async function pass(ms: number) {
    const stored = await readManhuntRow(NAME);
    const hunt = stored.hunt!;
    await kv.set(`manhunt:${NAME}`, { ...stored, hunt: {
        ...hunt, times: hunt.times.map((time) => time - ms), startedAt: hunt.startedAt - ms,
        seen: hunt.seen ? { ...hunt.seen, since: hunt.seen.since - ms } : null,
        found: Object.fromEntries(Object.entries(hunt.found).map(([index, until]) => [index, until ? until - ms : 0])),
    } });
}
const fightSpec = async (sector: number, sourceId: string) => buildWorldAiFightSpec({
    playerName: NAME, save: { ...(await save()), currentSector: sector } as never, request: cleanWorldAiFightRequest({ kind: 'manhunt', sourceId, sector })!,
} as never);

describe('the manhunt', () => {
    it('offers one notice a day and one hunt at a time', async () => {
        const seen = await look();
        assert.equal(seen.hunt, null);
        assert.equal(seen.offer?.huntsLeft, MANHUNTS_PER_DAY);
        assert.equal(seen.offer?.pay.cornered, manhuntRyo('cornered', manhuntFullRyo(40)));
        const state = await done('accept');
        assert.equal(state.hunt?.status, 'hunting');
        assert.equal(state.hunt?.notice.length, 4);
        assert.equal(state.offer, null);
        assert.equal((await act('accept')).ok, false);
    });

    it('refuses a search from a player the server cannot place', async () => {
        await done('accept');
        const refused = await act('search');
        assert.equal(refused.ok, false);
        stand((await row()).path[0]!);
        const state = await done('search');
        assert.equal(state.hunt?.here?.kind, 'sign');
    });

    it('charges a search of the wrong sector with lost ground', async () => {
        await done('accept');
        const hunt = await row();
        stand(hunt.path[hunt.path.length - 1]!);
        const state = await done('search');
        assert.equal(state.hunt?.here?.kind, 'cold');
        assert.equal(state.hunt?.wrongReads, 1);
        assert.ok((await row()).times[3]! < hunt.times[3]!);
    });

    it('seals the fight from the hunt, corners him on a clean hunt, and pays the catch once', async () => {
        await done('accept');
        const hunt = await row();
        const here = hunt.path[manhuntIndex(hunt, Date.now())]!;
        const source = manhuntFightSource(hunt);
        stand(hunt.path[0]!);
        await assert.rejects(fightSpec(hunt.path[0]!, source), /not here|not where/i);
        stand(here);
        assert.equal((await look()).hunt?.here?.kind, 'target');
        const spec = await fightSpec(here, source);
        assert.equal(spec.context.kind, 'manhunt');
        assert.equal((await row()).opening, 'cornered');
        assert.equal((await recordManhuntFight({ playerName: NAME, sourceId: source, proofId: 'token-1', won: true })).counted, true);
        assert.equal((await recordManhuntFight({ playerName: NAME, sourceId: source, proofId: 'token-1', won: true })).counted, false);
        const paid = await look();
        assert.equal(paid.hunt?.status, 'caught');
        const ryo = manhuntRyo('cornered', manhuntFullRyo(40));
        assert.equal(paid.hunt?.paid?.ryo, ryo);
        assert.equal((await save())?.character.ryo, 100 + ryo);
        await look();
        assert.equal((await save())?.character.ryo, 100 + ryo, 'paid once');
        assert.equal((await save())?.character.boneCharms, 1, 'a clean catch pays one Bone Charm, once');
        assert.equal(paid.offer?.huntsLeft ?? (await look()).offer?.huntsLeft, MANHUNTS_PER_DAY - 1);
    });

    it('makes the fight an ambush when the hunter was there first, and it pays more', async () => {
        await done('accept');
        const hunt = await row();
        const ahead = manhuntIndex(hunt, Date.now()) + 1;
        stand(hunt.path[ahead - 1]!);
        const watched = await done('watch');
        assert.equal(watched.hunt?.shadow?.sector, hunt.path[ahead]);
        stand(hunt.path[ahead]!);
        assert.equal((await look()).hunt?.here?.kind, 'unsearched', 'he is not here yet');
        await pass(MANHUNT_STEP_MS + 1000);
        const seen = await look();
        assert.ok(seen.hunt?.here?.kind === 'target' && seen.hunt.here.opening === 'ambush');
        const spec = await fightSpec(hunt.path[ahead]!, manhuntFightSource(hunt));
        const clean = MANHUNT_OPENINGS.cornered.hpShare, ambush = MANHUNT_OPENINGS.ambush.hpShare;
        assert.ok(ambush < clean && Number(spec.profile.hp) > 0);
        await recordManhuntFight({ playerName: NAME, sourceId: manhuntFightSource(hunt), proofId: 'token-2', won: true });
        assert.equal((await look()).hunt?.paid?.ryo, manhuntRyo('ambush', manhuntFullRyo(40)));
    });

    it('lets him run after a lost fight, and loses him over the crossing', async () => {
        await done('accept');
        const hunt = await row();
        const here = hunt.path[manhuntIndex(hunt, Date.now())]!;
        stand(here);
        await fightSpec(here, manhuntFightSource(hunt));
        assert.equal((await recordManhuntFight({ playerName: NAME, sourceId: manhuntFightSource(hunt), proofId: 'token-3', won: false })).counted, true);
        const after = await row();
        assert.equal(after.losses, 1);
        assert.equal(after.status, 'hunting');
        await pass(hunt.path.length * MANHUNT_STEP_MS);
        const gone = await look();
        assert.equal(gone.hunt?.status, 'escaped');
        assert.equal(gone.hunt?.paid, null);
        assert.equal((await save())?.character.ryo, 100);
    });
});
