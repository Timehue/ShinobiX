import assert from 'node:assert/strict';
import { before, test } from 'node:test';
process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'dungeon-command-test-secret-32chars';
type Json = Record<string, any>;
let kv: typeof import('../_storage.js').kv;
let token: typeof import('../_auth.js').issuePlayerToken;
let handler: typeof import('./showdown.js').default;
let sequence = 0;
before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken: token } = await import('../_auth.js'));
    handler = (await import('./showdown.js')).default as unknown as typeof handler;
});
async function call(name: string, body: Json) {
    const out: { status: number; body: Json } = { status: 200, body: {} };
    const res = { setHeader() { return res; }, status(value: number) { out.status = value; return res; }, json(value: Json) { out.body = value; return res; }, end() { return res; } };
    await handler({ method: 'POST', body: { playerName: name, ...body }, headers: { 'x-player-token': token(name), 'content-type': 'application/json' }, socket: { remoteAddress: `127.3.0.${++sequence}` } } as never, res as never);
    return out;
}
async function fixture(label: string) {
    const name = `dungeoncommand${label}`;
    const runToken = `runcommand${label}01`;
    const character: Json = {
        name, level: 80, ryo: 321, totalPetWins: 7, dailyPetWins: 2,
        pets: [{ id: 'hero', name: 'Dungeon Sentinel', element: 'Water', rarity: 'rare', level: 80, xp: 0, maxLevel: 100,
            hp: 10000, attack: 10000, defense: 10000, speed: 1000, unlockedForPve: true,
            jutsus: [{ name: 'Tidal Verdict', power: 500, cooldown: 1, currentCooldown: 0, kind: 'damage' }] }],
        activeDungeonRun: { token: runToken, startedAt: 1, entry: 'key', combatAuthorityVersion: 1,
            wardenDefeated: true, wardenProofId: 'wardenproof0001', cardAuthorityVersion: 1,
            cardLastOutcome: 'player', cardLastProofId: 'cardproof000001', cardSettledAt: 2,
            cardDefeated: true, cardProofId: 'cardproof000001', cardDefeatedAt: 2 },
    };
    await kv.set(`save:${name}`, { _saveVersion: 1, character });
    const start = () => call(name, { action: 'encounter', petIds: ['hero'], encounter: { kind: 'dungeon-seal', runToken }, enemyPets: [{ hp: 1 }], seed: 0 });
    return { name, runToken, character, start };
}
test('Dungeon command admission binds exact parent proof and resumes one immutable battle', async () => {
    const f = await fixture('resume');
    const denied = await call(f.name, { action: 'encounter', petIds: ['hero'], encounter: { kind: 'dungeon-seal', runToken: 'otherrun0001' } });
    assert.equal(denied.status, 409);
    const [a, b] = await Promise.all([f.start(), f.start()]);
    assert.equal(a.status, 200, JSON.stringify(a.body)); assert.equal(b.status, 200);
    assert.equal(a.body.state.sessionId, b.body.state.sessionId);
    assert.equal(a.body._saveVersion, 2);
    assert.equal(a.body.state.damageRules, 'response-v2');
    const stored = await kv.get<Json>(`pet:showdown:${f.name}:${a.body.state.sessionId}`);
    const { sealShowdownPet } = await import('../_pet-showdown/engine.js');
    const { buildDungeonCommandBeast } = await import('./_dungeon-command-beast.js');
    const expected = sealShowdownPet(buildDungeonCommandBeast());
    assert.equal(stored!.enemy[0].maxHp, expected.maxHp);
    assert.deepEqual(stored!.enemy[0].moves, expected.moves, 'art selection cannot change the fixed boss kit');
    assert.equal(stored!.enemy[0].name, 'Sealed Rare Beast');
    assert.deepEqual(stored!.dungeonRun, { runToken: f.runToken, petId: 'hero' });
    assert.equal(stored!.rewardEligible, false);
    assert.equal(stored!.rulesetVersion, 'legacy-v2', 'the authored boss remains under its calibrated gate rules');
});
test('a failed Dungeon admission leaves its parent and charge untouched, then concurrent retries spend once', async t => {
    const f = await fixture('admissionfailure');
    f.character.pets[0].loadout = { consumable: 'consum-smoke-pellet' };
    await kv.set(`save:${f.name}`, { _saveVersion: 1, character: f.character });
    const fault = t.mock.method(kv as typeof kv & { compareSetMany: NonNullable<typeof kv.compareSetMany> }, 'compareSetMany', async () => { throw new Error('fixture-admission-write-failed'); });
    assert.equal((await f.start()).status, 500);
    const unchanged = (await kv.get<Json>(`save:${f.name}`))!;
    assert.equal(unchanged._saveVersion, 1);
    assert.equal(unchanged.character.activeDungeonRun.petArenaSessionId, undefined);
    assert.equal(unchanged.character.pets[0].loadout.consumable, 'consum-smoke-pellet');
    assert.deepEqual(await kv.keys(`pet:showdown:${f.name}:*`), []);
    fault.mock.restore();
    const [a, b] = await Promise.all([f.start(), f.start()]);
    assert.equal(a.status, 200, JSON.stringify(a.body)); assert.equal(b.status, 200, JSON.stringify(b.body));
    assert.equal(a.body.state.sessionId, b.body.state.sessionId);
    const committed = (await kv.get<Json>(`save:${f.name}`))!;
    assert.equal(committed._saveVersion, 2);
    assert.equal(committed.character.pets[0].loadout.consumable, undefined);
    assert.equal(committed.character.activeDungeonRun.petArenaSessionId, a.body.state.sessionId);
});

