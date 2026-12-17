import assert from 'node:assert/strict';
import test from 'node:test';
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import type { SoloPveSession } from '../solo-pve/_session.js';
import { compactAnchors, createCompactRun, type CompactCampaign, type CompactBattleKind } from '../../shared/compact-case.js';
import { COMPACT_CHAPTERS } from '../../shared/compact-story.js';
import { COMPACT_CLANS, COMPACT_HIDEOUTS, type CompactClan } from '../../shared/compact-hideouts.js';
import { compactCutoff, compactCycleOf, COMPACT_WORLD_KEY, emptyCompactCycle, type CompactWorldCycle } from '../../shared/compact-world.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'compact-integration-no-production-auth';
process.env.COMPACT_STORY_PREVIEW = '1';

type Reply = { character?: { name: string; compactCase: CompactCampaign }; resumeRequired?: boolean; case: CompactCampaign; cycle: CompactWorldCycle; session?: SoloPveSession; _saveVersion: number; error?: string };
const cycle = compactCycleOf(Date.now());
const fixture = (owner: string, clan: CompactClan = 'caldera', defeated = true) => {
    const compactCase: CompactCampaign = {
        schema: 1, revision: 7, phase: 'compound', started: true, clues: {}, disposition: 'release',
        story: { chapter: 100, completed: [...COMPACT_CHAPTERS], dossier: ['terms-oath'], ending: 'truce' },
        extracted: { runId: 'finale', at: 1, route: 'front' },
        operation: { ...createCompactRun('sealed-' + owner, clan, 'front'), purpose: 'world', guarded: true, clan,
            cycle, cutoff: compactCutoff(cycle), pos: compactAnchors(clan)[defeated ? 'exit' : 'commander'], signalled: true, defeated },
        world: { cycle, ruler: clan, clues: { who: 'contact', access: 'service', where: 'fortress' } },
    };
    return { currentSector: COMPACT_HIDEOUTS[clan].sector, _saveVersion: 5,
        character: { compactCase, name: owner, village: 'Stormveil Village', level: 100, storyProgress: 8, specialty: 'Ninjutsu',
            hp: 18000, maxHp: 18000, chakra: 1050, maxChakra: 1050, stamina: 1050, maxStamina: 1050,
            stats: { strength: 1500, ninjutsuOffense: 1500, ninjutsuDefense: 1500, taijutsuOffense: 1500,
                taijutsuDefense: 1500, bukijutsuDefense: 1500, genjutsuDefense: 1500 }, jutsu: [],
            inventory: [], pets: [], equipment: {}, ryo: 600, unspentStats: 0, starterCardsClaimed: true, tileCards: [] } };
};
async function send(name: string, command?: Record<string, unknown>, revision = 7, knownRevision?: string, view?: 'checkpoint') {
    const { issuePlayerToken } = await import('../_auth.js');
    const handler = (await import('./compact.js')).default as unknown as (req: ApiRequest, res: ApiResponse) => Promise<unknown>;
    const req = { method: command ? 'POST' : 'GET', query: { playerName: name, knownRevision, view }, body: { playerName: name, command, revision },
        headers: { 'x-player-token': issuePlayerToken(name.toLowerCase()) }, socket: { remoteAddress: '198.51.100.33' } };
    let status = 200, body: unknown;
    const res = { setHeader() { return this; }, status(code: number) { status = code; return this; },
        json(value: unknown) { body = value; return this; }, end() { return this; } };
    await handler(req as unknown as ApiRequest, res as unknown as ApiResponse);
    return { status, body: body as Reply };
}
const vote = (support: string) => ({ type: 'world-extract', support });

