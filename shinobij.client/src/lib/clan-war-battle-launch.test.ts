import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { launchClanWarBattle } from './clan-war-battle-launch';
import { readClanWar2v2Stash } from './clan-war-2v2-api';
import type { CwChallenge } from './clan-war-api';
import { clearClanWarRoute, prepareClanWarReturn, readClanWarRoute, readClanWarRouteText, storeClanWarRoute } from './clan-war-navigation';
import { takeSectorReopen } from './sector-return';

const key = 'clanWarChallenge.v1';
const values = new Map<string, string>();
const shrine = { warId: 'night', challengeId: 'lantern', returnScreen: 'worldMap', shrineSector: 13, shrineWindowIndex: 0 };
const storage = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, value: string) => { values.set(k, value); },
    removeItem: (k: string) => { values.delete(k); },
};
beforeEach(() => {
    values.clear();
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storage });
});
afterEach(() => {
    takeSectorReopen();
    Reflect.deleteProperty(globalThis, 'sessionStorage');
});

function challenge(mode: CwChallenge['mode'], id: string): CwChallenge {
    return { id, status: 'accepted', mode, fromClan: 'Ash', fromPlayer: 'Ember', acceptedPlayer: 'Briar',
        createdAt: 1, expiresAt: 120_000 };
}

test('the finished card table remembers its shrine after the challenge has cleared', () => {
    values.set(key, JSON.stringify(shrine));
    const origin = readClanWarRoute();
    clearClanWarRoute(JSON.stringify(shrine));
    assert.equal(values.has(key), false);
    assert.equal(prepareClanWarReturn(origin), 'worldMap');
    assert.equal(takeSectorReopen(), 13);
    assert.equal(takeSectorReopen(), null);
    assert.deepEqual(JSON.parse(values.get('clan.shrineReopen')!), { warId: 'night', index: 0 });
});

test('a full session store cannot redirect a return from a shrine to the clan hall', t => {
    values.set(key, JSON.stringify(shrine));
    t.mock.method(storage, 'setItem', () => { throw new Error('storage full'); });
    assert.equal(prepareClanWarReturn(), 'worldMap');
    assert.equal(takeSectorReopen(), 13);
});

test('an invalid match bookmark cannot crash a restored battle or supply a bogus seat', () => {
    for (const value of ['null', 'false', '[]', '"missing"', '{"warId":"night","challengeId":12}', '{}']) {
        values.set(key, value);
        assert.deepEqual(readClanWar2v2Stash(), {});
    }
});

test('a retained table can never clear a newly selected challenge', () => {
    storeClanWarRoute(shrine);
    const original = readClanWarRouteText()!;
    storeClanWarRoute({ ...shrine, challengeId: 'next' });
    clearClanWarRoute(original);
    assert.equal(readClanWarRoute().challengeId, 'next');
    const current = readClanWarRouteText()!;
    clearClanWarRoute(current);
    assert.equal(values.has(key), false);
});

test('a storage quota failure opens the new match in this tab instead of the old one', t => {
    storeClanWarRoute(shrine);
    t.mock.method(storage, 'setItem', () => { throw new Error('storage full'); });
    storeClanWarRoute({ ...shrine, challengeId: 'second' });
    const transient = readClanWarRouteText()!;
    try {
        assert.equal(readClanWar2v2Stash().challengeId, 'second');
        clearClanWarRoute(JSON.stringify(shrine));
        assert.equal(readClanWarRoute().challengeId, 'second');
    } finally {
        clearClanWarRoute(transient);
    }
    assert.equal(values.has(key), false);
});

test('a late duel response cannot overwrite a newly opened clan match', async () => {
    const screens: string[] = [];
    const installed: string[] = [];
    let ready!: () => void;
    const pending = new Promise<void>(resolve => { ready = resolve; });
    let finish!: () => void;
    const held = new Promise<void>(resolve => { finish = resolve; });
    const context = {
        ownerName: 'Ember', currentBiome: 'forest', currentWeather: 'clear',
        capturePvpCreateScope: () => ({ signal: new AbortController().signal, isCurrent: () => true }),
        setScreen: (screen: string) => screens.push(screen),
        setPvpBattleId: (id: string) => installed.push(id),
        setPvpSeedSession() {}, setPvpRole() {}, setPvpBattleContext() {},
        loadPvpSessionCreate: async () => ({
            async createPvpSessionWithRecovery() {
                ready();
                await held;
                return { kind: 'created', battleId: 'old-battle', session: {} };
            },
        }),
    } as unknown as Parameters<typeof launchClanWarBattle>[0];
    launchClanWarBattle(context, challenge('pvp1v1', 'first'), 'morning');
    await pending;
    launchClanWarBattle(context, challenge('tilecards', 'second'), 'night');
    finish();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(screens, ['tilecardsDuel']);
    assert.deepEqual(installed, []);
    assert.equal(JSON.parse(values.get(key)!).challengeId, 'second');
    assert.equal(JSON.parse(values.get(key)!).battleId, null);
});
