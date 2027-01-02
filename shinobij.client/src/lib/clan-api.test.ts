import assert from 'node:assert/strict';
import test from 'node:test';
import { applyGuardDuty, fetchClanData, fetchClanDataDetailed, fetchVillageClans, postGuardQueue, syncClanMember, writeClanData, writeClanUpdate } from './clan-api';
import { postClanKick, postClanLeave } from './player-api';
import { clanRoleOf } from './clan-math';
import type { ClanData, ClanMemberEntry, EnhancedClanData } from '../types/clan';

function captureWrites() {
    const oldFetch = globalThis.fetch;
    const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = (async (url, init) => {
        sent.push({ url: String(url), body: JSON.parse(String(init?.body)) });
        return Response.json({ ok: true });
    }) as typeof fetch;
    return { sent, restore: () => { globalThis.fetch = oldFetch; } };
}

const clan = { name: 'Storm Leaf', village: 'Leaf', founderName: 'Kaze', members: [], treasury: { ryo: 15, items: [] } } as unknown as ClanData;

test('an update to an existing clan never replays the treasury', async () => {
    // The Clan Hall's copy was loaded when the hall opened. Sending its
    // treasury would assert figures from before another member's donation.
    const writes = captureWrites();
    try {
        const previous = { ...clan, recruitment: '' } as EnhancedClanData;
        await writeClanUpdate({ ...previous, recruitment: 'Recruiting.' }, previous, clan);
        assert.equal(writes.sent.length, 1);
        assert.equal(writes.sent[0].url, '/api/save/clan-stormleaf');
        assert.equal(Object.hasOwn(writes.sent[0].body, 'treasury'), false);
        assert.deepEqual(writes.sent[0].body, { recruitment: 'Recruiting.', _clanBase: { createdAt: null, recruitment: null } });
        await syncClanMember(clan.name, { name: 'Kaze', specialty: 'Defense', isFounder: true, level: 20 } as ClanMemberEntry);
        assert.deepEqual(writes.sent[1].body, { _syncMember: { name: 'Kaze', specialty: 'Defense' } });
    } finally { writes.restore(); }
});

test('founding a clan still sends its starting treasury', async () => {
    const writes = captureWrites();
    try {
        await writeClanData(clan);
        assert.deepEqual(writes.sent[0].body.treasury, { ryo: 15, items: [] });
    } finally { writes.restore(); }
});

test('only an explicit 404 leaves a clan name available for founding or reclaiming', async t => {
    let response = () => Response.json(clan);
    t.mock.method(globalThis, 'fetch', async () => response());
    assert.deepEqual(await fetchClanDataDetailed('Storm Leaf'), { ok: true, data: clan });
    const { treasury: _private, ...publicClan } = clan as ClanData & { treasury?: unknown };
    response = () => Response.json(publicClan);
    assert.deepEqual(await fetchClanData('stormleaf'), publicClan);
    response = () => new Response(null, { status: 404 });
    assert.deepEqual(await fetchClanDataDetailed(clan.name), { ok: false, reason: 'notFound' });
    for (const bad of [
        () => new Response(null, { status: 503 }),
        () => new Response('{'),
        () => Response.json(null),
        () => Response.json({ ...clan, name: 'Valley Watch' }),
        () => Response.json({ ...clan, members: [null] }),
        () => Response.json({ ...clan, joinRequests: [{ name: 5 }] }),
        () => { throw new Error('offline'); },
    ]) {
        response = bad;
        assert.deepEqual(await fetchClanDataDetailed(clan.name), { ok: false, reason: 'error' });
        assert.equal(await fetchClanData(clan.name), null);
    }
});

test('guard duty needs positive confirmation and preserves refusal statuses', async t => {
    let reply = () => Response.json({ ok: true });
    t.mock.method(globalThis, 'fetch', async () => reply());
    const actor = { name: 'Aster', village: 'Meadow' };
    for (const action of ['queue', 'dequeue'] as const) {
        for (const bad of [() => Response.json(null), () => new Response('{'), () => Response.json({}),
            () => Response.json({ ok: false }), () => Response.json({ ok: 'yes' }), () => Response.json({ ok: true, error: 'refused' })]) {
            reply = bad;
            await assert.rejects(postGuardQueue(action, actor), { name: 'ClanSaveError', status: 0 });
        }
        reply = () => Response.json({ error: 'Hospital stay' }, { status: 409 });
        await assert.rejects(postGuardQueue(action, actor), { name: 'ClanSaveError', status: 409, message: 'Hospital stay' });
        reply = () => Response.json({ ok: true });
        await postGuardQueue(action, actor);
    }
});

