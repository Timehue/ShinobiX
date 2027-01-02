import assert from 'node:assert/strict';
import test, { before, beforeEach } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'clan-release-isolated-test';
delete process.env.ADMIN_PASSWORD;

type Handler = (req: never, res: never) => Promise<unknown>;
let kv: typeof import('../_storage.js').kv;
let leave: Handler, kick: Handler;
let token: typeof import('../_auth.js').issuePlayerToken;
const clan = 'Silent Harbor', clanKey = 'save:clan-silentharbor';
const founder = 'cedar', other = 'elm';
const saveKey = (member: string) => 'save:' + member;

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken: token } = await import('../_auth.js'));
    leave = (await import('./leave.js')).default as unknown as Handler;
    kick = (await import('./kick.js')).default as unknown as Handler;
});

const member = (name: string) => ({
    _saveVersion: 7,
    character: {
        name, clan, clanFounder: name === founder, guardQueued: true, clanUpgradeLevels: { market: 2 },
        clanDoctrine: 'forest', clanBeastBoost: { level: 1 }, equipment: { scroll: 'old', weapon: 'rod' }, ryo: 35,
    },
});
function record(names = [founder, other]) {
    return {
        name: clan, founderName: founder, treasury: { ryo: 125 }, members: names.map(name => ({ name })),
        clanBlade: { holder: { slug: founder } }, clanBlade2: { holder: { slug: other } },
        beastSeal: { hosts: [founder, other] }, roleOverrides: { [other]: 'Leader' },
    };
}

beforeEach(async () => {
    await kv.set(clanKey, record());
    for (const name of [founder, other]) await kv.set(saveKey(name), member(name));
});

async function send(route: Handler, playerName = founder) {
    const reply = { status: 200, body: {} as Record<string, any> };
    const res = {
        setHeader() {}, end() {},
        status(value: number) { reply.status = value; return this; },
        json(value: Record<string, unknown>) { reply.body = value; return this; },
    };
    await route({
        method: 'POST', body: { playerName, clan, targetName: other },
        headers: { 'x-player-token': token(playerName) }, socket: { remoteAddress: '127.0.0.41' },
    } as never, res as never);
    return reply;
}
function requireTransactions(store: typeof kv): asserts store is typeof kv & Required<Pick<typeof kv, 'compareSetMany'>> {
    assert.equal(typeof store.compareSetMany, 'function');
}

for (const action of ['leave', 'kick'] as const) {
    test(`${action} publishes the save and roster together, even across an interrupted reply`, async t => {
        const leaving = action === 'leave' ? founder : other;
        const remaining = leaving === founder ? other : founder;
        const handle = action === 'leave' ? leave : kick;
        const key = saveKey(leaving);
        requireTransactions(kv);
        const cas = kv.compareSetMany.bind(kv);
        let attempts = 0;
        const writes: string[][] = [];
        t.mock.method(kv, 'compareSetMany', async (ops: Parameters<typeof cas>[0]) => {
            if (!ops.some(op => op.key === key)) return cas(ops);
            writes.push(ops.map(op => op.key));
            if (attempts++ === 0) return false;
            await cas(ops);
            throw new Error('Lost acknowledgment after member release');
        });
        const refused = await send(handle);
        assert.ok(refused.status >= 400);
        assert.equal(attempts, 1);
        assert.deepEqual(await kv.get(key), member(leaving));
        assert.deepEqual(await kv.get(saveKey(remaining)), member(remaining));
        assert.deepEqual(await kv.get(clanKey), record());

        const done = await send(handle);
        assert.equal(done.status, 200, JSON.stringify(done.body));
        assert.equal(attempts, 2);
        assert.ok(writes.every(keys => keys.includes(clanKey) && keys.includes(key)));
        const released = (await kv.get<ReturnType<typeof member>>(key))!;
        assert.equal(released._saveVersion, 8);
        assert.equal(released.character.clan, null);
        assert.equal(released.character.clanFounder, false);
        assert.equal(released.character.guardQueued, false);
        assert.equal(released.character.clanUpgradeLevels, null);
        assert.equal(released.character.clanBeastBoost, null);
        assert.equal(released.character.clanDoctrine, null);
        assert.equal(released.character.ryo, 35);
        assert.deepEqual(released.character.equipment, { scroll: null, weapon: 'rod' });
        const next = (await kv.get<ReturnType<typeof record>>(clanKey))!;
        assert.deepEqual(next.treasury, { ryo: 125 });
        assert.deepEqual(next.members.map(m => m.name), [remaining]);
        assert.equal(next.founderName, remaining);
        assert.equal((leaving === founder ? next.clanBlade : next.clanBlade2).holder, null);
        assert.deepEqual(next.beastSeal.hosts, [remaining]);
        assert.equal((await kv.get<ReturnType<typeof member>>(saveKey(remaining)))?.character.clanFounder, true);
        if (action === 'leave') {
            assert.equal(done.body.newFounder, remaining);
            assert.equal(done.body._saveVersion, 8);
            assert.equal(done.body.character.name, leaving);
            const replay = await send(leave);
            assert.equal(replay.status, 200);
            assert.equal(replay.body.character.name, leaving);
            assert.equal(replay.body._saveVersion, 8);
            assert.deepEqual(await kv.get(key), released);
        } else {
            assert.equal(done.body.character, undefined);
        }
    });
}

