import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

test('roster projection preserves settled vitals, travel, public profile and pet eligibility without full save transfer', async t => {
    const { kv } = await import('../_storage.js');
    const { projectKvValue } = await import('../_storage-projection.js');
    const { __clearProcCache } = await import('../_proc-cache.js');
    const { WORLD_GEO_VERSION } = await import('../../shared/sector-geo.js');
    const handler = (await import('./roster.js')).default as unknown as (req: never, res: never) => Promise<unknown>;
    __clearProcCache();
    t.after(__clearProcCache);
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const model = { assetId: 'a'.repeat(32), version: 'b'.repeat(64) };
    const character = {
        name: 'Projection Ninja', level: 20, village: 'Stormveil Village', specialty: 'Ninjutsu',
        hp: 5, maxHp: 100, chakra: 4, maxChakra: 100, stamina: 3, maxStamina: 100,
        ryo: 999, stats: {}, inventory: ['private-item'], pets: [],
        accountName: 'River Wren', xp: 9999999, unspentStats: 83, clan: 'Wings',
        rankedWins: 31, rankedRating: 1150, petRankedRating: 1411, professionXp: 345,
        totalPvpKills: 18, totalPetWins: 72, totalEndlessTowerWins: 58,
        warsWon: 5, lifetimeWarDamage: 6719, warMvpCount: 1,
        nindo: 'Stay true.', nindoBg: 'moon',
        serverTitles: ['Stormbreaker'], customTitle: 'Stormbreaker', customTitleIcon: '🌙', customTitleStyle: 'frost',
        avatarBanner: 'fang', weeklyBossKills: { '2026-W47': 'dawn-warden' },
        playerModel: model, playerModelOwnerId: '40b5ed43-540d-4c9b-9e38-36a34b29ee7c',
        playerModelSlots: [model, { assetId: 'c'.repeat(32), version: 'd'.repeat(64) }],
        examsPassed: ['genin', 'chunin'],
        unlockedAchievements: ['exam-genin', 'unknown-private-sentinel'],
        achievementUnlockedAt: { 'exam-genin': 1234, 'unknown-private-sentinel': 5678 },
        claimedAchievementRewards: ['exam-genin'],
        elderWinDays: [{ day: '2026-09-09', village: 'stormveilvillage', pvp: 1, pve: 2 }],
        elderRankedWinReceipts: [{ id: 'private-match', at: now }],
        // Bookkeeping that only grows with play and no other player's screen reads.
        redeemedDungeonRuns: Array.from({ length: 300 }, (_, i) => `run-${i}`),
        petBreedingHatchReceipts: [{ sessionId: 'hatch-1' }], raidProgressionSettlements: [{ version: 1 }],
        wandererCooldowns: { 'wanderer-a': now }, pendingCombatMissionClaims: ['claim-1'],
        storyEpilogues: [{ id: 'epilogue-dropped' }],
        // Owner ruling 2026-11-29 (P8): only named fields go out.
        storyTitle: 'Ash-Walker', equippedBloodlineId: 'bl-1', equipment: { weapon: 'w' },
        someFutureField: 'never-listed',
    };
    const save = {
        savedBloodlines: [{ id: 'bl-1', name: 'Ember Line', lore: 'Born of the furnace.', rank: 'S Rank', totalPoints: 90, jutsus: [{ id: 'secret-jutsu' }] }],
        character, worldGeoV: WORLD_GEO_VERSION, currentSector: 39,
        pendingTravel: { destinationSector: 40, arrivalAt: Date.now() - 10_000 },
        // Live main settles regeneration from its independent cursor, even
        // when an unrelated write refreshed the general save timestamp.
        _saveAt: now, _regenAt: now - 10_000, _saveVersion: 9,
        creatorEvents: [{ script: 'x'.repeat(100_000) }], savedImages: { private: 'large' },
    };
    await kv.set('save:projectionninja', save);
    // Seen recently: a first load carries only players active this week (_roster-delta.ts).
    await kv.hset('player:registry', { projectionninja: { name: 'Projection Ninja', level: 20, lastSeen: now } });
    let projections = 0;
    kv.mgetProjected = async (keys, projection) => {
        projections++;
        assert.deepEqual(keys, ['save:projectionninja']);
        const projected = projectKvValue(save, projection)!;
        assert.equal(projected._regenAt, save._regenAt);
        assert.ok(!('creatorEvents' in projected) && !('savedImages' in projected));
        return [projected];
    };
    t.after(() => { delete kv.mgetProjected; });
    let body: { players: Array<Record<string, unknown>> } | undefined;
    const res = { setHeader() {}, status() { return this; }, json(value: typeof body) { body = value; }, end() {} };
    await handler({ method: 'GET', query: {}, headers: {} } as never, res as never);
    assert.equal(projections, 1);
    const player = body!.players[0];
    const publicChar = player.character as Record<string, unknown>;
    assert.equal(publicChar.nindo, 'Stay true.');
    assert.equal(publicChar.avatarBanner, 'fang');
    assert.ok(!('weeklyBossKills' in publicChar));
    assert.ok((publicChar.unlockedAchievements as string[]).includes('exam-genin'));
    assert.ok((publicChar.unlockedAchievements as string[]).includes('exam-chunin'));
    assert.ok(!(publicChar.unlockedAchievements as string[]).includes('unknown-private-sentinel'));
    assert.deepEqual(publicChar.achievementUnlockedAt, { 'exam-genin': 1234 });
    assert.ok(!('examsPassed' in publicChar));
    assert.ok(!('claimedAchievementRewards' in publicChar));
    assert.ok(Number(publicChar.hp) >= 15);
    assert.ok(!('ryo' in publicChar) && !('inventory' in publicChar));
    assert.deepEqual(publicChar.playerModel, model);
    assert.ok(!('playerModelOwnerId' in publicChar) && !('playerModelSlots' in publicChar));
    assert.ok(!('elderWinDays' in publicChar) && !('elderRankedWinReceipts' in publicChar));
    for (const field of ['redeemedDungeonRuns', 'petBreedingHatchReceipts', 'raidProgressionSettlements', 'wandererCooldowns', 'pendingCombatMissionClaims']) {
        assert.ok(!(field in publicChar), `${field} is bookkeeping, not roster display data`);
    }
    assert.ok(!('storyEpilogues' in publicChar) && !('someFutureField' in publicChar), 'a field not on the public list never goes out');
    assert.ok(!('equipment' in publicChar) && !('equippedBloodlineId' in publicChar));
    assert.equal(publicChar.storyTitle, 'Ash-Walker');
    assert.deepEqual(publicChar.publicBloodline, { name: 'Ember Line', lore: 'Born of the furnace.' }, 'bloodline shows name and lore only');
    assert.equal(player.currentSector, 39, 'a legacy client mask is not travel authority');
    assert.equal(player.sleeping, true);
    assert.deepEqual(player.eligiblePets, []);
    assert.deepEqual(await kv.get('save:projectionninja'), save, 'read projection must not replace the save');

    // Online players prefer a slim presence frame. That frame must neither
    // erase the saved record nor publish client-reported achievement claims.
    const { onlineStore } = await import('../_realtime/online-store.js');
    t.mock.method(onlineStore, 'list', () => [{
        name: 'projectionninja', sector: 39, lastSeenAt: now,
        character: { name: 'Projection Ninja', level: 20, rankedRating: 2999, professionXp: 5555,
            avatarBanner: 'crown', customTitle: 'Retired Honor', customTitleStyle: 'ember', unlockedAchievements: ['exam-special-jonin'], examsPassed: ['specialJonin'] },
    }] as unknown as ReturnType<typeof onlineStore.list>);
    __clearProcCache();
    await handler({ method: 'GET', query: {}, headers: {} } as never, res as never);
    const online = body!.players[0];
    assert.equal(body!.players.length, 1, 'display name and live slug must not duplicate a player');
    assert.equal(online.online, true);
    assert.equal(online.sleeping, false, 'a spaced display name must not be mistaken for an offline camp');
    const onlineCharacter = online.character as Record<string, unknown>;
    assert.deepEqual(onlineCharacter.unlockedAchievements, publicChar.unlockedAchievements);
    assert.deepEqual(onlineCharacter.achievementUnlockedAt, publicChar.achievementUnlockedAt);
    assert.equal(onlineCharacter.nindo, 'Stay true.');
    assert.equal(onlineCharacter.avatarBanner, 'fang', 'the saved banner wins over presence');
    assert.equal(onlineCharacter.customTitle, 'Stormbreaker');
    assert.equal(onlineCharacter.customTitleStyle, 'frost');
    assert.equal(onlineCharacter.customTitleIcon, '🌙');
    assert.ok(!('weeklyBossKills' in onlineCharacter));
    assert.ok(!('serverTitles' in onlineCharacter));
    assert.equal(onlineCharacter.storyTitle, 'Ash-Walker', 'an online player still shows the saved story title');
    assert.deepEqual(onlineCharacter.publicBloodline, publicChar.publicBloodline);
    assert.equal(publicChar.xp, 83, 'offline points include the unspent pool, without retired XP');
    assert.equal(onlineCharacter.xp, publicChar.xp, 'coming online keeps the earned point total');
    for (const key of ['accountName', 'clan', 'rankedWins', 'rankedRating', 'petRankedRating', 'professionXp',
        'totalPvpKills', 'totalPetWins', 'totalEndlessTowerWins', 'warsWon', 'lifetimeWarDamage', 'warMvpCount'] as const) {
        assert.equal(onlineCharacter[key], character[key], `saved ${key} on the Hall board`);
    }
    for (const row of [publicChar, onlineCharacter]) {
        assert.ok(!('unspentStats' in row) && !('stats' in row) && !('ryo' in row) && !('inventory' in row));
    }
    assert.deepEqual(await kv.get('save:projectionninja'), save, 'standings are a public read only');
});