test('leaving guard duty follows a pending renewal and another refresh cannot put the player back', async t => {
    const log: string[] = [];
    const actor = { name: 'Aster', village: 'Meadow' };
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { finish = resolve; });
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
        const { name } = JSON.parse(String(init.body));
        log.push(name + '/' + url.split('/').pop());
        return log.length === 1 ? pending : Response.json({ ok: true });
    });
    const renew = postGuardQueue('queue', actor, { refresh: true });
    const leave = postGuardQueue('dequeue', actor);
    const tick = postGuardQueue('queue', actor, { refresh: true });
    const independent = postGuardQueue('queue', { ...actor, name: 'Birch' });
    await independent;
    const before = [...log];
    finish(Response.json({ ok: true }));
    await Promise.all([renew, leave, tick]);
    assert.deepEqual(before, ['Aster/queue', 'Birch/queue']);
    assert.deepEqual(log, [...before, 'Aster/dequeue']);
    await postGuardQueue('queue', actor, { refresh: true });
    assert.equal(log.at(-1), 'Aster/queue');
});

test('a repeated guard renewal shares a refusal and a failed renewal does not block leaving', async t => {
    const actor = { name: 'Aster', village: 'Meadow' };
    const urls: string[] = [];
    t.mock.method(globalThis, 'fetch', async (url: string) => {
        urls.push(url);
        return url.endsWith('/queue') ? Response.json({ error: 'Village changed' }, { status: 403 }) : Response.json({ ok: true });
    });
    const renew = () => postGuardQueue('queue', actor, { refresh: true });
    await Promise.all([
        assert.rejects(renew(), { status: 403 }),
        assert.rejects(renew(), { status: 403 }),
        postGuardQueue('dequeue', actor),
    ]);
    assert.deepEqual(urls, ['/api/village-guard/queue', '/api/village-guard/dequeue']);
});

test('an accepted guard reply follows the player and village and preserves later changes', () => {
    const actor = { name: 'Aster', village: 'Meadow' };
    const fresh = { ...actor, guardQueued: false, hp: 300 };
    const queued = applyGuardDuty(fresh, actor, true)!;
    assert.deepEqual(queued, { ...fresh, guardQueued: true });
    assert.equal(applyGuardDuty(queued, actor, true), queued);
    for (const other of [{ ...fresh, village: 'Harbor' }, { ...fresh, name: 'Birch' }, null]) {
        assert.equal(applyGuardDuty(other, actor, true), other);
    }
    assert.deepEqual(applyGuardDuty(queued, actor, false), fresh);
});

test('the hall needs a saved acknowledgement, including during a reset', async t => {
    let result: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(result));
    for (result of [null, {}, { ok: false }, { ok: 'yes' }, { ok: true, persisted: false }, { ok: true, error: 'Wait' }]) {
        await assert.rejects(writeClanData(clan));
    }
    result = { ok: true };
    await writeClanData(clan);
});

test('a departure must confirm the member, saved version, current roster and succession', async t => {
    const owner = 'Kaze';
    const members = [{ name: 'North Vine' }];
    const character = { name: owner, clan: null };
    const reply = { ok: true, members, character, _saveVersion: 5, newFounder: members[0].name, succession: 'succeeded' };
    let result: unknown;
    t.mock.method(globalThis, 'fetch', async () => Response.json(result));
    for (const delta of [
        { ok: 'ok' }, { ok: false }, { error: 'refused' }, { members: {} }, { members: [...members, { name: 'KAZE' }] },
        { members: [null] }, { _saveVersion: '8' }, { _saveVersion: 0 }, { _saveVersion: 5.5 }, { character: null },
        { character: { name: 'Another' } }, { character: { name: owner, clan: 'Storm-Leaf' } },
        { newFounder: 'Other' }, { newFounder: null }, { succession: 'clan-empty' }, { succession: 'unknown' },
    ]) {
        result = { ...reply, ...delta };
        await assert.rejects(postClanLeave(owner, clan.name), JSON.stringify(delta));
    }
    result = reply;
    assert.deepEqual(await postClanLeave(owner, clan.name), { character, _saveVersion: 5, newFounder: 'North Vine' });
    const moved = { name: owner, clan: 'Drift' };
    result = { ...reply, character: moved, succession: 'not-founder', newFounder: null };
    assert.deepEqual((await postClanLeave(owner, clan.name)).character, moved);
    result = { ...reply, members: [], succession: 'clan-empty', newFounder: null };
    assert.equal((await postClanLeave(owner, clan.name)).newFounder, null);
});

