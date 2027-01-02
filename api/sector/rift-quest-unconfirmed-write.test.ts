import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import type { KvCasOp } from '../_storage.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'rift-quest-unconfirmed-admin';
delete process.env.SESSION_SECRET;

/*
 * The reward, daily slot, cached seal and optional Legacy progress share a
 * transaction. A failure before the write must leave all four available.
 * A lost acknowledgement after it must leave the reward paid exactly once.
 */

type Json = Record<string, unknown>;
type Out = { statusCode: number; body?: Json };
type Many = (ops: readonly KvCasOp[]) => Promise<boolean>;

const FIXED_NOW = Date.UTC(2026, 9, 20, 12, 0, 0);
const PREFIX = 'riftunconf';
const RIFT_ID = 'rift-legacy-echo';
const RUN_TOKEN = 'run-token-abcdef12';

let kv: typeof import('../_storage.js').kv;
let handler: (req: never, res: never) => Promise<unknown>;
let WORLD_GEO_VERSION: number;
let PET_BREEDING_MIGRATION_VERSION: number;

before(async () => {
    mock.timers.enable({ apis: ['Date'], now: FIXED_NOW });
    ({ kv } = await import('../_storage.js'));
    ({ WORLD_GEO_VERSION } = await import('../../shared/sector-geo.js'));
    ({ PET_BREEDING_MIGRATION_VERSION } = await import('../pet/_owned-pet.js'));
    handler = (await import('./rift-quest.js')).default as unknown as typeof handler;
});

async function cleanup() {
    for (const pattern of [`*${PREFIX}*`]) {
        const keys = await kv.keys(pattern);
        if (keys.length) await kv.del(...keys);
    }
}
beforeEach(cleanup);
after(async () => {
    await cleanup();
    mock.timers.reset();
    delete process.env.SHINOBIX_QA_MEMORY_KV;
    delete process.env.ADMIN_PASSWORD;
});

const questKey = (name: string) => `rift-quest:${name}`;
const countKey = (name: string) => `rift-quest-count:${name}:${new Date().toISOString().slice(0, 10)}`;

async function seed(name: string) {
    const at = FIXED_NOW - 60_000;
    const seal = { id: RIFT_ID, targetSector: 12, baseline: 0, at, geoV: WORLD_GEO_VERSION, runToken: RUN_TOKEN };
    await kv.set(`save:${name}`, {
        _saveVersion: 5,
        _saveAt: FIXED_NOW,
        _regenAt: FIXED_NOW,
        activeRiftQuestSeal: seal,
        character: {
            name, level: 40, village: 'Leaf', pets: [], inventory: [], petBreedingMigrationVersion: PET_BREEDING_MIGRATION_VERSION,
            hp: 900, maxHp: 1000, chakra: 100, maxChakra: 100, stamina: 100, maxStamina: 100,
            ryo: 5_000, fateShards: 0, boneCharms: 0,
            activeRiftQuest: { id: RIFT_ID, targetSector: 12, stage: 'travel', baseline: 0, bossName: 'The Unremembered' },
            riftQuestBossReceipt: { riftId: RIFT_ID, runToken: RUN_TOKEN, combatRunId: 'combat:run-0001', acceptedAt: at, clearedAt: at + 5_000 },
        },
    });
    await kv.set(questKey(name), seal, { ex: 7 * 24 * 60 * 60 });
    return seal;
}

async function complete(name: string, action = 'complete', expectedQuest?: Json): Promise<Out> {
    const out: Out = { statusCode: 200 };
    const res = {
        setHeader: () => res,
        status(code: number) { out.statusCode = code; return res; },
        json(payload: Json) { out.body = payload; return res; },
        end: () => res,
    };
    await handler({
        method: 'POST',
        body: { action, playerName: name, riftId: RIFT_ID, expectedQuest },
        query: {},
        headers: { 'content-type': 'application/json', 'x-admin-password': process.env.ADMIN_PASSWORD, 'x-forwarded-for': '127.0.0.95' },
        socket: { remoteAddress: '127.0.0.95' },
    } as never, res as never);
    return out;
}

const ryoOf = async (name: string) => ((await kv.get<{ character: { ryo: number } }>(`save:${name}`))!.character.ryo);
const writesSave = (ops: readonly KvCasOp[], name: string) => ops.some(op => op.key === `save:${name}`);

