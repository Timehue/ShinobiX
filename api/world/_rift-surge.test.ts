import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'rift-surge-admin';
delete process.env.SESSION_SECRET;

/*
 * The rift surge through the real rift-quest endpoint: a rift taken at the
 * mouth, its verified close counted once, and the surge's own pay.
 */

type Json = Record<string, unknown>;
const START = Date.UTC(2026, 9, 20, 12, 0, 0);
const RUN = 'run-token-abcdef12';
const RIFT = 'rift-beast-warren';

let kv: typeof import('../_storage.js').kv;
let online: typeof import('../_realtime/online-store.js').onlineStore;
let surges: typeof import('./_rift-surge.js');
let rules: typeof import('../../shared/rift-surge.js');
let petVersion: number;
let handler: (req: never, res: never) => Promise<unknown>;

before(async () => {
    mock.timers.enable({ apis: ['Date'], now: START });
    ({ kv } = await import('../_storage.js'));
    ({ onlineStore: online } = await import('../_realtime/online-store.js'));
    ({ PET_BREEDING_MIGRATION_VERSION: petVersion } = await import('../pet/_owned-pet.js'));
    surges = await import('./_rift-surge.js');
    rules = await import('../../shared/rift-surge.js');
    handler = (await import('../sector/rift-quest.js')).default as unknown as typeof handler;
});
beforeEach(async () => {
    mock.timers.setTime(START);
    const keys = [...await kv.keys('*surger*'), ...await kv.keys(`*${'rift-surge'}*`)];
    if (keys.length) await kv.del(...keys);
});
after(() => { mock.timers.reset(); delete process.env.SHINOBIX_QA_MEMORY_KV; delete process.env.ADMIN_PASSWORD; });

async function seed(name: string, over: Json = {}) {
    await kv.set(`save:${name}`, {
        _saveVersion: 5, _saveAt: Date.now(), _regenAt: Date.now(),
        character: { name, level: 45, village: 'Leaf', pets: [], inventory: [], petBreedingMigrationVersion: petVersion,
            hp: 900, maxHp: 1000, chakra: 100, maxChakra: 100, stamina: 100, maxStamina: 100, ryo: 5_000, fateShards: 0, boneCharms: 0, ...over },
    });
}
const stand = (name: string, sector: number) => { online.remove(name); online.upsert({ name, sector, character: { name, village: 'Leaf' } } as never); };
const saved = async (name: string) => (await kv.get<{ character: Json; activeRiftQuestSeal?: Json }>(`save:${name}`))!;

async function call(name: string, body: Json): Promise<Json> {
    let out: Json = {};
    const res = { setHeader: () => res, status: () => res, json(payload: Json) { out = payload; return res; }, end: () => res };
    await handler({ method: 'POST', headers: { 'x-admin-password': 'rift-surge-admin' }, query: {}, body: { playerName: name, ...body }, socket: { remoteAddress: '127.0.0.1' } } as never, res as never);
    return out;
}
/** What the Hollow Gate writes when the boss of the accepted rift falls. */
async function bossFalls(name: string, conditionMet?: boolean, run = RUN) {
    const record = await saved(name), seal = record.activeRiftQuestSeal as { at: number };
    await kv.set(`save:${name}`, { ...record, activeRiftQuestSeal: { ...seal, runToken: run },
        character: { ...record.character, riftQuestBossReceipt: { riftId: RIFT, runToken: run, combatRunId: 'combat:run-0001', acceptedAt: seal.at, clearedAt: seal.at + 5_000,
            ...(conditionMet === undefined ? {} : { conditionId: 'bare', conditionMet }) } } });
}
async function open(over: Json = {}) { const started = await surges.startRiftSurge(over); assert.ok(started.ok); return started.surge; }