test('a visitor sees the voted watch without receiving or mutating private cases or world records', async () => {
    const { kv } = await import('../_storage.js');
    const viewer = 'watchvisitor';
    const previous = { ...emptyCompactCycle(cycle - 1, 'caldera'), qualifyingExtractions: 1 };
    previous.support.census = 1;
    await kv.set(COMPACT_WORLD_KEY, previous);
    const show = () => send(viewer, undefined, 0, undefined, 'checkpoint');
    const read = await show();
    assert.equal(read.status, 200);
    assert.deepEqual(Object.keys(read.body).sort(), ['cycle', 'ruler', 'serverNow']);
    assert.equal(Reflect.get(read.body, 'ruler'), 'census');
    assert.equal(Reflect.get(read.body, 'cycle'), cycle);
    assert.deepEqual(await kv.get(COMPACT_WORLD_KEY), previous);
    assert.equal(await kv.get('save:' + viewer), null);
    process.env.COMPACT_STORY_PREVIEW = '0';
    try { assert.equal((await show()).status, 404); } finally { process.env.COMPACT_STORY_PREVIEW = '1'; }
});

test('an unrelated combat cannot extract a run, spend the review or strand a later retry', async () => {
    const { kv } = await import('../_storage.js');
    const { battleLockKey } = await import('../_elapsed-state.js');
    const name = 'reviewbusy';
    const original = fixture(name);
    const before = emptyCompactCycle(cycle);
    await kv.set(COMPACT_WORLD_KEY, before);
    await kv.set('save:' + name, original);
    await kv.set(battleLockKey(name), 'a different fight');
    try {
        assert.equal((await send(name, vote('census'))).status, 409);
        assert.deepEqual(await kv.get(COMPACT_WORLD_KEY), before);
        assert.deepEqual(await kv.get('save:' + name), original);
    } finally {
        await kv.del(battleLockKey(name));
    }
    const retry = await send(name, vote('census'));
    assert.equal(retry.status, 200, retry.body.error ?? 'the review retry must be accepted');
    assert.equal(retry.body.cycle.qualifyingExtractions, 1);
});

test('multi-account race, same-player two tabs, restored character and exact rollover all preserve one vote per account', async t => {
    const { kv } = await import('../_storage.js');
    const { compactInfluenceKey } = await import('./compact.js');
    const users = ['checkfox', 'checkhare', 'checkowl'];
    await kv.set(COMPACT_WORLD_KEY, emptyCompactCycle(cycle));
    for (const name of users) await kv.set('save:' + name, fixture(name));
    const replies = await Promise.all([
        send('CheckFOX', vote('iron')), send('checkfox', vote('iron')), send('checkhare', vote('census')), send('checkowl', vote('iron')),
    ]);
    for (const reply of replies) assert.equal(reply.status, 200, reply.body.error ?? 'missing response');
    assert.equal(replies[0]!.body._saveVersion, replies[1]!.body._saveVersion);
    const saved = await kv.get<CompactWorldCycle>(COMPACT_WORLD_KEY);
    assert.equal(saved!.qualifyingExtractions, 3);
    assert.deepEqual(saved!.support, { caldera: 0, iron: 2, census: 1 });
    assert.deepEqual(await kv.get(compactInfluenceKey('checkfox', cycle)), replies[0]!.body.case.world!.receipt);
    const restored = fixture('checkfox');
    restored._saveVersion = 8;
    await kv.set('save:checkfox', restored);
    const practice = await send('checkfox', vote('census'));
    assert.equal(practice.body.case.world!.receipt?.reason, 'already-counted');
    assert.deepEqual(await kv.get(COMPACT_WORLD_KEY), saved);
    const late = fixture('checklate');
    await kv.set('save:checklate', late);
    const cutoff = compactCutoff(cycle);
    t.mock.timers.enable({ apis: ['Date'], now: cutoff });
    const view = (await send('checklate')).body;
    assert.equal(view.cycle.ruler, 'iron');
    assert.equal(view.case.operation?.commander, 'kuroto');
    const stale = (await send('checklate', vote('census'))).body;
    assert.equal(stale.case.world?.receipt?.reason, 'after-cutoff');
    assert.equal(stale.case.operation, undefined);
    assert.equal(stale.cycle.reviews.length, 1);
    assert.equal(stale.cycle.reviews[0]!.reason, 'more-support');
    assert.equal(stale.cycle.qualifyingExtractions, 0);
    assert.deepEqual(stale.case.story, late.character.compactCase.story);
    const refreshed = (await send('checklate', { type: 'world-brief' }, stale.case.revision)).body;
    assert.deepEqual(refreshed.case.world?.clues, {});
    assert.equal(refreshed.case.world?.ruler, 'iron');
    assert.deepEqual(refreshed.cycle, stale.cycle);
});

