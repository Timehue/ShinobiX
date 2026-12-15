import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { SoloPveSession } from '../solo-pve/_session.js';
import type { PvpFighter } from '../pvp/session.js';
import { BOSS_FORM_AURAS, createBossTransformationState } from '../../shared/boss-transformations.js';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
let kv: typeof import('../_storage.js').kv;
let bind: typeof import('./_expedition-combat.js').bindExpeditionCombat;
let receive: typeof import('./_expedition-combat.js').receivePartyDamage;
let create: typeof import('../solo-pve/_session.js').createSoloPveSession;
let act: typeof import('../solo-pve/_action-service.js').executeSoloPveAction;
let hold: typeof import('../solo-pve/_boss-hold.js').sealBossHold;
let read: typeof import('../solo-pve/_store.js').readSoloPveSession;
let write: typeof import('../solo-pve/_store.js').writeSoloPveSession;

before(async () => {
    const storage = await import('../_storage.js');
    assert.equal(storage.saveStoreKind, 'memory-qa');
    kv = storage.kv;
    ({ bindExpeditionCombat: bind, receivePartyDamage: receive } = await import('./_expedition-combat.js'));
    ({ createSoloPveSession: create } = await import('../solo-pve/_session.js'));
    ({ executeSoloPveAction: act } = await import('../solo-pve/_action-service.js'));
    ({ sealBossHold: hold } = await import('../solo-pve/_boss-hold.js'));
    ({ readSoloPveSession: read, writeSoloPveSession: write } = await import('../solo-pve/_store.js'));
});

const relic = { activity: 'dungeon', element: 'Fire' } as const;
const shrine = { activity: 'hollow', floor: 5, seed: 'crypt', node: 'floor:5:tile:132', kind: 'boss' } as const;
let seq = 0;
async function party(code: string, activity: 'dungeon' | 'hollow') {
    await kv.set('seal-relay:v1:' + code, { activity, expires: Date.now() + 120_000, round: 4,
        members: ['one', 'two', 'three', 'reader'].map(name => ({ name, token: name + '-paid', trail: name !== 'reader' })) });
}

function fight(name: string, maxHp = 50000, dungeon = true) {
    const fighter = (who: string, pos: number, hp: number): PvpFighter => ({
        name: who, hp, maxHp: hp, chakra: 1000, maxChakra: 1000, stamina: 1000, maxStamina: 1000,
        shield: 0, statuses: [], pos, character: { level: 75, specialty: 'Taijutsu', jutsu: [], pvpItems: [], equipment: {},
            stats: { taijutsuOffense: 1200, taijutsuDefense: 400 } },
    });
    const session = create({
        sessionId: 'expedition-combat-' + (++seq), ownerSlug: name,
        encounter: { kind: dungeon ? 'generic-ai' : 'hollow-gate', id: 'warden', level: 75 },
        player: fighter(name, 62, 50000), enemy: fighter('Warden', 63, maxHp), now: Date.now(),
    });
    if (dungeon) hold(session, { name: 'Card', proof: 'card', thresholdPct: 66, breakerItemId: '', runToken: name + '-paid' },
        [{ name: 'Beast', proof: 'pet', thresholdPct: 33, breakerItemId: '', runToken: name + '-paid' }]);
    return session;
}
const attack = (s: SoloPveSession, id: string, card = false, pet = false) => act({
    sessionId: s.sessionId, expectedVersion: s.version, ownerSlug: s.ownerSlug, moveToken: 'move-' + id,
    action: { type: 'basicAttack' },
}, { holdProofs: async () => ({ card, pet }) });

