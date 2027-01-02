import assert from 'node:assert/strict';
import { before, test } from 'node:test';

// GET /api/clan-boss/party reads only the viewer's slug and clan, so it loads
// `character.clan` through a projection (loadPartyViewerContext) instead of the
// whole save. These pin that the projection accepts and refuses exactly the
// saves the full loader does, and that the GET never reads the full save.

type Json = Record<string, unknown>;
type Handler = (req: never, res: never) => Promise<unknown>;
let kv: typeof import('../_storage.js').kv;
let party: typeof import('./_party.js');
let projectKvValue: typeof import('../_storage-projection.js').projectKvValue;
let handler: Handler;
let token: string;

before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.SHINOBIX_QA_MEMORY_KV = '1';
    process.env.SESSION_SECRET = 'clan-boss-party-viewer-test-secret-with-entropy';
    delete process.env.DISABLE_CLAN_BOSS_PARTIES;
    ({ kv } = await import('../_storage.js'));
    party = await import('./_party.js');
    ({ projectKvValue } = await import('../_storage-projection.js'));
    token = (await import('../_auth.js')).issuePlayerToken('viewerok')!;
    handler = (await import('./party.js')).default as unknown as Handler;
});

const CASES: Array<[string, unknown]> = [
    ['viewerok', { _saveVersion: 4, character: { name: 'Viewer Ok', clan: '  The Testers ' } }],
    ['blankclan', { character: { name: 'Blank', clan: '   ' } }],
    ['nullclan', { character: { name: 'Null', clan: null } }],
    ['numclan', { character: { name: 'Num', clan: 7 } }],
    ['noclan', { character: { name: 'None' } }],
    ['nochar', { _saveVersion: 1 }],
    ['strchar', { character: 'oops' }],
    ['strsave', 'not-an-object'],
];

test('loadPartyViewerContext matches loadPartyPlayerContext on every save shape', async () => {
    for (const [slug, value] of CASES) await kv.set(`save:${slug}`, value);
    const projectedStore = {
        mget: kv.mget.bind(kv),
        // The Postgres path: project in the store, as pgKv.mgetProjected does.
        mgetProjected: async (keys: string[], projection: Parameters<typeof projectKvValue>[1]) =>
            (await kv.mget(...keys)).map((value) => projectKvValue(value, projection)),
    };
    for (const slug of [...CASES.map(([s]) => s), 'missing-save', '']) {
        const full = await party.loadPartyPlayerContext(slug);
        const expected = full ? { slug: full.slug, clanName: full.clanName } : null;
        assert.deepEqual(await party.loadPartyViewerContext(slug), expected, `fallback store: ${slug}`);
        assert.deepEqual(await party.loadPartyViewerContext(slug, projectedStore), expected, `projected store: ${slug}`);
    }
    assert.deepEqual(await party.loadPartyViewerContext('viewerok'), { slug: 'viewerok', clanName: 'The Testers' });
});

function mockRes() {
    const res = {
        statusCode: 0, body: undefined as unknown, headers: {} as Record<string, string>,
        setHeader(name: string, value: string) { res.headers[name.toLowerCase()] = value; return res; },
        status(code: number) { res.statusCode = code; return res; },
        json(body: unknown) { res.body = body; return res; },
        end() { return res; },
    };
    return res;
}

test('the party GET answers from the projection without reading the full save', async () => {
    await kv.set('save:viewerok', { character: { name: 'Viewer Ok', clan: 'The Testers' } });
    const originalGet = kv.get.bind(kv);
    const originalKeys = kv.keys.bind(kv);
    const fullSaveReads: string[] = [];
    const scans: string[] = [];
    kv.get = (async (key: string) => {
        if (key.startsWith('save:')) fullSaveReads.push(key);
        return originalGet(key);
    }) as typeof kv.get;
    kv.keys = (async (pattern: string) => { scans.push(pattern); return originalKeys(pattern); }) as typeof kv.keys;
    try {
        const res = mockRes();
        await handler({
            method: 'GET', query: { playerName: 'viewerok' }, body: undefined,
            headers: { 'x-player-name': 'viewerok', 'x-player-token': token, 'x-forwarded-for': '10.93.0.1' }, socket: { remoteAddress: '127.0.0.1' },
        } as never, res as never);
        assert.equal(res.statusCode, 200, JSON.stringify(res.body));
        assert.equal((res.body as Json).ok, true);
        assert.equal(res.headers['cache-control'], 'private, no-store');
        assert.deepEqual(fullSaveReads, []);
        // A clan with no open lobby must not walk every party key on each poll.
        assert.deepEqual(scans, [], 'an idle poll scans no keys');

        await kv.set('save:viewerok', { character: { name: 'Viewer Ok' } });
        const clanless = mockRes();
        await handler({
            method: 'GET', query: { playerName: 'viewerok' }, body: undefined,
            headers: { 'x-player-name': 'viewerok', 'x-player-token': token, 'x-forwarded-for': '10.93.0.1' }, socket: { remoteAddress: '127.0.0.1' },
        } as never, clanless as never);
        assert.equal(clanless.statusCode, 400);
        assert.deepEqual(clanless.body, { error: 'Join a clan before forming an operation party.' });
    } finally {
        kv.get = originalGet as typeof kv.get;
        kv.keys = originalKeys as typeof kv.keys;
    }
});