test('a commanded win writes the parent once, pays nothing, and lost replies recover', async () => {
    const f = await fixture('win'); const opened = await f.start();
    assert.equal(opened.status, 200, JSON.stringify(opened.body));
    let state = opened.body.state;
    let final: Awaited<ReturnType<typeof call>> | undefined;
    for (let round = 0; round < 30 && !state.finished; round++) {
        final = await call(f.name, { action: 'turn', sessionId: state.sessionId, expectedRound: state.round,
            commands: [{ kind: 'move', petId: 'hero', moveIndex: 0, targetId: state.enemy[0].id }] });
        assert.equal(final.status, 200, JSON.stringify(final.body)); state = final.body.state;
    }
    assert.equal(state.outcome, 'win'); assert.equal(final!.body.reward, 0);
    const save = await kv.get<Json>(`save:${f.name}`);
    assert.equal(save!.character.activeDungeonRun.petProofId, state.sessionId);
    assert.equal(save!.character.activeDungeonRun.petDefeated, true);
    assert.equal(save!.character.ryo, 321); assert.equal(save!.character.totalPetWins, 7);
    assert.equal(save!.character.dailyPetWins, 2);
    const retry = await call(f.name, { action: 'turn', sessionId: state.sessionId, expectedRound: state.round, commands: [] });
    assert.equal(retry.status, 200); assert.equal(retry.body._saveVersion, save!._saveVersion);
    const recovered = await f.start(); assert.equal(recovered.body.completed, true);
    assert.equal(recovered.body._saveVersion, save!._saveVersion);
});
test('abandoning the parent blocks old turns, concession, and completion', async () => {
    const f = await fixture('stale'); const opened = await f.start();
    const id = opened.body.state.sessionId;
    const save = await kv.get<Json>(`save:${f.name}`);
    await kv.set(`save:${f.name}`, { ...save, character: { ...save!.character, activeDungeonRun: { ...f.character.activeDungeonRun, token: 'replacementrun01' } } });
    for (const action of ['state', 'turn', 'forfeit']) {
        const denied = await call(f.name, { action, sessionId: id, commands: [] });
        assert.ok(denied.status >= 400, `${action} cannot mutate a replaced parent`);
    }
    assert.equal((await kv.get<Json>(`pet:showdown:${f.name}:${id}`))!.round, 0);
    assert.equal((await kv.get<Json>(`save:${f.name}`))!.character.activeDungeonRun.petDefeated, undefined);
});
test('concessions remain losses and cannot grant a parent win or restart the same run', async () => {
    const f = await fixture('loss'); const opened = await f.start();
    const lost = await call(f.name, { action: 'forfeit', sessionId: opened.body.state.sessionId });
    assert.equal(lost.status, 200); assert.equal(lost.body.state.outcome, 'loss');
    assert.equal(lost.body.character.activeDungeonRun.petLastOutcome, 'loss');
    assert.notEqual(lost.body.character.activeDungeonRun.petDefeated, true);
    const resumed = await f.start(); assert.equal(resumed.body.state.sessionId, opened.body.state.sessionId);
    assert.equal(resumed.body.state.outcome, 'loss');
    assert.equal(resumed.body._saveVersion, lost.body._saveVersion);
});

