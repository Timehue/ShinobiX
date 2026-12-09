import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { startRound, applyAction, endTurn, pickAiAction } from '../api/towers/_engine.js';
import { activeActor } from '../api/towers/_tower-session.js';
import { maxedSquad } from './maxed-fighter-fixture.js';
import { makeRng } from '../api/towers/_sim.js';
import { test } from 'node:test';
import { buildCoastExpeditionEncounter } from '../api/coast/_expedition-fight.js';
import { COAST_WARLORD_BLAST_POWER, COAST_WARLORD_BREAK_PCT, COAST_WARLORD_FORMS } from '../api/coast/_warlord-forms.js';
import { validateBossTransformationPlan } from '../shared/boss-transformations.js';
import { COAST_EXPEDITIONS, type CoastExpeditionFoe, type CoastInfamyId } from '../shared/coast-expeditions.js';
import { COAST_WARLORD_RUNS } from '../shared/coast-warlord-trials.js';

const build = (foe: CoastExpeditionFoe, infamyIds: CoastInfamyId[] = []) => buildCoastExpeditionEncounter({
    foe, expeditionName: 'Trial', stageTitle: foe.name, level: 100, infamyIds, boons: [], expeditionRunId: 'forms',
    squad: maxedSquad(3), entryHpPct: {}, runId: `forms-${foe.visual}-${infamyIds.length}`, seed: 7, now: 0,
    admin: null, gapClosingJutsu: [],
});

test('each Warlord boss carries its own valid forms, and only the Throne changes twice', () => {
    const runs = Object.values(COAST_WARLORD_RUNS);
    assert.deepEqual(Object.keys(COAST_WARLORD_FORMS).sort(), runs.map((def) => def.champion.visual).sort());
    for (const def of runs) {
        const plan = COAST_WARLORD_FORMS[def.champion.visual]!;
        assert.deepEqual(validateBossTransformationPlan(plan), [], def.id);
        assert.equal(plan.phases.length, def.id === 'throne-of-exiles' ? 2 : 1, def.id);
        for (const phase of plan.phases) assert.equal(phase.mechanic?.kind === 'charged-strike' && phase.mechanic.damagePct, 30, `${def.id}: every form strikes for 30%`);
        const session = build(def.champion);
        assert.equal(session.bossForms?.plan.id, plan.id, def.id);
        assert.equal(session.actors.find((actor) => actor.id === session.phaseState.bossId)?.name, def.champion.name, def.id);
        assert.equal(session.towerTactics?.signature, undefined, 'no Tower signature strike comes with the forms');
    }
});

test('the forms stay with the boss: not its reinforcement, its escorts or an expedition champion', () => {
    const throne = COAST_WARLORD_RUNS['throne-of-exiles']!;
    const helped = build(throne.champion, ['reinforcements']);
    assert.equal(helped.actors.find((actor) => actor.id === helped.phaseState.bossId)?.name, throne.champion.name);
    assert.equal(build(throne.hazard).bossForms, undefined);
    assert.equal(build(COAST_EXPEDITIONS['relay-ford']!.champion).bossForms, undefined);
});

test('every Warlord turn is a 40 AP buff and then a 60 AP blast that reaches the whole party', () => {
    for (const def of Object.values(COAST_WARLORD_RUNS)) {
        const session = buildCoastExpeditionEncounter({
            foe: def.champion, expeditionName: def.name, stageTitle: 'test', level: 100, infamyIds: [], boons: [],
            expeditionRunId: 'sim-kit', squad: maxedSquad(3), entryHpPct: {}, runId: `sim-kit-${def.id}`, seed: 5, now: 0, admin: null, gapClosingJutsu: [],
        });
        const rng = makeRng(5);
        startRound(session);
        let turns = 0;
        for (let step = 0; step < 24 && turns < 3 && session.status === 'active'; step++) {
            const actor = activeActor(session)!;
            if (actor.id === session.phaseState.bossId) {
                turns++;
                const buff = pickAiAction(session, actor, rng);
                assert.equal(buff.type, 'jutsu');
                assert.equal(applyAction(session, session.encounterFloor!, buff, rng).applied, true, def.id);
                const before = session.actors.filter((a) => a.side === 'squad').map((a) => a.hp + a.shield);
                const blast = pickAiAction(session, actor, rng);
                assert.equal(applyAction(session, session.encounterFloor!, blast, rng).applied, true, def.id);
                const hurt = session.actors.filter((a) => a.side === 'squad').filter((a, i) => a.hp + a.shield < before[i]!).length;
                assert.equal(hurt, 3, `${def.id}: the blast hits all three`);
                assert.equal(pickAiAction(session, actor, rng).type, 'wait', `${def.id}: the turn is spent`);
            }
            endTurn(session, session.encounterFloor!);
        }
        assert.equal(turns, 3, def.id);
    }
});

test('a Warlord boss is sealed to the size of the party it meets', () => {
    for (const def of Object.values(COAST_WARLORD_RUNS)) {
        for (const size of [1, 2, 3]) {
            const session = buildCoastExpeditionEncounter({
                foe: def.champion, expeditionName: def.name, stageTitle: 'test', level: 100, infamyIds: [], boons: [],
                expeditionRunId: 'size', squad: maxedSquad(size), entryHpPct: {}, runId: `size-${def.id}-${size}`, seed: 5, now: 0, admin: null, gapClosingJutsu: [],
            });
            const boss = session.actors.find((actor) => actor.id === session.phaseState.bossId)!;
            const blasts = (boss.character.jutsu as Array<{ isUtility?: boolean; effectPower: number }>).filter((jutsu) => !jutsu.isUtility);
            assert.deepEqual(blasts.map((jutsu) => jutsu.effectPower), Array(2).fill(COAST_WARLORD_BLAST_POWER[def.champion.visual]![size - 1]), `${def.id} x${size}`);
            for (const { mechanic } of session.bossForms!.plan.phases) {
                assert.ok(mechanic?.kind === 'charged-strike');
                assert.equal(mechanic.breakPct, COAST_WARLORD_BREAK_PCT[size - 1], `${def.id} x${size}`);
                assert.ok(mechanic.tell.includes(`Deal ${mechanic.breakPct}%`), 'the tell names the real threshold');
            }
        }
    }
});

test('every Warlord form has its own painted portrait and battle sprite', () => {
    const seen = new Set<string>();
    for (const def of Object.values(COAST_WARLORD_RUNS)) {
        for (const phase of COAST_WARLORD_FORMS[def.champion.visual]!.phases) {
            for (const path of [phase.portrait, phase.sprite]) {
                assert.ok(path?.startsWith(`/coast/bosses/forms/${def.champion.visual}-${phase.id}`), `${def.id} ${phase.id}`);
                assert.ok(existsSync(new URL(`../shinobij.client/public${path}`, import.meta.url)), `${path} is painted`);
                seen.add(path!);
            }
        }
    }
    assert.equal(seen.size, 10);
});
