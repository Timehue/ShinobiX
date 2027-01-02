import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'questbook-gates-test-secret';

/*
 * The Quest Book's war and rivalry epics used to be gated only by what the
 * client chose to offer (lib/questbook.ts epicForWanderer), so any caller could
 * accept "The Frostfang Defector" in peacetime or the rivalry capstone with no
 * nemesis and be paid for it. Accept now checks both on the server (framework
 * I-13, api/sector/_questbook.ts questBookGate). Advance, choose and claim stay
 * ungated, so a war or rivalry that ends mid-epic strands nothing.
 */

type Handler = (req: never, res: never) => Promise<unknown>;
type Out = { statusCode: number; body?: Record<string, unknown> };

const FIXED_NOW = Date.UTC(2026, 7, 22, 18, 0, 0);
const PREFIX = 'qbgateplayer';
const WAR_KEY = 'world:war:qbgate-war';

let kv: typeof import('../_storage.js').kv;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
let questbook: Handler;

before(async () => {
    mock.timers.enable({ apis: ['Date'], now: FIXED_NOW });
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    questbook = (await import('./questbook.js')).default as unknown as Handler;
});

beforeEach(async () => {
    for (const pattern of [`save:${PREFIX}*`, `ratelimit:*${PREFIX}*`, 'lock:*', `questbook*${PREFIX}*`, 'world:war:qbgate*']) {
        const keys = await kv.keys(pattern);
        if (keys.length) await kv.del(...keys);
    }
});

after(async () => {
    const keys = await kv.keys('world:war:qbgate*');
    if (keys.length) await kv.del(...keys);
    mock.timers.reset();
    delete process.env.SESSION_SECRET;
    delete process.env.SHINOBIX_QA_MEMORY_KV;
});

function accept(playerName: string, questId: string): Promise<Out> {
    return act(playerName, 'accept', { questId });
}

async function act(playerName: string, action: string, details: Record<string, unknown> = {}): Promise<Out> {
    const out: Out = { statusCode: 200 };
    const res = {
        setHeader: () => res,
        status: (statusCode: number) => { out.statusCode = statusCode; return res; },
        json: (body: Record<string, unknown>) => { out.body = body; return res; },
        end: () => res,
    };
    await questbook({
        method: 'POST',
        body: { action, playerName, ...details },
        headers: { 'content-type': 'application/json', 'x-player-token': issuePlayerToken(playerName) ?? '' },
        socket: { remoteAddress: `127.6.0.${playerName.length}` },
    } as never, res as never);
    return out;
}

async function seed(playerName: string, character: Record<string, unknown>) {
    await kv.set(`save:${playerName}`, {
        _saveVersion: 1,
        currentSector: 1,
        character: { name: playerName, village: 'Leaf Village', level: 50, ryo: 1_000, inventory: [], ...character },
    });
}

async function assertNothingSealed(playerName: string) {
    const record = await kv.get<Record<string, unknown>>(`save:${playerName}`);
    assert.equal(record?.activeQuestbookSeal ?? null, null, 'no durable seal');
    assert.equal((record?.character as Record<string, unknown>).activeQuestbook ?? null, null, 'no display mirror');
    assert.equal(await kv.get(`questbook:${playerName}`), null, 'no cached seal');
}

function war(extra: Record<string, unknown> = {}) {
    return {
        id: 'qbgate-war', villages: ['Leaf Village', 'Mist Village'], hp: { 'Leaf Village': 100, 'Mist Village': 100 },
        warGroundSector: 5, warGroundHp: 100, startedAt: FIXED_NOW - 60_000, updatedAt: FIXED_NOW - 60_000, ...extra,
    };
}

