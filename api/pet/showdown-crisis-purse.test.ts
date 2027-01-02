import { withSaveWriteOutage } from '../../scripts/test-fixtures/save-outage.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';

/*
 * The L80 world crisis companion front pays the same side-mode purse as the
 * shinobi front (owner amendment A7): 0.5 x A(L) per active minute of a WON
 * deployment, once, receipted in the save. The showdown is server-simulated,
 * so its own createdAt and circuitFinishedAt are the fight's clock.
 */
process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = randomBytes(32).toString('hex');
process.env.SHINOBIX_QA_MEMORY_KV = '1';

const SRC = readFileSync(join(process.cwd(), 'api', 'pet', 'showdown.ts'), 'utf8');
const PLAYER = 'crisiscompanion';
const MINUTE = 60_000;

let kv: typeof import('../_storage.js').kv;
let purses: typeof import('../_activity-purse.js');

before(async () => {
    ({ kv } = await import('../_storage.js'));
    purses = await import('../_activity-purse.js');
    await kv.set(`save:${PLAYER}`, { character: { name: PLAYER, level: 80, ryo: 1_000 } });
});

after(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
});

describe('L80 crisis companion-front purse', () => {
    it('the finishing turn credits the crisis80 purse on a win only, from the session clock', () => {
        const at = SRC.indexOf("if (crisisBinding?.crisisId === WORLD_CRISIS_80_ID && session.outcome) {");
        assert.ok(at > 0, 'the finishing-turn crisis block exists');
        const block = SRC.slice(at, SRC.indexOf('if (firstPactBinding && session.outcome)', at));
        assert.match(block, /const purse = session\.outcome === 'win'\s*\?\s*await creditActivityPurse\(\{/);
        assert.match(block, /mode: 'crisis80'/);
        assert.match(block, /outcomeId: `showdown:\$\{session\.sessionId\}`/);
        assert.match(block, /minutes: activityPurseMinutes\(session\.createdAt, session\.circuitFinishedAt\)/);
        // A conceded bout is a loss and must never reach the purse.
        const concedeAt = SRC.indexOf('const crisisBinding = bindings.worldCrisis80;');
        const concedeEnd = SRC.indexOf('const firstPactBinding = bindings.firstPact;', concedeAt);
        assert.ok(concedeAt > 0 && concedeEnd > concedeAt && concedeEnd < at, 'the concede branch precedes the finishing turn');
        assert.match(SRC.slice(concedeAt, concedeEnd), /outcome: 'loss'/);
        assert.doesNotMatch(SRC.slice(concedeAt, concedeEnd), /creditActivityPurse/);
    });

    it('a re-posted finishing turn answers with the same purse and pays once', async () => {
        const createdAt = Date.now() - 6 * MINUTE;
        const minutes = purses.activityPurseMinutes(createdAt, createdAt + 6 * MINUTE);
        const credit = () => purses.creditActivityPurse({
            mode: 'crisis80', playerSlug: PLAYER, outcomeId: 'showdown:crisis-session-1', startedAt: createdAt, minutes,
        });
        const first = await credit();
        const expected = purses.activityPurseRyo('crisis80', 80, minutes);
        assert.ok(expected > 0);
        assert.equal(first.ryo, expected);
        assert.equal(first.reason, undefined);
        const replay = await credit();
        assert.equal(replay.ryo, expected);
        assert.equal(replay.reason, 'already-paid');
        const save = await kv.get<{ character: { ryo: number } }>(`save:${PLAYER}`);
        assert.equal(save?.character.ryo, 1_000 + expected, 'paid exactly once');
    });
});

it('a late concession cannot overwrite a won defense and recovering the turn credits the original purse once', async () => {
    const { issuePlayerToken } = await import('../_auth.js');
    const showdown = (await import('./showdown.js')).default as unknown as typeof import('./showdown.js').default;
    const crisis = await import('../world-crisis-80/_state.js');
    const { worldCrisis80EncounterForVillage } = await import('../../shared/world-crisis-80.js');
    const name = 'ledgerwitness';
    const village = 'Stormveil Village';
    const key = `save:${name}`;
    const pets = ['ember', 'sprout', 'wave'].map(id => ({
        id, name: id, rarity: 'rare', element: 'Earth', level: 50, xp: 0, maxLevel: 100,
        hp: 700, attack: 150, defense: 70, speed: 50, jutsus: [], unlockedForPve: true,
    }));
    await kv.set(key, { character: { name, village, level: 80, ryo: 1000, pets }, _saveVersion: 1 });
    await kv.set(`auth:${name}`, { hash: 'hash', salt: 'salt' });
    await crisis.observeWorldCrisis80LevelCrossing({ playerName: name, beforeLevel: 79, afterLevel: 80, character: { name, village }, now: Date.now() - 10 * MINUTE });
    const balance = async () => (await kv.get<{ character: { ryo: number } }>(key))?.character.ryo;
    const request = async (action: string, fields: Record<string, unknown>) => {
        let status = 200;
        let body: { state?: { sessionId: string; outcome?: string }; worldCrisis80?: { contributed: boolean } } = {};
        const response = {
            status(code: number) { status = code; return this; },
            json(data: typeof body) { body = data; return this; },
            setHeader() { return this; }, end() { return this; },
        };
        await showdown({ method: 'POST', query: {}, body: { action, playerName: name, ...fields },
            headers: { 'x-player-name': name, 'x-player-token': issuePlayerToken(name)! }, socket: { remoteAddress: '127.0.0.1' },
        } as never, response as never);
        return { status, body };
    };
    const deploy = async () => {
        const result = await request('world-crisis-80', {
            sourceId: worldCrisis80EncounterForVillage(village).petSourceId, petIds: pets.map(p => p.id),
        });
        assert.equal(result.status, 200, JSON.stringify(result.body));
        assert.ok(result.body.state?.sessionId);
        return result.body.state.sessionId;
    };
    const conceded = await request('forfeit', { sessionId: await deploy() });
    assert.equal(conceded.status, 200);
    assert.equal(conceded.body.state?.outcome, 'loss');
    assert.equal(conceded.body.worldCrisis80?.contributed, false);
    assert.equal(await balance(), 1000);

    const sessionId = await deploy();
    const sessionKey = `pet:showdown:${name}:${sessionId}`;
    const session = await kv.get<Record<string, unknown>>(sessionKey);
    assert.ok(session);
    // The final round committed but its response and settlement were interrupted.
    const finish = Date.now();
    await kv.set(sessionKey, { ...session, createdAt: finish - 6 * MINUTE, circuitFinishedAt: finish, finished: true, outcome: 'win' });
    assert.equal((await request('forfeit', { sessionId })).status, 409);
    assert.equal(await balance(), 1000);
    const deferred = await withSaveWriteOutage(kv, name, () => request('turn', { sessionId, commands: [] }));
    assert.equal(deferred.status, 503);
    assert.equal(await balance(), 1000);
    assert.equal((await crisis.readWorldCrisis80Projection()).totalCompanionDefenses, 1);
    for (let i = 0; i < 2; i++) {
        const turn = await request('turn', { sessionId, commands: [] });
        assert.equal(turn.status, 200, JSON.stringify(turn.body));
        assert.equal(turn.body.state?.outcome, 'win');
        assert.equal(turn.body.worldCrisis80?.contributed, true);
        assert.equal((await crisis.readWorldCrisis80Projection()).totalCompanionDefenses, 1);
        assert.equal(await balance(), 1000 + purses.activityPurseRyo('crisis80', 80, purses.activityPurseMinutes(finish - 6 * MINUTE, finish)));
    }
    // A won session waiting to be claimed must not add progress to the next run.
    const lateId = await deploy();
    const lateKey = `pet:showdown:${name}:${lateId}`;
    const late = await kv.get<Record<string, unknown>>(lateKey);
    assert.ok(late);
    const now = Date.now();
    await kv.set(lateKey, { ...late, createdAt: now - 2 * MINUTE, circuitFinishedAt: now, finished: true, outcome: 'win' });
    await crisis.applyWorldCrisis80AdminAction({ action: 'resolve', now });
    await crisis.applyWorldCrisis80AdminAction({ action: 'arm', now: now + 1 });
    await crisis.applyWorldCrisis80AdminAction({ action: 'awaken-now', now: now + 2 });
    const priorBalance = await balance();
    assert.ok(priorBalance);
    for (let attempt = 0; attempt < 2; attempt++) {
        const turn = await request('turn', { sessionId: lateId, commands: [] });
        assert.equal(turn.status, 200, JSON.stringify(turn.body));
        assert.equal(turn.body.state?.outcome, 'win');
        assert.equal(turn.body.worldCrisis80?.contributed, false);
        assert.equal((await crisis.readWorldCrisis80Projection()).totalCompanionDefenses, 0);
        assert.equal(await balance(), priorBalance + purses.activityPurseRyo('crisis80', 80, 2));
    }
});