test('overlapping attacks scale to each boss and never feed a received hit back to its sender', async () => {
    const code = '0123456789ab';
    await party(code, 'dungeon');
    const a = fight('one'), b = fight('two', 100000);
    for (const s of [a, b]) {
        await bind(s, s.ownerSlug + '-paid', code, relic);
        await write(s);
    }
    const hit = (await attack(a, 'alpha')).body.session!;
    const base = a.enemy.hp - hit.enemy.hp;
    assert.ok(base > 0);
    assert.equal(hit.expedition?.damage[0], base);
    const preview = await receive(b, Date.now(), 'preview');
    assert.equal(preview.expedition?.allies[0]?.readiness, 'duel');
    assert.equal(preview.enemy.hp, b.enemy.hp);
    assert.deepEqual(preview.expedition?.allies[0]?.received, [0, 0, 0]);
    const stale = await attack({ ...b, version: b.version + 1 }, 'stale');
    assert.equal(stale.status, 409);
    assert.equal(stale.body.session?.expedition?.lastAssist, 0);
    const second = (await attack(b, 'bravo')).body.session!;
    assert.equal(second.expedition?.lastAssist, base * 2);
    const personal = b.enemy.hp - second.enemy.hp - 2 * base;
    assert.equal(second.expedition?.damage[0], personal);
    const duplicate = await attack(b, 'bravo');
    assert.equal(duplicate.body.duplicate, true);
    assert.equal(duplicate.body.session?.enemy.hp, second.enemy.hp);
    const resumed = await read(second.sessionId);
    assert.equal((await receive(resumed!, Date.now())).expedition?.lastAssist, 0);
    const back = await receive(hit, Date.now());
    assert.equal(back.expedition?.lastAssist, Math.floor(personal / 2));
    assert.ok(!JSON.stringify(back.expedition).includes(b.sessionId));
    assert.ok(!JSON.stringify(back.expedition).includes(code));
});

test('the finishing blow never skips another player’s required Holds', async () => {
    const code = '1123456789ab';
    await party(code, 'dungeon');
    const a = fight('one'), b = fight('two');
    await bind(a, 'one-paid', code, relic);
    await bind(b, 'two-paid', code, relic);
    // Isolate the threshold from the Warden's normal end-of-turn heal.
    b.cooldowns.enemy.basicHeal = 20;
    a.expedition!.damage = [17000, 16500, 16500];
    await write(a);
    await write(b);
    const first = await receive(b, Date.now());
    assert.equal(first.enemy.hp, 33001);
    const card = (await attack(b, 'card')).body.session!;
    assert.equal(card.bossHold?.raised, true);
    assert.equal(card.bossHold?.proof, 'card');
    assert.equal((await attack(card, 'blocked')).body.reason, 'boss-hold-raised');
    const pet = (await attack(card, 'beast', true)).body.session!;
    assert.equal(pet.bossHold?.raised, true);
    assert.equal(pet.bossHold?.proof, 'pet');
    assert.equal(pet.enemy.hp, 16500, pet.log.join(' | '));
    assert.equal((await attack(pet, 'blocked2', true)).body.reason, 'boss-hold-raised');
    const victory = (await attack(pet, 'finish', true, true)).body.session!;
    assert.equal(victory.terminalEvidence?.winner, 'player');
    assert.equal((await read(a.sessionId))?.status, 'active');
});