describe('Quest Book accept enforces the war and rivalry gates', () => {
    it('refuses the rivalry capstone without a nemesis, and seals nothing', async () => {
        const player = `${PREFIX}ashes`;
        await seed(player, {});
        const out = await accept(player, 'qb-ashes');
        assert.equal(out.statusCode, 200);
        assert.deepEqual(out.body, { ok: false, reason: 'requires-rivalry' });
        await assertNothingSealed(player);
    });

    it('accepts the rivalry capstone for a player who carries a nemesis', async () => {
        const player = `${PREFIX}rival`;
        await seed(player, { wandererNemesis: { name: 'Kagero', level: 51, tier: 1 } });
        const out = await accept(player, 'qb-ashes');
        assert.equal(out.body?.ok, true, JSON.stringify(out.body));
        assert.equal(out.body?.id, 'qb-ashes');
    });

    it('refuses the war epic in peacetime and after the war has ended', async () => {
        const player = `${PREFIX}peace`;
        await seed(player, { level: 45 });
        assert.deepEqual((await accept(player, 'qb-defector')).body, { ok: false, reason: 'requires-war' });
        await kv.set(WAR_KEY, war({ endedAt: FIXED_NOW - 1_000 }));
        assert.deepEqual((await accept(player, 'qb-defector')).body, { ok: false, reason: 'requires-war' }, 'an ended war is not a war');
        await kv.set(WAR_KEY, war({ villages: ['Sand Village', 'Mist Village'] }));
        assert.deepEqual((await accept(player, 'qb-defector')).body, { ok: false, reason: 'requires-war' }, 'someone else\'s war');
        await assertNothingSealed(player);
    });

    it('accepts the war epic while the player\'s village is at war', async () => {
        const player = `${PREFIX}war`;
        await seed(player, { level: 45 });
        await kv.set(WAR_KEY, war());
        const out = await accept(player, 'qb-defector');
        assert.equal(out.body?.ok, true, JSON.stringify(out.body));
        assert.equal(out.body?.id, 'qb-defector');
    });

    it('leaves an ungated epic exactly as it was', async () => {
        const player = `${PREFIX}bell`;
        await seed(player, { level: 30 });
        const out = await accept(player, 'qb-bell');
        assert.equal(out.body?.ok, true, JSON.stringify(out.body));
    });
});

type TestEpic = { id: string; stage: number; baseline: number; deadline?: number | null; choices?: Record<string, string> };
type QuestSave = { _saveVersion: number; character: Record<string, unknown>; activeQuestbookSeal?: TestEpic | null };
const questSave = async (name: string) => (await kv.get<QuestSave>(`save:${name}`))!;

async function stageQuest(name: string, epic: TestEpic, extra: Record<string, unknown>) {
    await seed(name, { ...extra, activeQuestbook: epic });
    const seal = { ...epic, at: FIXED_NOW - 1_000 };
    await kv.set(`save:${name}`, { ...await questSave(name), activeQuestbookSeal: seal });
    await kv.set(`questbook:${name}`, seal);
}