describe('a rift taken at the mouth', () => {
    it('is refused with no surge open, from another sector, and above the player\'s level', async () => {
        await seed('surger1');
        assert.equal((await call('surger1', { action: 'accept', riftId: RIFT, surge: true })).reason, 'surge-over');
        const surge = await open();
        assert.equal((await call('surger1', { action: 'accept', riftId: RIFT, surge: true })).reason, 'surge-elsewhere');
        stand('surger1', surge.sector);
        assert.equal((await call('surger1', { action: 'accept', riftId: 'rift-gate-heir', surge: true })).reason, 'level');
    });

    it('stands in the mouth\'s sector, ignores the wait, and seals what it will close', async () => {
        const cooldown = START + 3_600_000;
        await seed('surger2', { riftCooldownUntil: cooldown });
        const surge = await open();
        stand('surger2', surge.sector);
        assert.equal((await call('surger2', { action: 'accept', riftId: RIFT })).reason, 'cooldown');
        const taken = await call('surger2', { action: 'accept', riftId: RIFT, surge: true });
        assert.equal(taken.ok, true, JSON.stringify(taken));
        assert.equal((taken.activeRiftQuest as Json).targetSector, surge.sector);
        assert.ok(taken.character, 'the board needs the saved character back');
        assert.deepEqual((await saved('surger2')).activeRiftQuestSeal!.surge, { id: surge.id, points: 4 });

        // Closed: the rift pays as always, counts toward the mouth, and leaves the wait as it was.
        await bossFalls('surger2', true);
        const done = await call('surger2', { action: 'complete', riftId: RIFT });
        assert.equal(done.ok, true, JSON.stringify(done));
        assert.equal(done.surgeCounted, true);
        assert.equal((await saved('surger2')).character.riftCooldownUntil, cooldown);
        const after = (await surges.currentSurge())!;
        assert.equal(after.closed, 4 + rules.SURGE_CONDITION_POINTS);
        assert.deepEqual(after.parts.surger2, { points: 6, rifts: 1, kept: 1 });
        // Sent again, it adds nothing.
        await call('surger2', { action: 'complete', riftId: RIFT });
        assert.equal((await surges.currentSurge())!.closed, 6);
    });

    it('still pays its own report when the surge ended first, and counts for nothing there', async () => {
        await seed('surger3');
        const surge = await open({ openMs: 60_000 });
        stand('surger3', surge.sector);
        assert.equal((await call('surger3', { action: 'accept', riftId: RIFT, surge: true })).ok, true);
        await bossFalls('surger3');
        mock.timers.setTime(START + 61_000);
        const done = await call('surger3', { action: 'complete', riftId: RIFT });
        assert.deepEqual([done.ok, done.surgeCounted], [true, false]);
        assert.ok(Number(done.ryo) > 0);
    });

    it('leaves a giver\'s rift as it was: its own sector, and the wait after it', async () => {
        await seed('surger4');
        await open();
        assert.equal((await call('surger4', { action: 'accept', riftId: RIFT })).ok, true);
        assert.equal((await saved('surger4')).activeRiftQuestSeal!.surge, undefined);
        await bossFalls('surger4');
        const done = await call('surger4', { action: 'complete', riftId: RIFT });
        assert.equal('surgeCounted' in done, false);
        assert.ok(Number((await saved('surger4')).character.riftCooldownUntil) > Date.now());
        assert.equal((await surges.currentSurge())!.closed, 0);
    });
});

describe('the surge', () => {
    it('pays each player who closed a rift once, whether they look or the next surge begins', async () => {
        await seed('surger5'); await seed('surger6');
        const surge = await open({ needed: 8 });
        for (const [n, name] of ['surger5', 'surger6'].entries()) {
            stand(name, surge.sector);
            await call(name, { action: 'accept', riftId: RIFT, surge: true });
            await bossFalls(name, undefined, `run-token-000000${n}`);
            await call(name, { action: 'complete', riftId: RIFT });
        }
        assert.equal((await surges.currentSurge())!.status, 'shut');
        const before = Number((await saved('surger5')).character.ryo);
        const first = await surges.riftSurgeFor('surger5', await saved('surger5'));
        assert.ok(first!.payout && first!.payout.paid.ryo > 0);
        assert.equal(Number((await saved('surger5')).character.ryo), before + first!.payout!.paid.ryo);
        const again = await surges.riftSurgeFor('surger5', await saved('surger5'));
        assert.equal(again!.payout, undefined);
        assert.deepEqual(again!.surge!.paid, first!.payout!.paid);
        // The second player never looked: opening the next surge pays them first.
        const owed = Number((await saved('surger6')).character.ryo);
        await open();
        assert.ok(Number((await saved('surger6')).character.ryo) > owed);
    });

    it('offers only rifts in reach, the hardest first, and one mouth at a time', async () => {
        await seed('surger7');
        await open();
        assert.equal((await surges.startRiftSurge()).ok, false);
        const state = (await surges.riftSurgeFor('surger7', await saved('surger7')))!.surge!;
        assert.deepEqual(state.rifts.map((rift) => [rift.id, rift.points]), [[RIFT, 4], ['rift-hollow-stalker', 2], ['rift-legacy-echo', 1]]);
        assert.equal(await surges.stopRiftSurge(), true);
        assert.equal((await surges.riftSurgeFor('surger7', await saved('surger7')))!.surge!.status, 'stopped');
    });
});