test('simultaneous boss finishes create a single result and preserve independent settlement evidence', async () => {
    const { drainBackgroundWork } = await import('../_background-work.js');
    const { readCombatUsage } = await import('../_combat-usage.js');
    await drainBackgroundWork();
    const priorFights = (await readCombatUsage('pve'))?.fights ?? 0;
    const code = '3123456789ab';
    await party(code, 'hollow');
    const fighters = ['one', 'two', 'three'].map(name => fight(name, 50000, false));
    for (const [i, s] of fighters.entries()) {
        await bind(s, s.ownerSlug + '-paid', code, shrine);
        s.enemy.hp = 1;
        s.expedition!.damage[2] = 1000;
        s.itemsUsed = { tonic: i + 1 };
        await write(s);
    }
    const responses = await Promise.all(fighters.slice(0, 2).map((s, i) => attack(s, 'race-' + i)));
    assert.equal(responses.filter(r => r.body.applied).length, 1);
    const victory = responses[0]!.body.session!.expedition?.victory;
    assert.ok(victory);
    assert.deepEqual(responses[1]!.body.session!.expedition?.victory, victory);
    assert.deepEqual([...victory.members].sort(), ['one', 'three', 'two']);
    assert.ok(['one', 'two'].includes(victory.finisher));
    for (const [i, original] of fighters.entries()) {
        const saved = (await read(original.sessionId))!;
        assert.deepEqual(saved.expedition?.victory, victory);
        assert.equal(saved.version, original.version + 1);
        assert.equal(saved.status, 'done');
        assert.equal(saved.winner, 'player');
        assert.equal(saved.enemy.hp, 0);
        assert.equal(saved.terminalEvidence?.finishedAt, victory.finishedAt);
        assert.equal(saved.terminalEvidence?.finalEventSeq, saved.eventSeq);
        assert.equal(saved.terminalEvidence?.finalVersion, saved.version);
        assert.equal(saved.terminalEvidence?.settlementState, 'pending');
        assert.deepEqual(saved.terminalEvidence?.itemsUsed, { tonic: i + 1 });
        if (original.ownerSlug !== victory.finisher) {
            assert.deepEqual(saved.ap, original.ap);
            assert.equal(saved.events.at(-1)?.kind, 'system');
            assert.equal(saved.events.at(-1)?.before.enemy.hp, 1);
            assert.equal(saved.events.at(-1)?.after.enemy.hp, 0);
            assert.equal(saved.legacyTotals?.damageDealt, 0);
        }
        const replay = await attack(original, 'race-' + i);
        assert.equal(replay.body.applied, false);
        assert.deepEqual(replay.body.session?.expedition?.victory, victory);
        assert.deepEqual(await read(original.sessionId), saved);
    }
    await drainBackgroundWork();
    assert.equal((await readCombatUsage('pve'))?.fights, priorFights + fighters.length,
        'concurrent finishes and replays count each saved party member exactly once');
});

test('a relic party shares the finish after both Holds, while a nonparticipant receives no victory', async () => {
    const code = '4123456789ab';
    await party(code, 'dungeon');
    const [a, b, c] = [fight('one'), fight('two'), fight('three')] as const;
    for (const s of [a, b, c]) {
        await bind(s, s.ownerSlug + '-paid', code, relic);
        s.bossHold = { name: 'Beast', proof: 'pet', broken: true, breakerItemId: '' };
        if (s !== c) s.expedition!.damage[0] = 500;
        s.enemy.hp = s === a ? 1 : 900;
        await write(s);
    }
    const preview = await receive(a, Date.now(), 'preview');
    assert.deepEqual(preview.expedition?.allies.map(ally => ally.readiness), ['ready', 'hit']);
    const done = (await attack(a, 'last-hit')).body.session!;
    assert.deepEqual(done.expedition?.victory?.members, ['one', 'two']);
    assert.equal((await read(b.sessionId))?.winner, 'player');
    assert.equal((await read(c.sessionId))?.status, 'active');
});

test('a changed teammate is rechecked before publishing and a lost success reply never repeats the finish', async t => {
    const code = '5123456789ab';
    await party(code, 'hollow');
    const [a, b, c] = [fight('one', 50000, false), fight('two', 50000, false), fight('three', 50000, false)] as const;
    a.enemy.hp = 1;
    for (const s of [a, b, c]) {
        await bind(s, s.ownerSlug + '-paid', code, shrine);
        s.expedition!.damage[2] = 1000;
        await write(s);
    }
    let attempts = 0;
    assert.ok(kv.compareSetMany);
    const commit = kv.compareSetMany.bind(kv);
    t.mock.method(kv as { compareSetMany: typeof commit }, 'compareSetMany', async (ops: readonly import('../_storage.js').KvCasOp[]) => {
        if (!ops.every(op => op.key.startsWith('solo-pve:'))) return commit(ops);
        attempts++;
        if (attempts === 1) {
            // A defeat has committed between the candidate read and the group transaction.
            await write({ ...c, version: c.version + 1, status: 'done', outcome: 'loss', winner: 'enemy' });
            const stale = await commit(ops);
            assert.equal(stale, false);
            assert.equal((await read(a.sessionId))?.status, 'active');
            assert.equal((await read(b.sessionId))?.status, 'active');
            return false;
        }
        assert.equal(await commit(ops), true);
        throw new Error('Simulated dropped acknowledgement');
    });
    const result = await attack(a, 'lost-response');
    assert.equal(result.status, 200);
    assert.equal(attempts, 2);
    assert.deepEqual(result.body.session?.expedition?.victory?.members, ['one', 'two']);
    assert.equal((await read(b.sessionId))?.winner, 'player');
    assert.equal((await read(c.sessionId))?.winner, 'enemy');
    assert.equal((await attack(a, 'lost-response')).body.duplicate, true);
    assert.equal(attempts, 2);
});