describe('Quest Book recovery', () => {
    const petQuest = { id: 'qb-gauntlet', stage: 0, baseline: 8 };
    const last = { ...petQuest, stage: 1, baseline: 11 };

    it('returns sealed progress, including an accept retry and a late stage replay', async () => {
        const player = PREFIX + 'progress';
        await seed(player, { totalPetWins: 8 });
        const accepted = await accept(player, petQuest.id);
        const first = await questSave(player);
        assert.deepEqual(accepted.body?.activeQuestbook, first.character.activeQuestbook);
        assert.equal(accepted.body?._saveVersion, first._saveVersion);
        const retry = await accept(player, petQuest.id);
        assert.equal(retry.body?.reason, 'busy');
        assert.deepEqual(retry.body?.activeQuestbook, first.character.activeQuestbook);
        assert.equal((await questSave(player))._saveVersion, first._saveVersion);

        await kv.set('save:' + player, { ...first, character: { ...first.character, totalPetWins: 11 } });
        const next = await act(player, 'advance', { expectedQuest: petQuest });
        const advanced = await questSave(player);
        assert.equal(next.body?.advanced, true);
        assert.deepEqual(next.body?.activeQuestbook, advanced.character.activeQuestbook);
        assert.equal(advanced.activeQuestbookSeal?.baseline, 11);
        for (const action of ['advance', 'claim', 'choose', 'abandon']) {
            const late = await act(player, action, { expectedQuest: petQuest });
            assert.equal(late.body?.reason, 'changed', action);
            assert.deepEqual(late.body?.activeQuestbook, advanced.character.activeQuestbook);
            assert.equal(late.body?._saveVersion, advanced._saveVersion);
        }
        assert.deepEqual(await questSave(player), advanced);
    });

    it('publishes the branch and the new baseline even when a timed stage expires', async () => {
        const player = PREFIX + 'time';
        const choice = { id: 'qb-bell', stage: 1, baseline: 17 };
        await stageQuest(player, choice, { totalAiKills: 17, totalTilesExplored: 44 });
        const branch = await act(player, 'choose', { expectedQuest: choice, optionKey: 'raw' });
        const carry = (await questSave(player)).character.activeQuestbook as TestEpic;
        assert.deepEqual(branch.body?.activeQuestbook, carry);
        assert.equal(carry.choices?.curse, 'raw');
        assert.equal(carry.baseline, 44);
        assert.equal(carry.deadline, Date.now() + 1_800_000);
        mock.timers.tick(1_800_001);
        const saved = await questSave(player);
        await kv.set('save:' + player, { ...saved, character: { ...saved.character, totalTilesExplored: 47 } });
        const reset = await act(player, 'advance', { expectedQuest: carry });
        const restarted = await questSave(player);
        assert.equal(reset.body?.reason, 'expired');
        assert.deepEqual(reset.body?.activeQuestbook, restarted.character.activeQuestbook);
        assert.equal(restarted.activeQuestbookSeal?.baseline, 47);
        assert.deepEqual(restarted.activeQuestbookSeal?.choices, { curse: 'raw' });
        assert.equal((await act(player, 'abandon', { expectedQuest: carry })).body?.reason, 'changed');
    });

    it('cannot remove the only older seal when an abandon write fails', async (t) => {
        const player = PREFIX + 'legacy';
        await seed(player, { activeQuestbook: petQuest });
        await kv.set('questbook:' + player, petQuest);
        const old = await questSave(player);
        const fail = () => { throw new Error('simulated unavailable save'); };
        t.mock.method(kv, 'compareSet', fail);
        t.mock.method(kv as typeof kv & { compareSetMany: NonNullable<typeof kv.compareSetMany> }, 'compareSetMany', fail);
        assert.ok((await act(player, 'abandon', { expectedQuest: petQuest })).statusCode >= 500);
        assert.deepEqual(await questSave(player), old);
        assert.deepEqual(await kv.get('questbook:' + player), petQuest);
    });

    it('explicitly cleared quests stay cleared if an old cache entry returns', async () => {
        const player = PREFIX + 'done';
        await stageQuest(player, petQuest, {});
        const drop = await act(player, 'abandon', { expectedQuest: petQuest });
        assert.equal(drop.body?.activeQuestbook, null);
        await kv.set('questbook:' + player, petQuest);
        assert.equal((await accept(player, 'qb-debt')).body?.ok, true);
        assert.equal((await act(player, 'abandon', { expectedQuest: petQuest })).body?.reason, 'changed');
        assert.equal((await questSave(player)).activeQuestbookSeal?.id, 'qb-debt');
    });

    it('never spends the quest when its cooldown cannot be committed, and recovers on retry', async (t) => {
        const player = PREFIX + 'recover';
        await stageQuest(player, last, { totalPetWins: 12, fateShards: 4 });
        const before = await questSave(player);
        const key = `questbook:done:${player}:${last.id}`;
        const original = kv.compareSetMany!.bind(kv);
        let first = true;
        t.mock.method(kv as typeof kv & { compareSetMany: NonNullable<typeof kv.compareSetMany> }, 'compareSetMany', async (ops: Parameters<typeof original>[0]) => {
            if (first && ops.some(op => op.key === key)) {
                first = false;
                throw new Error('simulated interrupted quest transaction');
            }
            return original(ops);
        });
        assert.ok((await act(player, 'claim', { expectedQuest: last })).statusCode >= 500);
        assert.deepEqual(await questSave(player), before);
        assert.equal(await kv.get(key), null);
        assert.deepEqual(await kv.get('questbook:' + player), before.activeQuestbookSeal);
        const retry = await act(player, 'claim', { expectedQuest: last });
        assert.equal(retry.body?.ok, true);
        assert.equal((await questSave(player)).character.fateShards, 5);
    });

    for (const savedCooldown of [true, false]) {
        it(`closes an already-paid journal left active ${savedCooldown ? 'with' : 'without'} a saved cooldown`, async () => {
            const player = PREFIX + (savedCooldown ? 'oldstamp' : 'noclock');
            const cooldown = `questbook:done:${player}:${last.id}`;
            const receipt = { id: `${last.id}:${FIXED_NOW - 1_000}`, ryo: 450, fateShards: 1, title: 'Beast-Crowned', standings: [] };
            await stageQuest(player, last, { totalPetWins: 12, ryo: 1_450, fateShards: 5, redeemedQuestbookRuns: [receipt] });
            const stamp = savedCooldown ? Date.now() - 500 : Date.now();
            if (savedCooldown) await kv.set(cooldown, stamp, { ex: 90 });
            const first = await act(player, 'claim', { expectedQuest: last });
            assert.equal(first.body?.replayed, true);
            assert.equal(first.body?.totalRyo, 1_450);
            assert.equal(first.body?.totalFateShards, 5);
            assert.equal(first.body?.activeQuestbook, null);
            await assertNothingSealed(player);
            const closed = await questSave(player);
            assert.deepEqual(closed.character.redeemedQuestbookRuns, [receipt]);
            assert.equal(await kv.get(cooldown), stamp);
            assert.equal((await accept(player, last.id)).body?.reason, 'cooldown');
            const next = await act(player, 'claim', { expectedQuest: last });
            assert.equal(next.body?.replayed, true);
            assert.equal(next.body?.cooldownUntil, first.body?.cooldownUntil);
            assert.deepEqual(await questSave(player), closed);
        });
    }

    it('retains both seals when closing a previously paid journal fails mid-commit', async t => {
        const player = PREFIX + 'repair';
        const cooldown = `questbook:done:${player}:${last.id}`;
        const receipt = { id: `${last.id}:${FIXED_NOW - 1_000}`, ryo: 450, fateShards: 1, title: 'Beast-Crowned' };
        await stageQuest(player, last, { ryo: 1_450, fateShards: 5, redeemedQuestbookRuns: [receipt] });
        const before = await questSave(player);
        const original = kv.compareSetMany!.bind(kv);
        let interrupted = false;
        t.mock.method(kv as typeof kv & { compareSetMany: NonNullable<typeof kv.compareSetMany> }, 'compareSetMany', async (ops: Parameters<typeof original>[0]) => {
            if (!interrupted && ops.some(op => op.key === cooldown)) {
                interrupted = true;
                throw new Error('simulated interrupted quest repair');
            }
            return original(ops);
        });
        assert.ok((await act(player, 'claim', { expectedQuest: last })).statusCode >= 500);
        assert.equal(interrupted, true);
        assert.deepEqual(await questSave(player), before);
        assert.deepEqual(await kv.get('questbook:' + player), before.activeQuestbookSeal);
        assert.equal(await kv.get(cooldown), null);
        assert.equal((await act(player, 'claim', { expectedQuest: last })).body?.replayed, true);
        await assertNothingSealed(player);
        assert.equal((await questSave(player)).character.ryo, 1_450);
    });

    it('does not let an empty older history slot prevent a new payment', async () => {
        const player = PREFIX + 'emptyrow';
        await stageQuest(player, last, { totalPetWins: 12, fateShards: 4, redeemedQuestbookRuns: [null] });
        const paid = await act(player, 'claim', { expectedQuest: last });
        assert.equal(paid.body?.ok, true);
        assert.equal(paid.body?.totalFateShards, 5);
        await assertNothingSealed(player);
        assert.equal((await act(player, 'claim', { expectedQuest: last })).body?.replayed, true);
    });

    it('finishes from a durable seal after the older cache expires', async () => {
        const player = PREFIX + 'durable';
        await stageQuest(player, last, { totalPetWins: 12, fateShards: 4 });
        await kv.del('questbook:' + player);
        const paid = await act(player, 'claim', { expectedQuest: last });
        assert.equal(paid.body?.ok, true);
        assert.equal(paid.body?.totalFateShards, 5);
        assert.equal(await kv.get('questbook:' + player), null);
    });

    it('commits a payout and cooldown together, then replays a lost claim without extending either', async (t) => {
        const player = PREFIX + 'award';
        const cooldown = `questbook:done:${player}:${last.id}`;
        await stageQuest(player, last, { totalPetWins: 12, fateShards: 4, questStandings: ['bell-raw'] });
        const original = kv.compareSetMany!.bind(kv);
        let joined = false;
        t.mock.method(kv as typeof kv & { compareSetMany: NonNullable<typeof kv.compareSetMany> }, 'compareSetMany', async (ops: Parameters<typeof original>[0]) => {
            if (ops.some(op => op.key === 'save:' + player)) joined = ops.some(op => op.key === cooldown);
            return original(ops);
        });
        const paid = await act(player, 'claim', { expectedQuest: last });
        assert.equal(paid.body?.ok, true);
        assert.equal(joined, true);
        const stored = await questSave(player);
        assert.equal(paid.body?.totalFateShards, 5);
        assert.equal(paid.body?.totalRyo, stored.character.ryo);
        assert.equal(paid.body?.activeQuestbook, null);
        assert.deepEqual(paid.body?.questStandings, ['bell-raw']);
        assert.deepEqual(paid.body?.questTitles, ['Beast-Crowned']);
        const stamp = await kv.get(cooldown);
        assert.equal(stamp, Date.now());
        mock.timers.tick(30_000);
        const replay = await act(player, 'claim', { expectedQuest: last });
        assert.equal(replay.body?.replayed, true);
        assert.equal(replay.body?.totalFateShards, 5);
        assert.equal(replay.body?.cooldownUntil, paid.body?.cooldownUntil);
        assert.equal(replay.body?._saveVersion, stored._saveVersion);
        assert.deepEqual(await questSave(player), stored);
        assert.equal(await kv.get(cooldown), stamp);
        assert.equal((await accept(player, last.id)).body?.reason, 'cooldown');
    });
});