test('a saved terminal session repairs an interrupted parent write on reopening', async () => {
    const f = await fixture('repair'); const opened = await f.start();
    const key = `pet:showdown:${f.name}:${opened.body.state.sessionId}`;
    const session = (await kv.get<Json>(key))!;
    // Crash after terminal combat persistence, before the parent save commit.
    await kv.set(key, { ...session, finished: true, outcome: 'win' });
    const recovered = await f.start();
    assert.equal(recovered.status, 200, JSON.stringify(recovered.body));
    assert.equal(recovered.body.character.activeDungeonRun.petDefeated, true);
    assert.equal(recovered.body._saveVersion, 3);
    assert.equal(recovered.body.character.ryo, 321);
    const retry = await f.start(); assert.equal(retry.body.completed, true);
    assert.equal(retry.body._saveVersion, 3);
});

test('Dungeon admission and settlement preserve idle regeneration through canonical save mutations', async () => {
    const f = await fixture('regen');
    const at = Date.now() - 30000;
    const tired = { ...f.character, hp: 10, maxHp: 100, chakra: 20, maxChakra: 100, stamina: 0, maxStamina: 100 };
    await kv.set(`save:${f.name}`, { _saveVersion: 1, _saveAt: at, _regenAt: at, character: tired });
    const opened = await f.start(); assert.equal(opened.status, 200, JSON.stringify(opened.body));
    assert.ok(opened.body.character.hp >= 40);
    const save = (await kv.get<Json>(`save:${f.name}`))!;
    await kv.set(`save:${f.name}`, { ...save, _saveAt: at, _regenAt: at, character: { ...save.character, hp: 10, chakra: 20, stamina: 0 } });
    const settled = await call(f.name, { action: 'forfeit', sessionId: opened.body.state.sessionId });
    assert.equal(settled.status, 200, JSON.stringify(settled.body));
    for (const character of [settled.body.character, (await kv.get<Json>(`save:${f.name}`))!.character]) {
        assert.ok(character.hp >= 40); assert.ok(character.chakra >= 50); assert.ok(character.stamina >= 30);
    }
    assert.equal(settled.body._saveVersion, 3);
});

test('Dungeon admission spends the kickoff item once and preserves a same-ID replacement equipped later', async () => {
    for (const replace of [false, true]) {
        const f = await fixture(replace ? 'newitem' : 'item');
        f.character.pets[0].loadout = { consumable: 'consum-smoke-pellet' };
        await kv.set(`save:${f.name}`, { _saveVersion: 1, character: f.character });
        const opened = await f.start(); assert.equal(opened.status, 200);
        const save = (await kv.get<Json>(`save:${f.name}`))!;
        assert.equal(save.character.pets[0].loadout.consumable, undefined, 'the sealed charge is paid at entry');
        if (replace) {
            save.character.pets[0].loadout.consumable = 'consum-smoke-pellet';
            await kv.set(`save:${f.name}`, save);
        }
        const settled = await call(f.name, { action: 'forfeit', sessionId: opened.body.state.sessionId });
        assert.equal(settled.status, 200);
        assert.equal(settled.body.character.pets[0].loadout.consumable, replace ? 'consum-smoke-pellet' : undefined);
        const retry = await call(f.name, { action: 'forfeit', sessionId: opened.body.state.sessionId });
        assert.equal(retry.body._saveVersion, settled.body._saveVersion);
        assert.equal(retry.body.character.pets[0].loadout.consumable, replace ? 'consum-smoke-pellet' : undefined);
    }
});

