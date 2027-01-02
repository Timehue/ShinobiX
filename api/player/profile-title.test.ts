import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { GLOBAL_CHAT_ROOM } from '../../shared/chat-push.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'banner-selection-local-fixture-secret';

type Handler = (request: never, response: never) => Promise<unknown>;
type Json = Record<string, unknown>;
let kv: typeof import('../_storage.js').kv;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
let profile: Handler, chat: Handler;
const player = 'reedwalker';
const village = 'Stormveil Village';

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    profile = (await import('./profile-title.js')).default as unknown as Handler;
    chat = (await import('../village/chat.js')).default as unknown as Handler;
});
after(() => {
    delete process.env.SHINOBIX_QA_MEMORY_KV;
    delete process.env.SESSION_SECRET;
});

async function post(handler: Handler, body: Json, room = village) {
    const result: { status: number; body: unknown } = { status: 200, body: null };
    const response = {
        setHeader() {},
        status(status: number) { result.status = status; return this; },
        json(value: unknown) { result.body = value; return this; },
        end() {},
    };
    await handler({
        method: 'POST', body, query: { village: room },
        headers: { 'content-type': 'application/json', 'x-player-token': issuePlayerToken(player) },
        socket: { remoteAddress: '127.0.0.1' },
    } as never, response as never);
    return result;
}

test('public flair keeps clears and suppresses reserved titles, unknown cosmetics and unearned banners', async () => {
    const { publicFlair } = await import('./_public-flair.js');
    assert.deepEqual(publicFlair({}), {});
    assert.deepEqual(publicFlair({
        customTitle: 'Admin', customTitleIcon: 'not an icon', customTitleStyle: 'missing', avatarBanner: 'crown', rankedWins: 82,
    }), { customTitle: '', customTitleIcon: '', customTitleStyle: '', avatarBanner: '' });
    assert.deepEqual(publicFlair({ avatarBanner: '', customTitle: '' }), { avatarBanner: '', customTitle: '' });
    assert.deepEqual(publicFlair({ customTitle: 'River Watch' }), { customTitle: 'River Watch' });
    assert.deepEqual(publicFlair({ customTitle: 'Pactbound', earnedTitles: ['Pactbound'] }), { customTitle: '' });
    assert.deepEqual(publicFlair({ customTitle: 'Pactbound', serverTitles: ['Pactbound'] }), { customTitle: 'Pactbound' });
    assert.deepEqual(publicFlair({ customTitle: 'Centenarian', earnedTitles: ['Centenarian'] }), { customTitle: 'Centenarian' });
});

test('story banner eligibility stays aligned with the server title vault', async () => {
    const { FIRST_PACT_TITLES, ECHOES_TITLES } = await import('../_titles-registry.js');
    const { equippedAvatarBanner } = await import('../../shared/avatar-banners.js');
    assert.equal(equippedAvatarBanner({ avatarBanner: 'pact', serverTitles: [FIRST_PACT_TITLES.complete] }), 'pact');
    assert.equal(equippedAvatarBanner({ avatarBanner: 'sunken-court', serverTitles: [ECHOES_TITLES.chapterOne] }), 'sunken-court');
});

test('only an owned banner can be equipped and published, with no charge or duplicate write', async () => {
    const { PET_BREEDING_MIGRATION_VERSION } = await import('../pet/_owned-pet.js');
    const base = {
        name: player, village, level: 95, storyProgress: 9, serverTitles: ['Stormbreaker'], customTitle: 'Stormbreaker', customTitleStyle: 'frost',
        hp: 100, maxHp: 100, chakra: 50, maxChakra: 50, stamina: 50, maxStamina: 50, stats: {}, inventory: [],
        petBreedingMigrationVersion: PET_BREEDING_MIGRATION_VERSION, fateShards: 30, ryo: 250,
    };
    await kv.set('save:' + player, { _saveVersion: 7, _saveAt: Date.now(), currentSector: 0, character: base });
    const equip = (value: unknown) => post(profile, { playerName: player, action: 'banner', value, rankedSeasonsWon: 99, serverTitles: ['Pactbound'] });
    for (const value of ['unknown', ['daybreak'], null]) assert.equal((await equip(value)).status, 400);
    for (const value of ['crown', 'pact', 'fang', 'steel']) assert.equal((await equip(value)).status, 403);
    const retiredHonor = await post(profile, { playerName: player, action: 'title', value: 'Retired Honor', earnedOnly: true });
    assert.equal(retiredHonor.status, 400);
    const selected = await equip('daybreak');
    assert.equal(selected.status, 200, JSON.stringify(selected.body));
    const reply = selected.body as { character: Json; cost: number; _saveVersion: number };
    assert.equal(reply._saveVersion, 8);
    assert.equal(reply.character.avatarBanner, 'daybreak');
    assert.equal(reply.cost, 0);
    for (const key of ['customTitle', 'customTitleStyle', 'fateShards', 'ryo'] as const) assert.equal(reply.character[key], base[key]);
    assert.equal(((await equip('daybreak')).body as Json)._saveVersion, 8);
    for (const room of [village, GLOBAL_CHAT_ROOM]) {
        const msg = await post(chat, { author: player, text: 'See you at the gate.', avatarBanner: 'crown' }, room);
        assert.equal(msg.status, 200);
        const line = (msg.body as Json[]).at(-1)!;
        assert.equal(line.avatarBanner, 'daybreak');
        assert.equal(line.customTitle, base.customTitle);
        assert.equal('storyProgress' in line, false);
        assert.equal('serverTitles' in line, false);
    }
    assert.equal((await equip('')).status, 200);
    const saved = await kv.get<{ character: Json }>('save:' + player);
    assert.equal(saved?.character.avatarBanner, '');
    const plain = await post(chat, { author: player, text: 'Back at dawn.', avatarBanner: 'crown' });
    assert.equal((plain.body as Json[]).at(-1)?.avatarBanner, undefined);
});

