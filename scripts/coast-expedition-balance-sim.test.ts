import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCoastExpeditionEncounter } from '../api/coast/_expedition-fight.js';
import {
    COAST_EXPEDITIONS, COAST_REINFORCEMENT_HP_PCT, coastPartyHpPct, type CoastInfamyId,
} from '../shared/coast-expeditions.js';
import { storySquad } from './tower-story-balance-sim.js';
import { COAST_TRIAL_IDS, COAST_WARLORD_RUNS } from '../shared/coast-warlord-trials.js';
import { coastSimCases, regionLowLevel, simulateCoastCase } from './coast-expedition-balance-sim.js';

// The sim reports; it does not gate the DRAFT numbers. This keeps it running.

test('the table covers every expedition at both bars and every trial', () => {
    const labels = coastSimCases().map((entry) => entry.label);
    for (const def of Object.values(COAST_EXPEDITIONS)) {
        assert.ok(labels.some((label) => label.startsWith(`${def.id} L${regionLowLevel(def)} I0`)), def.id);
        assert.ok(labels.some((label) => label.startsWith(`${def.id} L100 I8`)), def.id);
    }
    for (const id of [...COAST_TRIAL_IDS, 'throne-of-exiles']) assert.ok(labels.some((label) => label.startsWith(`${id} L100`)), id);
});

const warlordBoss = (size: number, infamyIds: CoastInfamyId[] = []) => {
    const def = COAST_WARLORD_RUNS['shattered-standard']!;
    const session = buildCoastExpeditionEncounter({
        foe: def.champion, expeditionName: def.name, stageTitle: 'test', level: 100, infamyIds, boons: [],
        expeditionRunId: 'sim-party', squad: storySquad(100, size, 'mixed'), entryHpPct: {}, runId: `sim-party-${size}-${infamyIds.join('-')}`,
        seed: 7, now: 0, admin: null, gapClosingJutsu: [],
    });
    return session.actors.find((actor) => actor.side === 'enemy')!;
};

test('a party of 2 or 3 meets a slightly sturdier boss that hits no harder', () => {
    const [one, two, three] = [warlordBoss(1), warlordBoss(2), warlordBoss(3)];
    assert.deepEqual([1, 2, 3].map(coastPartyHpPct), [0, 30, 60]);
    assert.ok(Math.abs(two.maxHp / one.maxHp - 1.3) < 0.01, `${two.maxHp} / ${one.maxHp}`);
    assert.ok(Math.abs(three.maxHp / one.maxHp - 1.6) < 0.01, `${three.maxHp} / ${one.maxHp}`);
    assert.deepEqual(three.character.stats, one.character.stats, 'stats are not scaled');
    // Never one boss's worth per member: playing together stays the easier way.
    assert.ok(three.maxHp < one.maxHp * 3);
});

test('Reinforcements add one lighter fighter, never a second champion, and never past three', () => {
    const def = COAST_EXPEDITIONS['relay-ford']!;
    const enemies = (foe: typeof def.champion, infamyIds: Array<'reinforcements'>) => buildCoastExpeditionEncounter({
        foe, expeditionName: def.name, stageTitle: 'test', level: 100, infamyIds, boons: [],
        expeditionRunId: 'sim-reinf', squad: storySquad(100, 2, 'mixed'), entryHpPct: {}, runId: `sim-reinf-${foe.key}-${infamyIds.length}`,
        seed: 7, now: 0, admin: null, gapClosingJutsu: [],
    }).actors.filter((actor) => actor.side === 'enemy');
    const alone = enemies(def.champion, []);
    const helped = enemies(def.champion, ['reinforcements']);
    assert.equal(alone.length, 1);
    assert.equal(helped.length, 2);
    const extra = helped.find((a) => a.name.endsWith('Reinforcement'))!;
    const champion = helped.find((a) => a !== extra)!;
    assert.ok(champion && extra, 'the reinforcement is a fighter of its own');
    assert.equal(champion.maxHp, alone[0]!.maxHp, 'the champion keeps its own health');    assert.ok(Math.abs(extra.maxHp / champion.maxHp - COAST_REINFORCEMENT_HP_PCT / 100) < 0.01, `${extra.maxHp} / ${champion.maxHp}`);
    for (const [key, value] of Object.entries(champion.character.stats)) {
        assert.ok(Number((extra.character.stats as Record<string, number>)[key]) <= Number(value), key);
    }
    // A foe that already fields three gets no fourth.
    const three = { ...def.acts[0].foes[0]!, count: 3 };
    assert.equal(enemies(three, ['reinforcements']).length, 3);
});

test('a champion fight plays to an end through the real engine', () => {
    const def = COAST_WARLORD_RUNS['shattered-standard']!;
    const result = simulateCoastCase({ def, level: 100, size: 3, composition: 'mixed', infamy: [] }, 1, false);
    assert.equal(result.seeds, 1);
    assert.ok(result.rounds > 0);
    assert.ok(result.winRate === 0 || result.winRate === 1);
});