describe('the rift Veil', { concurrency: false }, () => {
    it('is paid once by closing the quest, with the run over', async () => {
        const name = `${PREFIX}veil`;
        await seed(name);
        const save = (await kv.get<{ character: Json }>(`save:${name}`))!;
        await kv.set(`save:${name}`, { ...save, character: { ...save.character, itemStacks: [{ itemId: 'veil-of-the-hollow', count: 2 }] } });

        const paid = await complete(name);
        assert.equal(paid.body?.ok, true, JSON.stringify(paid.body));
        assert.equal(paid.body?.veils, 1);
        assert.deepEqual(paid.body?.itemStacks, [{ itemId: 'veil-of-the-hollow', count: 3 }]);
        const stored = (await kv.get<{ character: Json; _saveVersion: number }>(`save:${name}`))!;
        assert.deepEqual(stored.character.itemStacks, [{ itemId: 'veil-of-the-hollow', count: 3 }]);
        assert.deepEqual((paid.body?.character as Json).itemStacks, stored.character.itemStacks, 'the reply carries the committed save');
        assert.equal(paid.body?._saveVersion, stored._saveVersion);

        const replay = await complete(name);
        assert.equal(replay.body?.ok, false);
        assert.equal(replay.body?.reason, 'none');
        assert.deepEqual((replay.body?.character as Json).itemStacks, stored.character.itemStacks, 'a retry after a lost reply can adopt the payout');
        assert.equal(replay.body?._saveVersion, stored._saveVersion);
        assert.deepEqual((await kv.get<{ character: Json }>(`save:${name}`))!.character.itemStacks, stored.character.itemStacks);
    });

    it('keeps a Veil from a closed Rift as a loose copy when the stack is full', async () => {
        const name = `${PREFIX}veilmax`;
        const itemId = 'veil-of-the-hollow';
        await seed(name);
        const save = (await kv.get<{ character: Json }>(`save:${name}`))!;
        const itemStacks = [{ itemId, count: 9999 }];
        await kv.set(`save:${name}`, { ...save, character: { ...save.character, inventory: ['map'], itemStacks } });

        const paid = await complete(name);
        assert.equal(paid.body?.ok, true, JSON.stringify(paid.body));
        assert.deepEqual(paid.body?.itemStacks, itemStacks);
        assert.deepEqual((paid.body?.character as Json).inventory, ['map', itemId]);
        const replay = await complete(name);
        assert.equal(replay.body?.reason, 'none');
        assert.deepEqual((replay.body?.character as Json).inventory, ['map', itemId]);
        assert.equal(replay.body?._saveVersion, paid.body?._saveVersion);
    });

    it('clears a receipt whose seal is gone, so the claim does not repeat on every load', async () => {
        const name = `${PREFIX}orphan`;
        await seed(name);
        const save = (await kv.get<{ character: Json }>(`save:${name}`))!;
        await kv.set(`save:${name}`, { ...save, activeRiftQuestSeal: null, character: { ...save.character, activeRiftQuest: null } });
        await kv.del(questKey(name));

        const out = await complete(name);
        assert.equal(out.body?.reason, 'none');
        assert.equal((await kv.get<{ character: Json }>(`save:${name}`))!.character.riftQuestBossReceipt, null);
        assert.equal((out.body?.character as Json).riftQuestBossReceipt, null);
    });

    it('waits for the run to end, because settling an open run claws uncredited items back', async () => {
        const name = `${PREFIX}open`;
        await seed(name);
        const save = (await kv.get<{ character: Json }>(`save:${name}`))!;
        await kv.set(`save:${name}`, { ...save, character: { ...save.character, hollowGateRun: { runToken: RUN_TOKEN, floor: 1 } } });

        const refused = await complete(name);
        assert.equal(refused.body?.ok, false);
        assert.equal(refused.body?.reason, 'run-open');
        assert.equal(await ryoOf(name), 5_000, 'nothing was paid');
        assert.ok(await kv.get(questKey(name)), 'the seal survives for the claim after the run');
        assert.ok(!(await kv.get<number>(countKey(name))), 'no daily slot was taken');
    });
});