test('atomic extraction is all or nothing, including committed-but-lost response and failed readback', async t => {
    const { kv } = await import('../_storage.js');
    const { compactInfluenceKey } = await import('./compact.js');
    const name = 'checkreceipt', key = 'save:' + name;
    const before = fixture(name);
    const proof = compactInfluenceKey(name, cycle);
    await kv.set(COMPACT_WORLD_KEY, emptyCompactCycle(cycle));
    await kv.set(key, before);
    assert.equal((await send(name, { type: 'extract' })).status, 409);
    assert.equal((await send(name, vote('caldera'))).status, 409);
    assert.ok(kv.compareSetMany);
    const atomic = kv as typeof kv & { compareSetMany: NonNullable<typeof kv.compareSetMany> };
    const compare = atomic.compareSetMany.bind(atomic);
    const get = kv.get.bind(kv);
    let attempts = 0, readbackPending = false, lost = false;
    t.mock.method(atomic, 'compareSetMany', async (...args: Parameters<typeof atomic.compareSetMany>) => {
        if (!args[0].some(op => op.key === proof)) return compare(...args);
        assert.ok(args[0].some(op => op.key === key));
        assert.ok(args[0].some(op => op.key === COMPACT_WORLD_KEY));
        if (++attempts === 1) return false;
        const ok = await compare(...args);
        if (attempts === 2 && ok) {
            readbackPending = true;
            throw new Error('test: committed but acknowledgement lost');
        }
        return ok;
    });
    t.mock.method(kv, 'get', (async <T>(read: string): Promise<T | null> => {
        if (readbackPending && read === key) {
            lost = true;
            readbackPending = false;
            throw new Error('test: immediate readback unavailable');
        }
        return get<T>(read);
    }) as typeof kv.get);
    const refused = await send(name, vote('iron'));
    assert.ok([409, 503].includes(refused.status), String(refused.status));
    assert.equal(await kv.get(proof), null);
    assert.deepEqual(await kv.get(key), before);
    assert.deepEqual(await kv.get(COMPACT_WORLD_KEY), emptyCompactCycle(cycle));
    const lostReply = await send(name, vote('iron'));
    assert.ok(lostReply.status >= 500 && lost);
    const retry = await send(name, vote('census'));
    assert.equal(retry.status, 200);
    assert.equal(attempts, 2);
    const loaded = (await send(name)).body;
    assert.equal(retry.body._saveVersion, loaded._saveVersion);
    assert.equal(loaded._saveVersion, before._saveVersion + 1);
    assert.equal(loaded.case.world?.receipt?.support, 'iron');
    assert.equal(loaded.case.operation, undefined);
    assert.equal(loaded.cycle.qualifyingExtractions, 1);
    assert.deepEqual(loaded.cycle.support, { caldera: 0, iron: 1, census: 0 });
    assert.deepEqual(await kv.get(proof), loaded.case.world?.receipt);
});