test('a finished hunter, an unentered boss form and expired combat cannot give a party win', async () => {
    for (const scenario of ['hunter', 'form', 'expired']) {
        const code = ['hunter', 'form', 'expired'].indexOf(scenario) + 'f23456789ab';
        await party(code, 'hollow');
        const a = fight('one', 50000, false), b = fight('two', 50000, false);
        a.enemy.hp = 1;
        if (scenario === 'expired') b.expiresAt = Date.now() - 1;
        if (scenario === 'form') b.bossForms = createBossTransformationState({ id: 'eclipse', phases: [
            { id: 'half', atHpPct: 50, aura: BOSS_FORM_AURAS[0], formName: 'Eclipse',
                cutscene: { speaker: 'Guardian', lines: ['The light fades.'] }, summary: 'Crossing the threshold.' },
        ] });
        for (const s of [a, b]) {
            await bind(s, s.ownerSlug + '-paid', code, { ...shrine, kind: scenario === 'hunter' ? 'battle' : 'boss' });
            s.expedition!.damage[2] = 10;
            await write(s);
        }
        const hit = await attack(a, 'finish-' + scenario);
        assert.equal(hit.body.session?.winner, 'player');
        assert.equal(hit.body.session?.expedition?.victory, undefined);
        assert.equal((await read(b.sessionId))?.status, 'active');
    }
});

test('unrelated seats, another node, a failed encounter and an expired party cannot transfer damage', async () => {
    const code = '2123456789ab';
    await party(code, 'hollow');
    for (const name of ['reader', 'outsider', 'one']) {
        const bad = fight(name);
        await bind(bad, name === 'one' ? 'wrong' : name + '-paid', code, shrine);
        assert.equal(bad.expedition, undefined);
    }
    const a = fight('one', 10000, false), b = fight('two', 10000, false), c = fight('three', 10000, false);
    await bind(a, 'one-paid', code, shrine);
    await bind(b, 'two-paid', code, shrine);
    await bind(c, 'three-paid', code, { ...shrine, node: 'floor:5:tile:133' });
    a.expedition!.damage[2] = 9999;
    await write(a);
    assert.equal((await receive(c, Date.now())).enemy.hp, 10000);
    const forms = createBossTransformationState({ id: 'eclipse', phases: [
        { id: 'half', atHpPct: 50, aura: BOSS_FORM_AURAS[0], formName: 'Eclipse',
            cutscene: { speaker: 'Guardian', lines: ['The light fades.'] }, summary: 'Crossing the threshold.' },
    ] });
    const guarded = await receive({ ...b, bossForms: forms }, Date.now());
    assert.equal(guarded.enemy.hp, 5001);
    assert.equal(guarded.bossForms?.phase, 0);
    const synced = await receive(b, Date.now());
    assert.equal(synced.status, 'active');
    assert.equal(synced.enemy.hp, 1);
    assert.equal(synced.winner, null);
    a.status = 'done';
    a.winner = 'enemy';
    a.outcome = 'loss';
    await write(a);
    assert.equal((await receive(b, Date.now())).enemy.hp, 10000);
    const retry = fight('one', 10000, false);
    await bind(retry, 'one-paid', code, shrine);
    assert.equal(retry.expedition, undefined);
    await kv.set('seal-relay:v1:' + code, { activity: 'hollow', expires: 1 });
    await bind(retry, 'one-paid', code, { ...shrine, floor: 6 });
    assert.equal(retry.expedition, undefined);
});
