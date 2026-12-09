/*
 * Plays the coast expeditions and the Warlord trials through the real Tower
 * engine, with the Tower story reference builds (scripts/tower-story-balance-sim.ts),
 * and reports how often a reference party wins.
 *
 * Each case is played two ways, which bracket a real run:
 *   - fresh:  the champion (or trial boss) alone, the party at full health.
 *             The player's best case.
 *   - run:    every fight of the run in order on the Intercept route, health
 *             carried from fight to fight, with no shrine boon and nothing
 *             bought from Hagino's pack. The player's worst case.
 * A real run sits between the two: the shrine gives a boon, the pack sells
 * recovery, and a party may bank and stop.
 *
 * The squad is the Tower story fixture (legal gear and earned stats for the
 * level, rank caps obeyed), not a measurement of live players.
 *
 * Run it for a table:
 *   node --import tsx scripts/coast-expedition-balance-sim.ts [seeds]
 * It changes nothing. Every number it reads is DRAFT and waits for the owner.
 */
import { pathToFileURL } from 'node:url';
import { buildCoastExpeditionEncounter } from '../api/coast/_expedition-fight.js';
import { makeRng } from '../api/towers/_sim.js';
import type { TowerSession } from '../api/towers/_tower-session.js';
import { COAST_EXPEDITIONS, COAST_INFAMY, coastExpeditionFoes, type CoastExpeditionDef, type CoastExpeditionFoe, type CoastExpeditionStage, type CoastInfamyId } from '../shared/coast-expeditions.js';
import { COAST_TRIAL_LEVEL, COAST_WARLORD_RUNS } from '../shared/coast-warlord-trials.js';
import { COAST_REGION_LEVELS } from '../shared/world-maps.js';
import { runFloorSmart } from './spire-balance-sim.js';
import { storySquad, type StoryComposition } from './tower-story-balance-sim.js';

export const ALL_INFAMY: readonly CoastInfamyId[] = COAST_INFAMY.map((option) => option.id);
const RUN_STAGES: readonly CoastExpeditionStage[] = ['act1', 'act2', 'act3', 'champion'];

export type CoastSimCase = { def: CoastExpeditionDef; level: number; size: number; composition: StoryComposition; infamy: readonly CoastInfamyId[] };
export type CoastSimResult = { wins: number; seeds: number; winRate: number; rounds: number; hpLeft: number };

/** The level a run is sealed at when every member is at the bottom of the region. */
export const regionLowLevel = (def: CoastExpeditionDef) => COAST_REGION_LEVELS[def.region - 1]?.[0] ?? 100;

function fight(c: CoastSimCase, foe: CoastExpeditionFoe, hpPct: Record<string, number>, seed: number, index: number): TowerSession {
    const squad = storySquad(c.level, c.size, c.composition);
    const session = buildCoastExpeditionEncounter({
        foe, expeditionName: c.def.name, stageTitle: foe.name, level: c.level, infamyIds: c.infamy, boons: [],
        expeditionRunId: `sim-${c.def.id}`, squad, entryHpPct: hpPct, runId: `sim-${c.def.id}-${seed}-${index}`,
        seed, now: 0, admin: null, gapClosingJutsu: [],
    });
    runFloorSmart(session, session.encounterFloor!, makeRng(seed), { catalogUtility: true });
    if (session.status !== 'done') throw new Error(`${c.def.id}/${foe.key} stalled`);
    return session;
}

const squadOf = (session: TowerSession) => session.actors.filter((actor) => actor.side === 'squad' && !actor.ai && actor.ownerSlug);

/** Play one case `seeds` times. `whole` plays the run; otherwise the champion alone, fresh. */
export function simulateCoastCase(c: CoastSimCase, seeds: number, whole: boolean): CoastSimResult {
    let wins = 0, rounds = 0, hpLeft = 0;
    for (let index = 0; index < seeds; index++) {
        const seed = 211 + index * 7919;
        const foes = whole ? RUN_STAGES.flatMap((stage) => coastExpeditionFoes(c.def, stage, 'intercept')) : [c.def.champion];
        let hpPct: Record<string, number> = {};
        let won = true, last: TowerSession | null = null;
        for (const [step, foe] of foes.entries()) {
            last = fight(c, foe, hpPct, seed + step, step);
            rounds += last.round;
            if (last.winner !== 'squad') { won = false; break; }
            // A fighter who fell is carried at 1%, as the expedition's own settle does for the living party.
            hpPct = Object.fromEntries(squadOf(last).map((actor) => [actor.ownerSlug!, Math.max(1, Math.round(actor.hp / actor.maxHp * 100))]));
        }
        if (won) {
            wins++;
            const party = squadOf(last!);
            hpLeft += party.reduce((sum, actor) => sum + Math.max(0, actor.hp) / actor.maxHp, 0) / party.length;
        }
    }
    return { wins, seeds, winRate: wins / seeds, rounds: rounds / seeds, hpLeft: wins ? hpLeft / wins : 0 };
}

/** The cases the table reports: each expedition at its region's floor and at the Warlord bar, then each trial. */
export function coastSimCases(): Array<{ label: string; case: CoastSimCase }> {
    const out: Array<{ label: string; case: CoastSimCase }> = [];
    const parties: Array<[number, StoryComposition]> = [[1, 'ninjutsu'], [1, 'taijutsu'], [3, 'mixed']];
    for (const def of Object.values(COAST_EXPEDITIONS).sort((a, b) => a.region - b.region)) {
        for (const [size, composition] of parties) {
            out.push({ label: `${def.id} L${regionLowLevel(def)} I0 ${size}x${composition}`, case: { def, level: regionLowLevel(def), size, composition, infamy: [] } });
            out.push({ label: `${def.id} L100 I8 ${size}x${composition}`, case: { def, level: 100, size, composition, infamy: ALL_INFAMY } });
        }
    }
    for (const def of Object.values(COAST_WARLORD_RUNS)) {
        for (const [size, composition] of parties) {
            out.push({ label: `${def.id} L${COAST_TRIAL_LEVEL} ${size}x${composition}`, case: { def, level: COAST_TRIAL_LEVEL, size, composition, infamy: [] } });
        }
    }
    return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const seeds = Math.max(1, Number(process.argv[2]) || 6);
    const pct = (value: number) => `${Math.round(value * 100)}%`;
    console.table(coastSimCases().map(({ label, case: c }) => {
        const fresh = simulateCoastCase(c, seeds, false), run = simulateCoastCase(c, seeds, true);
        return { case: label, 'boss fresh': pct(fresh.winRate), 'boss rounds': fresh.rounds.toFixed(1), 'whole run': pct(run.winRate), 'hp left': pct(run.hpLeft) };
    }));
}