test('roster pets show looks only (owner ruling 2026-11-29)', async () => {
    const { projectEligibleRosterPets, publicBloodline } = await import('./roster.js');
    const pet = { id: 'p1', name: 'Kit', image: 'i', rarity: 'Rare', level: 12, element: 'Fire', species: 'fox', paletteVariantId: 'v2',
        hp: 900, attack: 80, defense: 70, speed: 60, jutsus: ['bite'], xp: 400, trait: 'Ferocious', training: { endsAt: 1 } };
    const [shown] = projectEligibleRosterPets({ pets: [pet], activePetIds: ['p1'] }) as Array<Record<string, unknown>>;
    assert.ok(shown, 'the carried pet is listed');
    for (const hidden of ['hp', 'attack', 'defense', 'speed', 'jutsus', 'xp', 'trait', 'training']) assert.ok(!(hidden in shown), hidden);
    assert.equal(shown.name, 'Kit');
    assert.equal(shown.paletteVariantId, 'v2');
    assert.equal(publicBloodline([{ id: 'a', name: 'A' }], 'missing'), undefined);
    assert.equal(publicBloodline(undefined, 'a'), undefined);
    assert.deepEqual(publicBloodline([{ id: 'a', name: 'A', lore: 'x'.repeat(900) }], 'a'), { name: 'A', lore: 'x'.repeat(600) });
});

