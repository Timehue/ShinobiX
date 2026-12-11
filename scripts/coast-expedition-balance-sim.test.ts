import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCoastExpeditionEncounter } from '../api/coast/_expedition-fight.js';
import {
    COAST_EXPEDITIONS, COAST_REINFORCEMENT_HP_PCT, coastPartyHpPct, type CoastInfamyId,
} from '../shared/coast-expeditions.js';
import { maxedSquad } from './maxed-fighter-fixture.js';
import { TOWER_BODY_DAMAGE_PER_PLAYER, TOWER_BODY_HP_PER_PLAYER } from '../api/towers/_encounter.js';
import { maxHpForLevel } from '../api/_xp-engine.js';
import { COAST_TRIAL_IDS, COAST_WARLORD_RUNS } from '../shared/coast-warlord-trials.js';
import { coastSimCases, simulateCoastCase } from './coast-expedition-balance-sim.js';

// The sim reports; it does not gate the DRAFT numbers. This keeps it running.

test('the table covers every expedition at both bars and every trial', () => {
    const labels = coastSimCases().map((entry) => entry.label);
    for (const def of Object.values(COAST_EXPEDITIONS)) {
        assert.ok(labels.some((label) => label.startsWith(`${def.id} L100 I0`)), def.id);
        assert.ok(labels.some((label) => label.startsWith(`${def.id} L100 I8`)), def.id);
    }
    for (const id of [...COAST_TRIAL_IDS, 'throne-of-exiles']) assert.ok(labels.some((label) => label.startsWith(`${id} L100`)), id);
});

const warlordBoss = (size: number, infamyIds: CoastInfamyId[] = []) => {
    const def = COAST_WARLORD_RUNS['shattered-standard']!;
    const session = buildCoastExpeditionEncounter({
        foe: def.champion, expeditionName: def.name, stageTitle: 'test', level: 100, infamyIds, boons: [],
        expeditionRunId: 'sim-party', squad: maxedSquad(size), entryHpPct: {}, runId: `sim-party-${size}-${infamyIds.join('-')}`,
        seed: 7, now: 0, admin: null, gapClosingJutsu: [],
    });
    return session.actors.find((actor) => actor.side === 'enemy')!;
};

// Re-pinned 2026-12-10 (NPC player-body rebalance): the champion is a player
// body, and the floor's HP is partySize * maxHpForLevel * TOWER_BODY_HP_PER_PLAYER
// (this replaces the coastPartyHpPct 1.3x/1.6x step); its damage share is
// partySize * TOWER_BODY_DAMAGE_PER_PLAYER, never more than one whole player.
test('a party of 2 or 3 meets a player-body boss sized to the party', () => {
    const bosses = [warlordBoss(1), warlordBoss(2), warlordBoss(3)];
    assert.deepEqual([1, 2, 3].map(coastPartyHpPct), [0, 30, 60]);
    bosses.forEach((boss, index) => {
        const size = index + 1;
        const level = Number(boss.character.npcBodyLevel);
        assert.ok(Number.isFinite(level), 'the champion is a player body');
        // HP follows the coast's own party curve (one pool plus COAST_PARTY_HP_PCT), not one pool per member.
        assert.equal(boss.maxHp, Math.floor((100 + coastPartyHpPct(size)) / 100 * maxHpForLevel(level) * TOWER_BODY_HP_PER_PLAYER), `size ${size}`);
        assert.equal(boss.character.npcBodyDmgShare, Math.min(1, size * TOWER_BODY_DAMAGE_PER_PLAYER), `size ${size}`);
    });
    assert.deepEqual(bosses[2]!.character.stats, bosses[0]!.character.stats, 'stats are not scaled');
});

test('Reinforcements add one lighter fighter, never a second champion, and never past three', () => {
    const def = COAST_EXPEDITIONS['relay-ford']!;
    const enemies = (foe: typeof def.champion, infamyIds: Array<'reinforcements'>) => buildCoastExpeditionEncounter({
        foe, expeditionName: def.name, stageTitle: 'test', level: 100, infamyIds, boons: [],
        expeditionRunId: 'sim-reinf', squad: maxedSquad(2), entryHpPct: {}, runId: `sim-reinf-${foe.key}-${infamyIds.length}`,
        seed: 7, now: 0, admin: null, gapClosingJutsu: [],
    }).actors.filter((actor) => actor.side === 'enemy');
    const alone = enemies(def.champion, []);
    const helped = enemies(def.champion, ['reinforcements']);
    assert.equal(alone.length, 1);
    assert.equal(helped.length, 2);
    const extra = helped.find((a) => a.name.endsWith('Reinforcement'))!;
    const champion = helped.find((a) => a !== extra)!;
    assert.ok(champion && extra, 'the reinforcement is a fighter of its own');
    // Re-pinned 2026-12-10: the floor's player-body HP budget is fixed by the
    // party, so the reinforcement takes its authored share of it rather than
    // adding to it.
    assert.ok(Math.abs(champion.maxHp + extra.maxHp - alone[0]!.maxHp) <= 2, 'the same HP budget for the floor');
    assert.ok(Math.abs(extra.maxHp / champion.maxHp - COAST_REINFORCEMENT_HP_PCT / 100) < 0.01, `${extra.maxHp} / ${champion.maxHp}`);
    for (const [key, value] of Object.entries(champion.character.stats)) {
        assert.ok(Number((extra.character.stats as Record<string, number>)[key]) <= Number(value), key);
    }
    // A foe that already fields three gets no fourth.
    const three = { ...def.acts[0].foes[0]!, count: 3 };
    assert.equal(enemies(three, ['reinforcements']).length, 3);
});

test('a champion fight plays to an end through the real engine', () => {
    const def = COAST_WARLORD_RUNS['shattered-standard']!;
    const result = simulateCoastCase({ def, level: 100, size: 3, infamy: [] }, 1, false);
    assert.equal(result.seeds, 1);
    assert.ok(result.rounds > 0);
    assert.ok(result.winRate === 0 || result.winRate === 1);
});