describe('rift-quest complete and a save write that cannot be confirmed', { concurrency: false }, () => {
    it('a failed write preserves the KV seal and daily slot so the retry is a fresh claim', async t => {
        const name = `${PREFIX}failed`;
        const seal = await seed(name);
        const original = kv.compareSetMany!.bind(kv) as Many;
        let armed = true;
        t.mock.method(kv as unknown as { compareSetMany: Many }, 'compareSetMany', async (ops: readonly KvCasOp[]) => {
            if (armed && writesSave(ops, name)) { armed = false; throw new Error('socket hang up'); }
            return original(ops);
        });

        const failed = await complete(name);
        assert.equal(failed.statusCode, 500);
        assert.equal(await ryoOf(name), 5_000, 'nothing was paid');
        assert.deepEqual(await kv.get(questKey(name)), seal, 'the single-use KV seal remains available');
        assert.ok(!(await kv.get<number>(countKey(name))), 'the daily slot remains available');

        const retry = await complete(name);
        assert.equal(retry.body?.ok, true, JSON.stringify(retry.body));
        assert.ok((await ryoOf(name)) > 5_000);
        assert.equal(await kv.get<number>(countKey(name)), 1, 'one paid clear, one slot');
    });

    it('a write that landed but cannot be read back keeps the seal burned, so the rift never pays twice', async t => {
        const name = `${PREFIX}landed`;
        await seed(name);
        const originalMany = kv.compareSetMany!.bind(kv) as Many;
        const originalGet = kv.get.bind(kv);
        let armed = true;
        let unreadable = false;
        t.mock.method(kv as unknown as { compareSetMany: Many }, 'compareSetMany', async (ops: readonly KvCasOp[]) => {
            const landed = await originalMany(ops);
            if (armed && writesSave(ops, name)) { armed = false; unreadable = true; throw new Error('ack lost'); }
            return landed;
        });
        // The commit's own read-back of the save fails once, so the write stays unconfirmed.
        t.mock.method(kv, 'get', async (key: string) => {
            if (unreadable && key === `save:${name}`) { unreadable = false; throw new Error('read-back down'); }
            return originalGet(key);
        });

        const first = await complete(name);
        assert.equal(first.statusCode, 500);
        const paid = await ryoOf(name);
        assert.ok(paid > 5_000, 'the write did land');
        assert.equal(await kv.get(questKey(name)), null, 'the KV seal stays burned');
        assert.equal(await kv.get<number>(countKey(name)), 1, 'the daily slot stays spent');

        const retry = await complete(name);
        assert.equal(retry.body?.ok, false);
        assert.equal(await ryoOf(name), paid, 'no second payout');
    });
});

describe('accepting a rift', { concurrency: false }, () => {
    async function accept(name: string): Promise<Out> {
        const out: Out = { statusCode: 200 };
        const res = {
            setHeader: () => res,
            status(code: number) { out.statusCode = code; return res; },
            json(payload: Json) { out.body = payload; return res; },
            end: () => res,
        };
        await handler({
            method: 'POST',
            body: { action: 'accept', playerName: name, riftId: RIFT_ID },
            query: {},
            headers: { 'content-type': 'application/json', 'x-admin-password': process.env.ADMIN_PASSWORD, 'x-forwarded-for': '127.0.0.96' },
            socket: { remoteAddress: '127.0.0.96' },
        } as never, res as never);
        return out;
    }
    async function seedFree(name: string) {
        await kv.set(`save:${name}`, { _saveVersion: 1, _saveAt: FIXED_NOW, _regenAt: FIXED_NOW, character: {
            name, level: 40, village: 'Leaf', pets: [], inventory: [], petBreedingMigrationVersion: PET_BREEDING_MIGRATION_VERSION,
            hp: 1000, maxHp: 1000, chakra: 100, maxChakra: 100, stamina: 100, maxStamina: 100, ryo: 5_000,
        } });
    }

    it('is refused once today\'s claim cap is reached, so no boss reward is stranded until midnight', async () => {
        const name = `${PREFIX}capped`;
        await seedFree(name);
        await kv.set(countKey(name), 3, { ex: 60 * 60 });
        const refused = await accept(name);
        assert.equal(refused.body?.ok, false);
        assert.equal(refused.body?.reason, 'daily-cap');
        assert.equal(await kv.get(questKey(name)), null, 'no seal is minted');
        assert.equal(((await kv.get<{ character: Json }>(`save:${name}`))!.character).activeRiftQuest, undefined);
    });

    it('is still offered below the cap', async () => {
        const name = `${PREFIX}open`;
        await seedFree(name);
        await kv.set(countKey(name), 2, { ex: 60 * 60 });
        const accepted = await accept(name);
        assert.equal(accepted.body?.ok, true, JSON.stringify(accepted.body));
    });
});