test('a last member can leave and a stale roster cannot clear a player’s newer clan', async () => {
    await kv.set(clanKey, record([founder]));
    const empty = await send(leave);
    assert.equal(empty.status, 200);
    assert.equal(empty.body.succession, 'clan-empty');
    assert.equal(empty.body.newFounder, null);
    assert.deepEqual(empty.body.members, []);
    await kv.set(clanKey, record());
    const moved = member(other);
    moved.character.clan = 'New Grove';
    await kv.set(saveKey(other), moved);
    assert.equal((await send(leave, other)).status, 200);
    assert.deepEqual(await kv.get(saveKey(other)), moved);
});

test('single-key storage can finish an interrupted departure without charging another save version', async () => {
    const previous = kv.compareSetMany;
    const replace = kv.compareSet;
    let refuse = true;
    try {
        kv.compareSetMany = undefined;
        kv.compareSet = async (key, expected, value, options) => {
            if (key === clanKey && refuse) { refuse = false; return false; }
            return replace(key, expected, value, options);
        };
        const first = await send(leave);
        assert.equal(first.status, 409, JSON.stringify(first.body));
        assert.deepEqual(await kv.get(clanKey), record());
        const left = await kv.get<ReturnType<typeof member>>(saveKey(founder));
        assert.equal(left?.character.clan, null);
        const retry = await send(leave);
        assert.equal(retry.status, 200);
        assert.equal(retry.body.newFounder, other);
        assert.equal(retry.body._saveVersion, 8);
        assert.deepEqual(await kv.get(saveKey(founder)), left);
        assert.deepEqual(retry.body.members.map((m: { name: string }) => m.name), [other]);
    } finally {
        kv.compareSet = replace;
        kv.compareSetMany = previous;
    }
});