test('the party envelope loads listed parties in one batch, not one read per party', async (t) => {
    const player = (slug: string) => ({ slug, displayName: slug, clanName: 'Batch Clan', saveVersion: 1, character: {} });
    const ids: string[] = [];
    for (const [index, slug] of ['batchone', 'batchtwo'].entries()) {
        const record = party.createPartyRecord({ player: player(slug), weekId: 'w', bossId: 'b', sectorId: 1, visibility: 'public', now: 1_000 + index });
        await party.saveParty(record);
        ids.push(record.id);
    }
    const gets = t.mock.method(kv, 'get');
    const envelope = await party.partyEnvelope({ slug: 'batchviewer', clanName: 'Batch Clan' }, 2_000);
    assert.deepEqual(envelope.publicParties.map((entry) => entry.id), ids);
    assert.ok(!gets.mock.calls.some((call) => String(call.arguments[0]).startsWith('clan-boss:party:cbp-')));
});

type PartyResponse = { party: import('./_party.js').StoredParty | null; invitations: { id: string }[] };
async function partyRequest(slug: string, body?: Json, status = 200) {
    const token = (await import('../_auth.js')).issuePlayerToken(slug)!;
    const res = mockRes();
    await handler({
        method: body ? 'POST' : 'GET', query: { playerName: slug }, body: body && { ...body, playerName: slug },
        headers: { 'x-player-name': slug, 'x-player-token': token }, socket: { remoteAddress: '127.0.0.1' },
    } as never, res as never);
    assert.equal(res.statusCode, status, JSON.stringify(res.body));
    return res.body as PartyResponse;
}

async function privateLobby(id: string) {
    const host = 'host' + id, guest = 'guest' + id, clanName = 'Reeds' + id;
    for (const name of [host, guest]) await kv.set(`save:${name}`, { character: { name, clan: clanName } });
    const player = (await party.loadPartyPlayerContext(host))!;
    const record = await party.createParty({ player, bossId: 'oni-warlord', sectorId: 66,
        weekId: (await import('./_storage.js')).clanBossWeekId(Date.now()), visibility: 'private', now: Date.now() - 300_000 });
    const command = (action: string, expectedVersion: number) => ({
        action, partyId: record.id, expectedVersion, requestId: `request-${id}-${action}-${expectedVersion}`,
        ...(action === 'invite' ? { target: guest } : {}),
    });
    return { host, guest, record, command, player };
}

test('a heartbeat refreshes the online leader without invalidating a pending invitation', async () => {
    const { host, guest, record, command } = await privateLobby('signal');
    await partyRequest(host, command('invite', 1));
    const refreshed = await partyRequest(host);
    assert.ok(refreshed.party!.members[0]!.lastSeenAt > record.members[0]!.lastSeenAt);
    assert.equal(refreshed.party!.version, 2);
    assert.equal((await partyRequest(guest)).invitations[0]?.id, record.id);
    const accepted = await partyRequest(guest, command('join', 2));
    assert.equal(accepted.party!.members.length, 2);
    assert.deepEqual(accepted.invitations, []);
});

for (const decision of ['decline', 'join']) {
    test(`a retried ${decision} cannot remove a later invitation to the same party`, async () => {
        const { host, guest, record, command } = await privateLobby(decision);
        await partyRequest(host, command('invite', 1));
        const reply = command(decision, 2);
        await partyRequest(guest, reply);
        if (decision === 'join') await partyRequest(guest, command('leave', 3));
        await partyRequest(host, command('invite', decision === 'join' ? 4 : 3));
        assert.equal((await partyRequest(guest)).invitations.length, 1);
        const replay = await partyRequest(guest, reply);
        assert.equal(replay.party, null);
        assert.equal(replay.invitations[0]?.id, record.id);
        assert.equal(await kv.get(party.partyPlayerKey(guest)), null);
        assert.equal((await partyRequest(guest, command('join', decision === 'join' ? 5 : 4))).party?.members.length, 2);
    });
}

