import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createPartyRecord, partyView } from '../../../api/clan-boss/_party.js';
import { buildTowerEncounter } from '../../../api/towers/_encounter.js';
import { CLAN_BOSS_FLOORS } from '../../../api/towers/_floor-catalog.js';
import { applyClanBossPoll, fetchClanBoss, fetchClanBossParty, mutateClanBossParty, startClanBossAssault, settleClanBossAssault } from './clan-boss-api';

const name = 'River-Fox';
const player = { slug: 'river-fox', displayName: name, clanName: 'River', saveVersion: 1, character: { name, level: 100 } };
const party = partyView(createPartyRecord({ player, id: 'party-1', weekId: 'w', bossId: 'stone-golem', sectorId: 40, visibility: 'private', now: 20 }), 21);
const envelope = { ok: true, serverNow: 21, party, invitations: [], publicParties: [], population: { publicParties: 0, openSeats: 0 } };
const action = { playerName: name, action: 'ready', partyId: party.id, requestId: 'ready-1', expectedVersion: party.version };
const runId = 'cboss-weekly-test';
const session = buildTowerEncounter({ floor: CLAN_BOSS_FLOORS[3]!, squad: [{ id: player.slug, name, ownerSlug: player.slug,
    ai: false, character: player.character }], runId, seed: 7, partySize: 1, now: 1 });
const start = () => startClanBossAssault(name, party.id, party.version, 'start-1');
const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; });
function reply(data: unknown, status = 200) {
    globalThis.fetch = async () => Response.json(data, { status });
}

describe('Weekly Clan Boss replies', () => {
    it('keeps an inactive week distinct from missing or unsafe health and standings', async () => {
        reply({ ok: true, active: false });
        assert.equal((await fetchClanBoss(name))?.active, false);
        const live = { ok: true, active: true, inClan: true, myClan: { clanName: 'River', pool: 450, poolMax: 500, killed: false,
            damageDealt: 50, participants: 1, attemptsPerMember: 5, myAttemptsLeft: 4, rank: 1, score: 50 }, standings: [] };
        reply(live);
        assert.deepEqual(await fetchClanBoss(name), live);
        for (const bad of [{}, { ...live, myClan: {} }, { ...live, standings: [null] },
            { ...live, myClan: { ...live.myClan, poolMax: 0 } }]) {
            reply(bad);
            assert.equal(await fetchClanBoss(name), null);
        }
    });

    it('requires a complete roster with the signed-in member before publishing party state', async () => {
        reply(envelope);
        assert.deepEqual(await fetchClanBossParty(name), envelope);
        assert.equal(await fetchClanBossParty('RiverFox'), null);
        assert.equal(await fetchClanBossParty('River_Fox'), null);
        reply({ ...envelope, party: null, publicParties: [party] });
        assert.equal((await fetchClanBossParty('RiverFox'))?.publicParties.length, 1);
        for (const data of [{ ok: true }, { ...envelope, party: { ...party, members: [] } },
            { ...envelope, population: null }, { ...envelope, invitations: [{}] }, { ...envelope, party: { ...party, pings: null } }]) {
            reply(data);
            assert.equal(await fetchClanBossParty(name), null);
            assert.equal((await mutateClanBossParty(action)).ok, false);
        }
    });

    it('keeps a valid membership conflict but never switches to a rejected join target', async () => {
        reply({ error: 'Refresh your party', errorCode: 'version-conflict', party }, 409);
        const own = await mutateClanBossParty(action);
        assert.equal(own.ok, false);
        assert.equal(own.party?.version, party.version);
        assert.equal((await mutateClanBossParty({ ...action, action: 'join', playerName: 'RiverFox' })).party, null);
        reply({ error: { invalid: true }, party: {} }, 403);
        assert.equal(typeof (await mutateClanBossParty(action)).error, 'string');
    });

    it('reuses a heartbeat-only poll, then redraws when a member disconnects', () => {
        const heartbeat = { ...envelope, serverNow: 42, party: { ...party, updatedAt: 41,
            members: party.members.map(member => ({ ...member, lastSeenAt: 40 })) } };
        assert.equal(applyClanBossPoll(envelope, heartbeat), envelope);
        const offline = { ...heartbeat, serverNow: 50_000, party: { ...heartbeat.party,
            members: heartbeat.party.members.map(member => ({ ...member, connection: 'stale' as const })) } };
        assert.equal(applyClanBossPoll(envelope, offline), offline);
    });

    it('orders polls by roster revision within a party and ignores a stale membership after leaving', () => {
        const ready = { ...envelope, serverNow: 40, party: { ...party, version: 2 } };
        const left = { ...ready, serverNow: 41, party: null };
        const joined = { ...envelope, serverNow: 42, party: { ...party, id: 'party-2' } };
        assert.equal(applyClanBossPoll(ready, { ...envelope, serverNow: 43 }), ready);
        assert.equal(applyClanBossPoll(ready, { ...ready, serverNow: 45 }), ready);
        assert.equal(applyClanBossPoll(ready, null), ready);
        assert.equal(applyClanBossPoll(ready, left), left);
        assert.equal(applyClanBossPoll(left, ready), left);
        assert.equal(applyClanBossPoll(ready, joined), joined);
    });

    it('accepts a real encounter and leaves an incomplete or mismatched start unconfirmed', async () => {
        reply({ runId, session });
        assert.ok('session' in await start());
        for (const data of [null, {}, { runId, session: {} }, { runId: 'cboss-other', session },
            { runId, session: { ...session, turnQueue: null } }, { runId, session: { ...session, actors: [null] } },
            { runId, session: { ...session, map: {} } }]) {
            reply(data);
            const result = await start();
            assert.ok('error' in result && result.error && !result.status);
        }
    });

    it('requires a confirmed settlement even when the HTTP status is successful', async () => {
        for (const data of [null, {}, { ok: false }, { error: 'Still pending' }]) {
            reply(data);
            await assert.rejects(() => settleClanBossAssault(runId, name));
        }
    });
});