test('removing a member keeps the acting player and excludes the target by normalized name', async t => {
    let result: unknown;
    const names = [{ name: 'Kaze' }];
    t.mock.method(globalThis, 'fetch', async () => Response.json(result));
    for (const members of [null, [], [{ name: 'Peer' }], [...names, { name: 'northvine' }], [...names, {}]]) {
        result = { ok: true, members };
        await assert.rejects(postClanKick('Kaze', clan.name, 'North Vine'));
    }
    result = { ok: true, members: names };
    await assert.rejects(postClanKick('Kaze', clan.name, 'KAZE'));
    assert.deepEqual((await postClanKick('Kaze', clan.name, 'North Vine')).members, names);
});

test('only the current founder and roster appointments grant leadership', () => {
    const member = { name: 'North Vine', isFounder: true } as ClanMemberEntry;
    const leader = { name: 'Storm Warden', isFounder: false } as ClanMemberEntry;
    const data = { ...clan, founderName: 'stormwarden', members: [member, leader], roleOverrides: { northvine: 'Officer' } } as EnhancedClanData;
    assert.equal(clanRoleOf(member, data), 'Officer');
    assert.equal(clanRoleOf(leader, data), 'Founder');
    assert.equal(clanRoleOf(leader, { ...data, members: [member] }), 'Member');
    assert.equal(clanRoleOf(member, { ...data, roleOverrides: { northvine: 'Founder' } }), 'Member');
});

test('only the requested roster member can supply a stamped contribution update', async t => {
    const own = { name: 'Kaze', month: '2026-12', battleContrib: 3, missionContrib: 7, eventContrib: 0 };
    let memberCounts: unknown;
    const signals: unknown[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
        signals.push(init.signal);
        return Response.json({ ok: true, memberCounts });
    });
    const submit = () => syncClanMember(clan.name, { name: 'kaze', specialty: 'Defense' } as ClanMemberEntry);
    for (memberCounts of [undefined, {}, { ...own, name: 'Yuki' }, { ...own, month: 'bad' },
        { ...own, eventContrib: -4 }, { ...own, missionContrib: '5' }, { ...own, battleContrib: 0.3 }]) {
        assert.equal(await submit(), undefined);
    }
    memberCounts = { ...own, isFounder: true, village: 'Meridian' };
    assert.deepEqual(await submit(), { month: own.month, battleContrib: 3, missionContrib: 7, eventContrib: 0 });
    assert.ok(signals.every(signal => signal instanceof AbortSignal));
});


test('a clan directory refresh distinguishes an empty village from an unavailable or damaged list', async t => {
    let response = () => Response.json([clan]);
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
        assert.equal(url, '/api/clans/list');
        assert.equal(init.cache, 'no-store');
        assert.ok(init.signal);
        return response();
    });
    assert.deepEqual(await fetchVillageClans('Leaf'), [clan]);
    assert.deepEqual(await fetchVillageClans('Sand'), []);
    response = () => Response.json([]);
    assert.deepEqual(await fetchVillageClans('Leaf'), []);
    const broken = { ...clan, joinRequests: [{ name: 42 }] };
    for (const error of [
        () => Response.json([broken]), () => Response.json([null]), () => Response.json({}), () => Response.json([{ ...clan, members: 'missing' }]),
        () => new Response(null, { status: 503 }), () => { throw new Error('offline'); },
    ]) {
        response = error;
        assert.equal(await fetchVillageClans('Leaf'), null);
    }
    response = () => Response.json([broken, clan]);
    assert.deepEqual(await fetchVillageClans('Leaf'), [clan]);
});