test('Ritsu keeps a peer body and learns the rematch move only after the first duel', async () => {
    const { kv } = await import('../_storage.js');
    const { maxHpForLevel } = await import('../_xp-engine.js');
    for (const level of [15, 35] as const) {
        const owner = 'courier' + level;
        const record = fixture(owner);
        record.currentSector = level === 15 ? 59 : 60;
        record.character.level = level;
        record.character.compactCase = {
            schema: 1, revision: 7, started: true, phase: 'rival', clues: {},
            story: { chapter: level, completed: COMPACT_CHAPTERS.filter(c => c < level), dossier: [],
                ...(level === 35 ? { exchange: 'rematch' } : {}) },
        };
        await kv.set('save:' + owner, record);
        const opened = await send(owner, { type: 'start-fight', kind: 'rival' });
        assert.equal(opened.status, 200, opened.body.error ?? 'expected the Ritsu duel to start');
        const rival = opened.body.session!.enemy.character;
        assert.equal(rival.name, 'Ritsu');
        assert.equal(rival.level, level);
        assert.equal(rival.maxHp, maxHpForLevel(level));
        assert.equal(rival.bloodlineName, undefined);
        assert.deepEqual(rival.npcFillJutsuIds, []);
        assert.deepEqual((rival.jutsu as { id: string }[]).map(j => j.id), [
            'starter-universal-flicker', 'starter-tai-earth-1', 'starter-tai-earth-2',
            ...(level === 35 ? ['starter-tai-fire-2'] : []),
        ]);
    }
});

test('real encounters pin each commander, valid authored techniques, distinct telegraphs and no clan mutation', async () => {
    const { kv } = await import('../_storage.js');
    const { compactFightProfile, COMPACT_BOSS_PLANS } = await import('./_compact-combat.js');
    const { resolveAiProfileJutsu } = await import('../_ai-opponent-loadout.js');
    const { sessionIsSpar } = await import('../missions/_ai-fight-outcome.js');
    const mechanics = new Set<string>();
    for (const clan of COMPACT_CLANS) {
        const name = 'checkboss' + clan;
        const def = COMPACT_HIDEOUTS[clan];
        const initial = fixture(name, clan, false);
        await kv.set(COMPACT_WORLD_KEY, emptyCompactCycle(cycle, clan));
        await kv.set('save:' + name, initial);
        const command = { type: 'start-fight', kind: 'commander' };
        const started = await send(name, command);
        assert.equal(started.status, 200, started.body.error ?? 'missing encounter');
        const session = started.body.session!;
        assert.equal(session.encounter.id, def.commanderId);
        const roster = (await import('../../shared/npc-village-roster.js')).NPC_VILLAGE_ROSTER;
        const npc = roster.find(entry => entry.id === def.commanderId)!;
        assert.equal(session.enemy.character.avatarImage, npc.avatar);
        assert.equal(session.enemy.character.bloodlineName, npc.bloodline.name);
        assert.equal(session.enemy.character.specialty, npc.specialty);
        const actual = new Set((session.enemy.character.jutsu as { id: string }[]).map(j => j.id));
        assert.ok(npc.bloodline.jutsus.every(j => actual.has(j.id)), 'commander keeps the full Cinderhold kit');
        assert.ok(sessionIsSpar(session));
        assert.equal(session.bossForms?.plan.id, COMPACT_BOSS_PLANS[clan].id);
        mechanics.add(session.bossForms!.plan.phases[0]!.mechanic!.kind);
        assert.equal((await send(name)).body.session?.sessionId, session.sessionId);
        assert.equal((await send(name, { type: 'settle-fight', won: true }, started.body.case.revision)).status, 409);
        assert.equal((await send(name, vote('undermine'), started.body.case.revision)).status, 409);
        for (const kind of ['commander', 'rival', 'operative', 'pursuit', 'patrol'] as CompactBattleKind[]) {
            const profile = compactFightProfile(kind, 100, clan, true, initial.character.compactCase.operation, true);
            const ids = profile.jutsuIds as string[];
            const techniques = resolveAiProfileJutsu(ids);
            assert.deepEqual(techniques.map(move => move.id).sort(), [...ids].sort());
        }
        assert.equal(await kv.get('save:' + def.commanderId), null);
    }
    assert.equal(mechanics.size, 3);
});

