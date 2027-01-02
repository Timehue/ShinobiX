import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { CHRONICLE_FIXED_FALLBACK_DECK } from '../../shared/chronicle-duel.js';
import { WORLD_GEO_VERSION } from '../../shared/sector-geo.js';
import { riftTargetSector } from '../sector/_rift-quest.js';
import { hollowGateRunKey, type HollowGateRunToken } from './_run-token.js';

// Rift entry used to demand 4 carried pets and a saved 40-card deck. The intro
// rift is offered at level 12 and the Card Hall opens at 17, so its own
// audience accepted the quest, travelled to the rift and was refused at the
// door. Entry now asks only what the quest already sealed.

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'hollow-gate-rift-readiness-test-secret';

type Handler = (req: never, res: never) => Promise<unknown>;
type Out = { statusCode: number; body?: Record<string, unknown> };

let handler: Handler;
let kv: typeof import('../_storage.js').kv;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;

function response() {
    const out: Out = { statusCode: 200 };
    const res = {
        setHeader: () => res,
        status: (statusCode: number) => { out.statusCode = statusCode; return res; },
        json: (body: Record<string, unknown>) => { out.body = body; return res; },
        end: () => res,
    };
    return { res: res as never, out };
}

async function postStart(playerName: string, requestId: string, cardClashDeck?: readonly string[]): Promise<Out> {
    const out = response();
    await handler({
        method: 'POST',
        body: { playerName, requestId, variantId: 'rift-legacy-echo', ...(cardClashDeck ? { cardClashDeck } : {}) },
        headers: {
            'content-type': 'application/json',
            'x-player-token': issuePlayerToken(playerName)!,
        },
        socket: { remoteAddress: '127.0.0.1' },
    } as never, out.res);
    return out.out;
}

function unpreparedSave(playerName: string) {
    const targetSector = riftTargetSector(playerName, 'rift-legacy-echo');
    return {
        _saveVersion: 1,
        currentSector: targetSector,
        activeRiftQuestSeal: { id: 'rift-legacy-echo', targetSector, baseline: 0, at: Date.now(), geoV: WORLD_GEO_VERSION },
        character: {
            // The intro rift's own audience: level 12, no companions, and a
            // Card Hall that stays sealed until the level-17 Scribe.
            name: playerName, level: 12, hp: 300, maxHp: 300, ryo: 250,
            pets: [], tileCards: [],
            itemStacks: [{ itemId: 'hollow-gate-key', count: 1 }],
        },
    };
}

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    handler = (await import('./start.js')).default as unknown as Handler;
});

after(() => {
    delete process.env.SHINOBIX_QA_MEMORY_KV;
    delete process.env.SESSION_SECRET;
});

test('a delayed cache eviction cannot reopen a closed Rift or take a daily entry', async () => {
    const name = 'rift-closed-cache';
    const original = unpreparedSave(name);
    const closed = { ...original, activeRiftQuestSeal: null };
    await kv.set(`save:${name}`, closed);
    await kv.set(`rift-quest:${name}`, original.activeRiftQuestSeal);
    const refused = await postStart(name, 'rift-closed-request-1');
    assert.equal(refused.statusCode, 409);
    assert.equal(refused.body?.error, 'rift-quest-seal-mismatch');
    assert.equal(await kv.get(`hg-runs:${name}:${new Date().toISOString().slice(0, 10)}`), null);
    assert.deepEqual(await kv.get(`save:${name}`), closed);
});

test('a cache-only Rift on an older save can still enter and bind to its run', async () => {
    const name = 'rift-cache-only';
    const { activeRiftQuestSeal, ...legacy } = unpreparedSave(name);
    await kv.set(`save:${name}`, legacy);
    await kv.set(`rift-quest:${name}`, activeRiftQuestSeal);
    const started = await postStart(name, 'rift-older-request-1');
    assert.equal(started.statusCode, 200, JSON.stringify(started.body));
    assert.ok(started.body?.token);
    const saved = await kv.get<{ activeRiftQuestSeal: { runToken: string } }>(`save:${name}`);
    assert.equal(saved?.activeRiftQuestSeal.runToken, started.body.token);
});

test('a level-12 player with no pets and no deck enters the intro rift', async (t) => {
    // The count key below takes its day from a no-argument `new Date()`, and
    // start.ts counts the entry under its own `new Date()` day. A run that
    // straddles UTC midnight between them would count the entry on the next
    // day, so this day's counter would read null instead of 1. Freeze Date
    // (Date.now and new Date alike) for the whole check.
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const playerName = 'rift-novice-player';
    const saveKey = `save:${playerName}`;
    const countKey = `hg-runs:${playerName}:${new Date().toISOString().slice(0, 10)}`;
    const original = unpreparedSave(playerName);
    await kv.set(saveKey, original);

    const started = await postStart(playerName, 'rift-novice-request-1');
    assert.equal(started.statusCode, 200, JSON.stringify(started.body));
    assert.ok(started.body?.token, 'the rift mints its run');
    assert.equal(started.body?.variantId, 'rift-legacy-echo');
    assert.ok(typeof started.body?.riftDistortionId === 'string', 'the server seals the active weekly map rule');
    assert.equal(await kv.get(countKey), 1);

    const saved = await kv.get<{ character: Record<string, unknown> }>(saveKey);
    assert.deepEqual(saved?.character.itemStacks, original.character.itemStacks, 'a rift spends no Hollow Gate key');
    assert.deepEqual(saved?.character.tileCards, [], 'entry grants no cards');
    assert.equal(saved?.character.cardClashDeck, undefined, 'entry writes no deck');
    assert.deepEqual(saved?.character.pets, [], 'entry needs no companions');
    const run = await kv.get<HollowGateRunToken>(hollowGateRunKey(playerName, String(started.body?.token)));
    assert.equal(run?.variantId, 'rift-legacy-echo');
    assert.equal(run?.floorDepth, 1);

    // A lost response replays the same paid run instead of using a second entry.
    const replay = await postStart(playerName, 'rift-novice-request-1');
    assert.equal(replay.statusCode, 200);
    assert.equal(replay.body?.token, started.body?.token);
    assert.equal(await kv.get(countKey), 1);
});

test('a deck sent by an older client is ignored rather than committed', async () => {
    const playerName = 'rift-old-client-player';
    const saveKey = `save:${playerName}`;
    await kv.set(saveKey, unpreparedSave(playerName));

    // Older builds attached the Card Hall selection so the gate could see it.
    // The gate checked it against owned cards PLUS a starter floor the player
    // might not own yet, then wrote it. Nothing from the request may reach the
    // save any more.
    const started = await postStart(playerName, 'rift-old-client-request', CHRONICLE_FIXED_FALLBACK_DECK);
    assert.equal(started.statusCode, 200, JSON.stringify(started.body));
    const saved = await kv.get<{ character: Record<string, unknown> }>(saveKey);
    assert.equal(saved?.character.cardClashDeck, undefined);
    assert.deepEqual(saved?.character.tileCards, []);
});