test('a retained Dungeon session preserves its legacy terminal charge owner exactly once', async () => {
    const f = await fixture('legacycharge');
    f.character.pets[0].loadout = { consumable: 'consum-smoke-pellet' };
    await kv.set(`save:${f.name}`, { _saveVersion: 1, character: f.character });
    const opened = await f.start(); assert.equal(opened.status, 200);
    const sessionKey = `pet:showdown:${f.name}:${opened.body.state.sessionId}`;
    const session = (await kv.get<Json>(sessionKey))!;
    delete session.consumablesCommitted;
    await kv.set(sessionKey, session);
    const saved = (await kv.get<Json>(`save:${f.name}`))!;
    saved.character.pets[0].loadout.consumable = 'consum-smoke-pellet';
    await kv.set(`save:${f.name}`, saved);
    const terminal = await call(f.name, { action: 'forfeit', sessionId: session.sessionId });
    assert.equal(terminal.status, 200, JSON.stringify(terminal.body));
    assert.equal(terminal.body.character.pets[0].loadout.consumable, undefined);
    const replacement = (await kv.get<Json>(`save:${f.name}`))!;
    replacement.character.pets[0].loadout.consumable = 'consum-smoke-pellet';
    await kv.set(`save:${f.name}`, replacement);
    const retry = await call(f.name, { action: 'forfeit', sessionId: session.sessionId });
    assert.equal(retry.status, 200, JSON.stringify(retry.body));
    assert.equal(retry.body.character.pets[0].loadout.consumable, 'consum-smoke-pellet');
});

test('a resume without a roster can only recover the exact dungeon fight and cannot spend a kickoff', async () => {
    const f = await fixture('savedlead');
    const resume = (sessionId: string, petIds: string[] = []) => call(f.name, {
        action: 'encounter', petIds, encounter: { kind: 'dungeon-seal', runToken: f.runToken, resumeSessionId: sessionId },
    });
    const missing = '00000000000000000000000000000000';
    const saved = () => kv.get<Json>(`save:${f.name}`);
    const initial = await saved();
    assert.equal((await resume(missing, ['hero'])).status, 409, 'a stale resume cannot open a new fight');
    assert.deepEqual(await saved(), initial);
    const opened = await f.start();
    assert.equal(opened.status, 200);
    const id = opened.body.state.sessionId;
    const current = (await saved())!;
    const rested = { ...current, character: { ...current.character, pets: [] } };
    await kv.set(`save:${f.name}`, rested);
    assert.equal((await resume(missing)).status, 409);
    const rejoined = await resume(id);
    assert.equal(rejoined.status, 200);
    assert.equal(rejoined.body.state.sessionId, id);
    assert.equal(rejoined.body.state.player[0].id, 'hero');
    assert.deepEqual(await saved(), rested, 'the old team stays sealed and the save is unchanged');
});

test('new dungeon challenges require collection and a released Hatchery parent, while training stays available', async () => {
    for (const assignment of ['breeding', 'exploring', 'unclaimed', 'training', 'released']) {
        const f = await fixture(assignment);
        const lead = f.character.pets[0];
        const future = Date.now() + 3_600_000;
        if (assignment === 'breeding' || assignment === 'released') {
            f.character.petBreeding = { state: 'breeding', parentIds: ['hero', 'other'], readyAt: assignment === 'breeding' ? future : 1 };
        } else if (assignment === 'training') lead.training = { endsAt: future };
        else lead.expedition = { endsAt: assignment === 'exploring' ? future : 1 };
        const save = { _saveVersion: 2, character: f.character };
        await kv.set(`save:${f.name}`, save);
        const entry = await f.start();
        if (assignment === 'training' || assignment === 'released') assert.equal(entry.status, 200, assignment);
        else {
            assert.equal(entry.status, 409, assignment);
            assert.match(entry.body.error, /expedition|Hatchery/i);
            assert.deepEqual(await kv.get(`save:${f.name}`), save);
        }
    }
});