test('a missing clan frees only its own slot, a failed read preserves the save', async t => {
    await kv.del(clanKey);
    const get = kv.get;
    const simulated = t.mock.method(kv, 'get', async (key: string) => {
        if (key === clanKey) throw new Error('Test unavailable record');
        return get(key);
    });
    assert.equal((await send(leave, other)).status, 500);
    simulated.mock.restore();
    assert.deepEqual(await kv.get(saveKey(other)), member(other));
    const result = await send(leave, other);
    assert.equal(result.status, 200);
    assert.equal(result.body._saveVersion, 8);
    assert.equal(result.body.character.clan, null);
    assert.equal(result.body.character.clanDoctrine, null);
    assert.equal(result.body.character.clanBeastBoost, null);
    assert.equal(result.body.character.equipment.scroll, null);
    assert.equal(result.body.character.equipment.weapon, 'rod');
    assert.equal(result.body.newFounder, null);
    assert.deepEqual(result.body.members, []);
    assert.equal(await kv.get(clanKey), null);
    assert.equal((await send(leave, other)).body._saveVersion, 8);
    const moved = member(other);
    moved.character.clan = 'New Grove';
    await kv.set(saveKey(other), moved);
    assert.equal((await send(leave, other)).body.character.clan, 'New Grove');
    assert.deepEqual(await kv.get(saveKey(other)), moved);
    assert.equal((await send(kick)).status, 404);
    assert.equal(await kv.get(clanKey), null);
});

async function postEdit(player: string, body: Record<string, unknown>) {
    const route = (await import('../save/[name].js')).default as unknown as Handler;
    const reply = { status: 200, body: {} as Record<string, unknown> };
    const res = {
        setHeader() { return res; }, end() { return res; },
        status(code: number) { reply.status = code; return res; },
        json(value: Record<string, unknown>) { reply.body = value; return res; },
    };
    await route({
        method: 'POST', body, query: { name: clanKey.slice(5) },
        headers: { 'x-player-name': player, 'x-player-token': token(player) }, socket: { remoteAddress: '127.0.0.42' },
    } as never, res as never);
    return reply;
}

test('a founder refresh after a kick updates one existing member and preserves concurrent rewards', async () => {
    const save = member(founder);
    await kv.set(saveKey(founder), { ...save, character: { ...save.character, village: 'Vale', level: 21 } });
    const current = { ...record([founder]), roleOverrides: {}, treasury: { ryo: 855 }, notices: [{ id: 'notice' }] };
    await kv.set(clanKey, current);
    const sync = { _syncMember: { name: 'Cedar', specialty: 'Defense' } };
    const response = await postEdit(founder, sync);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.ok, true);
    const stored = await kv.get<Record<string, unknown>>(clanKey);
    assert.ok(stored);
    assert.ok(Array.isArray(stored.members));
    assert.equal(stored.members.length, 1);
    assert.equal(stored.members[0].level, 21);
    assert.equal(stored.members[0].specialty, 'Defense');
    assert.equal(stored.members[0].isFounder, true);
    assert.equal(stored.members[0].name, founder);
    assert.deepEqual(stored.treasury, current.treasury);
    assert.deepEqual(stored.notices, current.notices);
    assert.equal(Object.hasOwn(stored, '_syncMember'), false);
    assert.equal((await postEdit(other, { _syncMember: { name: other, specialty: 'Defense' } })).status, 409);
    assert.equal((await postEdit(other, sync)).status, 409);
    assert.deepEqual(await kv.get(clanKey), stored);
});

test('a hall edit compares only the affected fields, never accepting a stale roster or lost request', async () => {
    const createdAt = Date.now() - 50_000;
    const ask = { name: 'ash', requestedAt: 50 };
    const current = { ...record(), createdAt, joinRequests: [ask], notices: [{ id: 'message' }] };
    await kv.set(clanKey, current);
    const patch = { recruitment: 'Harbor patrol', _clanBase: { createdAt, recruitment: null } };
    const changed = await postEdit(founder, patch);
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    const after = await kv.get<typeof current & { recruitment?: string }>(clanKey);
    assert.equal(after?.recruitment, patch.recruitment);
    assert.deepEqual(after?.notices, current.notices);
    assert.deepEqual(after?.treasury, current.treasury);
    assert.deepEqual(after?.joinRequests, [ask]);
    assert.ok(after && !Object.hasOwn(after, '_clanBase'));
    for (const stale of [
        patch,
        { _clanBase: { createdAt, joinRequests: [] }, joinRequests: [] },
        { _clanBase: { createdAt, members: record([founder]).members }, members: after.members },
        { _clanBase: { createdAt: createdAt - 1, joinRequests: [ask] }, joinRequests: [] },
        { _clanBase: { createdAt, members: after.members, joinRequests: [ask] }, members: Array(51).fill(ask), joinRequests: [] },
    ]) {
        assert.equal((await postEdit(founder, stale)).status, 409);
        assert.deepEqual(await kv.get(clanKey), after);
    }
    const accepted = await postEdit(founder, {
        members: [...after.members, ask], joinRequests: [],
        _clanBase: { createdAt, members: after.members, joinRequests: [ask] },
    });
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
    const joined = await kv.get<typeof current>(clanKey);
    assert.deepEqual(joined?.members.map(m => m.name), [founder, other, 'ash']);
    assert.deepEqual(joined?.joinRequests, []);
});