test('recovery retires a lapsed or missing fight without a nested save lock, a free win or stale projection', async () => {
    const { kv } = await import('../_storage.js');
    const { soloPveSessionKey, readSoloPveSession } = await import('../solo-pve/_store.js');
    const { battleLockedFor } = await import('../_elapsed-state.js');
    for (const mode of ['lapsed', 'missing', 'superseded'] as const) {
        const owner = 'case' + mode;
        const initial = fixture(owner, 'caldera', false);
        await kv.set('save:' + owner, initial);
        const open = await send(owner, { type: 'start-fight', kind: 'commander' });
        assert.equal(open.status, 200, open.body.error ?? 'could not start encounter');
        const session = open.body.session!;
        const key = soloPveSessionKey(session.sessionId);
        const projection = 'battle-state:' + owner;
        assert.equal(await battleLockedFor(owner), true);
        if (mode === 'lapsed') {
            await kv.set(key, { ...session, createdAt: Date.now() - 1_900_000,
                lastActionAt: Date.now() - 1_900_000, expiresAt: Date.now() - 1000 });
        } else await kv.del(key);
        if (mode === 'superseded') {
            await kv.set(projection, { version: 1, kind: 'solo-pve', sessionId: 'newer-fight', startedAt: Date.now(), expiresAt: Date.now() + 60_000 });
        }
        const settle = { type: 'settle-fight' };
        if (mode !== 'lapsed') {
            // A second tab can see the pointer before the session is written.
            // Inside the start grace that is "starting", never "lost".
            const early = await send(owner, settle, open.body.case.revision);
            assert.equal(early.status, 409);
            assert.match(early.body.error ?? '', /still starting/);
            const saved = await kv.get<ReturnType<typeof fixture>>('save:' + owner);
            const stale = Date.now() - (await import('./compact.js')).COMPACT_START_GRACE_MS - 1;
            const compactCase = { ...saved!.character.compactCase, encounter: { ...saved!.character.compactCase.encounter!, startedAt: stale } };
            await kv.set('save:' + owner, { ...saved!, character: { ...saved!.character, compactCase } });
        }
        const done = await send(owner, settle, open.body.case.revision);
        assert.equal(done.status, 200, done.body.error ?? 'could not recover encounter');
        assert.equal(done.body.case.encounter, undefined);
        assert.equal(done.body.case.operation?.id, initial.character.compactCase.operation!.id);
        assert.equal(done.body.case.operation?.pos, compactAnchors('caldera').front);
        assert.equal(done.body.case.operation?.defeated, false);
        assert.deepEqual(done.body.case.world, initial.character.compactCase.world);
        assert.deepEqual(done.body.case.story, initial.character.compactCase.story);
        assert.equal(await battleLockedFor(owner), mode === 'superseded');
        if (mode === 'lapsed') assert.equal((await readSoloPveSession(session.sessionId))?.terminalReason, 'lapsed');
        const repeat = await send(owner, settle, open.body.case.revision);
        assert.deepEqual(repeat.body.case, done.body.case);
        if (mode === 'superseded') {
            assert.equal((await kv.get<{ sessionId: string }>(projection))?.sessionId, 'newer-fight');
            assert.equal((await send(owner, { type: 'start-fight', kind: 'commander' }, done.body.case.revision)).status, 409);
        }
    }
});

test('compact readback sends a versioned owner snapshot only on a requested case mismatch', async () => {
    const { kv } = await import('../_storage.js');
    const owner = 'casereadback';
    const saved = fixture(owner);
    await kv.set('save:' + owner, saved);
    const revision = saved.character.compactCase.revision;
    for (const known of [undefined, String(revision), 'bad']) {
        const response = await send(owner, undefined, revision, known);
        assert.equal(response.status, 200);
        assert.equal(response.body.character, undefined);
    }
    const changed = await send(owner, undefined, revision, '0');
    assert.equal(changed.body._saveVersion, saved._saveVersion);
    assert.equal(changed.body.character?.name, owner);
    assert.deepEqual(changed.body.character?.compactCase, changed.body.case);
});

