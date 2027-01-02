import assert from 'node:assert/strict';
import test from 'node:test';
import { clearPvpSessionCreateIntent } from './pvp-session-intent';
import {
    fetchPlayerCombatSave,
    pvpSessionEnvironment,
    stringifyPvpSessionPayload,
    hasVersionedPvpClaimSnapshot,
    preloadPvpChallengeModules,
    pvpChallengeAcceptanceMessage,
} from './pvp-session';

test('challenge preload starts both chunks while respecting data saver and failed warmups', async () => {
    const started: string[] = [];
    const create = () => { started.push('create'); return Promise.resolve({ ready: true }); };
    const screen = () => { started.push('screen'); return Promise.reject(new Error('warmup failed')); };
    const ready = preloadPvpChallengeModules(false, create, screen);
    assert.deepEqual(started, ['screen', 'create']);
    assert.deepEqual(await ready, { ready: true });
    assert.equal(await preloadPvpChallengeModules(true, create, screen), null);
    assert.deepEqual(started, ['screen', 'create']);
});

test('completion shortcut requires a versioned server snapshot', () => {
    assert.equal(hasVersionedPvpClaimSnapshot(undefined), false);
    assert.equal(hasVersionedPvpClaimSnapshot({ character: {}, _saveVersion: 0 }), false);
    assert.equal(hasVersionedPvpClaimSnapshot({ character: {}, _saveVersion: 1 }), true);
});

test('challenge errors preserve actionable gear failures', () => {
    assert.equal(pvpChallengeAcceptanceMessage(new Error('Equipped named gear could not be loaded. Retry the battle.'), 'Sora'),
        'Equipped named gear could not be loaded. Retry the battle.');
    assert.match(pvpChallengeAcceptanceMessage(new Error('network down'), 'Sora'), /Sora's challenge could not be accepted/);
});

test('combat reads accept a matching public or private fighter without filling in an empty opponent', async t => {
    const urls: string[] = [];
    const fighter = { name: 'Jun Reed', level: 25 };
    let payload: unknown = { character: fighter };
    t.mock.method(globalThis, 'fetch', async (url: string) => {
        urls.push(url);
        return Response.json(payload);
    });
    const publicRead = await fetchPlayerCombatSave('JunReed');
    assert.equal(publicRead?.character?.name, 'Jun Reed');
    assert.equal(publicRead?.character?.level, 25);
    assert.equal(publicRead?._saveVersion, undefined);
    payload = { character: fighter, _saveVersion: 17 };
    assert.equal((await fetchPlayerCombatSave('JUN REED'))?._saveVersion, 17);
    assert.deepEqual(urls, ['/api/save/junreed?combatOnly=1', '/api/save/jun%20reed?combatOnly=1']);

    for (const broken of [
        {}, { character: {} }, { character: { avatarImage: '/portrait.webp' } },
        { character: { name: 'Jun Reed' } }, { character: { name: 'Moss', level: 25 } },
        { character: { ...fighter, level: 0 } }, { character: { ...fighter, level: 'missing' } },
        { character: fighter, _saveVersion: -1 }, { character: fighter, _saveVersion: 1.5 },
        { character: fighter, ok: false },
    ]) {
        payload = broken;
        assert.equal(await fetchPlayerCombatSave('Jun Reed'), null);
    }
    const sent = urls.length;
    assert.equal(await fetchPlayerCombatSave('!'), null);
    assert.equal(urls.length, sent);
});

test('ranked sessions stay neutral and ordinary battles keep their sealed weather', () => {
    assert.deepEqual(pvpSessionEnvironment(true, 'forest', 'Earth', 'Water'),
        { biome: 'central', weatherPositiveElement: '', weatherNegativeElement: '' });
    assert.deepEqual(pvpSessionEnvironment(false, 'forest', 'Earth', undefined),
        { biome: 'forest', weatherPositiveElement: 'Earth', weatherNegativeElement: '' });
});

test('a new battle mode or sealed environment must not reuse a conflicting session id', () => {
    const fighters = { p1Character: { name: 'Morning Brook', portrait: 'data:image/png;base64,AA' }, p2Character: { name: 'Evening' } };
    const create = (change: Record<string, unknown> = {}) => JSON.parse(stringifyPvpSessionPayload({ ...fighters, ...change }));
    try {
        clearPvpSessionCreateIntent();
        const session = create();
        assert.equal(session.p1Character.portrait, '');
        assert.equal(create({ p1Character: { name: 'MORNING BROOK', level: 32 } }).battleId, session.battleId);
        for (const change of [
            { useCurrentVitals: true }, { requireWorldCoLocation: true }, { firstPactRoad: true }, { baseRewards: true },
            { ranked: true }, { rankedKind: 'player' }, { rankedSeasonId: 2 }, { rankedSeasonEpoch: 3 },
            { biome: 'forest' }, { weatherPositiveElement: 'Water' }, { weatherNegativeElement: 'Earth' },
        ]) {
            const id = create().battleId;
            const other = create(change);
            assert.notEqual(other.battleId, id, JSON.stringify(change));
            assert.equal(create(change).battleId, other.battleId);
        }
        assert.equal(create({ battleId: session.battleId, biome: 'desert' }).battleId, session.battleId);
    } finally { clearPvpSessionCreateIntent(); }
});
