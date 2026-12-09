import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCoastExpeditionEncounter } from '../api/coast/_expedition-fight.js';
import { COAST_WARLORD_FORMS } from '../api/coast/_warlord-forms.js';
import { validateBossTransformationPlan } from '../shared/boss-transformations.js';
import { COAST_EXPEDITIONS, type CoastExpeditionFoe, type CoastInfamyId } from '../shared/coast-expeditions.js';
import { COAST_WARLORD_RUNS } from '../shared/coast-warlord-trials.js';
import { storySquad } from './tower-story-balance-sim.js';

const build = (foe: CoastExpeditionFoe, infamyIds: CoastInfamyId[] = []) => buildCoastExpeditionEncounter({
    foe, expeditionName: 'Trial', stageTitle: foe.name, level: 100, infamyIds, boons: [], expeditionRunId: 'forms',
    squad: storySquad(100, 3, 'mixed'), entryHpPct: {}, runId: `forms-${foe.visual}-${infamyIds.length}`, seed: 7, now: 0,
    admin: null, gapClosingJutsu: [],
});

test('each Warlord boss carries its own valid forms, and only the Throne changes twice', () => {
    const runs = Object.values(COAST_WARLORD_RUNS);
    assert.deepEqual(Object.keys(COAST_WARLORD_FORMS).sort(), runs.map((def) => def.champion.visual).sort());
    for (const def of runs) {
        const plan = COAST_WARLORD_FORMS[def.champion.visual]!;
        assert.deepEqual(validateBossTransformationPlan(plan), [], def.id);
        assert.equal(plan.phases.length, def.id === 'throne-of-exiles' ? 2 : 1, def.id);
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