test('a story choice uses the published companion, respects the roster and leaves the dungeon untouched', async () => {
    const f = await fixture('story');
    const { contentKey, __resetContentCache } = await import('../_content-store.js');
    const eventId = 'river-shrine';
    const petId = 'standard-0';
    const row = (bossName: string) => ({ id: eventId, vnPages: [{ choices: [{
        battle: { encounterType: 'pet', difficulty: 'hard', bossName, petId },
    }] }] });
    await kv.set('save:admin1', { creatorEvents: [row('Old Rivermouth')] });
    await kv.set(contentKey('creatorEvents'), { field: 'creatorEvents', value: [row('River Watcher')] });
    __resetContentCache();
    const enter = (id: string, selected = 'hero') => call(f.name, {
        action: 'encounter', petIds: [selected], encounter: { kind: 'story-event', eventId, petId: id, difficulty: 'hard' },
    });
    assert.equal((await enter(petId, 'unknown')).status, 409);
    assert.equal((await enter('standard-1')).status, 409);
    const opened = await enter(petId);
    assert.equal(opened.status, 200, JSON.stringify(opened.body));
    const { sessionId, enemy } = opened.body.state;
    assert.equal(enemy[0].name, 'River Watcher');
    assert.equal(enemy[0].templateId, petId);
    const stored = await kv.get<Json>(`pet:showdown:${f.name}:${sessionId}`);
    assert.equal(stored!.rewardEligible, false);
    assert.equal(stored!.dungeonRun, undefined);
    const restored = await call(f.name, { action: 'state', sessionId });
    assert.equal(restored.body.state.sessionId, sessionId);
    const closed = await call(f.name, { action: 'forfeit', sessionId });
    assert.equal(closed.status, 200);
    assert.equal(closed.body.conceded, true);
    assert.equal((await call(f.name, { action: 'state', sessionId })).status, 404, 'a conceded story fight is retired');
    let fight = await enter(petId);
    for (let round = 0; round < 30 && !fight.body.state.finished; round++) {
        const state = fight.body.state;
        fight = await call(f.name, { action: 'turn', sessionId: state.sessionId, expectedRound: state.round,
            commands: [{ kind: 'move', petId: 'hero', moveIndex: 0, targetId: state.enemy[0].id }] });
        assert.equal(fight.status, 200, JSON.stringify(fight.body));
    }
    assert.equal(fight.body.state.outcome, 'win');
    assert.equal(fight.body.reward, 0);
    const saved = await kv.get<Json>(`save:${f.name}`);
    assert.deepEqual(saved!.character.activeDungeonRun, f.character.activeDungeonRun);
    assert.equal(saved!.character.ryo, f.character.ryo);
    assert.equal(saved!.character.totalPetWins, f.character.totalPetWins);
});

test('an already won duel returns its locked proof without reading a replacement save', async t => {
    const f = await fixture('replay');
    const id = 'beastvictory001';
    const run = {
        ...f.character.activeDungeonRun, petAuthorityVersion: 1, petDefeated: true,
        petLastOutcome: 'win', petSettledAt: 4, petDefeatedAt: 4, petLastPetIds: ['hero'],
        petArenaSessionId: id, petProofId: id, petLastProofId: id,
    };
    const key = `save:${f.name}`;
    await kv.set(key, { _saveVersion: 5, character: { ...f.character, activeDungeonRun: run } });
    const { startDungeonShowdown } = await import('./_dungeon-showdown.js');
    const get = kv.get.bind(kv);
    let snapshots = 0;
    t.mock.method(kv, 'get', async (k: string) => {
        if (k === key && ++snapshots > 1) return { _saveVersion: 6, character: { ...f.character, activeDungeonRun: null } };
        return get(k);
    });
    const result = await startDungeonShowdown(f.name, f.runToken, '', 'guardian', id);
    assert.ok(result.ok && 'completed' in result && result.completed);
    assert.equal(result._saveVersion, 5);
    assert.deepEqual(result.character.activeDungeonRun, run);
    assert.equal(snapshots, 1);
});