test('active Compact fight cannot auto-enter or overwrite a missing or superseding battle marker', async () => {
    const { kv } = await import('../_storage.js');
    const { readSoloPveSession } = await import('../solo-pve/_store.js');
    const owner = 'casereentry';
    await kv.set('save:' + owner, fixture(owner, 'caldera', false));
    const start = { type: 'start-fight', kind: 'commander' };
    const opened = await send(owner, start);
    assert.equal(opened.status, 200, opened.body.error ?? 'expected the commander encounter');
    const id = opened.body.session!.sessionId;
    const revision = opened.body.case.revision;
    const key = 'battle-state:' + owner;
    assert.equal((await send(owner)).body.session?.sessionId, id);
    await kv.del(key);
    const pending = await send(owner);
    assert.equal(pending.body.session, null);
    assert.equal(pending.body.resumeRequired, true);
    assert.equal(await kv.get(key), null, 'a read must not republish presence');
    const repaired = await send(owner, start, revision);
    assert.equal(repaired.status, 200, repaired.body.error ?? 'expected the existing session to resume');
    assert.equal(repaired.body.session?.sessionId, id);
    assert.equal((await kv.get<{ sessionId: string }>(key))?.sessionId, id);
    const newer = { version: 1, kind: 'pvp', sessionId: 'another-fight', startedAt: Date.now(), expiresAt: Date.now() + 60_000 };
    await kv.set(key, newer);
    for (const response of [await send(owner), await send(owner, start, revision - 1)]) {
        assert.equal(response.body.session, null);
        assert.equal(response.body.resumeRequired, true);
    }
    assert.equal((await send(owner, start, revision)).status, 409);
    assert.deepEqual(await kv.get(key), newer);
    assert.equal((await readSoloPveSession(id))?.status, 'active');
    assert.equal((await send(owner)).body.case.revision, revision);
});

test('Virath: a swaying decoy never charges; a steady shadow can be interrupted with damage or a stun', async () => {
    const { COMPACT_CENSUS_ECHO } = await import('./_compact-combat.js');
    const forms = await import('../../shared/boss-transformations.js');
    assert.deepEqual(forms.validateBossTransformationPlan(COMPACT_CENSUS_ECHO), []);
    const state = forms.createBossTransformationState(COMPACT_CENSUS_ECHO);
    const boss = { name: 'Virath', maxHp: 1000, hp: 800 };
    forms.enterBossForms(state, boss, 2);
    assert.match(forms.bossFormView(state, 2)!.summary!, /Swaying lantern, no shadow/);
    assert.equal(forms.bossFormDamageTakenMult(state, 2), .5);
    assert.equal(forms.bossLimitBurn(state, boss), 40);
    assert.equal(forms.bossChargeTurn(state, boss, 2), null);
    boss.hp = 450;
    forms.enterBossForms(state, boss, 4);
    assert.match(forms.bossFormView(state, 4)!.summary!, /casts a shadow/);
    assert.equal(forms.bossFormDamageTakenMult(state, 4), 1);
    assert.equal(forms.bossLimitBurn(state, boss), 0);
    assert.equal(forms.bossChargeTurn(state, boss, 4), null, 'the reader does not consume the preparation turn');
    assert.equal(forms.bossChargeTurn(state, boss, 5)?.kind, 'armed');
    assert.equal(forms.bossFormView(state, 5)!.charging?.name, 'The Shadowed Signal');
    const held = structuredClone(state);
    const stunned = structuredClone(state);
    assert.equal(forms.checkBossChargeBreak(state, { hp: 371 }, 6), undefined);
    assert.ok(forms.checkBossChargeBreak(state, { hp: 370 }, 6));
    assert.ok(forms.checkBossChargeBreak(stunned, boss, 6, true));
    assert.equal(forms.bossChargeTurn(state, boss, 6), null);
    assert.equal(forms.bossChargeTurn(held, boss, 6)?.kind, 'detonate');
});