test('a remembered save slice is never altered and still settles on every build', async t => {
    const { kv } = await import('../_storage.js');
    const { __clearProcCache } = await import('../_proc-cache.js');
    const { WORLD_GEO_VERSION } = await import('../../shared/sector-geo.js');
    const handler = (await import('./roster.js')).default as unknown as (req: never, res: never) => Promise<unknown>;
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const freeze = <T>(value: T): T => {
        if (value && typeof value === 'object') Object.values(value).forEach(freeze);
        return Object.freeze(value);
    };
    const stored = freeze({
        character: { name: 'Frozen Ninja', level: 20, village: 'Stormveil Village', hp: 5, maxHp: 1000, chakra: 4, maxChakra: 100,
            stamina: 3, maxStamina: 100, stats: {}, inventory: [], pets: [], examsPassed: ['genin'], unlockedAchievements: [] },
        worldGeoV: WORLD_GEO_VERSION, currentSector: 39, _saveAt: now, _regenAt: now - 10_000,
    });
    await kv.hset('player:registry', { frozenninja: { name: 'Frozen Ninja', level: 20, lastSeen: now } });
    const asked: (string | null)[] = [];
    kv.mgetProjectedIfChanged = async (keys, known) => keys.map((key, i) => {
        if (key !== 'save:frozenninja') return null;
        asked.push(known[i]);
        return known[i] === 'v1' ? { version: 'v1' } : { version: 'v1', value: stored };
    });
    t.after(() => { delete kv.mgetProjectedIfChanged; __clearProcCache(); });
    const build = async () => {
        let body: { players: Array<Record<string, any>> } | undefined;
        const res = { setHeader() {}, status() { return this; }, json(value: typeof body) { body = value; }, end() {} };
        __clearProcCache();
        await handler({ method: 'GET', query: {}, headers: {} } as never, res as never);
        return body!.players.find(player => player.name === 'Frozen Ninja' || player.character?.name === 'Frozen Ninja');
    };
    const first = await build();
    now += 20_000;
    const second = await build();
    assert.deepEqual(asked, [null, 'v1']);
    assert.ok(first && second, 'the player stays listed when the slice is reused');
    assert.ok(second.character.hp > first.character.hp, 'regeneration is worked out again on the reused slice');
});