test('generic saves and presence cannot choose banners or provide their proofs', async () => {
    const { sanitizeCharacterSave } = await import('../save/[name].js');
    const { slimPresenceCharacter } = await import('../_realtime/presence-input.js');
    const { equippedAvatarBanner } = await import('../../shared/avatar-banners.js');
    const forged = {
        avatarBanner: 'crown', rankedSeasonsWon: 1, rankedWins: 99, ranked2v2Wins: 1, petRankedWins: 1,
        storyProgress: 9, weeklyBossKills: { '2026-W45': 'guardian' }, serverTitles: ['Pactbound'],
    };
    assert.equal(slimPresenceCharacter(forged)?.avatarBanner, undefined);
    for (const stored of [null, { character: {} }, { character: { avatarBanner: 'lantern' } }]) {
        const result = sanitizeCharacterSave({ character: forged }, stored).character as Json;
        assert.equal(result.avatarBanner, stored?.character.avatarBanner);
        for (const id of ['crown', 'pact', 'first-light', 'steel', 'wild', 'fang']) {
            assert.equal(equippedAvatarBanner({ ...result, avatarBanner: id }), '', id);
        }
    }
});

test('silence blocks custom text but permits earned titles and clearing without touching the wallet', async () => {
    const key = 'save:' + player;
    const original = { _saveVersion: 7, character: { name: player, serverTitles: ['Stormbreaker'], customTitle: 'Sage' } };
    await kv.set(key, original);
    await kv.set('mod:silence:' + player, { until: Date.now() + 60_000, reason: 'Fixture' });
    const choose = (value: string) => post(profile, { playerName: player, action: 'title', value });
    try {
        assert.equal((await choose('Wave Watch')).status, 403);
        assert.deepEqual(await kv.get(key), original);
        for (const [value, version] of [['Stormbreaker', 8], ['', 9]] as const) {
            const next = await choose(value);
            assert.equal(next.status, 200, JSON.stringify(next.body));
            const saved = await kv.get<{ character: Json; _saveVersion: number }>(key);
            assert.equal(saved?._saveVersion, version);
            assert.equal(saved?.character.customTitle, value);
            assert.equal(saved?.character.fateShards, undefined);
            assert.equal((await choose(value)).status, 200);
            assert.deepEqual(await kv.get(key), saved);
        }
    } finally {
        await kv.del('mod:silence:' + player);
    }
});

test('a repeated paid choice does not advance the save and a broken balance cannot be charged', async () => {
    const key = 'save:' + player;
    const choose = () => post(profile, { playerName: player, action: 'style', value: 'frost' });
    const original = { _saveVersion: 17, character: { name: player, fateShards: '40' } };
    await kv.set(key, original);
    assert.equal((await choose()).status, 409);
    assert.deepEqual(await kv.get(key), original);
    await kv.set(key, { _saveVersion: 17, character: { name: player, fateShards: 40 } });
    const paid = await choose();
    assert.equal(paid.status, 200, JSON.stringify(paid.body));
    assert.equal((paid.body as Json).cost, 40);
    const saved = await kv.get<{ character: Json; _saveVersion: number }>(key);
    assert.equal(saved?.character.fateShards, 0);
    const replay = await choose();
    assert.equal(replay.status, 200);
    assert.equal((replay.body as Json).cost, 0);
    assert.deepEqual(await kv.get(key), saved);
});
