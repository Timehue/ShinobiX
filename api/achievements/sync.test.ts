import { strict as assert } from 'node:assert';
import { before, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'local-achievement-sync';
delete process.env.SESSION_SECRET;

type Character = Record<string, unknown>;
type SyncReply = { ok: true; character: Character; _saveVersion: number; newlyRewarded: string[]; newlyUnlocked: string[] };
let kv: typeof import('../_storage.js').kv;
let handler: typeof import('./sync.js').default;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    const endpoint = (await import('./sync.js')).default;
    handler = typeof endpoint === 'function' ? endpoint : endpoint.default;
});

async function sync(playerName: string): Promise<SyncReply> {
    let status = 200;
    let body: SyncReply | undefined;
    const res = {
        setHeader() {}, status(code: number) { status = code; return this; },
        json(data: SyncReply) { body = data; return this; }, end() {},
    };
    await handler({ method: 'POST', body: { playerName }, headers: { 'x-admin-password': process.env.ADMIN_PASSWORD } } as never, res as never);
    assert.equal(status, 200);
    assert.ok(body?.ok);
    return body;
}

it('a lost achievement response never makes another version or pays twice', async () => {
    const name = 'mistwalker';
    await kv.set('save:' + name, { _saveVersion: 4, character: {
        name, level: 10, ryo: 15, fateShards: 1, unlockedAchievements: [], claimedAchievementRewards: [],
    } });
    const first = await sync(name);
    assert.equal(first._saveVersion, 5);
    assert.deepEqual(first.newlyRewarded, ['level-10']);
    assert.equal(first.character.ryo, 2015);
    const saved = await kv.get('save:' + name);
    const replay = await sync(name);
    assert.deepEqual(replay.newlyRewarded, []);
    assert.deepEqual(replay.newlyUnlocked, []);
    assert.equal(replay.character.ryo, 2015);
    assert.equal(replay._saveVersion, first._saveVersion);
    assert.deepEqual(await kv.get('save:' + name), saved);
});

it('a title earned before spending the balance is repaired once with no retroactive payout', async () => {
    const name = 'oldledger';
    await kv.set('save:' + name, { _saveVersion: 6, character: {
        name, level: 1, ryo: 50, fateShards: 0, unlockedAchievements: ['ryo-5m'], earnedTitles: [],
    } });
    const first = await sync(name);
    assert.equal(first._saveVersion, 7);
    assert.deepEqual(first.character.earnedTitles, ['Ryo Tycoon']);
    assert.deepEqual(first.character.claimedAchievementRewards, ['ryo-5m']);
    assert.deepEqual(first.newlyRewarded, []);
    assert.equal(first.character.ryo, 50);
    assert.equal((await sync(name))._saveVersion, 7);
});