test('the member refresh echoes only the contribution counts credited to this membership', async () => {
    const month = new Date().toISOString().slice(0, 7);
    const join = Date.now() - 1000;
    const row = { name: founder, eventContrib: 4, missionContrib: 2, month, specialty: 'Attack' };
    const current = {
        ...record(), members: [row, { name: other, month, missionContrib: 98 }],
        memberJoinedAt: { [founder]: join },
        memberContribBase: { [founder]: { since: join, month, battle: 12, event: 3, mission: 15 } },
    };
    await kv.set(clanKey, current);
    const save = member(founder);
    const stats = { clanContribMonth: month, clanBattleContrib: 15, clanEventContrib: 5, clanMissionContrib: 22 };
    await kv.set(saveKey(founder), { ...save, character: { ...save.character, ...stats, level: 21, village: 'Vale' } });
    const response = await postEdit(founder, { _syncMember: { name: 'Cedar', specialty: 'Defense', battleContrib: 750 } });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const counts = { name: founder, month, battleContrib: 3, eventContrib: 4, missionContrib: 7 };
    assert.deepEqual(response.body, { ok: true, memberCounts: counts });
    const stored = await kv.get<typeof current>(clanKey);
    assert.ok(stored);
    assert.deepEqual(stored.members[0], { ...stored.members[0], ...counts });
    assert.equal(Object.hasOwn(stored, 'memberCounts'), false);
});


async function listedClan() {
    const list = (await import('../clans/list.js')).default as unknown as Handler;
    let rows: ReturnType<typeof record>[] = [];
    const res = {
        setHeader() {}, end() {},
        status(status: number) { assert.equal(status, 200); return res; },
        json(value: typeof rows) { rows = value; return res; },
    };
    await list({
        method: 'GET', query: {}, headers: { 'x-player-token': token(founder) },
        socket: { remoteAddress: '127.0.0.41' },
    } as never, res as never);
    return rows.find(row => row.name === clan);
}

for (const action of ['approve', 'kick', 'leave'] as const) {
    test('the village list reflects an immediate refresh after ' + action, async () => {
        const { __clearProcCache } = await import('../_proc-cache.js');
        __clearProcCache();
        const createdAt = Date.now() - 10000;
        const ask = { name: 'moss', requestedAt: createdAt + 5000 };
        const current = { ...record(), createdAt, joinRequests: [ask] };
        await kv.set(clanKey, current);
        assert.deepEqual((await listedClan())?.members, current.members);
        const reply = action === 'approve'
            ? await postEdit(founder, {
                members: [...current.members, ask], joinRequests: [],
                _clanBase: { createdAt, members: current.members, joinRequests: [ask] },
            })
            : action === 'kick' ? await send(kick) : await send(leave, other);
        assert.equal(reply.status, 200, JSON.stringify(reply.body));
        const currentNames = (await kv.get<typeof current>(clanKey))!.members.map(m => m.name);
        assert.deepEqual(currentNames, action === 'approve' ? [founder, other, ask.name] : [founder]);
        assert.deepEqual((await listedClan())?.members.map(m => m.name), currentNames);
    });
}