test('an interrupted invitation index still lets the intended player respond', async () => {
    const { host, guest, record, command } = await privateLobby('missed');
    await partyRequest(host, command('invite', 1));
    await kv.del(party.partyInviteKey(guest));
    assert.equal((await partyRequest(guest)).invitations[0]?.id, record.id);
    await partyRequest(guest, command('decline', 2));
    assert.deepEqual((await partyRequest(guest)).invitations, []);
});

test('a failed join binding leaves the private seat and invite available to retry', async () => {
    const { host, guest, record, command } = await privateLobby('retry');
    await partyRequest(host, command('invite', 1));
    const set = kv.set.bind(kv);
    try {
        kv.set = (async (...args: Parameters<typeof kv.set>) => {
            if (args[0] === party.partyPlayerKey(guest)) throw new Error('party binding unavailable');
            return set(...args);
        }) as typeof kv.set;
        await partyRequest(guest, command('join', 2), 500);
    } finally { kv.set = set; }
    assert.equal((await party.loadParty(record.id))!.members.length, 1);
    assert.equal((await partyRequest(guest)).invitations.length, 1);
    assert.equal((await partyRequest(guest, command('join', 2))).party?.members.length, 2);
});

test('a delayed invitation cannot be issued after the assault starts', async () => {
    const { host, record, command } = await privateLobby('locked');
    await party.saveParty({ ...record, status: 'active' });
    await partyRequest(host, command('invite', 1), 409);
    assert.deepEqual((await party.loadParty(record.id))!.invitedSlugs, []);
});

test('a lobby poll between the reservation and roster writes cannot clear a joining player', async () => {
    const { host, guest, record, command } = await privateLobby('poll');
    await partyRequest(host, command('invite', 1));
    let polls = 0;
    const set = kv.set.bind(kv);
    try {
        kv.set = (async (...args: Parameters<typeof kv.set>) => {
            if (args[0] === party.partyKey(record.id)) {
                const poll = await partyRequest(guest);
                assert.equal(poll.party, null);
                assert.equal(await kv.get(party.partyPlayerKey(guest)), record.id);
                polls++;
            }
            return set(...args);
        }) as typeof kv.set;
        assert.equal((await partyRequest(guest, command('join', 2))).party?.id, record.id);
    } finally { kv.set = set; }
    assert.equal(polls, 1);
    assert.equal((await partyRequest(guest)).party?.members.length, 2);
});

test('an interrupted roster write can be retried without duplicating the guest', async () => {
    const { host, guest, record, command } = await privateLobby('roster');
    await partyRequest(host, command('invite', 1));
    const set = kv.set.bind(kv);
    try {
        kv.set = (async (...args: Parameters<typeof kv.set>) => {
            if (args[0] === party.partyKey(record.id)) throw new Error('roster unavailable');
            return set(...args);
        }) as typeof kv.set;
        await partyRequest(guest, command('join', 2), 500);
    } finally { kv.set = set; }
    assert.equal((await partyRequest(guest)).party, null);
    const reply = await partyRequest(guest, command('join', 2));
    assert.deepEqual(reply.party?.members.map((m) => m.slug), [host, guest]);
    assert.equal(await kv.get(party.partyPlayerKey(guest)), record.id);
});

test('late cleanup and stale heartbeats cannot undo a rejoin', async () => {
    const { host, guest, record, command } = await privateLobby('rejoin');
    await partyRequest(host, command('invite', 1));
    await partyRequest(guest, command('join', 2));
    await partyRequest(guest, command('leave', 3));
    await partyRequest(host, command('invite', 4));
    const reply = await partyRequest(guest, command('join', 5));
    await party.clearDepartedPartyIndex(guest, record.id);
    assert.equal(await kv.get(party.partyPlayerKey(guest)), record.id);
    const stale = await party.heartbeatParty(record.id, guest, 1);
    assert.equal(stale?.members.at(1)?.lastSeenAt, reply.party?.members.at(1)?.lastSeenAt);
    assert.equal(stale?.updatedAt, reply.party?.updatedAt);
});
