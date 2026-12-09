import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'coast-banner-test-secret';

/*
 * The clan's coast banner and the faction-action check
 * (docs/coast-of-exiles-plan.md, sections 7 and 8): the founder or a leader
 * sets it, never during a coast contest, a clan save cannot forge it, and a
 * faction action needs pledge + matching banner + a Fortified Dojo.
 */

type Json = Record<string, any>;
type Handler = (req: unknown, res: unknown) => Promise<unknown>;
let kv: typeof import('../_storage.js').kv;
let issueToken: typeof import('../_auth.js').issuePlayerToken;
let clanRecordKey: typeof import('../_utils.js').clanRecordKey;
let faction: Handler;
let banner: typeof import('./_banner.js');
let validateClan: typeof import('../_clan-save-validate.js');

before(async () => {
    ({ kv } = await import('../_storage.js'));
    issueToken = (await import('../_auth.js')).issuePlayerToken;
    ({ clanRecordKey } = await import('../_utils.js'));
    faction = (await import('./faction.js')).default as unknown as Handler;
    banner = await import('./_banner.js');
    validateClan = await import('../_clan-save-validate.js');
});
beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
});

const CLAN = 'Tidewardens';
async function seed(level = 10) {
    const members = ['bn-founder', 'bn-officer', 'bn-member'];
    for (const name of members) {
        await kv.set(`save:${name}`, { _saveVersion: 1, questLines: { v: 1, active: {}, done: {} },
            character: { name, level: 85, clan: CLAN, coastPledge: { faction: 'banner', at: 1 } } });
    }
    await kv.set(clanRecordKey(CLAN), { name: CLAN, founderName: 'bn-founder', createdAt: 1_000, level, hallTier: level >= 7 ? 1 : 0,
        members: members.map((name) => ({ name, joinedAt: 1_000 })), roleOverrides: { 'bn-officer': 'Officer' } });
}
async function call(name: string, body: Json) {
    const out = { status: 200, body: {} as Json };
    const res = { setHeader() { return res; }, status(code: number) { out.status = code; return res; }, json(value: Json) { out.body = value; return res; }, end() { return res; } };
    const token = await issueToken(name);
    await faction({ method: 'POST', body: { playerName: name, ...body }, query: {}, headers: { 'x-player-name': name, 'x-player-token': token },
        socket: { remoteAddress: '127.0.4.1' } }, res);
    return out;
}
const record = async () => (await kv.get<Json>(clanRecordKey(CLAN)))!;

test('the founder sets the banner; officers and members cannot', async () => {
    await seed();
    assert.equal((await call('bn-member', { action: 'banner', faction: 'veil' })).body.errorCode, 'not-leader');
    assert.equal((await call('bn-officer', { action: 'banner', faction: 'veil' })).body.errorCode, 'not-leader');
    assert.equal((await call('bn-founder', { action: 'banner', faction: 'golden' })).body.errorCode, 'invalid-faction');
    const set = await call('bn-founder', { action: 'banner', faction: 'banner' });
    assert.equal(set.status, 200);
    assert.deepEqual([set.body.changed, set.body.banner.banner, set.body.banner.dojo], [true, 'banner', true]);
    assert.equal((await record()).coastBanner, 'banner');
    const state = await call('bn-member', { action: 'state' });
    assert.deepEqual([state.body.banner.banner, state.body.banner.canSet], ['banner', false]);
    // Taking it down is allowed too.
    assert.equal((await call('bn-founder', { action: 'banner', faction: null })).body.banner.banner, null);
});

test('the banner does not change while the clan has a coast contest running', async () => {
    await seed();
    await call('bn-founder', { action: 'banner', faction: 'banner' });
    const { COAST_SECTOR_MIN, COAST_SECTOR_MAX } = await import('../../shared/world-maps.js');
    const land = await import('./_land.js');
    let sector = COAST_SECTOR_MIN;
    while (sector <= COAST_SECTOR_MAX && !land.isContestableCoastSector(sector)) sector++;
    const now = Date.now();
    await kv.set(land.coastContestKey(sector), { id: 'c1', sector, clan: CLAN, clanSlug: CLAN.toLowerCase(), generation: 'g', declaredAt: now - 1_000,
        opensAt: now + 3_600_000, closesAt: now + 7_200_000, roster: [], points: {}, total: 0, target: 10 });
    assert.equal(await (await import('./_faction.js')).clanInCoastContest(CLAN, now), true, 'the seeded contest counts');
    const blocked = await call('bn-founder', { action: 'banner', faction: 'veil' });
    assert.deepEqual([blocked.status, blocked.body.errorCode], [409, 'contest-running']);
    assert.equal((await record()).coastBanner, 'banner');
});

test('a clan save cannot write the banner', async () => {
    await seed();
    await call('bn-founder', { action: 'banner', faction: 'banner' });
    const prev = await record();
    const out = validateClan.validateClanSaveWrite(prev, { ...prev, coastBanner: 'veil', coastBannerAt: 5 }, { callerName: 'bn-founder', isAdmin: false });
    assert.equal(out.next.coastBanner, 'banner');
    assert.equal(out.next.coastBannerAt, prev.coastBannerAt);
});

test('a faction action needs the pledge, the matching banner and a Fortified Dojo', async () => {
    await seed(3);
    assert.equal((await banner.coastFactionActionCheck('bn-member', 'veil')).ok, false);
    const noBanner = await banner.coastFactionActionCheck('bn-member', 'banner');
    assert.equal(!noBanner.ok && noBanner.code, 'banner-mismatch');
    await call('bn-founder', { action: 'banner', faction: 'banner' });
    const camp = await banner.coastFactionActionCheck('bn-member', 'banner');
    assert.equal(!camp.ok && camp.code, 'hall-tier');
    await kv.set(clanRecordKey(CLAN), { ...(await record()), level: 8, hallTier: 1 });
    assert.deepEqual(await banner.coastFactionActionCheck('bn-member', 'banner'), { ok: true, clan: CLAN });
    const veil = await banner.coastFactionActionCheck('bn-member', 'veil');
    assert.equal(!veil.ok && veil.code, 'not-pledged');
});