describe('Rift quest transaction boundaries', () => {
    it('keeps a cache-only quest if the daily slot or payout cannot be written', async t => {
        const name = PREFIX + 'slot';
        const seal = await seed(name);
        const save = (await kv.get<Json>('save:' + name))!;
        delete save.activeRiftQuestSeal;
        await kv.set('save:' + name, save);
        const original = kv.compareSetMany!.bind(kv) as Many;
        const count = kv.incr.bind(kv);
        const unavailable = () => { throw new Error('simulated daily counter outage'); };
        const failCount = t.mock.method(kv, 'incr', async (key: string, opts?: Parameters<typeof kv.incr>[1]) =>
            key === countKey(name) ? unavailable() : count(key, opts));
        const failBatch = t.mock.method(kv as unknown as { compareSetMany: Many }, 'compareSetMany', async (ops: readonly KvCasOp[]) =>
            ops.some(op => op.key === countKey(name)) ? unavailable() : original(ops));
        assert.equal((await complete(name)).statusCode, 500);
        assert.deepEqual(await kv.get(questKey(name)), seal);
        assert.equal(await kv.get(countKey(name)), null);
        assert.equal(await ryoOf(name), 5_000);
        failCount.mock.restore();
        failBatch.mock.restore();
        assert.equal((await complete(name)).body?.ok, true);
        assert.equal(await kv.get(countKey(name)), 1);
        assert.equal(await kv.get(questKey(name)), null);
    });

    it('does not discard another Rift or a boss win that arrived after the departure prompt', async () => {
        const name = PREFIX + 'changed';
        const current = await seed(name);
        const saveKey = 'save:' + name;
        const original = (await kv.get<{ character: Json }>(saveKey))!;
        const view = original.character.activeRiftQuest as Json;
        const pending = await complete(name, 'abandon', view);
        assert.equal(pending.body?.reason, 'changed');
        assert.equal((await complete(name, 'abandon')).body?.reason, 'changed', 'a prior client also keeps its pending win');
        assert.deepEqual(await kv.get(saveKey), original);
        const open = { ...original, character: { ...original.character, riftQuestBossReceipt: null } };
        const entering = { ...open, character: { ...open.character, hollowGateRun: { runToken: RUN_TOKEN } } };
        await kv.set(saveKey, entering);
        assert.equal((await complete(name, 'abandon', view)).body?.reason, 'changed');
        assert.deepEqual(await kv.get(saveKey), entering);
        await kv.set(saveKey, open);
        for (const seen of [{ ...view, id: 'other-rift' }, { ...view, baseline: 4 }, { ...view, targetSector: 14 }]) {
            const stale = await complete(name, 'abandon', seen);
            assert.equal(stale.body?.ok, false);
            assert.equal(stale.body?.reason, 'changed');
            assert.deepEqual((stale.body?.character as Json).activeRiftQuest, view);
            assert.deepEqual(await kv.get(saveKey), open);
            assert.deepEqual(await kv.get(questKey(name)), current);
        }
        const closed = await complete(name, 'abandon', view);
        assert.equal(closed.body?.ok, true);
        assert.equal((closed.body?.character as Json).activeRiftQuest, null);
        assert.equal(closed.body?._saveVersion, 6);
        assert.equal((await complete(name, 'abandon', view)).body?._saveVersion, 6);
        assert.equal(await kv.get(questKey(name)), null);
    });

    it('preserves a legacy Rift when abandoning it fails', async t => {
        const name = PREFIX + 'old';
        const seal = await seed(name);
        const save = (await kv.get<Json>('save:' + name))!;
        // This open quest has no boss reward awaiting collection.
        (save.character as Json).riftQuestBossReceipt = null;
        delete save.activeRiftQuestSeal;
        await kv.set('save:' + name, save);
        const fail = () => { throw new Error('simulated unconfirmed save'); };
        t.mock.method(kv, 'compareSet', fail);
        t.mock.method(kv as unknown as { compareSetMany: Many }, 'compareSetMany', fail);
        assert.equal((await complete(name, 'abandon')).statusCode, 500);
        assert.deepEqual(await kv.get('save:' + name), save);
        assert.deepEqual(await kv.get(questKey(name)), seal);
    });

    it('settles the save, Legacy progress and daily count together when the cache is already gone', async t => {
        const name = PREFIX + 'joined';
        const previous = process.env.ENABLE_LEGACY;
        process.env.ENABLE_LEGACY = '1';
        t.after(() => { if (previous == null) delete process.env.ENABLE_LEGACY; else process.env.ENABLE_LEGACY = previous; });
        await seed(name);
        await kv.del(questKey(name));
        await kv.set('legacy:stats:' + name, { updatedAt: Date.now(), riftQuests: 4 });
        const original = kv.compareSetMany!.bind(kv) as Many;
        let joined = false;
        t.mock.method(kv as unknown as { compareSetMany: Many }, 'compareSetMany', async (ops: readonly KvCasOp[]) => {
            if (writesSave(ops, name)) joined = ops.some(op => op.key === countKey(name))
                && ops.some(op => op.key === 'legacy:stats:' + name);
            return original(ops);
        });
        const paid = await complete(name);
        assert.equal(paid.body?.ok, true);
        assert.equal(paid.body?.firstClear, true);
        assert.equal(paid.body?.firstClearAt, FIXED_NOW - 55_000);
        const progress = await kv.get<{ character: { riftFirstClears: Record<string, Json> } }>(`save:${name}`);
        assert.equal(progress?.character.riftFirstClears[RIFT_ID].runToken, RUN_TOKEN);
        assert.equal(joined, true);
        await complete(name);
        assert.equal((await kv.get<Json>('legacy:stats:' + name))?.riftQuests, 5);
        assert.equal(await kv.get(countKey(name)), 1);
    });
});
